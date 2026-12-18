-- ============================================================================
-- Pabellón — Gestión de Rotación de Tecnólogos Médicos en Tiempo Real
-- Supabase PostgreSQL Schema, Constraints, RPCs, RLS & Realtime
-- ============================================================================
-- Instrucciones rápidas:
-- 1. Ejecuta este archivo completo en el SQL Editor de Supabase.
-- 2. En Authentication -> Providers -> Email: habilita Email/Password.
-- 3. En Authentication -> Settings: habilita "Allow anonymous sign-ins".
-- 4. Crea tu usuario administrador en Authentication -> Users y luego regístralo:
--      INSERT INTO public.admin_users (user_id, email)
--      SELECT id, email FROM auth.users WHERE email = 'admin@tu-hospital.cl';
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. TABLAS Y RESTRICCIONES (CHECK CONSTRAINTS)
-- ----------------------------------------------------------------------------

-- Secretos del servidor (PIN 1113 hasheado con bcrypt; inaccesible desde el cliente)
CREATE TABLE IF NOT EXISTS public.app_secrets (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Lista blanca de cuentas administradoras (Auth Email/Password)
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cupos de rotación: 1–5 regulares + 6 SOS
CREATE TABLE IF NOT EXISTS public.or_slots (
  slot SMALLINT PRIMARY KEY CHECK (slot BETWEEN 1 AND 6),
  is_sos BOOLEAN GENERATED ALWAYS AS (slot = 6) STORED,
  tech_name TEXT CHECK (
    tech_name IS NULL OR (char_length(btrim(tech_name)) BETWEEN 1 AND 60)
  ),
  tech_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'libre' CHECK (
    status IN ('libre', 'llamado', 'en_pabellon')
  ),
  call_level SMALLINT NOT NULL DEFAULT 0 CHECK (call_level BETWEEN 0 AND 3),
  surgery TEXT CHECK (
    surgery IS NULL OR (char_length(btrim(surgery)) BETWEEN 1 AND 120)
  ),
  lunch_group TEXT CHECK (
    lunch_group IS NULL OR lunch_group IN ('12:30', '13:30', '14:30')
  ),
  called_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT or_slots_call_level_status_chk CHECK (
    (status = 'llamado' AND call_level BETWEEN 1 AND 3)
    OR (status <> 'llamado' AND call_level = 0)
  ),
  CONSTRAINT or_slots_libre_no_surgery_chk CHECK (
    status <> 'libre' OR surgery IS NULL
  )
);

-- Estado global del turno (fila única id = 1)
CREATE TABLE IF NOT EXISTS public.or_state (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  next_pointer SMALLINT NOT NULL DEFAULT 1 CHECK (next_pointer BETWEEN 1 AND 5),
  active_call_slot SMALLINT CHECK (
    active_call_slot IS NULL OR active_call_slot BETWEEN 1 AND 6
  ),
  shift_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sesiones verificadas de tecnólogos (tras validar PIN 1113 en servidor)
CREATE TABLE IF NOT EXISTS public.tech_sessions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  slot SMALLINT NOT NULL UNIQUE CHECK (slot BETWEEN 1 AND 6),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. DATOS INICIALES (SEED)
-- ----------------------------------------------------------------------------

INSERT INTO public.or_slots (slot)
VALUES (1), (2), (3), (4), (5), (6)
ON CONFLICT (slot) DO NOTHING;

INSERT INTO public.or_state (id, next_pointer)
VALUES (1, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_secrets (key, value)
VALUES ('tech_pin', extensions.crypt('1113', extensions.gen_salt('bf')))
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. FUNCIONES AUXILIARES DE AUTORIZACIÓN Y ROUND-ROBIN
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1
      FROM public.admin_users au
      WHERE au.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_verified_tech()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.tech_sessions ts
      WHERE ts.user_id = auth.uid()
    );
$$;

-- Calcula el siguiente cupo sugerido:
-- 1) Recorre estrictamente 1->2->3->4->5->1 desde next_pointer.
-- 2) Salta automáticamente cupos en 'llamado' o 'en_pabellon' (auto-skip).
-- 3) Usa el cupo 6 (SOS) únicamente cuando 1–5 están todos ocupados.
CREATE OR REPLACE FUNCTION public.get_suggested_slot()
RETURNS SMALLINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pointer SMALLINT;
  v_candidate SMALLINT;
  v_status TEXT;
  v_i INTEGER;
