-- ============================================================================
-- Pabellón — Soporte Web Push (iPhone iOS 16.4+ y Android en pantalla bloqueada)
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slot SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 6),
  endpoint TEXT NOT NULL UNIQUE CHECK (char_length(endpoint) BETWEEN 10 AND 2048),
  p256dh TEXT NOT NULL CHECK (char_length(p256dh) BETWEEN 10 AND 512),
  auth TEXT NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 256),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_slot_idx
  ON public.push_subscriptions (slot);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Ningún cliente puede leer/escribir directamente esta tabla (solo RPCs y backend Vercel)
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;

-- Guardar o actualizar suscripción Push del tecnólogo autenticado
CREATE OR REPLACE FUNCTION public.rpc_save_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_slot SMALLINT := public.get_my_verified_slot();
BEGIN
  IF v_uid IS NULL OR v_slot IS NULL THEN
    RAISE EXCEPTION 'Debes ingresar con tu PIN de turno antes de activar notificaciones.';
  END IF;

  IF p_endpoint IS NULL OR p_p256dh IS NULL OR p_auth IS NULL THEN
    RAISE EXCEPTION 'Suscripción Push incompleta.';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, slot, endpoint, p256dh, auth, updated_at)
  VALUES (v_uid, v_slot, btrim(p_endpoint), btrim(p_p256dh), btrim(p_auth), now())
  ON CONFLICT (endpoint)
  DO UPDATE SET
    user_id = EXCLUDED.user_id,
    slot = EXCLUDED.slot,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    updated_at = now();
END;
$$;

-- Eliminar suscripción Push propia (al cambiar de N° o desactivar)
CREATE OR REPLACE FUNCTION public.rpc_delete_push_subscription(p_endpoint TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM public.push_subscriptions
  WHERE user_id = auth.uid()
    AND endpoint = btrim(COALESCE(p_endpoint, ''));
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_push_subscription(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_delete_push_subscription(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_save_push_subscription(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_push_subscription(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
