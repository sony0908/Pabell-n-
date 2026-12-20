/**
 * Dock Flotante de Avisos entre Salas (estilo Facebook Messenger).
 * - Se monta en /admin (modo Admin: avisos + gestión de salas/claves de 4 dígitos)
 *   y en /salas (modo Sala: vinculación por clave de 4 dígitos + avisos de su sala).
 * - Auto-abre la ventana y reproduce tono según prioridad al llegar un aviso nuevo.
 * - Prevención estricta de XSS: únicamente createElement y textContent.
 */
(function (global) {
  "use strict";

  const TEMPLATES_KEY = "salas_quick_templates_v1";
  const DEFAULT_TEMPLATES = [
    { label: "Paciente listo", body: "Paciente listo en sala.", priority: "routine" },
    { label: "Necesito apoyo", body: "Se solicita apoyo en sala.", priority: "urgent" },
    { label: "Urgencia", body: "Atención inmediata requerida.", priority: "immediate" }
  ];

  const PRIO_LABELS = Object.freeze({
    immediate: "Inmediato",
    urgent: "Urgente",
    routine: "Rutina"
  });

  function playPriorityTone(priority) {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!playPriorityTone._ctx) playPriorityTone._ctx = new AudioCtx();
      const ctx = playPriorityTone._ctx;
      if (ctx.state === "suspended") ctx.resume();

      const tones =
        priority === "immediate" ? [880, 988, 1175] : priority === "urgent" ? [740, 880] : [620];
      const now = ctx.currentTime;
      tones.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + idx * 0.17;
        osc.type = priority === "immediate" ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.15);
      });
    } catch (_err) {
      // Silencioso si el navegador bloquea audio
    }
  }

  function loadTemplates() {
    try {
      const raw = localStorage.getItem(TEMPLATES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_err) {
      // Usar plantillas por defecto
    }
    return DEFAULT_TEMPLATES.slice();
  }

  function saveTemplates(list) {
    try {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list));
    } catch (_err) {
      // Ignorar
    }
  }

  function mount(options) {
    const { client, mode, onRoomChange } = options; // mode: "admin" | "room"
    const isAdmin = mode === "admin";
    const { el, clearNode } = global.ORClient;

    let destroyed = false;
    let isOpen = false;
    let isMinimized = false;
    let activeTab = "notices"; // "notices" | "rooms"
    let soundEnabled = true;

    let rooms = [];
    let adminRooms = [];
    let notices = [];
    let acks = new Set(); // notice_id acknowledged by my room
    let myRoom = null; // { terminal_id, room_id, room_code, room_name }
    let lastNotifiedRoomKey = "__init__";
    let knownNoticeIds = new Set();
    let initialLoaded = false;
    let lastSnapshot = "";
    let channel = null;
    let pollTimer = null;
    let templates = loadTemplates();

    function notifyRoomChange() {
      if (typeof onRoomChange !== "function") return;
      const key = myRoom ? myRoom.room_code + "|" + myRoom.room_name : "";
      if (key === lastNotifiedRoomKey) return;
      lastNotifiedRoomKey = key;
      try {
        onRoomChange(myRoom ? { ...myRoom } : null);
      } catch (_err) {
        // Ignorar errores del callback consumidor
      }
    }

    // Construir contenedor raíz del dock
    const prev = document.getElementById("rooms-dock-root");
    if (prev) prev.remove();

    const root = el("div", "rd-root");
    root.id = "rooms-dock-root";

    // Ventana flotante
    const win = el("section", "rd-window hidden");
    win.setAttribute("aria-label", "Avisos entre salas");

    // Header
    const head = el("div", "rd-head");
    const headTitle = el("div", "rd-head-title");
    headTitle.appendChild(el("strong", "", "💬 Salas"));
    const roomChip = el("span", "rd-room-chip", isAdmin ? "Thalamus" : "Sin vincular");
    headTitle.appendChild(roomChip);

    const headActions = el("div", "rd-head-actions");
    const btnSound = el("button", "rd-icon-btn", "🔔");
    btnSound.type = "button";
    btnSound.title = "Activar/silenciar sonido";

    const btnMin = el("button", "rd-icon-btn", "—");
    btnMin.type = "button";
    btnMin.title = "Minimizar";

    const btnClose = el("button", "rd-icon-btn", "✕");
    btnClose.type = "button";
    btnClose.title = "Cerrar";

    headActions.appendChild(btnSound);
    headActions.appendChild(btnMin);
    headActions.appendChild(btnClose);
    head.appendChild(headTitle);
    head.appendChild(headActions);
    win.appendChild(head);

    // Pestañas (solo Admin)
    let tabNotices = null;
    let tabRooms = null;
    if (isAdmin) {
      const tabs = el("div", "rd-tabs");
      tabNotices = el("button", "rd-tab active", "💬 Mensajes");
      tabNotices.type = "button";
      tabRooms = el("button", "rd-tab", "🔗 Salas y Claves");
      tabRooms.type = "button";
      tabs.appendChild(tabNotices);
      tabs.appendChild(tabRooms);
      win.appendChild(tabs);
    }

    // Contenedor de contenido
    const body = el("div", "rd-body");
    win.appendChild(body);

    // Compositor de mensajes
    const composer = el("form", "rd-composer");
    composer.setAttribute("autocomplete", "off");

    const tplRow = el("div", "rd-tpl-row");
    composer.appendChild(tplRow);

    const selectRow = el("div", "rd-select-row");
    const destSelect = el("select", "rd-select");
    destSelect.title = "Sala destino";
    const prioSelect = el("select", "rd-select");
    prioSelect.title = "Prioridad";
    [
      { value: "routine", label: "Rutina" },
      { value: "urgent", label: "Urgente" },
      { value: "immediate", label: "Inmediato" }
    ].forEach((p) => {
      const opt = el("option", "", p.label);
      opt.value = p.value;
      prioSelect.appendChild(opt);
    });
    selectRow.appendChild(destSelect);
    selectRow.appendChild(prioSelect);
    composer.appendChild(selectRow);

    const inputRow = el("div", "rd-input-row");
    const msgInput = el("input", "rd-input");
    msgInput.type = "text";
    msgInput.maxLength = 500;
    msgInput.placeholder = "Escribe un aviso para la sala...";
    const sendBtn = el("button", "rd-send-btn", "Enviar");
    sendBtn.type = "submit";
    inputRow.appendChild(msgInput);
    inputRow.appendChild(sendBtn);
    composer.appendChild(inputRow);
    win.appendChild(composer);

    // Formulario para crear nueva sala (solo Admin en pestaña Salas)
    let addRoomForm = null;
    let newRoomInput = null;
    if (isAdmin) {
      addRoomForm = el("form", "rd-add-room-form hidden");
      addRoomForm.setAttribute("autocomplete", "off");
      newRoomInput = el("input", "rd-input");
      newRoomInput.type = "text";
      newRoomInput.maxLength = 60;
      newRoomInput.placeholder = "Nueva sala (ej. Admisión)...";
      const addRoomBtn = el("button", "rd-send-btn", "+ Crear");
      addRoomBtn.type = "submit";
      addRoomForm.appendChild(newRoomInput);
      addRoomForm.appendChild(addRoomBtn);
      win.appendChild(addRoomForm);
    }

    // Fila inferior: píldora minimizada + botón flotante estilo Facebook
    const launcherRow = el("div", "rd-launcher-row");
    const minPill = el("button", "rd-minimized-pill hidden", "💬 Avisos");
    minPill.type = "button";

    const launcher = el("button", "rd-launcher");
    launcher.type = "button";
    launcher.appendChild(el("span", "", "💬 Salas"));
    const unreadBadge = el("span", "rd-badge-count hidden", "0");
    launcher.appendChild(unreadBadge);

    launcherRow.appendChild(minPill);
    launcherRow.appendChild(launcher);

    root.appendChild(win);
    root.appendChild(launcherRow);
    document.body.appendChild(root);

    function getRoomNameById(id) {
      const r = rooms.find((item) => item.id === id) || adminRooms.find((item) => item.id === id);
      return r ? r.name : "Sala";
    }

    function getRoomCodeById(id) {
      const r = rooms.find((item) => item.id === id) || adminRooms.find((item) => item.id === id);
      return r ? r.code : "";
    }

    function countUnread() {
      if (!isAdmin && !myRoom) return 0;
      const myRoomId = myRoom ? myRoom.room_id : null;
      return notices.filter((n) => {
        if (n.status !== "active") return false;
        if (myRoomId && n.source_room_id === myRoomId) return false;
        if (isAdmin && n.source_terminal_id === null) return false;
        return !acks.has(n.id);
      }).length;
    }

    function updateLauncherUI() {
      const unread = countUnread();
      unreadBadge.textContent = String(unread);
      unreadBadge.classList.toggle("hidden", unread === 0);
      launcher.classList.toggle("has-unread", unread > 0);
      minPill.classList.toggle("hidden", !isMinimized);
      if (isMinimized) {
        minPill.textContent = unread > 0 ? "💬 " + unread + " aviso(s) nuevo(s)" : "💬 Avisos entre salas";
      }
      win.classList.toggle("hidden", !isOpen || isMinimized);
    }

    function setOpenState(open, minimized) {
      isOpen = open;
      isMinimized = minimized;
      updateLauncherUI();
      if (isOpen && !isMinimized && activeTab === "notices" && (isAdmin || myRoom)) {
        msgInput.focus();
      }
    }

    function renderTemplates() {
      clearNode(tplRow);
      templates.forEach((tpl) => {
        const chip = el("button", "rd-tpl-chip", tpl.label);
        chip.type = "button";
        chip.addEventListener("click", () => {
          msgInput.value = tpl.body;
          if (tpl.priority) prioSelect.value = tpl.priority;
          msgInput.focus();
        });
        tplRow.appendChild(chip);
      });

      const addBtn = el("button", "rd-tpl-chip", "+ Plantilla");
      addBtn.type = "button";
      addBtn.addEventListener("click", () => {
        const label = global.prompt("Nombre corto de la plantilla (ej. Paciente en camilla):");
        if (!label || !label.trim()) return;
        const text = global.prompt("Texto del mensaje:", label.trim());
        if (!text || !text.trim()) return;
        templates.push({ label: label.trim().slice(0, 30), body: text.trim().slice(0, 200), priority: prioSelect.value });
        saveTemplates(templates);
        renderTemplates();
      });
      tplRow.appendChild(addBtn);
    }

    function populateSelectors() {
      const prevDest = destSelect.value;
      clearNode(destSelect);

      const canBroadcast = isAdmin || (myRoom && myRoom.room_code === "THALAMUS");
      if (canBroadcast) {
        const allOpt = el("option", "", "Todas las salas");
        allOpt.value = "ALL";
        destSelect.appendChild(allOpt);
      }

      rooms.forEach((r) => {
        if (isAdmin && r.code === "THALAMUS") return;
        if (!isAdmin && myRoom && r.code === myRoom.room_code) return;
        const opt = el("option", "", r.name);
        opt.value = r.code;
        destSelect.appendChild(opt);
      });

      if (prevDest && Array.from(destSelect.options).some((o) => o.value === prevDest)) {
        destSelect.value = prevDest;
      }
    }

    function renderRoomLoginForm() {
      clearNode(body);
      composer.classList.add("hidden");

      const box = el("form", "rd-login-box");
      box.setAttribute("autocomplete", "off");
      box.appendChild(el("strong", "", "Vincular este PC a una sala"));
      box.appendChild(
        el(
          "div",
          "rd-room-status",
          "Selecciona tu sala e ingresa la clave de 4 dígitos entregada desde Thalamus."
        )
      );

      const errBox = el("div", "alert-box alert-error hidden");
      box.appendChild(errBox);

      const linkableRooms = rooms.filter((r) => r.code !== "THALAMUS");
      const roomSel = el("select", "rd-select");
      linkableRooms.forEach((r) => {
        const opt = el("option", "", r.is_linked ? r.name + " (Ocupada)" : r.name);
        opt.value = r.code;
        if (r.is_linked) opt.disabled = true;
        roomSel.appendChild(opt);
      });
      const firstFree = linkableRooms.find((r) => !r.is_linked);
      if (firstFree) roomSel.value = firstFree.code;
      box.appendChild(roomSel);

      const pinIn = el("input", "rd-input rd-login-pin");
      pinIn.type = "password";
      pinIn.inputMode = "numeric";
      pinIn.maxLength = 4;
      pinIn.placeholder = "••••";
      pinIn.required = true;
      box.appendChild(pinIn);

      const submitBtn = el("button", "rd-send-btn", "Vincular sala");
      submitBtn.type = "submit";
      box.appendChild(submitBtn);

      box.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        errBox.classList.add("hidden");
        const code = roomSel.value;
        const pin = pinIn.value.trim();
        if (!code || !pin) return;

        submitBtn.disabled = true;
        try {
          const { data, error } = await client.rpc("rpc_room_login", {
            p_room_code: code,
            p_pin: pin
          });
          if (error) throw error;
          if (data && data[0]) {
            myRoom = data[0];
            roomChip.textContent = myRoom.room_name;
            global.ORClient.showToast("Equipo vinculado a " + myRoom.room_name);
            await syncAll();
          }
        } catch (err) {
          errBox.textContent = err.message || "No se pudo vincular la sala.";
          errBox.classList.remove("hidden");
        } finally {
          submitBtn.disabled = false;
        }
      });

      body.appendChild(box);
    }

    function renderNoticesView() {
      if (!isAdmin && !myRoom) {
        renderRoomLoginForm();
        return;
      }

      composer.classList.remove("hidden");
      if (addRoomForm) addRoomForm.classList.add("hidden");

      clearNode(body);
      if (notices.length === 0) {
        body.appendChild(el("div", "rd-empty", "No hay avisos recientes. Escribe abajo para enviar uno."));
        return;
      }

      const myRoomId = myRoom ? myRoom.room_id : null;

      notices.forEach((n) => {
        const card = el("article", "rd-notice prio-" + n.priority);
        if (n.status !== "active") card.classList.add("is-closed");

        const meta = el("div", "rd-notice-meta");
        meta.appendChild(el("span", "rd-prio-pill rd-prio-" + n.priority, PRIO_LABELS[n.priority] || "Aviso"));
        const timeStr = n.created_at
          ? new Date(n.created_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })
          : "";
        meta.appendChild(el("span", "", timeStr));

        const srcName = getRoomNameById(n.source_room_id);
        const dstName = n.destination_room_id ? getRoomNameById(n.destination_room_id) : "Todas las salas";
        const route = el("div", "rd-notice-route", srcName + " → " + dstName);
        const text = el("div", "rd-notice-text", n.body);

        const actions = el("div", "rd-notice-actions");
        const isOwn = isAdmin
          ? getRoomCodeById(n.source_room_id) === "THALAMUS"
          : myRoomId
          ? n.source_room_id === myRoomId
          : false;

        if (n.status === "active" && !isOwn) {
          const isAcked = acks.has(n.id);
          const btnAck = el("button", isAcked ? "rd-mini-btn is-ack" : "rd-mini-btn", isAcked ? "Recibido ✓" : "Confirmar recepción");
          btnAck.type = "button";
          btnAck.disabled = isAcked;
          btnAck.addEventListener("click", () => acknowledgeNotice(n.id));
          actions.appendChild(btnAck);

          const srcCode = getRoomCodeById(n.source_room_id);
          if (srcCode) {
            const btnReply = el("button", "rd-mini-btn is-reply", "Responder");
            btnReply.type = "button";
            btnReply.addEventListener("click", () => {
              destSelect.value = srcCode;
              msgInput.focus();
            });
            actions.appendChild(btnReply);
          }
        }

        if (n.status === "active" && (isOwn || isAdmin)) {
          const btnCloseNotice = el("button", "rd-mini-btn", "Cerrar");
          btnCloseNotice.type = "button";
          btnCloseNotice.addEventListener("click", () => closeNotice(n.id));
          actions.appendChild(btnCloseNotice);
        }

        if (n.status !== "active") {
          actions.appendChild(el("span", "rd-room-status", "Cerrado"));
        }

        if (isAdmin) {
          const btnDel = el("button", "rd-mini-btn is-danger", "Eliminar");
          btnDel.type = "button";
          btnDel.addEventListener("click", () => deleteNotice(n.id));
          actions.appendChild(btnDel);
        }

        card.appendChild(meta);
        card.appendChild(route);
        card.appendChild(text);
        card.appendChild(actions);
        body.appendChild(card);
      });
    }

    function renderAdminRoomsView() {
      composer.classList.add("hidden");
      if (addRoomForm) addRoomForm.classList.remove("hidden");

      clearNode(body);
      if (adminRooms.length === 0) {
        body.appendChild(el("div", "rd-empty", "Sin salas registradas."));
        return;
      }

      adminRooms.forEach((r) => {
        const card = el("div", "rd-room-card");
        const info = el("div", "rd-room-info");
        info.appendChild(el("div", "rd-room-name", r.name));

        if (r.code === "THALAMUS") {
          info.appendChild(
            el("div", "rd-room-status is-linked", "● Acceso directo /admin (correo y clave · multi-PC)")
          );
          card.appendChild(info);
          body.appendChild(card);
          return;
        }

        info.appendChild(
          el(
            "div",
            r.is_linked ? "rd-room-status is-linked" : "rd-room-status",
            r.is_linked ? "● Conectada (bloqueada)" : "○ Disponible"
          )
        );

        const right = el("div", "rd-room-right");
        right.appendChild(el("span", "rd-pin-pill", r.pin_code || "----"));

        if (r.is_linked) {
          const btnUnlink = el("button", "rd-mini-btn is-danger", "Desvincular");
          btnUnlink.type = "button";
          btnUnlink.addEventListener("click", () => unlinkRoom(r));
          right.appendChild(btnUnlink);
        } else {
          const btnRot = el("button", "rd-mini-btn", "🔄");
          btnRot.type = "button";
          btnRot.title = "Generar nueva clave aleatoria";
          btnRot.addEventListener("click", () => rotateRoomPin(r));
          right.appendChild(btnRot);
        }

        card.appendChild(info);
        card.appendChild(right);
        body.appendChild(card);
      });
    }

    function renderActiveView() {
      populateSelectors();
      if (isAdmin && activeTab === "rooms") {
        renderAdminRoomsView();
      } else {
        renderNoticesView();
      }
      updateLauncherUI();
    }

    async function acknowledgeNotice(noticeId) {
      try {
        const { error } = await client.rpc("rpc_ack_room_notice", { p_notice_id: noticeId });
        if (error) throw error;
        acks.add(noticeId);
        renderActiveView();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al confirmar");
      }
    }

    async function closeNotice(noticeId) {
      try {
        const { error } = await client.rpc("rpc_close_room_notice", { p_notice_id: noticeId });
        if (error) throw error;
        await syncAll();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al cerrar aviso");
      }
    }

    async function deleteNotice(noticeId) {
      if (!global.confirm("¿Eliminar este aviso para todas las salas?")) return;
      try {
        const { error } = await client.rpc("rpc_admin_delete_notice", { p_notice_id: noticeId });
        if (error) throw error;
        await syncAll();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al eliminar aviso");
      }
    }

    async function unlinkRoom(room) {
      if (!global.confirm("¿Desvincular " + room.name + "? El equipo perderá acceso y se generará una nueva clave aleatoria de 4 dígitos.")) {
        return;
      }
      try {
        const { data: newPin, error } = await client.rpc("rpc_admin_unlink_room", { p_room_id: room.id });
        if (error) throw error;
        global.ORClient.showToast(room.name + " desvinculada · Nueva clave: " + newPin);
        await syncAll();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al desvincular sala");
      }
    }

    async function rotateRoomPin(room) {
      try {
        const { data: newPin, error } = await client.rpc("rpc_admin_rotate_room_pin", { p_room_id: room.id });
        if (error) throw error;
        global.ORClient.showToast("Nueva clave para " + room.name + ": " + newPin);
        await syncAll();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al rotar clave");
      }
    }

    async function syncAll() {
      if (destroyed) return;
      try {
        // 1. Verificar contexto de sala si no es Admin
        if (!isAdmin) {
          const { data: ctx } = await client.rpc("rpc_my_room_context");
          const current = ctx && ctx[0] ? ctx[0] : null;
          if (myRoom && !current) {
            myRoom = null;
            roomChip.textContent = "Sin vincular";
            global.ORClient.showToast("Esta sala fue desvinculada por el administrador.");
          } else if (current) {
            myRoom = current;
            roomChip.textContent = myRoom.room_name;
          }
          notifyRoomChange();
        }

        // 2. Cargar lista de salas
        const { data: pubRooms } = await client.rpc("rpc_list_public_rooms");
        if (Array.isArray(pubRooms)) rooms = pubRooms;

        if (isAdmin) {
          const { data: admRooms } = await client.rpc("rpc_admin_list_rooms");
          if (Array.isArray(admRooms)) adminRooms = admRooms;
        }

        // 3. Cargar avisos y confirmaciones (solo si Admin o sala vinculada)
        if (isAdmin || myRoom) {
          const [notRes, ackRes] = await Promise.all([
            client.from("room_notices").select("*").order("created_at", { ascending: false }).limit(60),
            client.from("room_notice_acks").select("notice_id, room_id")
          ]);
          if (!notRes.error && Array.isArray(notRes.data)) {
            const incoming = notRes.data;
            const myRoomId = myRoom ? myRoom.room_id : null;

            // Detectar avisos nuevos entrantes para auto-abrir ventana + sonar
            if (initialLoaded) {
              const newlyArrived = incoming.filter((n) => {
                if (knownNoticeIds.has(n.id)) return false;
                if (n.status !== "active") return false;
                if (myRoomId && n.source_room_id === myRoomId) return false;
                if (isAdmin && n.source_terminal_id === null) return false;
                return true;
              });

              if (newlyArrived.length > 0) {
                const top = newlyArrived[0];
                if (soundEnabled) playPriorityTone(top.priority);
                activeTab = "notices";
                if (tabNotices && tabRooms) {
                  tabNotices.classList.add("active");
                  tabRooms.classList.remove("active");
                }
                setOpenState(true, false);
              }
            }

            incoming.forEach((n) => knownNoticeIds.add(n.id));
            notices = incoming;
            initialLoaded = true;
          }

          if (!ackRes.error && Array.isArray(ackRes.data)) {
            const targetRoomId = myRoom ? myRoom.room_id : (rooms.find((r) => r.code === "THALAMUS") || {}).id;
            acks = new Set(
              ackRes.data
                .filter((a) => !targetRoomId || a.room_id === targetRoomId)
                .map((a) => a.notice_id)
            );
          }
        }

        const snap = JSON.stringify({ rooms, adminRooms, notices, acks: Array.from(acks), myRoom });
        if (snap !== lastSnapshot) {
          lastSnapshot = snap;
          renderActiveView();
        } else {
          updateLauncherUI();
        }
      } catch (_err) {
        // Silencioso si aún no se ejecuta salas_avisos.sql
      }
    }

    // Listeners UI
    launcher.addEventListener("click", () => {
      if (isOpen && !isMinimized) {
        setOpenState(false, false);
      } else {
        setOpenState(true, false);
      }
    });
    minPill.addEventListener("click", () => setOpenState(true, false));
    btnMin.addEventListener("click", () => setOpenState(true, true));
    btnClose.addEventListener("click", () => setOpenState(false, false));
    btnSound.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      btnSound.textContent = soundEnabled ? "🔔" : "🔕";
      if (soundEnabled) playPriorityTone("routine");
    });

    if (tabNotices && tabRooms) {
      tabNotices.addEventListener("click", () => {
        activeTab = "notices";
        tabNotices.classList.add("active");
        tabRooms.classList.remove("active");
        renderActiveView();
      });
      tabRooms.addEventListener("click", () => {
        activeTab = "rooms";
        tabRooms.classList.add("active");
        tabNotices.classList.remove("active");
        renderActiveView();
      });
    }

    composer.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const text = msgInput.value.trim();
      const dest = destSelect.value;
      if (!text || !dest) return;

      sendBtn.disabled = true;
      try {
        const { error } = await client.rpc("rpc_send_room_notice", {
          p_destination_code: dest,
          p_body: text,
          p_priority: prioSelect.value,
          p_source_room_code: isAdmin ? "THALAMUS" : null
        });
        if (error) throw error;
        msgInput.value = "";
        await syncAll();
      } catch (err) {
        global.ORClient.showToast(err.message || "Error al enviar aviso");
      } finally {
        sendBtn.disabled = false;
      }
    });

    if (addRoomForm && newRoomInput) {
      addRoomForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const name = newRoomInput.value.trim();
        if (!name) return;
        try {
          const { data, error } = await client.rpc("rpc_admin_create_room", { p_name: name });
          if (error) throw error;
          newRoomInput.value = "";
          const created = data && data[0];
          global.ORClient.showToast(
            created ? "Sala " + created.name + " creada · Clave: " + created.pin_code : "Sala creada"
          );
          await syncAll();
        } catch (err) {
          global.ORClient.showToast(err.message || "Error al crear sala");
        }
      });
    }

    // Suscripción Realtime + respaldo cada 3s
    const startRealtime = async () => {
      try {
        const { data: sess } = await client.auth.getSession();
        if (sess && sess.session && sess.session.access_token) {
          client.realtime.setAuth(sess.session.access_token);
        }
      } catch (_err) {
        // Ignorar
      }
      if (destroyed) return;
      channel = client
        .channel("rooms-dock-" + Date.now())
        .on("postgres_changes", { event: "*", schema: "public", table: "room_notices" }, () => syncAll())
        .on("postgres_changes", { event: "*", schema: "public", table: "room_notice_acks" }, () => syncAll())
        .subscribe();
    };

    renderTemplates();
    syncAll();
    startRealtime();
    pollTimer = global.setInterval(() => {
      if (!destroyed && document.visibilityState === "visible") syncAll();
    }, 3000);

    // En /salas, abrir el dock automáticamente si aún no está vinculado
    if (!isAdmin) {
      global.setTimeout(() => {
        if (!destroyed && !myRoom) setOpenState(true, false);
      }, 600);
    }

    return {
      open: () => setOpenState(true, false),
      destroy() {
        destroyed = true;
        if (pollTimer) global.clearInterval(pollTimer);
        if (channel) client.removeChannel(channel);
        root.remove();
      }
    };
  }

  global.RoomsDock = Object.freeze({ mount });
})(window);
