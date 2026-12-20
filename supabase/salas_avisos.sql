-- ============================================================================
-- Pabellón + Avisos entre Salas (Mismo proyecto Supabase, aislado por RLS)
-- - 7 salas iniciales: Thalamus, Scaner, Rayos 3, Rayos 4, Rayos 5, Eco 3,
--   Eco 2 (Pediátrica). Admin puede crear más salas (ej. Admisión) desde /admin.
-- - Clave aleatoria de 4 dígitos por sala (solo visible para Admin).
-- - 1 solo equipo activo por sala (candado UNIQUE en PostgreSQL).
-- - Al desvincular una sala, el equipo pierde acceso y su clave rota al azar.
-- Ejecutar completo en Supabase -> SQL Editor -> New query -> Run
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. TABLAS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code = upper(code) AND code ~ '^[A-Z0-9_]{2,40}$'),
  name TEXT NOT NULL UNIQUE CHECK (char_length(btrim(name)) BETWEEN 2 AND 60),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Claves de 4 dígitos por sala (tabla privada: inaccesible directamente desde cliente)
CREATE TABLE IF NOT EXISTS public.room_pins (
  room_id UUID PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  pin_code TEXT NOT NULL CHECK (pin_code ~ '^[0-9]{4}$'),
  pin_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Protección anti-fuerza bruta por sesión anónima al ingresar PIN de sala
CREATE TABLE IF NOT EXISTS public.room_pin_attempts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  failed_count SMALLINT NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Equipos vinculados a una sala (máximo 1 equipo activo por sala)
CREATE TABLE IF NOT EXISTS public.room_terminals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  label TEXT CHECK (label IS NULL OR char_length(label) <= 80),
  active BOOLEAN NOT NULL DEFAULT true,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deactivated_at TIMESTAMPTZ
);

-- Candado estricto: NO puede haber 2 equipos activos en la misma sala
CREATE UNIQUE INDEX IF NOT EXISTS room_terminals_one_active_per_room_idx
  ON public.room_terminals (room_id)
  WHERE active = true;

