/**
 * GET /api/push-config
 * Devuelve únicamente la clave pública VAPID (nunca expone claves privadas).
 */
module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const hasPrivate = Boolean((process.env.VAPID_PRIVATE_KEY || "").trim());
  const hasSupabase = Boolean(
    (process.env.SUPABASE_URL || "").trim() &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()
  );

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    configured: Boolean(vapidPublicKey && hasPrivate && hasSupabase),
    vapidPublicKey
  });
};