BEGIN
  SELECT next_pointer INTO v_pointer
  FROM public.or_state
  WHERE id = 1;

  IF v_pointer IS NULL THEN
    v_pointer := 1;
  END IF;

  -- Buscar en cupos regulares 1..5 respetando el puntero round-robin
  FOR v_i IN 0..4 LOOP
    v_candidate := ((v_pointer - 1 + v_i) % 5) + 1;
    SELECT status INTO v_status
    FROM public.or_slots
    WHERE slot = v_candidate;

    IF v_status = 'libre' THEN
      RETURN v_candidate;
    END IF;
  END LOOP;

  -- Si todos 1..5 están ocupados, usar cupo 6 (SOS) si está libre
  SELECT status INTO v_status
  FROM public.or_slots
  WHERE slot = 6;

  IF v_status = 'libre' THEN
    RETURN 6;
  END IF;

  -- Todos los cupos 1..6 están ocupados
  RETURN NULL;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPCs DEL SERVIDOR (PIN 1113, LLAMADOS, ESCALAMIENTO, RELEVOS, TURNO)
-- ----------------------------------------------------------------------------

-- 4.1 Registro de tecnólogo con validación server-side del PIN 1113
CREATE OR REPLACE FUNCTION public.rpc_register_tech(
  p_pin TEXT,
  p_name TEXT,
  p_slot SMALLINT,
  p_lunch_group TEXT DEFAULT NULL
)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_pin_hash TEXT;
  v_clean_name TEXT;
  v_clean_lunch TEXT;
  v_result public.or_slots;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  -- Validar PIN en el servidor
  SELECT value INTO v_pin_hash
  FROM public.app_secrets
  WHERE key = 'tech_pin';

  IF p_pin IS NULL OR v_pin_hash IS NULL OR extensions.crypt(btrim(p_pin), v_pin_hash) <> v_pin_hash THEN
    RAISE EXCEPTION 'PIN incorrecto.';
  END IF;

  -- Validar datos de entrada
  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'El cupo debe estar entre 1 y 6.';
  END IF;

  v_clean_name := btrim(COALESCE(p_name, ''));
  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
    RAISE EXCEPTION 'El nombre debe tener entre 1 y 60 caracteres.';
  END IF;

  v_clean_lunch := NULLIF(btrim(COALESCE(p_lunch_group, '')), '');
  IF v_clean_lunch IS NOT NULL AND v_clean_lunch NOT IN ('12:30', '13:30', '14:30') THEN
    RAISE EXCEPTION 'Grupo de almuerzo inválido.';
  END IF;

  -- Liberar asociación previa del mismo usuario en otro cupo (sin borrar estado operacional)
  UPDATE public.or_slots
  SET tech_user_id = NULL
  WHERE tech_user_id = v_uid AND slot <> p_slot;

  -- Si otro usuario estaba vinculado a ese mismo cupo en tech_sessions, reemplazarlo
  DELETE FROM public.tech_sessions
  WHERE slot = p_slot AND user_id <> v_uid;

  INSERT INTO public.tech_sessions (user_id, slot, verified_at)
  VALUES (v_uid, p_slot, now())
  ON CONFLICT (user_id)
  DO UPDATE SET slot = EXCLUDED.slot, verified_at = now();

  UPDATE public.or_slots
  SET
    tech_name = v_clean_name,
    tech_user_id = v_uid,
    lunch_group = COALESCE(v_clean_lunch, lunch_group),
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- 4.2 Sugerencia de próximo tecnólogo (consulta rápida)
CREATE OR REPLACE FUNCTION public.rpc_suggest_next_slot()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_suggested SMALLINT;
  v_pointer SMALLINT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  SELECT next_pointer INTO v_pointer FROM public.or_state WHERE id = 1;
  v_suggested := public.get_suggested_slot();

  RETURN jsonb_build_object(
    'suggested_slot', v_suggested,
    'next_pointer', v_pointer,
    'is_sos', (v_suggested = 6),
    'all_occupied', (v_suggested IS NULL)
  );
END;
$$;

