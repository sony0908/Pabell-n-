-- ============================================================================
-- Pabellón — Actualización de Seguridad (Puntos 2, 3, 4 y 5)
-- Ejecutar completo en Supabase -> SQL Editor -> New query -> Run
-- Es idempotente: se puede ejecutar sobre una base ya creada sin perder datos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. NUEVAS TABLAS: Protección anti-fuerza bruta del PIN y Auditoría operacional
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pin_attempts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  failed_count SMALLINT NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.or_audit_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('admin', 'tech')),
  actor_label TEXT CHECK (actor_label IS NULL OR char_length(actor_label) <= 80),
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 40),
  slot SMALLINT CHECK (slot IS NULL OR slot BETWEEN 1 AND 6),
  target_slot SMALLINT CHECK (target_slot IS NULL OR target_slot BETWEEN 1 AND 6),
  detail TEXT CHECK (detail IS NULL OR char_length(detail) <= 180)
);

CREATE INDEX IF NOT EXISTS or_audit_log_created_at_idx
  ON public.or_audit_log (created_at DESC);

-- RLS estricta en nuevas tablas
ALTER TABLE public.pin_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.or_audit_log ENABLE ROW LEVEL SECURITY;

-- pin_attempts: sin políticas (inaccesible desde el cliente; solo SECURITY DEFINER)
REVOKE ALL ON public.pin_attempts FROM anon, authenticated;

-- or_audit_log: solo lectura para Admin; escrituras solo desde RPCs SECURITY DEFINER
REVOKE INSERT, UPDATE, DELETE ON public.or_audit_log FROM anon, authenticated;
GRANT SELECT ON public.or_audit_log TO authenticated;

DROP POLICY IF EXISTS "or_audit_log_select_admin" ON public.or_audit_log;
CREATE POLICY "or_audit_log_select_admin"
  ON public.or_audit_log
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. PUNTO 2: Bloquear lectura de or_slots y or_state antes de validar PIN
-- ----------------------------------------------------------------------------

-- Garantizar filas iniciales y permisos de lectura SELECT para authenticated
INSERT INTO public.or_slots (slot) VALUES (1), (2), (3), (4), (5), (6) ON CONFLICT (slot) DO NOTHING;
INSERT INTO public.or_state (id, next_pointer) VALUES (1, 1) ON CONFLICT (id) DO NOTHING;

GRANT SELECT ON public.or_slots, public.or_state, public.admin_users, public.tech_sessions, public.or_audit_log TO authenticated;

DROP POLICY IF EXISTS "or_slots_select_authenticated" ON public.or_slots;
DROP POLICY IF EXISTS "or_slots_select_verified" ON public.or_slots;
CREATE POLICY "or_slots_select_verified"
  ON public.or_slots
  FOR SELECT
  TO authenticated
  USING (public.is_admin() OR public.is_verified_tech());

DROP POLICY IF EXISTS "or_state_select_authenticated" ON public.or_state;
DROP POLICY IF EXISTS "or_state_select_verified" ON public.or_state;
CREATE POLICY "or_state_select_verified"
  ON public.or_state
  FOR SELECT
  TO authenticated
  USING (public.is_admin() OR public.is_verified_tech());

