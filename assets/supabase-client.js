/**
 * Módulo compartido: cliente Supabase, suscripción Realtime con reconexión,
 * helpers seguros de DOM (solo textContent, cero innerHTML) y alertas de audio.
 */
(function (global) {
  "use strict";

  const LUNCH_GROUPS = Object.freeze([
    { value: "12:30", label: "12:30 (Primeros)" },
    { value: "13:30", label: "13:30 (Segundos)" },
    { value: "14:30", label: "14:30 (Terceros)" }
  ]);

  const STATUS_LABELS = Object.freeze({
    libre: "Libre",
    llamado: "Llamado",
    en_pabellon: "Subiendo / En pabellón"
  });

  function isConfigured() {
    const cfg = global.APP_CONFIG || {};
    return (
      typeof cfg.SUPABASE_URL === "string" &&
      cfg.SUPABASE_URL.startsWith("https://") &&
      !cfg.SUPABASE_URL.includes("TU-PROYECTO") &&
      typeof cfg.SUPABASE_ANON_KEY === "string" &&
      cfg.SUPABASE_ANON_KEY.length > 20 &&
      !cfg.SUPABASE_ANON_KEY.includes("TU-CLAVE-ANON")
    );
  }

  function createSupabaseClient() {
    if (!global.supabase || typeof global.supabase.createClient !== "function") {
      throw new Error("No se cargó el SDK local de Supabase.");
    }
    const cfg = global.APP_CONFIG || {};
    return global.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      },
      realtime: {
        params: {
          eventsPerSecond: 10
        }
      }
    });
  }

  /**
   * Helpers seguros de DOM: únicamente textContent (prevención estricta de XSS).
   */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatLunchLabel(value) {
    const match = LUNCH_GROUPS.find((g) => g.value === value);
    return match ? match.label : "Sin almuerzo";
  }

  function formatCallOrdinal(level) {
    if (level === 1) return "1° llamado";
    if (level === 2) return "2° llamado";
    if (level === 3) return "3° llamado";
    return "";
  }

  /**
   * Espejo en cliente de la regla round-robin + auto-skip + SOS (solo para vista previa;
   * el servidor siempre ejecuta la regla autoritativa dentro de rpc_admin_call).
   */
  function computeSuggestedSlot(slots, nextPointer) {
    const bySlot = new Map();
    slots.forEach((s) => bySlot.set(Number(s.slot), s));
    const ptr = Number(nextPointer) >= 1 && Number(nextPointer) <= 5 ? Number(nextPointer) : 1;
    const hasAssignedRegular = slots.some((s) => Number(s.slot) <= 5 && s.tech_name);

    for (let i = 0; i < 5; i += 1) {
      const candidate = ((ptr - 1 + i) % 5) + 1;
      const row = bySlot.get(candidate);
      if (row && row.status === "libre" && (!hasAssignedRegular || row.tech_name)) {
        return candidate;
      }
    }

    const sos = bySlot.get(6);
    if (sos && sos.status === "libre") {
      return 6;
    }
    return null;
  }

  /**
   * Carga completa del estado actual (or_slots + or_state).
   */
  async function fetchBoardState(client) {
    const [slotsRes, stateRes] = await Promise.all([
      client.from("or_slots").select("*").order("slot", { ascending: true }),
      client.from("or_state").select("*").eq("id", 1).single()
    ]);

    if (slotsRes.error) throw slotsRes.error;
    if (stateRes.error) throw stateRes.error;

    return {
      slots: slotsRes.data || [],
      state: stateRes.data
    };
  }

  /**
   * Actualiza el indicador visual de conexión Realtime.
   */
  function updateConnectionPill(pillEl, textEl, isOnline) {
    if (!pillEl || !textEl) return;
    pillEl.classList.toggle("is-online", Boolean(isOnline));
    pillEl.classList.toggle("is-offline", !isOnline);
    textEl.textContent = isOnline ? "En línea" : "Sin conexión — reintentando";
  }

  /**
   * Suscripción Realtime a or_slots y or_state con JWT explícito, reconexión y resincronización periódica.
   */
  function subscribeRealtime(client, { onSync, onStatusChange, onSessionLost, onError }) {
    let channel = null;
    let retryTimer = null;
    let pollTimer = null;
    let lastAutoResetCheck = 0;
    let destroyed = false;

    const triggerSync = async () => {
      if (destroyed) return;
      try {
        const nowMs = Date.now();
        if (nowMs - lastAutoResetCheck >= 60000) {
          lastAutoResetCheck = nowMs;
          await client.rpc("rpc_check_auto_reset").then(() => {}, () => {});
        }
        const data = await fetchBoardState(client);
        onStatusChange(true);
        if (typeof onError === "function") onError(null);
        onSync(data);
      } catch (err) {
        if (err && err.code === "PGRST116" && typeof onSessionLost === "function") {
          onSessionLost();
          return;
        }
        onStatusChange(false);
        if (typeof onError === "function") {
          onError(err);
        }
      }
    };

    const scheduleReconnect = () => {
      if (destroyed || retryTimer) return;
      retryTimer = global.setTimeout(() => {
        retryTimer = null;
        if (!destroyed) connect();
      }, 10000);
    };

    const connect = async () => {
      if (destroyed) return;
      if (channel) {
        const old = channel;
        channel = null;
        client.removeChannel(old);
      }

      try {
        const { data: sess } = await client.auth.getSession();
        if (sess && sess.session && sess.session.access_token) {
          client.realtime.setAuth(sess.session.access_token);
        }
      } catch (_err) {
        // Continuar con la sesión actual
      }

      if (destroyed) return;

      const myChannel = client
        .channel("pabellon-realtime-" + Date.now())
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "or_slots" },
          () => {
            triggerSync();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "or_state" },
          () => {
            triggerSync();
          }
        );

      channel = myChannel;

      myChannel.subscribe((status) => {
        if (destroyed || myChannel !== channel) return;
        if (status === "SUBSCRIBED") {
          triggerSync();
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          scheduleReconnect();
        }
      });
    };

    const handleOnline = () => {
      triggerSync();
      connect();
    };
    const handleOffline = () => {
      onStatusChange(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerSync();
      }
    };

    global.addEventListener("online", handleOnline);
    global.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    // Sincronización inicial inmediata + respaldo cada 3s (inmune a firewalls que cierran WebSockets)
    triggerSync();
    pollTimer = global.setInterval(() => {
      if (!destroyed && document.visibilityState === "visible") {
        triggerSync();
      }
    }, 3000);

    connect();

    return {
      refresh: triggerSync,
      destroy() {
        destroyed = true;
        if (retryTimer) global.clearTimeout(retryTimer);
        if (pollTimer) global.clearInterval(pollTimer);
        global.removeEventListener("online", handleOnline);
        global.removeEventListener("offline", handleOffline);
        document.removeEventListener("visibilitychange", handleVisibility);
        if (channel) {
          const old = channel;
          channel = null;
          client.removeChannel(old);
        }
      }
    };
  }

  /**
   * Alerta sonora local con Web Audio API (1°, 2°, 3° llamado).
   * No requiere archivos externos ni viola CSP.
   */
  let sharedAudioCtx = null;

  function unlockAudio() {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume();
      }
    } catch (_err) {
      // Silencioso si el navegador bloquea Web Audio
    }
  }

  function playCallAlert(level) {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume();
      }

      const now = sharedAudioCtx.currentTime;
      const pulses = Math.min(Math.max(Number(level) || 1, 1), 3);
      const baseFreq = pulses === 1 ? 660 : pulses === 2 ? 784 : 932;

      for (let i = 0; i < pulses + 1; i += 1) {
        const osc = sharedAudioCtx.createOscillator();
        const gain = sharedAudioCtx.createGain();
        const start = now + i * 0.22;
        const duration = 0.16;

        osc.type = pulses === 3 ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(i % 2 === 0 ? baseFreq : baseFreq * 1.25, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.24, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

        osc.connect(gain);
        gain.connect(sharedAudioCtx.destination);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      }

      if (navigator.vibrate) {
        if (pulses === 1) navigator.vibrate([220, 100, 220]);
        else if (pulses === 2) navigator.vibrate([250, 80, 250, 80, 250]);
        else navigator.vibrate([320, 80, 320, 80, 320, 80, 320]);
      }
    } catch (_err) {
      // Fallback visual permanece activo
    }
  }

  let toastTimer = null;
  function showToast(message) {
    let toast = document.getElementById("app-toast");
    if (!toast) {
      toast = el("div", "toast");
      toast.id = "app-toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.remove("hidden");
    if (toastTimer) global.clearTimeout(toastTimer);
    toastTimer = global.setTimeout(() => {
      toast.classList.add("hidden");
    }, 3200);
  }

  global.ORClient = Object.freeze({
    LUNCH_GROUPS,
    STATUS_LABELS,
    isConfigured,
    createSupabaseClient,
    el,
    clearNode,
    formatLunchLabel,
    formatCallOrdinal,
    computeSuggestedSlot,
    fetchBoardState,
    updateConnectionPill,
    subscribeRealtime,
    unlockAudio,
    playCallAlert,
    showToast
  });
})(window);
