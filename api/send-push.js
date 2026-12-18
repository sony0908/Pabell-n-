/**
 * POST /api/send-push
 * Envía notificaciones Web Push (iOS 16.4+ PWA y Android) al N° llamado.
 * Seguridad:
 * - Requiere Authorization: Bearer <access_token> de un administrador verificado en public.admin_users.
 * - Usa VAPID_PRIVATE_KEY y SUPABASE_SERVICE_ROLE_KEY exclusivamente desde variables de entorno de Vercel.
 */
const webpush = require("web-push");
const { createClient } = require("@supabase/supabase-js");

function formatOrdinal(level) {
  const n = Number(level);
  if (n === 2) return "2° LLAMADO";
  if (n === 3) return "3° LLAMADO URGENTE";
  return "1° LLAMADO";
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const vapidPrivateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const vapidSubject = (process.env.VAPID_SUBJECT || "mailto:pabellon@hospital.local").trim();

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return res.status(200).json({
      sent: 0,
      skipped: true,
      reason: "Variables de entorno de Web Push aún no configuradas en Vercel."
    });
  }

  // 1. Verificar JWT de Administrador
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ error: "Token de autorización requerido." });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData || !userData.user) {
    return res.status(401).json({ error: "Sesión inválida." });
  }

  const { data: adminRow } = await supabaseAdmin
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (!adminRow) {
    return res.status(403).json({ error: "Solo el administrador puede enviar notificaciones Push." });
  }

  // 2. Validar payload
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const slot = Number(body.slot);
  const callLevel = Number(body.call_level) || 1;
  const surgery = String(body.surgery || "Cirugía asignada").trim().slice(0, 120);

  if (!Number.isInteger(slot) || slot < 1 || slot > 6) {
    return res.status(400).json({ error: "N° inválido (1–6)." });
  }

  // 3. Buscar suscripciones activas de ese N°
  const { data: subs, error: subsErr } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("slot", slot);

  if (subsErr) {
    return res.status(500).json({ error: "Error al leer suscripciones Push." });
  }

  if (!subs || subs.length === 0) {
    return res.status(200).json({ sent: 0, total: 0 });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const slotLabel = slot === 6 ? "N° 6 (SOS)" : "N° " + slot;
  const payload = JSON.stringify({
    title: formatOrdinal(callLevel) + " A PABELLÓN — " + slotLabel,
    body: surgery,
    slot,
    call_level: callLevel,
    url: "/"
  });

  let sent = 0;
  const expiredIds = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth }
          },
          payload,
          { TTL: 180, urgency: "high" }
        );
        sent += 1;
      } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          expiredIds.push(sub.id);
        }
      }
    })
  );

  // Limpiar suscripciones vencidas automáticamente
  if (expiredIds.length > 0) {
    await supabaseAdmin.from("push_subscriptions").delete().in("id", expiredIds);
  }

  return res.status(200).json({
    sent,
    total: subs.length,
    cleaned: expiredIds.length
  });
};