-- ----------------------------------------------------------------------------
-- 3. FUNCIONES AUXILIARES (Slot propio y registro de auditoría)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_my_verified_slot()
RETURNS SMALLINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT ts.slot
  FROM public.tech_sessions ts
  WHERE ts.user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.log_or_event(
  p_actor_role TEXT,
  p_actor_label TEXT,
  p_action TEXT,
  p_slot SMALLINT DEFAULT NULL,
  p_target_slot SMALLINT DEFAULT NULL,
  p_detail TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.or_audit_log (actor_role, actor_label, action, slot, target_slot, detail)
  VALUES (
    p_actor_role,
    LEFT(COALESCE(p_actor_label, ''), 80),
    LEFT(p_action, 40),
    p_slot,
    p_target_slot,
    LEFT(COALESCE(p_detail, ''), 180)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. PUNTO 3 + PUNTO 4: Solo Admin asigna N°; PIN con anti-fuerza bruta y rotación
-- ----------------------------------------------------------------------------

-- 4.1 Solo Admin asigna o limpia el nombre del tecnólogo en un N° (1–6)
CREATE OR REPLACE FUNCTION public.rpc_admin_assign_slot(
  p_slot SMALLINT,
  p_tech_name TEXT
)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_name TEXT;
  v_admin_email TEXT;
  v_row public.or_slots;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede asignar nombres a cada N°.';
  END IF;

  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'El N° debe estar entre 1 y 6.';
  END IF;

  v_clean_name := NULLIF(btrim(COALESCE(p_tech_name, '')), '');
  IF v_clean_name IS NOT NULL AND char_length(v_clean_name) > 60 THEN
    RAISE EXCEPTION 'El nombre no puede superar 60 caracteres.';
  END IF;

  UPDATE public.or_slots
  SET
    tech_name = v_clean_name,
    tech_user_id = CASE WHEN v_clean_name IS NULL THEN NULL ELSE tech_user_id END,
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_row;

  IF v_clean_name IS NULL THEN
    DELETE FROM public.tech_sessions WHERE slot = p_slot;
  END IF;

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();
  PERFORM public.log_or_event(
    'admin',
    v_admin_email,
    'assign_slot',
    p_slot,
    NULL,
    COALESCE('Asignado a ' || v_clean_name, 'N° liberado sin nombre')
  );

  RETURN v_row;
END;
$$;

-- 4.2 Solo Admin cambia el PIN de acceso de los tecnólogos (4–8 dígitos)
CREATE OR REPLACE FUNCTION public.rpc_admin_set_pin(p_new_pin TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_clean_pin TEXT := btrim(COALESCE(p_new_pin, ''));
  v_admin_email TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar el PIN.';
  END IF;

  IF v_clean_pin !~ '^[0-9]{4,8}$' THEN
    RAISE EXCEPTION 'El PIN debe tener entre 4 y 8 dígitos numéricos.';
  END IF;

  INSERT INTO public.app_secrets (key, value, updated_at)
  VALUES ('tech_pin', extensions.crypt(v_clean_pin, extensions.gen_salt('bf')), now())
  ON CONFLICT (key)
  DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  -- Reiniciar bloqueos previos de intentos fallidos
  DELETE FROM public.pin_attempts;

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();
  PERFORM public.log_or_event('admin', v_admin_email, 'change_pin', NULL, NULL, 'PIN de turno actualizado');
END;
$$;

-- 4.3 Ingreso de tecnólogo: valida PIN (con límite de 5 intentos / bloqueo 10 min)
-- y se vincula únicamente a un N° ya asignado por el Admin (no puede editar nombres).
CREATE OR REPLACE FUNCTION public.rpc_register_tech(
  p_pin TEXT,
  p_name TEXT DEFAULT NULL,
  p_slot SMALLINT DEFAULT NULL,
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
  v_attempt public.pin_attempts;
  v_clean_lunch TEXT;
  v_slot_row public.or_slots;
  v_result public.or_slots;
  v_wait_min INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  -- Revisar bloqueo anti-fuerza bruta
  SELECT * INTO v_attempt
  FROM public.pin_attempts
  WHERE user_id = v_uid
  FOR UPDATE;

  IF FOUND AND v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    v_wait_min := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_attempt.locked_until - now())) / 60.0)::INTEGER);
    RAISE EXCEPTION 'Demasiados intentos fallidos. Intenta nuevamente en % minuto(s).', v_wait_min;
  END IF;

  -- Validar PIN en el servidor
  SELECT value INTO v_pin_hash
  FROM public.app_secrets
  WHERE key = 'tech_pin';

  IF p_pin IS NULL OR v_pin_hash IS NULL OR extensions.crypt(btrim(p_pin), v_pin_hash) <> v_pin_hash THEN
    INSERT INTO public.pin_attempts (user_id, failed_count, locked_until, last_attempt_at)
    VALUES (v_uid, 1, NULL, now())
    ON CONFLICT (user_id)
    DO UPDATE SET
      failed_count = CASE
        WHEN public.pin_attempts.locked_until IS NOT NULL AND public.pin_attempts.locked_until <= now() THEN 1
        ELSE public.pin_attempts.failed_count + 1
      END,
      locked_until = CASE
        WHEN (CASE
          WHEN public.pin_attempts.locked_until IS NOT NULL AND public.pin_attempts.locked_until <= now() THEN 1
          ELSE public.pin_attempts.failed_count + 1
        END) >= 5 THEN now() + interval '10 minutes'
        ELSE NULL
      END,
      last_attempt_at = now();

    RAISE EXCEPTION 'PIN incorrecto.';
  END IF;

  -- PIN correcto: limpiar contador de intentos fallidos
  DELETE FROM public.pin_attempts WHERE user_id = v_uid;

  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'El N° debe estar entre 1 y 6.';
  END IF;

  SELECT * INTO v_slot_row
  FROM public.or_slots
  WHERE slot = p_slot
  FOR UPDATE;

  -- Regla Punto 3: Solo el Admin asigna quién está en cada N°
  IF v_slot_row.tech_name IS NULL THEN
    RAISE EXCEPTION 'El N° % aún no ha sido asignado por el administrador.', p_slot;
  END IF;

  v_clean_lunch := NULLIF(btrim(COALESCE(p_lunch_group, '')), '');
  IF v_clean_lunch IS NOT NULL AND v_clean_lunch NOT IN ('12:30', '13:30', '14:30') THEN
    RAISE EXCEPTION 'Grupo de almuerzo inválido.';
  END IF;

  UPDATE public.or_slots
  SET tech_user_id = NULL
  WHERE tech_user_id = v_uid AND slot <> p_slot;

  DELETE FROM public.tech_sessions
  WHERE slot = p_slot AND user_id <> v_uid;

  INSERT INTO public.tech_sessions (user_id, slot, verified_at)
  VALUES (v_uid, p_slot, now())
  ON CONFLICT (user_id)
  DO UPDATE SET slot = EXCLUDED.slot, verified_at = now();

  UPDATE public.or_slots
  SET
    tech_user_id = v_uid,
    lunch_group = COALESCE(v_clean_lunch, lunch_group),
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_result;

  PERFORM public.log_or_event('tech', v_result.tech_name, 'tech_login', p_slot, NULL, 'Ingreso con PIN válido');

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. ENDURECER RPCs EXISTENTES (Aislamiento por N° propio + Auditoría)
-- ----------------------------------------------------------------------------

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
  v_admin_email TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador puede emitir llamados.';
  END IF;

  v_clean_surgery := btrim(COALESCE(p_surgery, ''));
  IF char_length(v_clean_surgery) < 1 OR char_length(v_clean_surgery) > 120 THEN
    RAISE EXCEPTION 'Ingresa una descripción operacional de cirugía (1 a 120 caracteres, sin datos de pacientes).';
  END IF;

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();

  SELECT * INTO v_state
  FROM public.or_state
  WHERE id = 1
  FOR UPDATE;

  IF v_state.active_call_slot IS NOT NULL THEN
    SELECT * INTO v_active_slot
    FROM public.or_slots
    WHERE slot = v_state.active_call_slot
    FOR UPDATE;

    IF v_active_slot.status = 'llamado'
       AND (p_target_slot IS NULL OR p_target_slot = v_active_slot.slot) THEN

      IF v_active_slot.call_level >= 3 THEN
        RAISE EXCEPTION 'Ya se emitió el Tercer llamado para el N° %.', v_active_slot.slot;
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

      PERFORM public.log_or_event(
        'admin',
        v_admin_email,
        'call_' || v_new_level::TEXT,
        v_active_slot.slot,
        NULL,
        v_clean_surgery
      );

      RETURN jsonb_build_object(
        'action', 'escalated',
        'slot', v_active_slot.slot,
        'call_level', v_new_level,
        'next_pointer', v_state.next_pointer
      );
    END IF;
  END IF;

  IF p_target_slot IS NOT NULL THEN
    IF p_target_slot NOT BETWEEN 1 AND 6 THEN
      RAISE EXCEPTION 'N° destino inválido.';
    END IF;
    v_target := p_target_slot;
  ELSE
    v_target := public.get_suggested_slot();
  END IF;

  IF v_target IS NULL THEN
    RAISE EXCEPTION 'Todos los N° (1–5 y SOS) están ocupados actualmente.';
  END IF;

  SELECT * INTO v_target_row
  FROM public.or_slots
  WHERE slot = v_target
  FOR UPDATE;

  IF v_target_row.status <> 'libre' THEN
    RAISE EXCEPTION 'El N° % no está disponible (estado actual: %).', v_target, v_target_row.status;
  END IF;

  IF v_target = 6 AND EXISTS (
    SELECT 1 FROM public.or_slots WHERE slot BETWEEN 1 AND 5 AND status = 'libre'
  ) THEN
    RAISE EXCEPTION 'El N° 6 (SOS) solo puede asignarse cuando los N° 1–5 están todos ocupados.';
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

  PERFORM public.log_or_event('admin', v_admin_email, 'call_1', v_target, NULL, v_clean_surgery);

  RETURN jsonb_build_object(
    'action', 'called',
    'slot', v_target,
    'call_level', 1,
    'next_pointer', v_new_pointer
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_cancel_call(p_slot SMALLINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_admin_email TEXT;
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

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();
  PERFORM public.log_or_event('admin', v_admin_email, 'cancel_call', p_slot, NULL, 'Llamado cancelado');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_pointer(p_pointer SMALLINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_admin_email TEXT;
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

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();
  PERFORM public.log_or_event('admin', v_admin_email, 'set_pointer', p_pointer, NULL, 'Puntero fijado en N° ' || p_pointer);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_reset_shift(
  p_clear_names BOOLEAN DEFAULT true
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_admin_email TEXT;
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

  SELECT email INTO v_admin_email FROM public.admin_users WHERE user_id = auth.uid();
  PERFORM public.log_or_event(
    'admin',
    v_admin_email,
    'reset_shift',
    NULL,
    NULL,
    CASE WHEN p_clear_names THEN 'Turno reiniciado (con limpieza de nombres)' ELSE 'Turno reiniciado (manteniendo nombres)' END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_tech_confirm_going_up(p_slot SMALLINT)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_admin();
  v_my_slot SMALLINT := public.get_my_verified_slot();
  v_row public.or_slots;
  v_actor_label TEXT;
BEGIN
  IF NOT (v_is_admin OR v_my_slot IS NOT NULL) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno para confirmar un llamado.';
  END IF;

  IF NOT v_is_admin AND v_my_slot <> p_slot THEN
    RAISE EXCEPTION 'Solo puedes confirmar llamados de tu propio N° (%).', v_my_slot;
  END IF;

  SELECT * INTO v_row
  FROM public.or_slots
  WHERE slot = p_slot
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'N° no encontrado.';
  END IF;

  IF v_row.status <> 'llamado' THEN
    RAISE EXCEPTION 'El N° % no tiene un llamado pendiente.', p_slot;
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

  IF v_is_admin THEN
    SELECT email INTO v_actor_label FROM public.admin_users WHERE user_id = auth.uid();
  ELSE
    v_actor_label := v_row.tech_name;
  END IF;

  PERFORM public.log_or_event(
    CASE WHEN v_is_admin THEN 'admin' ELSE 'tech' END,
    v_actor_label,
    'confirm_going_up',
    p_slot,
    NULL,
    COALESCE(v_row.surgery, 'En pabellón')
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_tech_mark_down(p_slot SMALLINT)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_admin();
  v_my_slot SMALLINT := public.get_my_verified_slot();
  v_prev_surgery TEXT;
  v_row public.or_slots;
  v_actor_label TEXT;
BEGIN
  IF NOT (v_is_admin OR v_my_slot IS NOT NULL) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno para actualizar tu estado.';
  END IF;

  IF NOT v_is_admin AND v_my_slot <> p_slot THEN
    RAISE EXCEPTION 'Solo puedes marcar BAJÉ en tu propio N° (%).', v_my_slot;
  END IF;

  SELECT surgery INTO v_prev_surgery FROM public.or_slots WHERE slot = p_slot FOR UPDATE;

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
    RAISE EXCEPTION 'N° no encontrado.';
  END IF;

  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;

  IF v_is_admin THEN
    SELECT email INTO v_actor_label FROM public.admin_users WHERE user_id = auth.uid();
  ELSE
    v_actor_label := v_row.tech_name;
  END IF;

  PERFORM public.log_or_event(
    CASE WHEN v_is_admin THEN 'admin' ELSE 'tech' END,
    v_actor_label,
    'mark_down',
    p_slot,
    NULL,
    COALESCE('Bajó de: ' || v_prev_surgery, 'Vuelve a Libre')
  );

  RETURN v_row;
END;
$$;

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
  v_is_admin BOOLEAN := public.is_admin();
  v_my_slot SMALLINT := public.get_my_verified_slot();
  v_from public.or_slots;
  v_to public.or_slots;
  v_actor_label TEXT;
BEGIN
  IF NOT (v_is_admin OR v_my_slot IS NOT NULL) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno o ser administrador para realizar un relevo.';
  END IF;

  IF NOT v_is_admin AND v_my_slot <> p_to_slot THEN
    RAISE EXCEPTION 'Solo puedes ejecutar un relevo entrando tú mismo desde tu N° (%).', v_my_slot;
  END IF;

  IF p_from_slot IS NULL OR p_to_slot IS NULL
     OR p_from_slot NOT BETWEEN 1 AND 6
     OR p_to_slot NOT BETWEEN 1 AND 6
     OR p_from_slot = p_to_slot THEN
    RAISE EXCEPTION 'Selecciona dos N° distintos válidos (1–6).';
  END IF;

  IF p_from_slot < p_to_slot THEN
    SELECT * INTO v_from FROM public.or_slots WHERE slot = p_from_slot FOR UPDATE;
    SELECT * INTO v_to   FROM public.or_slots WHERE slot = p_to_slot   FOR UPDATE;
  ELSE
    SELECT * INTO v_to   FROM public.or_slots WHERE slot = p_to_slot   FOR UPDATE;
    SELECT * INTO v_from FROM public.or_slots WHERE slot = p_from_slot FOR UPDATE;
  END IF;

  IF v_from.status NOT IN ('en_pabellon', 'llamado') THEN
    RAISE EXCEPTION 'El N° % no está en pabellón ni llamado para ser relevado.', p_from_slot;
  END IF;

  IF v_to.status <> 'libre' THEN
    RAISE EXCEPTION 'El N° % debe estar Libre para poder relevar.', p_to_slot;
  END IF;

  UPDATE public.or_slots
  SET
    status = 'en_pabellon',
    call_level = 0,
    surgery = v_from.surgery,
    called_at = v_from.called_at,
    confirmed_at = now(),
    updated_at = now()
  WHERE slot = p_to_slot;

  UPDATE public.or_slots
  SET
    status = 'libre',
    call_level = 0,
    surgery = NULL,
    called_at = NULL,
    confirmed_at = NULL,
    updated_at = now()
  WHERE slot = p_from_slot;

  UPDATE public.or_state
  SET
    active_call_slot = CASE WHEN active_call_slot = p_from_slot THEN NULL ELSE active_call_slot END,
    updated_at = now()
  WHERE id = 1;

  IF v_is_admin THEN
    SELECT email INTO v_actor_label FROM public.admin_users WHERE user_id = auth.uid();
  ELSE
    v_actor_label := v_to.tech_name;
  END IF;

  PERFORM public.log_or_event(
    CASE WHEN v_is_admin THEN 'admin' ELSE 'tech' END,
    v_actor_label,
    'handoff',
    p_from_slot,
    p_to_slot,
    'N° ' || p_to_slot || ' relevó a N° ' || p_from_slot || COALESCE(' (' || v_from.surgery || ')', '')
  );

  RETURN jsonb_build_object(
    'from_slot', p_from_slot,
    'to_slot', p_to_slot,
    'surgery', v_from.surgery
  );
END;
$$;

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
  v_is_admin BOOLEAN := public.is_admin();
  v_my_slot SMALLINT := public.get_my_verified_slot();
  v_clean_lunch TEXT;
  v_row public.or_slots;
  v_actor_label TEXT;
BEGIN
  IF NOT (v_is_admin OR v_my_slot IS NOT NULL) THEN
    RAISE EXCEPTION 'Debes validar tu PIN de turno o ser administrador para cambiar el almuerzo.';
  END IF;

  IF NOT v_is_admin AND v_my_slot <> p_slot THEN
    RAISE EXCEPTION 'Solo puedes editar el grupo de almuerzo de tu propio N° (%).', v_my_slot;
  END IF;

  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'N° inválido.';
  END IF;

  v_clean_lunch := NULLIF(btrim(COALESCE(p_lunch_group, '')), '');
  IF v_clean_lunch IS NOT NULL AND v_clean_lunch NOT IN ('12:30', '13:30', '14:30') THEN
    RAISE EXCEPTION 'Grupo de almuerzo inválido. Valores permitidos: 12:30, 13:30, 14:30.';
  END IF;

  UPDATE public.or_slots
  SET lunch_group = v_clean_lunch, updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_row;

  IF v_is_admin THEN
    SELECT email INTO v_actor_label FROM public.admin_users WHERE user_id = auth.uid();
  ELSE
    v_actor_label := v_row.tech_name;
  END IF;

  PERFORM public.log_or_event(
    CASE WHEN v_is_admin THEN 'admin' ELSE 'tech' END,
    v_actor_label,
    'update_lunch',
    p_slot,
    NULL,
    'Almuerzo: ' || COALESCE(v_clean_lunch, 'Sin definir')
  );

  RETURN v_row;
END;
$$;

-- Preferir cupos regulares (1..5) asignados por Admin; usar 6 (SOS) si todos los asignados 1..5 están ocupados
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
  v_row public.or_slots;
  v_has_assigned BOOLEAN;
  v_i INTEGER;
BEGIN
  SELECT next_pointer INTO v_pointer FROM public.or_state WHERE id = 1;
  IF v_pointer IS NULL THEN v_pointer := 1; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.or_slots WHERE slot BETWEEN 1 AND 5 AND tech_name IS NOT NULL
  ) INTO v_has_assigned;

  FOR v_i IN 0..4 LOOP
    v_candidate := ((v_pointer - 1 + v_i) % 5) + 1;
    SELECT * INTO v_row FROM public.or_slots WHERE slot = v_candidate;
    IF v_row.status = 'libre' AND (NOT v_has_assigned OR v_row.tech_name IS NOT NULL) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;

  SELECT * INTO v_row FROM public.or_slots WHERE slot = 6;
  IF v_row.status = 'libre' THEN
    RETURN 6;
  END IF;

  RETURN NULL;
END;
$$;

-- Permisos de nuevas funciones
REVOKE ALL ON FUNCTION public.get_my_verified_slot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_or_event(TEXT, TEXT, TEXT, SMALLINT, SMALLINT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_assign_slot(SMALLINT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_set_pin(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_my_verified_slot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_assign_slot(SMALLINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_pin(TEXT) TO authenticated;

-- Refrescar caché de esquema de PostgREST automáticamente
NOTIFY pgrst, 'reload schema';
