/**
 * Vista Tecnólogos (/) — Mobile-first vía QR.
 * - Sin directorio telefónico.
 * - Auth anónima + validación de PIN 1113 en servidor vía RPC.
 * - Alertas visuales + sonoras en tiempo real para 1°, 2° y 3° llamado.
 * - Prevención estricta de XSS: únicamente textContent (cero innerHTML).
 */
(function () {
  "use strict";

  const SESSION_KEY = "or_tech_local_profile_v1";

  let client = null;
  let realtimeSub = null;
  let boardSlots = [];
  let boardState = null;
  let mySlot = null;
  let myName = "";
  let lastAlertSignature = "";
  let alertRepeatTimer = null;
  let alertRepeatLevel = 1;

  function requestNotificationPermission() {
    try {
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission();
      }
    } catch (_err) {
      // Navegador sin soporte de Notification API
    }
  }

  function sendBrowserNotification(title, body) {
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body, requireInteraction: true });
      }
    } catch (_err) {
      // Fallback visual + audio permanece activo
    }
  }

  function startAlertRepeat(level) {
    alertRepeatLevel = level || 1;
    if (alertRepeatTimer) return;
    alertRepeatTimer = window.setInterval(() => {
      window.ORClient.playCallAlert(alertRepeatLevel);
    }, 6000);
  }

  function stopAlertRepeat() {
    if (alertRepeatTimer) {
      window.clearInterval(alertRepeatTimer);
      alertRepeatTimer = null;
    }
  }

  let swRegistration = null;

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = window.atob(base64);
    const output = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      output[i] = raw.charCodeAt(i);
    }
    return output;
  }

  function isIosDevice() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent || "");
  }

  function isStandalonePwa() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  async function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return null;
    try {
      swRegistration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      return swRegistration;
    } catch (_err) {
      return null;
    }
  }

  async function saveSubscriptionToServer(sub) {
    if (!sub || !client) return;
    const json = sub.toJSON();
    if (!json || !json.endpoint || !json.keys || !json.keys.p256dh || !json.keys.auth) return;
    const { error } = await client.rpc("rpc_save_push_subscription", {
      p_endpoint: json.endpoint,
      p_p256dh: json.keys.p256dh,
      p_auth: json.keys.auth
    });
    if (error) throw error;
  }

  function updatePushButtonUI(active) {
    if (!els.btnEnablePush) return;
    if (active) {
      els.btnEnablePush.textContent = "🔔 Avisos activos";
      els.btnEnablePush.classList.remove("btn-primary");
      els.btnEnablePush.classList.add("btn-secondary");
    } else {
      els.btnEnablePush.textContent = "🔔 Activar avisos";
      els.btnEnablePush.classList.remove("btn-secondary");
      els.btnEnablePush.classList.add("btn-primary");
    }
  }

  async function syncExistingPushSubscription() {
    try {
      if (!("PushManager" in window)) return;
      const reg = swRegistration || (await registerServiceWorker());
      if (!reg) return;
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await saveSubscriptionToServer(existing);
        updatePushButtonUI(true);
      } else {
        updatePushButtonUI(false);
      }
    } catch (_err) {
      updatePushButtonUI(false);
    }
  }

  async function handleEnablePush() {
    window.ORClient.unlockAudio();

    if (isIosDevice() && !isStandalonePwa()) {
      window.ORClient.showToast("En iPhone: Compartir (↑) → Agregar a pantalla de inicio primero.");
      return;
    }

    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      window.ORClient.showToast("Este navegador no soporta notificaciones Push en segundo plano.");
      return;
    }

    els.btnEnablePush.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        window.ORClient.showToast("Permiso de notificaciones denegado en el dispositivo.");
        return;
      }

      const cfgRes = await fetch("/api/push-config", { cache: "no-store" });
      if (!cfgRes.ok) throw new Error("No se pudo obtener la configuración Push del servidor.");
      const cfg = await cfgRes.json();
      if (!cfg.configured || !cfg.vapidPublicKey) {
        throw new Error("Falta configurar las variables VAPID en Vercel.");
      }

      const reg = swRegistration || (await registerServiceWorker());
      if (!reg) throw new Error("No se pudo registrar el Service Worker.");

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey)
        });
      }

      await saveSubscriptionToServer(sub);
      updatePushButtonUI(true);
      window.ORClient.showToast("Notificaciones Push activadas (funcionan con pantalla bloqueada)");
    } catch (err) {
      window.ORClient.showToast(err.message || "No se pudieron activar los avisos Push");
    } finally {
      els.btnEnablePush.disabled = false;
    }
  }

  // Referencias DOM
  const els = {};

  function cacheDom() {
    els.connPill = document.getElementById("conn-pill");
    els.connText = document.getElementById("conn-text");
    els.configWarning = document.getElementById("config-warning");
    els.iosPwaTip = document.getElementById("ios-pwa-tip");

    els.loginView = document.getElementById("login-view");
    els.loginForm = document.getElementById("tech-login-form");
    els.loginError = document.getElementById("login-error");
    els.inputPin = document.getElementById("input-pin");
    els.inputName = document.getElementById("input-name");
    els.selectSlot = document.getElementById("select-slot");
    els.selectInitialLunch = document.getElementById("select-initial-lunch");
    els.btnLoginSubmit = document.getElementById("btn-login-submit");

    els.boardView = document.getElementById("board-view");
    els.urgentBanner = document.getElementById("urgent-banner");
    els.urgentLevel = document.getElementById("urgent-level");
    els.urgentSurgery = document.getElementById("urgent-surgery");
    els.btnUrgentGoingUp = document.getElementById("btn-urgent-going-up");

    els.mySlotBigBadge = document.getElementById("my-slot-big-badge");
    els.mySlotHeading = document.getElementById("my-slot-heading");
    els.myStatusSub = document.getElementById("my-status-sub");
    els.myStatusBadge = document.getElementById("my-status-badge");
    els.btnEnablePush = document.getElementById("btn-enable-push");
    els.btnTestSound = document.getElementById("btn-test-sound");
    els.btnEditName = document.getElementById("btn-edit-name");

    els.btnGoingUp = document.getElementById("btn-going-up");
    els.btnMarkDown = document.getElementById("btn-mark-down");
    els.btnOpenHandoff = document.getElementById("btn-open-handoff");
    els.myLunchSelect = document.getElementById("my-lunch-select");

    els.queuePointerCaption = document.getElementById("queue-pointer-caption");
    els.slotList = document.getElementById("slot-list");

    els.handoffModal = document.getElementById("handoff-modal");
    els.handoffFromSelect = document.getElementById("handoff-from-select");
    els.btnHandoffCancel = document.getElementById("btn-handoff-cancel");
    els.btnHandoffConfirm = document.getElementById("btn-handoff-confirm");

    els.editNameModal = document.getElementById("edit-name-modal");
    els.editNameForm = document.getElementById("edit-name-form");
    els.inputEditName = document.getElementById("input-edit-name");
    els.btnEditNameCancel = document.getElementById("btn-edit-name-cancel");
    els.btnEditNameSave = document.getElementById("btn-edit-name-save");
  }

  function setLoginError(msg) {
    if (!msg) {
      els.loginError.classList.add("hidden");
      els.loginError.textContent = "";
      return;
    }
    els.loginError.textContent = msg;
    els.loginError.classList.remove("hidden");
  }

  function saveLocalProfile(slot, name) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ slot, name }));
    } catch (_err) {
      // Ignorar si almacenamiento local no está disponible
    }
  }

  function loadLocalProfile() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Number(parsed.slot) >= 1 && Number(parsed.slot) <= 6) {
        return { slot: Number(parsed.slot), name: String(parsed.name || "") };
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function clearLocalProfile() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_err) {
      // Ignorar
    }
  }

  async function ensureAnonymousSession() {
    const { data: sessionData } = await client.auth.getSession();
    if (sessionData && sessionData.session) {
      return sessionData.session;
    }
    const { data, error } = await client.auth.signInAnonymously();
    if (error) {
      throw new Error(
        "No se pudo iniciar sesión anónima (" + (error.message || "verifica que esté habilitada y guardada en Supabase") + ")."
      );
    }
    return data.session;
  }

  function enterBoardView() {
    els.loginView.classList.add("hidden");
    els.boardView.classList.remove("hidden");
    els.connPill.classList.remove("hidden");
    syncExistingPushSubscription();

    if (realtimeSub) realtimeSub.destroy();
    realtimeSub = window.ORClient.subscribeRealtime(client, {
      onSync: ({ slots, state }) => {
        boardSlots = slots;
        boardState = state;
        renderBoard();
      },
      onStatusChange: (isOnline) => {
        window.ORClient.updateConnectionPill(els.connPill, els.connText, isOnline);
      },
      onSessionLost: () => {
        handleSwitchSlot();
        setLoginError("Tu sesión de turno fue reiniciada o venció. Vuelve a ingresar con el PIN.");
      }
    });
  }

  function renderBoard() {
    const { el, clearNode, STATUS_LABELS, formatLunchLabel, formatCallOrdinal, computeSuggestedSlot } =
      window.ORClient;

    const myRow = boardSlots.find((s) => Number(s.slot) === Number(mySlot)) || null;
    const suggested = boardState ? computeSuggestedSlot(boardSlots, boardState.next_pointer) : null;

    // 1. Encabezado de perfil
    const slotLabel = mySlot === 6 ? "N° 6 (SOS)" : "N° " + mySlot;
    if (els.mySlotBigBadge) {
      els.mySlotBigBadge.textContent = mySlot === 6 ? "SOS" : "N° " + mySlot;
      els.mySlotBigBadge.classList.toggle("is-sos", mySlot === 6);
    }
    els.mySlotHeading.textContent = (myRow && myRow.tech_name) || myName || slotLabel;
    els.myStatusSub.textContent =
      myRow && myRow.surgery ? "Cirugía asignada: " + myRow.surgery : "Sin cirugía asignada";

    // 2. Estado propio y botones de acción
    const status = myRow ? myRow.status : "libre";
    els.myStatusBadge.className = "badge";
    if (status === "llamado") {
      els.myStatusBadge.classList.add("badge-llamado");
      els.myStatusBadge.textContent = "Llamado (" + formatCallOrdinal(myRow.call_level) + ")";
    } else if (status === "en_pabellon") {
      els.myStatusBadge.classList.add("badge-pabellon");
      els.myStatusBadge.textContent = STATUS_LABELS.en_pabellon;
    } else {
      els.myStatusBadge.classList.add("badge-libre");
      els.myStatusBadge.textContent = STATUS_LABELS.libre;
    }

    els.btnGoingUp.disabled = status !== "llamado";
    els.btnMarkDown.disabled = status === "libre";

    const activeToRelieve = boardSlots.filter(
      (s) => Number(s.slot) !== Number(mySlot) && (s.status === "en_pabellon" || s.status === "llamado")
    );
    els.btnOpenHandoff.disabled = !(status === "libre" && activeToRelieve.length > 0);

    // Sincronizar selector de almuerzo propio
    els.myLunchSelect.value = myRow && myRow.lunch_group ? myRow.lunch_group : "";

    // 3. Alerta visual + sonora + notificación del navegador para 1°, 2° o 3° llamado
    if (myRow && myRow.status === "llamado") {
      const ord = formatCallOrdinal(myRow.call_level).toUpperCase();
      els.urgentLevel.textContent = ord + " A PABELLÓN — " + slotLabel.toUpperCase();
      els.urgentSurgery.textContent = myRow.surgery || "Cirugía asignada";
      els.urgentBanner.classList.remove("hidden");

      const sig = String(myRow.call_level) + "|" + String(myRow.called_at || "");
      if (sig !== lastAlertSignature) {
        lastAlertSignature = sig;
        window.ORClient.playCallAlert(myRow.call_level);
        sendBrowserNotification(
          ord + " A PABELLÓN (" + slotLabel + ")",
          myRow.surgery || "Cirugía asignada"
        );
      }
      startAlertRepeat(myRow.call_level);
    } else {
      els.urgentBanner.classList.add("hidden");
      lastAlertSignature = "";
      stopAlertRepeat();
    }

    // 4. Encabezado de puntero
    if (boardState) {
      if (suggested === 6) {
        els.queuePointerCaption.textContent = "N° 1–5 ocupados · Próximo sugerido: N° 6 (SOS)";
      } else if (suggested) {
        els.queuePointerCaption.textContent =
          "Puntero de turno: N° " + boardState.next_pointer + " · Próximo libre: N° " + suggested;
      } else {
        els.queuePointerCaption.textContent = "Todos los N° (1–6) están ocupados actualmente.";
      }
    }

    // 5. Lista ordenada 1–6 (solo textContent)
    clearNode(els.slotList);
    boardSlots.forEach((row) => {
      const slotNum = Number(row.slot);
      const isMe = slotNum === Number(mySlot);
      const isSos = slotNum === 6;

      const item = el("article", "slot-item");
      if (isMe) item.classList.add("is-me");
      if (row.status === "llamado") item.classList.add("is-llamado");
      if (isSos) item.classList.add("is-sos");

      const numBadge = el("div", "slot-num", isSos ? "SOS" : "N° " + slotNum);
      const main = el("div", "slot-main");

      const topLine = el("div", "slot-top-line");
      const nameEl = el(
        "span",
        row.tech_name ? "slot-name" : "slot-name is-empty",
        row.tech_name || "Sin asignar"
      );
      topLine.appendChild(nameEl);

      if (isMe) {
        topLine.appendChild(el("span", "badge badge-next", "Tú"));
      }
      if (isSos) {
        topLine.appendChild(el("span", "badge badge-sos", "N° 6 · SOS"));
      }
      if (suggested === slotNum && row.status === "libre") {
        topLine.appendChild(el("span", "badge badge-next", "Próximo"));
      }

      main.appendChild(topLine);

      if (row.surgery) {
        main.appendChild(el("div", "slot-surgery", "Cirugía: " + row.surgery));
      }

      const meta = el("div", "slot-meta");
      const statusBadge = el("span", "badge");
      if (row.status === "llamado") {
        statusBadge.classList.add("badge-llamado");
        statusBadge.textContent = "Llamado · " + formatCallOrdinal(row.call_level);
      } else if (row.status === "en_pabellon") {
        statusBadge.classList.add("badge-pabellon");
        statusBadge.textContent = STATUS_LABELS.en_pabellon;
      } else {
        statusBadge.classList.add("badge-libre");
        statusBadge.textContent = STATUS_LABELS.libre;
      }
      meta.appendChild(statusBadge);

      if (row.lunch_group) {
        meta.appendChild(el("span", "badge badge-lunch", "Almuerzo " + formatLunchLabel(row.lunch_group)));
      }

      main.appendChild(meta);
      item.appendChild(numBadge);
      item.appendChild(main);
      els.slotList.appendChild(item);
    });
  }

  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    window.ORClient.unlockAudio();
    setLoginError("");

    const pin = els.inputPin.value.trim();
    const name = els.inputName ? els.inputName.value.trim() : "";
    const slot = Number(els.selectSlot.value);
    const lunch = els.selectInitialLunch.value || null;

    if (!pin || !name) {
      setLoginError("Ingresa el PIN y tu nombre.");
      return;
    }

    els.btnLoginSubmit.disabled = true;
    els.btnLoginSubmit.textContent = "Validando...";

    try {
      await ensureAnonymousSession();
      const { data, error } = await client.rpc("rpc_register_tech", {
        p_pin: pin,
        p_name: name,
        p_slot: slot,
        p_lunch_group: lunch
      });

      if (error) {
        throw new Error(error.message || "No se pudo ingresar al N° seleccionado.");
      }

      mySlot = slot;
      myName = (data && data.tech_name) || name;
      saveLocalProfile(slot, myName);
      els.inputPin.value = "";
      enterBoardView();
      window.ORClient.showToast("Conectado al N° " + (slot === 6 ? "6 (SOS)" : slot));
    } catch (err) {
      setLoginError(err.message || "Error al ingresar.");
    } finally {
      els.btnLoginSubmit.disabled = false;
      els.btnLoginSubmit.textContent = "Ingresar";
    }
  }

  async function handleGoingUp() {
    window.ORClient.unlockAudio();
    try {
      const { error } = await client.rpc("rpc_tech_confirm_going_up", { p_slot: mySlot });
      if (error) throw error;
      window.ORClient.showToast("Confirmado: Subiendo / En pabellón");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al confirmar llamado");
    }
  }

  async function handleMarkDown() {
    try {
      const { error } = await client.rpc("rpc_tech_mark_down", { p_slot: mySlot });
      if (error) throw error;
      window.ORClient.showToast("Estado actualizado: Libre");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al actualizar estado");
    }
  }

  function openHandoffModal() {
    const { el, clearNode } = window.ORClient;
    clearNode(els.handoffFromSelect);

    const candidates = boardSlots.filter(
      (s) => Number(s.slot) !== Number(mySlot) && (s.status === "en_pabellon" || s.status === "llamado")
    );

    candidates.forEach((s) => {
      const label =
        "N° " +
        s.slot +
        (s.slot === 6 ? " (SOS)" : "") +
        " — " +
        (s.tech_name || "Sin nombre") +
        (s.surgery ? " (" + s.surgery + ")" : "");
      const opt = el("option", "", label);
      opt.value = String(s.slot);
      els.handoffFromSelect.appendChild(opt);
    });

    if (candidates.length === 0) {
      window.ORClient.showToast("No hay colegas en pabellón para relevar.");
      return;
    }

    els.handoffModal.classList.remove("hidden");
  }

  async function confirmHandoff() {
    const fromSlot = Number(els.handoffFromSelect.value);
    if (!fromSlot) return;

    els.btnHandoffConfirm.disabled = true;
    try {
      const { error } = await client.rpc("rpc_handoff", {
        p_from_slot: fromSlot,
        p_to_slot: mySlot
      });
      if (error) throw error;
      els.handoffModal.classList.add("hidden");
      window.ORClient.showToast("Relevo completado: ahora estás en pabellón");
    } catch (err) {
      window.ORClient.showToast(err.message || "No se pudo completar el relevo");
    } finally {
      els.btnHandoffConfirm.disabled = false;
    }
  }

  async function handleLunchChange() {
    const val = els.myLunchSelect.value || null;
    try {
      const { error } = await client.rpc("rpc_update_lunch_group", {
        p_slot: mySlot,
        p_lunch_group: val
      });
      if (error) throw error;
      window.ORClient.showToast("Grupo de almuerzo actualizado");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al cambiar almuerzo");
    }
  }

  async function handleEditNameSubmit(ev) {
    ev.preventDefault();
    const newName = els.inputEditName.value.trim();
    if (!newName) return;
    els.btnEditNameSave.disabled = true;
    try {
      const { data, error } = await client.rpc("rpc_tech_update_name", { p_new_name: newName });
      if (error) throw error;
      myName = (data && data.tech_name) || newName;
      saveLocalProfile(mySlot, myName);
      els.editNameModal.classList.add("hidden");
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Nombre actualizado");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al actualizar nombre");
    } finally {
      els.btnEditNameSave.disabled = false;
    }
  }

  function handleSwitchSlot() {
    stopAlertRepeat();
    if (realtimeSub) {
      realtimeSub.destroy();
      realtimeSub = null;
    }
    clearLocalProfile();
    mySlot = null;
    els.boardView.classList.add("hidden");
    els.connPill.classList.add("hidden");
    els.loginView.classList.remove("hidden");
    els.inputPin.focus();
  }

  async function tryRestoreVerifiedSession() {
    const saved = loadLocalProfile();
    if (!saved) return;

    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData || !sessionData.session) return;

    await client.rpc("rpc_check_auto_reset").then(() => {}, () => {});

    const { data: verified } = await client
      .from("tech_sessions")
      .select("slot")
      .eq("user_id", sessionData.session.user.id)
      .maybeSingle();

    if (verified && Number(verified.slot) >= 1 && Number(verified.slot) <= 6) {
      mySlot = Number(verified.slot);
      myName = saved.name;
      enterBoardView();
    }
  }

  function init() {
    cacheDom();

    if (!window.ORClient.isConfigured()) {
      els.configWarning.classList.remove("hidden");
      els.btnLoginSubmit.disabled = true;
      return;
    }

    client = window.ORClient.createSupabaseClient();

    // Mostrar aviso en iPhone Safari si aún no está agregada a Pantalla de inicio
    if (els.iosPwaTip && isIosDevice() && !isStandalonePwa()) {
      els.iosPwaTip.classList.remove("hidden");
    }

    registerServiceWorker();

    // Desbloquear audio en el primer toque del usuario móvil
    document.addEventListener("pointerdown", () => window.ORClient.unlockAudio(), { once: true });

    els.loginForm.addEventListener("submit", (ev) => {
      requestNotificationPermission();
      handleLoginSubmit(ev);
    });
    if (els.btnEnablePush) {
      els.btnEnablePush.addEventListener("click", handleEnablePush);
    }
    els.btnGoingUp.addEventListener("click", handleGoingUp);
    els.btnUrgentGoingUp.addEventListener("click", handleGoingUp);
    els.btnMarkDown.addEventListener("click", handleMarkDown);
    els.btnOpenHandoff.addEventListener("click", openHandoffModal);
    els.btnHandoffCancel.addEventListener("click", () => els.handoffModal.classList.add("hidden"));
    els.btnHandoffConfirm.addEventListener("click", confirmHandoff);
    els.myLunchSelect.addEventListener("change", handleLunchChange);
    if (els.btnEditName) {
      els.btnEditName.addEventListener("click", () => {
        const myRow = boardSlots.find((s) => Number(s.slot) === Number(mySlot));
        els.inputEditName.value = (myRow && myRow.tech_name) || myName || "";
        els.editNameModal.classList.remove("hidden");
        els.inputEditName.focus();
      });
    }
    if (els.btnEditNameCancel) {
      els.btnEditNameCancel.addEventListener("click", () => els.editNameModal.classList.add("hidden"));
    }
    if (els.editNameForm) {
      els.editNameForm.addEventListener("submit", handleEditNameSubmit);
    }
    els.btnTestSound.addEventListener("click", () => {
      window.ORClient.unlockAudio();
      requestNotificationPermission();
      window.ORClient.playCallAlert(1);
      window.ORClient.showToast("Audio y alertas habilitados");
    });

    tryRestoreVerifiedSession();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