-- 4.3 Llamado dinámico de Admin:
--   - Primer llamado: asigna cupo (round-robin + auto-skip + SOS) y avanza puntero 1->5->1.
--   - Segundo / Tercer llamado: escala el llamado activo SIN mover el puntero.
CREATE OR REPLACE FUNCTION public.rpc_admin_call(
  p_surgery TEXT,
  p_target_slot SMALLINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_surgery TEXT;
  v_state public.or_state;
  v_active_slot public.or_slots;
  v_target SMALLINT;
  v_target_row public.or_slots;
  v_new_pointer SMALLINT;
  v_new_level SMALLINT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede emitir llamados.';
  END IF;

  v_clean_surgery := btrim(COALESCE(p_surgery, ''));
  IF char_length(v_clean_surgery) < 1 OR char_length(v_clean_surgery) > 120 THEN
    RAISE EXCEPTION 'Ingresa una descripción operacional de cirugía (1 a 120 caracteres, sin datos de pacientes).';
  END IF;

  SELECT * INTO v_state
  FROM public.or_state
  WHERE id = 1
  FOR UPDATE;

  -- Revisar si existe un llamado activo pendiente de confirmación
  IF v_state.active_call_slot IS NOT NULL THEN
    SELECT * INTO v_active_slot
    FROM public.or_slots
    WHERE slot = v_state.active_call_slot
    FOR UPDATE;

    IF v_active_slot.status = 'llamado'
       AND (p_target_slot IS NULL OR p_target_slot = v_active_slot.slot) THEN

      IF v_active_slot.call_level >= 3 THEN
        RAISE EXCEPTION 'Ya se emitió el Tercer llamado para el cupo %.', v_active_slot.slot;
      END IF;

      v_new_level := v_active_slot.call_level + 1;

      UPDATE public.or_slots
      SET
        call_level = v_new_level,
        surgery = v_clean_surgery,
        called_at = now(),
        updated_at = now()
      WHERE slot = v_active_slot.slot;

      UPDATE public.or_state
      SET updated_at = now()
      WHERE id = 1;

      RETURN jsonb_build_object(
        'action', 'escalated',
        'slot', v_active_slot.slot,
        'call_level', v_new_level,
        'next_pointer', v_state.next_pointer
      );
    END IF;
  END IF;

  -- Nuevo Primer llamado
  IF p_target_slot IS NOT NULL THEN
    IF p_target_slot NOT BETWEEN 1 AND 6 THEN
      RAISE EXCEPTION 'Cupo destino inválido.';
    END IF;
    v_target := p_target_slot;
  ELSE
    v_target := public.get_suggested_slot();
  END IF;

  IF v_target IS NULL THEN
    RAISE EXCEPTION 'Todos los cupos (1–5 y SOS) están ocupados actualmente.';
  END IF;

  SELECT * INTO v_target_row
  FROM public.or_slots
  WHERE slot = v_target
  FOR UPDATE;

  IF v_target_row.status <> 'libre' THEN
    RAISE EXCEPTION 'El cupo % no está disponible (estado actual: %).', v_target, v_target_row.status;
  END IF;

  -- Regla SOS: solo permitir cupo 6 si 1..5 están todos ocupados
  IF v_target = 6 AND EXISTS (
    SELECT 1 FROM public.or_slots WHERE slot BETWEEN 1 AND 5 AND status = 'libre'
  ) THEN
    RAISE EXCEPTION 'El cupo 6 (SOS) solo puede asignarse cuando los cupos 1–5 están todos ocupados.';
  END IF;

  UPDATE public.or_slots
  SET
    status = 'llamado',
    call_level = 1,
    surgery = v_clean_surgery,
    called_at = now(),
    confirmed_at = NULL,
    updated_at = now()
  WHERE slot = v_target;

  -- Avanzar puntero round-robin estricto 1->2->3->4->5->1 en el Primer llamado
  IF v_target BETWEEN 1 AND 5 THEN
    v_new_pointer := (v_target % 5) + 1;
  ELSE
    v_new_pointer := v_state.next_pointer;
  END IF;

  UPDATE public.or_state
  SET
    next_pointer = v_new_pointer,
    active_call_slot = v_target,
    updated_at = now()
  WHERE id = 1;

  RETURN jsonb_build_object(
    'action', 'called',
    'slot', v_target,
    'call_level', 1,
    'next_pointer', v_new_pointer
  );
END;
$$;

-- 4.4 Cancelar un llamado activo (solo Admin)
CREATE OR REPLACE FUNCTION public.rpc_admin_cancel_call(p_slot SMALLINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede cancelar llamados.';
  END IF;

  UPDATE public.or_slots
  SET
    status = 'libre',
    call_level = 0,
    surgery = NULL,
    called_at = NULL,
    confirmed_at = NULL,
    updated_at = now()
  WHERE slot = p_slot AND status = 'llamado';

  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;
END;
$$;

-- 4.5 Ajustar puntero round-robin manualmente (solo Admin)
CREATE OR REPLACE FUNCTION public.rpc_admin_set_pointer(p_pointer SMALLINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede mover el puntero.';
  END IF;

  IF p_pointer IS NULL OR p_pointer NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'El puntero debe estar entre 1 y 5.';
  END IF;

  UPDATE public.or_state
  SET next_pointer = p_pointer, updated_at = now()
  WHERE id = 1;
END;
$$;

-- 4.6 Reiniciar turno completo (solo Admin)
CREATE OR REPLACE FUNCTION public.rpc_admin_reset_shift(
  p_clear_names BOOLEAN DEFAULT true
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede reiniciar el turno.';
  END IF;

  UPDATE public.or_slots
  SET
    tech_name = CASE WHEN p_clear_names THEN NULL ELSE tech_name END,
    tech_user_id = CASE WHEN p_clear_names THEN NULL ELSE tech_user_id END,
    status = 'libre',
    call_level = 0,
    surgery = NULL,
    lunch_group = CASE WHEN p_clear_names THEN NULL ELSE lunch_group END,
    called_at = NULL,
    confirmed_at = NULL,
    updated_at = now();

  IF p_clear_names THEN
    DELETE FROM public.tech_sessions;
  END IF;

  UPDATE public.or_state
  SET
    next_pointer = 1,
    active_call_slot = NULL,
    shift_started_at = now(),
    updated_at = now()
  WHERE id = 1;
END;
$$;

-- 4.7 Confirmar llamado: "VOY SUBIENDO" (detiene re-llamados)
CREATE OR REPLACE FUNCTION public.rpc_tech_confirm_going_up(p_slot SMALLINT)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_row public.or_slots;
BEGIN
  IF NOT (public.is_admin() OR public.is_verified_tech()) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno para confirmar un llamado.';
  END IF;

  SELECT * INTO v_row
  FROM public.or_slots
  WHERE slot = p_slot
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cupo no encontrado.';
  END IF;

  IF v_row.status <> 'llamado' THEN
    RAISE EXCEPTION 'El cupo % no tiene un llamado pendiente.', p_slot;
  END IF;

  UPDATE public.or_slots
  SET
    status = 'en_pabellon',
    call_level = 0,
    confirmed_at = now(),
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_row;

  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;

  RETURN v_row;
END;
$$;

-- 4.8 Regresar de pabellón: "BAJÉ" (vuelve a Libre sin mover el puntero)
CREATE OR REPLACE FUNCTION public.rpc_tech_mark_down(p_slot SMALLINT)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_row public.or_slots;
BEGIN
  IF NOT (public.is_admin() OR public.is_verified_tech()) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno para actualizar tu estado.';
  END IF;

  UPDATE public.or_slots
  SET
    status = 'libre',
    call_level = 0,
    surgery = NULL,
    called_at = NULL,
    confirmed_at = NULL,
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cupo no encontrado.';
  END IF;

  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;

  RETURN v_row;
END;
$$;

-- 4.9 Relevo / Traspaso: "RELEVAR"
-- Tecnólogo B (p_to_slot) releva a Tecnólogo A (p_from_slot):
-- A pasa a 'libre' y B hereda 'en_pabellon' + la cirugía de A sin mover el puntero.
CREATE OR REPLACE FUNCTION public.rpc_handoff(
  p_from_slot SMALLINT,
  p_to_slot SMALLINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_from public.or_slots;
  v_to public.or_slots;
BEGIN
  IF NOT (public.is_admin() OR public.is_verified_tech()) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno o ser administrador para realizar un relevo.';
  END IF;

  IF p_from_slot IS NULL OR p_to_slot IS NULL
     OR p_from_slot NOT BETWEEN 1 AND 6
     OR p_to_slot NOT BETWEEN 1 AND 6
     OR p_from_slot = p_to_slot THEN
    RAISE EXCEPTION 'Selecciona dos cupos distintos válidos (1–6).';
  END IF;

  -- Bloqueo en orden ascendente de cupo para evitar deadlocks
  IF p_from_slot < p_to_slot THEN
    SELECT * INTO v_from FROM public.or_slots WHERE slot = p_from_slot FOR UPDATE;
    SELECT * INTO v_to   FROM public.or_slots WHERE slot = p_to_slot   FOR UPDATE;
  ELSE
    SELECT * INTO v_to   FROM public.or_slots WHERE slot = p_to_slot   FOR UPDATE;
    SELECT * INTO v_from FROM public.or_slots WHERE slot = p_from_slot FOR UPDATE;
  END IF;

  IF v_from.status NOT IN ('en_pabellon', 'llamado') THEN
    RAISE EXCEPTION 'El cupo % no está en pabellón ni llamado para ser relevado.', p_from_slot;
  END IF;

  IF v_to.status <> 'libre' THEN
    RAISE EXCEPTION 'El cupo % debe estar Libre para poder relevar.', p_to_slot;
  END IF;

  -- B hereda estado 'en_pabellon' + cirugía de A
  UPDATE public.or_slots
  SET
    status = 'en_pabellon',
    call_level = 0,
    surgery = v_from.surgery,
    called_at = v_from.called_at,
    confirmed_at = now(),
    updated_at = now()
  WHERE slot = p_to_slot;

  -- A queda Libre
  UPDATE public.or_slots
  SET
    status = 'libre',
    call_level = 0,
    surgery = NULL,
    called_at = NULL,
    confirmed_at = NULL,
    updated_at = now()
  WHERE slot = p_from_slot;

  -- Si A tenía llamado activo, limpiarlo (puntero NO se modifica)
  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_from_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;

  RETURN jsonb_build_object(
    'from_slot', p_from_slot,
    'to_slot', p_to_slot,
    'surgery', v_from.surgery
  );
END;
$$;

-- 4.10 Editar grupo de almuerzo (enum fijo, editable por ambos)
CREATE OR REPLACE FUNCTION public.rpc_update_lunch_group(
  p_slot SMALLINT,
  p_lunch_group TEXT
)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_lunch TEXT;
  v_row public.or_slots;
BEGIN
  IF NOT (public.is_admin() OR public.is_verified_tech()) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno o ser administrador para cambiar el almuerzo.';
  END IF;

  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'Cupo inválido.';
  END IF;

  v_clean_lunch := NULLIF(btrim(COALESCE(p_lunch_group, '')), '');
  IF v_clean_lunch IS NOT NULL AND v_clean_lunch NOT IN ('12:30', '13:30', '14:30') THEN
    RAISE EXCEPTION 'Grupo de almuerzo inválido. Valores permitidos: 12:30, 13:30, 14:30.';
  END IF;

  UPDATE public.or_slots
  SET lunch_group = v_clean_lunch, updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. PERMISOS DE EJECUCIÓN DE RPCs
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_verified_tech() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_suggested_slot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_register_tech(TEXT, TEXT, SMALLINT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_suggest_next_slot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_call(TEXT, SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_cancel_call(SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_set_pointer(SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_reset_shift(BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_tech_confirm_going_up(SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_tech_mark_down(SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_handoff(SMALLINT, SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_update_lunch_group(SMALLINT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_verified_tech() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_suggested_slot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_register_tech(TEXT, TEXT, SMALLINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_suggest_next_slot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_call(TEXT, SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_cancel_call(SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_pointer(SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reset_shift(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_tech_confirm_going_up(SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_tech_mark_down(SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_handoff(SMALLINT, SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_lunch_group(SMALLINT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.or_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.or_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tech_sessions ENABLE ROW LEVEL SECURITY;

-- app_secrets: sin políticas (acceso denegado a todos los clientes; solo SECURITY DEFINER)

-- admin_users: un usuario autenticado solo puede consultar si él mismo es admin
DROP POLICY IF EXISTS "admin_users_select_self" ON public.admin_users;
CREATE POLICY "admin_users_select_self"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- or_slots: lectura para usuarios autenticados (Admin o Anónimos); escrituras solo vía RPC
DROP POLICY IF EXISTS "or_slots_select_authenticated" ON public.or_slots;
CREATE POLICY "or_slots_select_authenticated"
  ON public.or_slots
  FOR SELECT
  TO authenticated
  USING (true);

-- or_state: lectura para usuarios autenticados; escrituras solo vía RPC
DROP POLICY IF EXISTS "or_state_select_authenticated" ON public.or_state;
CREATE POLICY "or_state_select_authenticated"
  ON public.or_state
  FOR SELECT
  TO authenticated
  USING (true);

-- tech_sessions: cada tecnólogo solo puede leer su propia sesión verificada
DROP POLICY IF EXISTS "tech_sessions_select_self" ON public.tech_sessions;
CREATE POLICY "tech_sessions_select_self"
  ON public.tech_sessions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Revocar permisos directos de escritura en tablas al rol authenticated
REVOKE INSERT, UPDATE, DELETE ON public.app_secrets FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_users FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.or_slots FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.or_state FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.tech_sessions FROM anon, authenticated;
REVOKE SELECT ON public.app_secrets FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. SUPABASE REALTIME
-- ----------------------------------------------------------------------------

ALTER TABLE public.or_slots REPLICA IDENTITY FULL;
ALTER TABLE public.or_state REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'or_slots'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.or_slots;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'or_state'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.or_state;
  END IF;
END;
$$;