-- Avisos en tiempo real entre salas
CREATE TABLE IF NOT EXISTS public.room_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_terminal_id UUID REFERENCES public.room_terminals(id) ON DELETE SET NULL,
  source_room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  destination_room_id UUID REFERENCES public.rooms(id) ON DELETE RESTRICT,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  priority TEXT NOT NULL CHECK (priority IN ('immediate', 'urgent', 'routine')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  CONSTRAINT room_notices_status_closed_chk CHECK (
    (status = 'active' AND closed_at IS NULL)
    OR (status = 'closed' AND closed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS room_notices_created_idx
  ON public.room_notices (created_at DESC);

CREATE TABLE IF NOT EXISTS public.room_notice_acks (
  notice_id UUID NOT NULL REFERENCES public.room_notices(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id, room_id)
);

-- ----------------------------------------------------------------------------
-- 2. GENERADOR DE CLAVE ALEATORIA DE 4 DÍGITOS + SEED DE 7 SALAS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.generate_random_4digit_pin()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_bytes BYTEA := extensions.gen_random_bytes(2);
  v_num INTEGER := ((get_byte(v_bytes, 0) * 256) + get_byte(v_bytes, 1)) % 10000;
BEGIN
  RETURN lpad(v_num::TEXT, 4, '0');
END;
$$;

INSERT INTO public.rooms (code, name)
VALUES
  ('THALAMUS', 'Thalamus'),
  ('SCANER', 'Scaner'),
  ('RAYOS_3', 'Rayos 3'),
  ('RAYOS_4', 'Rayos 4'),
  ('RAYOS_5', 'Rayos 5'),
  ('ECO_3', 'Eco 3'),
  ('ECO_2_PED', 'Eco 2 (Pediátrica)')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- Generar clave aleatoria de 4 dígitos para cualquier sala que aún no tenga una
DO $$
DECLARE
  r RECORD;
  v_pin TEXT;
BEGIN
  FOR r IN SELECT id FROM public.rooms LOOP
    IF NOT EXISTS (SELECT 1 FROM public.room_pins WHERE room_id = r.id) THEN
      v_pin := public.generate_random_4digit_pin();
      INSERT INTO public.room_pins (room_id, pin_code, pin_hash)
      VALUES (r.id, v_pin, extensions.crypt(v_pin, extensions.gen_salt('bf')));
    END IF;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. FUNCIONES AUXILIARES DE IDENTIDAD DE SALA
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_room_terminal_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT t.id
  FROM public.room_terminals t
  JOIN public.rooms r ON r.id = t.room_id AND r.active = true
  WHERE t.auth_user_id = auth.uid()
    AND t.active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_room_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT t.room_id
  FROM public.room_terminals t
  JOIN public.rooms r ON r.id = t.room_id AND r.active = true
  WHERE t.auth_user_id = auth.uid()
    AND t.active = true
  LIMIT 1;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPCs PARA SALAS (/salas) Y ADMIN (/admin)
-- ----------------------------------------------------------------------------

-- 4.1 Lista pública de salas (sin exponer claves) con estado ocupado/disponible
CREATE OR REPLACE FUNCTION public.rpc_list_public_rooms()
RETURNS TABLE (
  id UUID,
  code TEXT,
  name TEXT,
  is_linked BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    r.id,
    r.code,
    r.name,
    EXISTS (
      SELECT 1 FROM public.room_terminals t
      WHERE t.room_id = r.id AND t.active = true
    ) AS is_linked
  FROM public.rooms r
  WHERE r.active = true
  ORDER BY r.name ASC;
$$;

-- 4.2 Contexto del equipo actual (/salas)
CREATE OR REPLACE FUNCTION public.rpc_my_room_context()
RETURNS TABLE (
  terminal_id UUID,
  room_id UUID,
  room_code TEXT,
  room_name TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT t.id, r.id, r.code, r.name
  FROM public.room_terminals t
  JOIN public.rooms r ON r.id = t.room_id AND r.active = true
  WHERE t.auth_user_id = auth.uid()
    AND t.active = true
  LIMIT 1;
$$;

-- 4.3 Vincular un PC a una sala con su clave de 4 dígitos
-- Bloquea si la sala ya está vinculada en otro equipo (candado único).
CREATE OR REPLACE FUNCTION public.rpc_room_login(
  p_room_code TEXT,
  p_pin TEXT
)
RETURNS TABLE (
  terminal_id UUID,
  room_id UUID,
  room_code TEXT,
  room_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_uid UUID := auth.uid();
  v_room public.rooms;
  v_pin_row public.room_pins;
  v_attempt public.room_pin_attempts;
  v_wait_min INTEGER;
  v_other_active UUID;
  v_tid UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  -- Revisar bloqueo anti-fuerza bruta
  SELECT * INTO v_attempt
  FROM public.room_pin_attempts rpa
  WHERE rpa.user_id = v_uid
  FOR UPDATE;

  IF FOUND AND v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    v_wait_min := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_attempt.locked_until - now())) / 60.0)::INTEGER);
    RAISE EXCEPTION 'Demasiados intentos fallidos. Intenta nuevamente en % minuto(s).', v_wait_min;
  END IF;

  -- Bloquear fila de la sala para evitar carreras simultáneas
  SELECT * INTO v_room
  FROM public.rooms r
  WHERE r.code = upper(btrim(COALESCE(p_room_code, '')))
    AND r.active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sala no válida o inactiva.';
  END IF;

  IF v_room.code = 'THALAMUS' THEN
    RAISE EXCEPTION 'Thalamus accede directamente desde /admin con correo y contraseña (no usa clave de 4 dígitos).';
  END IF;

  -- Regla: si la sala ya está vinculada en otro equipo, NO se permite vincular otro
  SELECT rt.id INTO v_other_active
  FROM public.room_terminals rt
  WHERE rt.room_id = v_room.id
    AND rt.active = true
    AND rt.auth_user_id <> v_uid;

  IF v_other_active IS NOT NULL THEN
    RAISE EXCEPTION 'La sala % ya está vinculada en otro equipo. Solo el administrador puede desvincularla.', v_room.name;
  END IF;

  -- Validar clave de 4 dígitos
  SELECT * INTO v_pin_row
  FROM public.room_pins rp
  WHERE rp.room_id = v_room.id;

  IF p_pin IS NULL
     OR v_pin_row.pin_hash IS NULL
     OR extensions.crypt(btrim(p_pin), v_pin_row.pin_hash) <> v_pin_row.pin_hash THEN
    INSERT INTO public.room_pin_attempts (user_id, failed_count, locked_until, last_attempt_at)
    VALUES (v_uid, 1, NULL, now())
    ON CONFLICT (user_id)
    DO UPDATE SET
      failed_count = CASE
        WHEN public.room_pin_attempts.locked_until IS NOT NULL AND public.room_pin_attempts.locked_until <= now() THEN 1
        ELSE public.room_pin_attempts.failed_count + 1
      END,
      locked_until = CASE
        WHEN (CASE
          WHEN public.room_pin_attempts.locked_until IS NOT NULL AND public.room_pin_attempts.locked_until <= now() THEN 1
          ELSE public.room_pin_attempts.failed_count + 1
        END) >= 5 THEN now() + interval '10 minutes'
        ELSE NULL
      END,
      last_attempt_at = now();

    RAISE EXCEPTION 'Clave incorrecta para la sala %.', v_room.name;
  END IF;

  DELETE FROM public.room_pin_attempts WHERE user_id = v_uid;

  INSERT INTO public.room_terminals (auth_user_id, room_id, label, active, activated_at, deactivated_at)
  VALUES (v_uid, v_room.id, v_room.name, true, now(), NULL)
  ON CONFLICT (auth_user_id)
  DO UPDATE SET
    room_id = EXCLUDED.room_id,
    label = EXCLUDED.label,
    active = true,
    activated_at = now(),
    deactivated_at = NULL
  RETURNING id INTO v_tid;

  RETURN QUERY SELECT v_tid, v_room.id, v_room.code, v_room.name;
END;
$$;

-- 4.4 Enviar aviso entre salas (desde /salas o /admin)
CREATE OR REPLACE FUNCTION public.rpc_send_room_notice(
  p_destination_code TEXT,
  p_body TEXT,
  p_priority TEXT DEFAULT 'routine',
  p_source_room_code TEXT DEFAULT NULL
)
RETURNS public.room_notices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_admin();
  v_term_id UUID := public.current_room_terminal_id();
  v_source_room public.rooms;
  v_dest_room_id UUID := NULL;
  v_clean_body TEXT := btrim(COALESCE(p_body, ''));
  v_clean_dest TEXT := upper(btrim(COALESCE(p_destination_code, '')));
  v_clean_prio TEXT := lower(btrim(COALESCE(p_priority, 'routine')));
  v_notice public.room_notices;
BEGIN
  IF char_length(v_clean_body) < 1 OR char_length(v_clean_body) > 500 THEN
    RAISE EXCEPTION 'El mensaje debe tener entre 1 y 500 caracteres.';
  END IF;

  IF v_clean_prio NOT IN ('immediate', 'urgent', 'routine') THEN
    RAISE EXCEPTION 'Prioridad inválida.';
  END IF;

  IF v_is_admin THEN
    SELECT * INTO v_source_room
    FROM public.rooms
    WHERE code = upper(btrim(COALESCE(NULLIF(p_source_room_code, ''), 'THALAMUS')))
      AND active = true;
    IF NOT FOUND THEN
      SELECT * INTO v_source_room FROM public.rooms WHERE active = true ORDER BY name LIMIT 1;
    END IF;
    v_term_id := NULL;
  ELSIF v_term_id IS NOT NULL THEN
    SELECT r.* INTO v_source_room
    FROM public.room_terminals t
    JOIN public.rooms r ON r.id = t.room_id
    WHERE t.id = v_term_id;
  ELSE
    RAISE EXCEPTION 'Este equipo no está vinculado a ninguna sala.';
  END IF;

  IF v_clean_dest = 'ALL' THEN
    IF NOT v_is_admin AND v_source_room.code <> 'THALAMUS' THEN
      RAISE EXCEPTION 'Solo Thalamus o Administración pueden enviar avisos a todas las salas.';
    END IF;
    v_dest_room_id := NULL;
  ELSE
    SELECT id INTO v_dest_room_id
    FROM public.rooms
    WHERE code = v_clean_dest AND active = true;
    IF v_dest_room_id IS NULL THEN
      RAISE EXCEPTION 'Sala destino no válida.';
    END IF;
  END IF;

  INSERT INTO public.room_notices (
    source_terminal_id,
    source_room_id,
    destination_room_id,
    body,
    priority,
    status
  )
  VALUES (
    v_term_id,
    v_source_room.id,
    v_dest_room_id,
    v_clean_body,
    v_clean_prio,
    'active'
  )
  RETURNING * INTO v_notice;

  RETURN v_notice;
END;
$$;

-- 4.5 Confirmar recepción ("Recibido ✓")
CREATE OR REPLACE FUNCTION public.rpc_ack_room_notice(p_notice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_admin();
  v_my_room_id UUID := public.current_room_id();
  v_notice public.room_notices;
BEGIN
  IF NOT v_is_admin AND v_my_room_id IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  SELECT * INTO v_notice FROM public.room_notices WHERE id = p_notice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aviso no encontrado.';
  END IF;

  IF v_is_admin THEN
    SELECT id INTO v_my_room_id FROM public.rooms WHERE code = 'THALAMUS' LIMIT 1;
    IF v_my_room_id IS NULL THEN
      v_my_room_id := COALESCE(v_notice.destination_room_id, v_notice.source_room_id);
    END IF;
  END IF;

  INSERT INTO public.room_notice_acks (notice_id, room_id, acknowledged_at)
  VALUES (p_notice_id, v_my_room_id, now())
  ON CONFLICT (notice_id, room_id) DO NOTHING;
END;
$$;

-- 4.6 Cerrar aviso (sala de origen o Admin)
CREATE OR REPLACE FUNCTION public.rpc_close_room_notice(p_notice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_admin();
  v_my_room_id UUID := public.current_room_id();
BEGIN
  IF NOT v_is_admin AND v_my_room_id IS NULL THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  UPDATE public.room_notices
  SET status = 'closed', closed_at = now()
  WHERE id = p_notice_id
    AND status = 'active'
    AND (v_is_admin OR source_room_id = v_my_room_id);
END;
$$;

-- 4.7 Solo Admin: listar salas con su clave de 4 dígitos y estado de vinculación
CREATE OR REPLACE FUNCTION public.rpc_admin_list_rooms()
RETURNS TABLE (
  id UUID,
  code TEXT,
  name TEXT,
  pin_code TEXT,
  is_linked BOOLEAN,
  terminal_id UUID,
  activated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede consultar las claves de las salas.';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.code,
    r.name,
    p.pin_code,
    (t.id IS NOT NULL) AS is_linked,
    t.id AS terminal_id,
    t.activated_at
  FROM public.rooms r
  LEFT JOIN public.room_pins p ON p.room_id = r.id
  LEFT JOIN public.room_terminals t ON t.room_id = r.id AND t.active = true
  WHERE r.active = true
  ORDER BY r.name ASC;
END;
$$;

-- 4.8 Solo Admin: desvincular una sala y ROTAR automáticamente su clave de 4 dígitos
CREATE OR REPLACE FUNCTION public.rpc_admin_unlink_room(p_room_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_new_pin TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede desvincular salas.';
  END IF;

  UPDATE public.room_terminals
  SET active = false, deactivated_at = now()
  WHERE room_id = p_room_id AND active = true;

  v_new_pin := public.generate_random_4digit_pin();

  INSERT INTO public.room_pins (room_id, pin_code, pin_hash, updated_at)
  VALUES (p_room_id, v_new_pin, extensions.crypt(v_new_pin, extensions.gen_salt('bf')), now())
  ON CONFLICT (room_id)
  DO UPDATE SET
    pin_code = EXCLUDED.pin_code,
    pin_hash = EXCLUDED.pin_hash,
    updated_at = now();

  RETURN v_new_pin;
END;
$$;

-- 4.9 Solo Admin: rotar clave manualmente
CREATE OR REPLACE FUNCTION public.rpc_admin_rotate_room_pin(p_room_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_new_pin TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede rotar claves.';
  END IF;

  v_new_pin := public.generate_random_4digit_pin();

  INSERT INTO public.room_pins (room_id, pin_code, pin_hash, updated_at)
  VALUES (p_room_id, v_new_pin, extensions.crypt(v_new_pin, extensions.gen_salt('bf')), now())
  ON CONFLICT (room_id)
  DO UPDATE SET
    pin_code = EXCLUDED.pin_code,
    pin_hash = EXCLUDED.pin_hash,
    updated_at = now();

  RETURN v_new_pin;
END;
$$;

-- 4.10 Solo Admin: crear una nueva sala (ej. Admisión) con clave aleatoria de 4 dígitos
CREATE OR REPLACE FUNCTION public.rpc_admin_create_room(p_name TEXT)
RETURNS TABLE (id UUID, code TEXT, name TEXT, pin_code TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_clean_name TEXT := btrim(COALESCE(p_name, ''));
  v_code TEXT;
  v_room_id UUID;
  v_pin TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede crear salas.';
  END IF;

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 60 THEN
    RAISE EXCEPTION 'El nombre de la sala debe tener entre 2 y 60 caracteres.';
  END IF;

  v_code := upper(regexp_replace(
    translate(v_clean_name, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'),
    '[^A-Za-z0-9]+', '_', 'g'
  ));
  v_code := btrim(v_code, '_');
  v_code := left(v_code, 36);
  IF char_length(v_code) < 2 THEN
    v_code := 'SALA_' || public.generate_random_4digit_pin();
  END IF;

  INSERT INTO public.rooms (code, name, active)
  VALUES (v_code, v_clean_name, true)
  RETURNING rooms.id INTO v_room_id;

  v_pin := public.generate_random_4digit_pin();
  INSERT INTO public.room_pins (room_id, pin_code, pin_hash)
  VALUES (v_room_id, v_pin, extensions.crypt(v_pin, extensions.gen_salt('bf')));

  RETURN QUERY SELECT v_room_id, v_code, v_clean_name, v_pin;
END;
$$;

-- 4.11 Solo Admin: eliminar un aviso
CREATE OR REPLACE FUNCTION public.rpc_admin_delete_notice(p_notice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede eliminar avisos.';
  END IF;

  DELETE FROM public.room_notices WHERE id = p_notice_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RLS Y PERMISOS
-- ----------------------------------------------------------------------------

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_pin_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_terminals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_notice_acks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.room_pins FROM anon, authenticated;
REVOKE ALL ON public.room_pin_attempts FROM anon, authenticated;
REVOKE ALL ON public.room_terminals FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.rooms, public.room_notices, public.room_notice_acks FROM anon, authenticated;
GRANT SELECT ON public.rooms, public.room_notices, public.room_notice_acks TO authenticated;

DROP POLICY IF EXISTS "rooms_select_authenticated" ON public.rooms;
CREATE POLICY "rooms_select_authenticated"
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (active = true);

DROP POLICY IF EXISTS "room_notices_select_scoped" ON public.room_notices;
CREATE POLICY "room_notices_select_scoped"
  ON public.room_notices
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      public.current_room_id() IS NOT NULL
      AND (
        source_room_id = public.current_room_id()
        OR destination_room_id = public.current_room_id()
        OR destination_room_id IS NULL
      )
    )
  );

DROP POLICY IF EXISTS "room_notice_acks_select_scoped" ON public.room_notice_acks;
CREATE POLICY "room_notice_acks_select_scoped"
  ON public.room_notice_acks
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.current_room_id() IS NOT NULL
  );

REVOKE ALL ON FUNCTION public.generate_random_4digit_pin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_room_terminal_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_room_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_list_public_rooms() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_my_room_context() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_room_login(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_send_room_notice(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_ack_room_notice(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_close_room_notice(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_list_rooms() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_unlink_room(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_rotate_room_pin(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_create_room(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_delete_notice(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_list_public_rooms() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_my_room_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_room_login(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_send_room_notice(TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_ack_room_notice(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_close_room_notice(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_rooms() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_unlink_room(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_rotate_room_pin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_room(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_notice(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. SUPABASE REALTIME
-- ----------------------------------------------------------------------------

ALTER TABLE public.room_notices REPLICA IDENTITY FULL;
ALTER TABLE public.room_notice_acks REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'room_notices'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.room_notices;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'room_notice_acks'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.room_notice_acks;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
