-- ============================================================================
-- Pabellón — Reglas de Turno Diurno (Chile) y Bloqueo de N°
-- 1) Los tecnólogos pueden colocar/editar su propio nombre, pero NO cambiar su N°.
-- 2) Reinicio automático (horario Chile - America/Santiago):
--      - Lunes a Jueves a las 17:00 (5:00 PM)
--      - Viernes a las 16:00 (4:00 PM)
-- Ejecutar completo en Supabase -> SQL Editor -> New query -> Run
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. REINICIO AUTOMÁTICO POR HORARIO DIURNO (America/Santiago)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_last_chile_cutoff()
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_cl TIMESTAMP := now() AT TIME ZONE 'America/Santiago';
  v_today DATE := v_now_cl::date;
  v_dow INTEGER := EXTRACT(ISODOW FROM v_now_cl)::INTEGER; -- 1=Lun .. 5=Vie, 6=Sáb, 7=Dom
  v_cutoff_local TIMESTAMP;
BEGIN
  IF v_dow BETWEEN 1 AND 4 THEN
    -- Lunes a Jueves: corte a las 17:00
    IF v_now_cl >= (v_today + TIME '17:00') THEN
      v_cutoff_local := v_today + TIME '17:00';
    ELSIF v_dow = 1 THEN
      -- Lunes antes de las 17:00 -> corte anterior fue Viernes 16:00
      v_cutoff_local := (v_today - 3) + TIME '16:00';
    ELSE
      -- Martes a Jueves antes de las 17:00 -> corte anterior fue ayer 17:00
      v_cutoff_local := (v_today - 1) + TIME '17:00';
    END IF;
  ELSIF v_dow = 5 THEN
    -- Viernes: corte a las 16:00
    IF v_now_cl >= (v_today + TIME '16:00') THEN
      v_cutoff_local := v_today + TIME '16:00';
    ELSE
      -- Viernes antes de las 16:00 -> corte anterior fue Jueves 17:00
      v_cutoff_local := (v_today - 1) + TIME '17:00';
    END IF;
  ELSIF v_dow = 6 THEN
    -- Sábado -> corte anterior fue Viernes 16:00
    v_cutoff_local := (v_today - 1) + TIME '16:00';
  ELSE
    -- Domingo -> corte anterior fue Viernes 16:00
    v_cutoff_local := (v_today - 2) + TIME '16:00';
  END IF;

  RETURN v_cutoff_local AT TIME ZONE 'America/Santiago';
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_daily_shift_reset()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.or_state;
  v_last_cutoff TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_state
  FROM public.or_state
  WHERE id = 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_last_cutoff := public.get_last_chile_cutoff();

  IF v_state.shift_started_at < v_last_cutoff THEN
    UPDATE public.or_slots
    SET
      tech_name = NULL,
      tech_user_id = NULL,
      status = 'libre',
      call_level = 0,
      surgery = NULL,
      lunch_group = NULL,
      called_at = NULL,
      confirmed_at = NULL,
      updated_at = now();

    DELETE FROM public.tech_sessions;

    IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
      DELETE FROM public.push_subscriptions;
    END IF;

    UPDATE public.or_state
    SET
      next_pointer = 1,
      active_call_slot = NULL,
      shift_started_at = now(),
      updated_at = now()
    WHERE id = 1;

    IF to_regclass('public.or_audit_log') IS NOT NULL THEN
      PERFORM public.log_or_event(
        'admin',
        'Sistema (horario Chile)',
        'auto_reset_shift',
        NULL,
        NULL,
        'Reinicio automático fin de jornada diurna (Lun–Jue 17:00 / Vie 16:00)'
      );
    END IF;

    RETURN true;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_check_auto_reset()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  RETURN public.ensure_daily_shift_reset();
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. INGRESO DE TECNÓLOGO: Pueden escribir/editar su nombre, NO cambiar su N°
-- ----------------------------------------------------------------------------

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
  v_clean_name TEXT;
  v_clean_lunch TEXT;
  v_my_existing_slot SMALLINT;
  v_other_owner UUID;
  v_result public.or_slots;
  v_wait_min INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  -- Verificar primero si corresponde reinicio automático de fin de jornada
  PERFORM public.ensure_daily_shift_reset();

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

  DELETE FROM public.pin_attempts WHERE user_id = v_uid;

  IF p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'El N° debe estar entre 1 y 6.';
  END IF;

  v_clean_name := btrim(COALESCE(p_name, ''));
  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
    RAISE EXCEPTION 'Ingresa tu nombre (1 a 60 caracteres).';
  END IF;

  v_clean_lunch := NULLIF(btrim(COALESCE(p_lunch_group, '')), '');
  IF v_clean_lunch IS NOT NULL AND v_clean_lunch NOT IN ('12:30', '13:30', '14:30') THEN
    RAISE EXCEPTION 'Grupo de almuerzo inválido.';
  END IF;

  -- Regla: un tecnólogo ya registrado NO puede cambiarse a otro N°
  SELECT slot INTO v_my_existing_slot
  FROM public.tech_sessions
  WHERE user_id = v_uid;

  IF v_my_existing_slot IS NOT NULL AND v_my_existing_slot <> p_slot THEN
    RAISE EXCEPTION 'Ya tienes asignado el N° %. No puedes cambiar tu N° (solo el administrador puede liberarlo).', v_my_existing_slot;
  END IF;

  -- Regla: un tecnólogo NO puede tomar un N° que ya está ocupado por otro celular
  SELECT user_id INTO v_other_owner
  FROM public.tech_sessions
  WHERE slot = p_slot AND user_id <> v_uid;

  IF v_other_owner IS NOT NULL THEN
    RAISE EXCEPTION 'El N° % ya está ocupado por otro tecnólogo. Solo el administrador puede liberarlo.', p_slot;
  END IF;

  INSERT INTO public.tech_sessions (user_id, slot, verified_at)
  VALUES (v_uid, p_slot, now())
  ON CONFLICT (user_id)
  DO UPDATE SET verified_at = now();

  UPDATE public.or_slots
  SET
    tech_name = v_clean_name,
    tech_user_id = v_uid,
    lunch_group = COALESCE(v_clean_lunch, lunch_group),
    updated_at = now()
  WHERE slot = p_slot
  RETURNING * INTO v_result;

  PERFORM public.log_or_event('tech', v_clean_name, 'tech_login', p_slot, NULL, 'Ingreso en N° ' || p_slot);

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. EDITAR SU PROPIO NOMBRE (sin poder cambiar su N°)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_tech_update_name(p_new_name TEXT)
RETURNS public.or_slots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_my_slot SMALLINT := public.get_my_verified_slot();
  v_clean_name TEXT := btrim(COALESCE(p_new_name, ''));
  v_row public.or_slots;
BEGIN
  IF v_my_slot IS NULL THEN
    RAISE EXCEPTION 'Debes ingresar con tu PIN de turno primero.';
  END IF;

  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
    RAISE EXCEPTION 'El nombre debe tener entre 1 y 60 caracteres.';
  END IF;

  UPDATE public.or_slots
  SET tech_name = v_clean_name, updated_at = now()
  WHERE slot = v_my_slot
  RETURNING * INTO v_row;

  PERFORM public.log_or_event('tech', v_clean_name, 'update_name', v_my_slot, NULL, 'Nombre actualizado a ' || v_clean_name);

  RETURN v_row;
END;
$$;

-- También limpiar suscripciones Push cuando Admin reinicia manualmente con limpieza de nombres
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
    IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
      DELETE FROM public.push_subscriptions;
    END IF;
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

-- Permisos
REVOKE ALL ON FUNCTION public.get_last_chile_cutoff() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_daily_shift_reset() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_check_auto_reset() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_tech_update_name(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_check_auto_reset() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_tech_update_name(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
