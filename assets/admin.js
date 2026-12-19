/**
 * Vista Administrador (/admin) — Integración Anexos Imagenología + Gestión de Pabellón.
 * - Auth Email/Password + verificación vía RPC is_admin().
 * - Menú lateral izquierdo con botón amarillo "Gestión de Pabellón" arriba de las secciones.
 * - Monitor en tiempo real (cupos 1–5 regulares + 6 SOS), llamados 1°/2°/3°, almuerzos, relevos y reinicio.
 * - Renderizado seguro exclusivamente con createElement y textContent.
 */
(function () {
  "use strict";

  let client = null;
  let realtimeSub = null;
  let roomsDock = null;
  let boardSlots = [];
  let boardState = null;
  let lastBoardSnapshot = "";
  let currentView = "anexos";

  const els = {};

  function cacheDom() {
    els.btnMenu = document.getElementById("btnMenu");
    els.btnBrandHome = document.getElementById("btnBrandHome");
    els.btnConfig = document.getElementById("btnConfig");
    els.btnCloseSidebar = document.getElementById("btnCloseSidebar");
    els.sidebar = document.getElementById("sidebar");
    els.overlay = document.getElementById("overlay");
    els.btnNavPabellon = document.getElementById("btnNavPabellon");
    els.sidePabellonPill = document.getElementById("sidePabellonPill");
    els.btnNavAnexos = document.getElementById("btnNavAnexos");
    els.btnBackAnexos = document.getElementById("btn-back-anexos");

    els.viewAnexos = document.getElementById("view-anexos");
    els.viewPabellon = document.getElementById("view-pabellon");

    els.connPill = document.getElementById("conn-pill");
    els.connText = document.getElementById("conn-text");
    els.configWarning = document.getElementById("config-warning");
    els.adminEmailLabel = document.getElementById("admin-email-label");
    els.btnLogout = document.getElementById("btn-admin-logout");

    els.loginView = document.getElementById("admin-login-view");
    els.loginForm = document.getElementById("admin-login-form");
    els.loginError = document.getElementById("admin-login-error");
    els.inputEmail = document.getElementById("admin-email");
    els.inputPassword = document.getElementById("admin-password");
    els.btnLogin = document.getElementById("btn-admin-login");

    els.dashboard = document.getElementById("admin-dashboard");
    els.suggestBigBadge = document.getElementById("admin-suggest-big-badge");
    els.callError = document.getElementById("admin-call-error");
    els.callModeLabel = document.getElementById("call-mode-label");
    els.suggestedDisplay = document.getElementById("suggested-tech-display");
    els.pointerSelect = document.getElementById("pointer-select");
    els.callForm = document.getElementById("call-form");
    els.inputSurgery = document.getElementById("input-surgery");
    els.btnDynamicCall = document.getElementById("btn-dynamic-call");
    els.btnCancelActiveCall = document.getElementById("btn-cancel-active-call");
    els.activeCallHint = document.getElementById("active-call-hint");
    els.tbody = document.getElementById("admin-queue-tbody");

    els.btnOpenHandoff = document.getElementById("btn-open-handoff");
    els.handoffModal = document.getElementById("admin-handoff-modal");
    els.handoffFrom = document.getElementById("admin-handoff-from");
    els.handoffTo = document.getElementById("admin-handoff-to");
    els.btnHandoffCancel = document.getElementById("btn-admin-handoff-cancel");
    els.btnHandoffConfirm = document.getElementById("btn-admin-handoff-confirm");

    els.btnOpenReset = document.getElementById("btn-open-reset");
    els.resetModal = document.getElementById("reset-modal");
    els.resetClearNames = document.getElementById("reset-clear-names");
    els.btnResetCancel = document.getElementById("btn-reset-cancel");
    els.btnResetConfirm = document.getElementById("btn-reset-confirm");

    els.btnOpenPin = document.getElementById("btn-open-pin");
    els.pinModal = document.getElementById("pin-modal");
    els.pinForm = document.getElementById("pin-form");
    els.inputNewPin = document.getElementById("input-new-pin");
    els.btnPinCancel = document.getElementById("btn-pin-cancel");
    els.btnPinSave = document.getElementById("btn-pin-save");

    els.btnOpenAudit = document.getElementById("btn-open-audit");
    els.auditModal = document.getElementById("audit-modal");
    els.auditList = document.getElementById("audit-list");
    els.btnAuditRefresh = document.getElementById("btn-audit-refresh");
    els.btnAuditClose = document.getElementById("btn-audit-close");

    els.btnOpenQr = document.getElementById("btn-open-qr");
    els.qrModal = document.getElementById("qr-modal");
    els.btnQrClose = document.getElementById("btn-qr-close");
  }

  function setSidebarOpen(open) {
    els.sidebar.classList.toggle("open", open);
    els.overlay.classList.toggle("open", open);
  }

  function switchView(viewName) {
    currentView = viewName === "pabellon" ? "pabellon" : "anexos";
    els.viewAnexos.classList.toggle("hidden", currentView !== "anexos");
    els.viewPabellon.classList.toggle("hidden", currentView !== "pabellon");
    els.btnNavPabellon.classList.toggle("is-active", currentView === "pabellon");
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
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

  async function verifyAdminAccount(user) {
    if (!user || user.is_anonymous) return false;
    const { data, error } = await client.rpc("is_admin");
    if (error) {
      throw new Error("Error al verificar permisos de administrador: " + error.message);
    }
    return data === true;
  }

  function getActiveCallRow() {
    if (!boardState || !boardState.active_call_slot) return null;
    const row = boardSlots.find((s) => Number(s.slot) === Number(boardState.active_call_slot));
    return row && row.status === "llamado" ? row : null;
  }

  function renderDashboard() {
    const { el, clearNode, STATUS_LABELS, LUNCH_GROUPS, formatCallOrdinal, computeSuggestedSlot } =
      window.ORClient;

    const activeCall = getActiveCallRow();
    const suggestedSlot = boardState ? computeSuggestedSlot(boardSlots, boardState.next_pointer) : null;
    const suggestedRow = suggestedSlot
      ? boardSlots.find((s) => Number(s.slot) === Number(suggestedSlot))
      : null;

    // Indicador en vivo dentro del botón amarillo "Gestión de Pabellón" del menú lateral
    if (activeCall) {
      els.sidePabellonPill.textContent = formatCallOrdinal(activeCall.call_level);
      els.sidePabellonPill.classList.add("is-alert");
    } else {
      const inOrCount = boardSlots.filter((s) => s.status === "en_pabellon").length;
      els.sidePabellonPill.textContent = inOrCount > 0 ? inOrCount + " en pab." : "En vivo";
      els.sidePabellonPill.classList.remove("is-alert");
    }

    if (boardState) {
      els.pointerSelect.value = String(boardState.next_pointer);
    }

    // 1. Consola de llamado dinámico (1° -> 2° -> 3° llamado)
    els.btnDynamicCall.className = "btn btn-lg";
    if (activeCall) {
      const slotLabel = activeCall.slot === 6 ? "N° 6 (SOS)" : "N° " + activeCall.slot;
      const techLabel = activeCall.tech_name || "Sin asignar";
      els.callModeLabel.textContent = "Llamado activo sin confirmar";
      els.suggestedDisplay.textContent =
        slotLabel + " — " + techLabel + " (" + formatCallOrdinal(activeCall.call_level) + ")";

      if (document.activeElement !== els.inputSurgery && activeCall.surgery) {
        els.inputSurgery.value = activeCall.surgery;
      }

      els.btnCancelActiveCall.classList.remove("hidden");

      if (activeCall.call_level === 1) {
        els.btnDynamicCall.classList.add("btn-warning");
        els.btnDynamicCall.textContent = "Segundo llamado";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "Escalar al 2° llamado volverá a alertar al tecnólogo sin mover el puntero de turno.";
      } else if (activeCall.call_level === 2) {
        els.btnDynamicCall.classList.add("btn-danger");
        els.btnDynamicCall.textContent = "Tercer llamado";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "Escalar al 3° llamado emitirá alerta urgente sin mover el puntero de turno.";
      } else {
        els.btnDynamicCall.classList.add("btn-danger");
        els.btnDynamicCall.textContent = "3° llamado enviado";
        els.btnDynamicCall.disabled = true;
        els.activeCallHint.textContent =
          "Esperando que el tecnólogo presione VOY SUBIENDO (o cancela el llamado si corresponde).";
      }
    } else {
      els.callModeLabel.textContent = "Próximo sugerido (Round-Robin)";
      els.btnCancelActiveCall.classList.add("hidden");

      if (suggestedSlot === 6) {
        els.suggestedDisplay.textContent =
          "N° 6 (SOS) — " + ((suggestedRow && suggestedRow.tech_name) || "Sin asignar");
        els.btnDynamicCall.classList.add("btn-warning");
        els.btnDynamicCall.textContent = "Primer llamado (SOS)";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "N° 1–5 ocupados: se asignará automáticamente el N° 6 (SOS).";
      } else if (suggestedSlot) {
        els.suggestedDisplay.textContent =
          "N° " + suggestedSlot + " — " + ((suggestedRow && suggestedRow.tech_name) || "Sin asignar");
        els.btnDynamicCall.classList.add("btn-primary");
        els.btnDynamicCall.textContent = "Primer llamado";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "Al emitir el Primer llamado, el puntero avanzará automáticamente al siguiente N° (1→2→3→4→5→1).";
      } else {
        els.suggestedDisplay.textContent = "Todos los N° (1–6) ocupados";
        els.btnDynamicCall.classList.add("btn-secondary");
        els.btnDynamicCall.textContent = "Sin N° libres";
        els.btnDynamicCall.disabled = true;
        els.activeCallHint.textContent = "Espera a que un tecnólogo marque BAJÉ o ejecuta un relevo.";
      }
    }

    // 2. Tabla en vivo de cupos 1–6
    clearNode(els.tbody);
    boardSlots.forEach((row) => {
      const slotNum = Number(row.slot);
      const isSos = slotNum === 6;

      const tr = el("tr");
      if (row.status === "llamado") tr.classList.add("row-llamado");
      if (isSos) tr.classList.add("row-sos");

      const tdSlot = el("td");
      const slotWrap = el("div", "row-actions");
      const isNext = !activeCall && suggestedSlot === slotNum;
      const pillClass = isSos
        ? "admin-slot-pill is-sos"
        : isNext
        ? "admin-slot-pill is-next"
        : "admin-slot-pill";
      slotWrap.appendChild(el("span", pillClass, isSos ? "N° 6 SOS" : "N° " + slotNum));
      if (isNext) {
        slotWrap.appendChild(el("span", "badge badge-next", "Próximo"));
      }
      tdSlot.appendChild(slotWrap);

      const tdName = el("td");
      const nameWrap = el("div", "name-assign-row");
      const nameInput = el("input", "input input-inline");
      nameInput.type = "text";
      nameInput.maxLength = 60;
      nameInput.placeholder = "Asignar nombre...";
      nameInput.value = row.tech_name || "";
      nameInput.setAttribute("aria-label", "Nombre tecnólogo N° " + slotNum);

      const btnSaveName = el("button", "btn btn-secondary btn-sm", "Guardar");
      btnSaveName.type = "button";
      const doAssign = () => assignSlotName(slotNum, nameInput.value);
      btnSaveName.addEventListener("click", doAssign);
      nameInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          doAssign();
        }
      });

      nameWrap.appendChild(nameInput);
      nameWrap.appendChild(btnSaveName);
      tdName.appendChild(nameWrap);

      const tdStatus = el("td");
      const badge = el("span", "badge");
      if (row.status === "llamado") {
        badge.classList.add("badge-llamado");
        badge.textContent = "Llamado · " + formatCallOrdinal(row.call_level);
      } else if (row.status === "en_pabellon") {
        badge.classList.add("badge-pabellon");
        badge.textContent = STATUS_LABELS.en_pabellon;
      } else {
        badge.classList.add("badge-libre");
        badge.textContent = STATUS_LABELS.libre;
      }
      tdStatus.appendChild(badge);

      const tdSurgery = el("td", "", row.surgery || "—");

      const tdLunch = el("td");
      const lunchSelect = el("select", "select select-compact");
      lunchSelect.setAttribute("aria-label", "Grupo de almuerzo Cupo " + slotNum);

      const emptyOpt = el("option", "", "Sin definir");
      emptyOpt.value = "";
      lunchSelect.appendChild(emptyOpt);

      LUNCH_GROUPS.forEach((g) => {
        const opt = el("option", "", g.label);
        opt.value = g.value;
        lunchSelect.appendChild(opt);
      });
      lunchSelect.value = row.lunch_group || "";
      lunchSelect.addEventListener("change", () => updateSlotLunch(slotNum, lunchSelect.value || null));
      tdLunch.appendChild(lunchSelect);

      const tdActions = el("td");
      const actionsWrap = el("div", "row-actions");

      if (row.status === "llamado") {
        const btnConfirm = el("button", "btn btn-info btn-sm", "En pabellón");
        btnConfirm.type = "button";
        btnConfirm.addEventListener("click", () => markGoingUp(slotNum));
        actionsWrap.appendChild(btnConfirm);

        const btnCancel = el("button", "btn btn-secondary btn-sm", "Cancelar");
        btnCancel.type = "button";
        btnCancel.addEventListener("click", () => cancelCall(slotNum));
        actionsWrap.appendChild(btnCancel);
      } else if (row.status === "en_pabellon") {
        const btnDown = el("button", "btn btn-secondary btn-sm", "Marcar Libre");
        btnDown.type = "button";
        btnDown.addEventListener("click", () => markDown(slotNum));
        actionsWrap.appendChild(btnDown);
      } else {
        actionsWrap.appendChild(el("span", "helper-text", "Disponible"));
      }

      tdActions.appendChild(actionsWrap);

      tr.appendChild(tdSlot);
      tr.appendChild(tdName);
      tr.appendChild(tdStatus);
      tr.appendChild(tdSurgery);
      tr.appendChild(tdLunch);
      tr.appendChild(tdActions);

      els.tbody.appendChild(tr);
    });
  }

  function enterDashboard(email) {
    els.loginView.classList.add("hidden");
    els.dashboard.classList.remove("hidden");
    els.btnMenu.classList.remove("hidden");
    els.btnConfig.classList.remove("hidden");
    els.connPill.classList.remove("hidden");
    els.adminEmailLabel.textContent = email || "";
    els.adminEmailLabel.classList.remove("hidden");
    els.btnLogout.classList.remove("hidden");

    switchView("anexos");

    if (realtimeSub) realtimeSub.destroy();
    lastBoardSnapshot = "";
    realtimeSub = window.ORClient.subscribeRealtime(client, {
      onSync: ({ slots, state }) => {
        const snap = JSON.stringify({ slots, state });
        if (snap === lastBoardSnapshot) return;
        lastBoardSnapshot = snap;
        boardSlots = slots;
        boardState = state;
        renderDashboard();
      },
      onStatusChange: (isOnline) => {
        window.ORClient.updateConnectionPill(els.connPill, els.connText, isOnline);
      },
      onError: (err) => {
        if (!err) {
          setCallError("");
        } else {
          setCallError(
            "Error al cargar los N° desde Supabase: " +
              (err.message || err.code || "Error desconocido")
          );
        }
      }
    });
    if (roomsDock) roomsDock.destroy();
    if (window.RoomsDock) {
      roomsDock = window.RoomsDock.mount({ client, mode: "admin" });
    }
  }

  function setCallError(msg) {
    if (!els.callError) return;
    if (!msg) {
      els.callError.classList.add("hidden");
      els.callError.textContent = "";
      return;
    }
    els.callError.textContent = msg;
    els.callError.classList.remove("hidden");
  }

  async function handleAdminLogin(ev) {
    ev.preventDefault();
    setLoginError("");

    const email = els.inputEmail.value.trim();
    const password = els.inputPassword.value;
    if (!email || !password) return;

    els.btnLogin.disabled = true;
    els.btnLogin.textContent = "Verificando...";

    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const isAdmin = await verifyAdminAccount(data.user);
      if (!isAdmin) {
        await client.auth.signOut();
        throw new Error("Esta cuenta no tiene permisos de administrador (tabla admin_users).");
      }

      els.inputPassword.value = "";
      enterDashboard(data.user.email);
      window.ORClient.showToast("Sesión de administrador iniciada");
    } catch (err) {
      setLoginError(err.message || "Credenciales inválidas.");
    } finally {
      els.btnLogin.disabled = false;
      els.btnLogin.textContent = "Ingresar al panel";
    }
  }

  async function handleLogout() {
    if (realtimeSub) {
      realtimeSub.destroy();
      realtimeSub = null;
    }
    if (roomsDock) {
      roomsDock.destroy();
      roomsDock = null;
    }
    setSidebarOpen(false);
    await client.auth.signOut();
    els.dashboard.classList.add("hidden");
    els.btnMenu.classList.add("hidden");
    els.btnConfig.classList.add("hidden");
    els.connPill.classList.add("hidden");
    els.adminEmailLabel.classList.add("hidden");
    els.btnLogout.classList.add("hidden");
    els.loginView.classList.remove("hidden");
    window.ORClient.updateConnectionPill(els.connPill, els.connText, false);
  }

  async function handleCallSubmit(ev) {
    ev.preventDefault();
    setCallError("");
    const surgery = els.inputSurgery.value.trim();
    if (!surgery) {
      setCallError("Ingresa la descripción operacional de la cirugía.");
      return;
    }

    const activeCall = getActiveCallRow();
    els.btnDynamicCall.disabled = true;

    try {
      const { data, error } = await client.rpc("rpc_admin_call", {
        p_surgery: surgery,
        p_target_slot: activeCall ? Number(activeCall.slot) : null
      });
      if (error) throw error;

      if (realtimeSub) await realtimeSub.refresh();

      if (data && data.slot) {
        dispatchWebPush(data.slot, data.call_level || 1, surgery);
      }

      if (data && data.action === "escalated") {
        window.ORClient.showToast(
          window.ORClient.formatCallOrdinal(data.call_level) + " enviado al N° " + data.slot
        );
      } else if (data && data.action === "called") {
        window.ORClient.showToast("Primer llamado enviado al N° " + data.slot);
      }
    } catch (err) {
      const msg = err.message || "Error al emitir llamado";
      setCallError(msg);
      window.ORClient.showToast(msg);
    } finally {
      renderDashboard();
    }
  }

  async function dispatchWebPush(slot, callLevel, surgery) {
    try {
      const { data: sess } = await client.auth.getSession();
      const token = sess && sess.session && sess.session.access_token;
      if (!token) return;
      await fetch("/api/send-push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token
        },
        body: JSON.stringify({ slot, call_level: callLevel, surgery })
      });
    } catch (_err) {
      // No bloquear el flujo Realtime si Push aún no está configurado
    }
  }

  async function cancelCall(slot) {
    try {
      const { error } = await client.rpc("rpc_admin_cancel_call", { p_slot: slot });
      if (error) throw error;
      els.inputSurgery.value = "";
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Llamado cancelado (N° " + slot + " Libre)");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al cancelar llamado");
    }
  }

  async function markGoingUp(slot) {
    try {
      const { error } = await client.rpc("rpc_tech_confirm_going_up", { p_slot: slot });
      if (error) throw error;
      els.inputSurgery.value = "";
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("N° " + slot + " marcado en pabellón");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al confirmar");
    }
  }

  async function markDown(slot) {
    try {
      const { error } = await client.rpc("rpc_tech_mark_down", { p_slot: slot });
      if (error) throw error;
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("N° " + slot + " vuelto a Libre");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al marcar Libre");
    }
  }

  async function updateSlotLunch(slot, lunchGroup) {
    try {
      const { error } = await client.rpc("rpc_update_lunch_group", {
        p_slot: slot,
        p_lunch_group: lunchGroup
      });
      if (error) throw error;
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Almuerzo actualizado para N° " + slot);
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al actualizar almuerzo");
    }
  }

  async function handlePointerChange() {
    const ptr = Number(els.pointerSelect.value);
    try {
      const { error } = await client.rpc("rpc_admin_set_pointer", { p_pointer: ptr });
      if (error) throw error;
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Puntero fijado en N° " + ptr);
    } catch (err) {
      window.ORClient.showToast(err.message || "No se pudo mover el puntero");
    }
  }

  function openHandoffModal() {
    const { el, clearNode } = window.ORClient;
    clearNode(els.handoffFrom);
    clearNode(els.handoffTo);

    const occupied = boardSlots.filter((s) => s.status === "en_pabellon" || s.status === "llamado");
    const free = boardSlots.filter((s) => s.status === "libre");

    if (occupied.length === 0 || free.length === 0) {
      window.ORClient.showToast("Se requiere al menos un N° en pabellón y un N° Libre para relevar.");
      return;
    }

    occupied.forEach((s) => {
      const label =
        "N° " +
        s.slot +
        (s.slot === 6 ? " (SOS)" : "") +
        " — " +
        (s.tech_name || "Sin asignar") +
        (s.surgery ? " (" + s.surgery + ")" : "");
      const opt = el("option", "", label);
      opt.value = String(s.slot);
      els.handoffFrom.appendChild(opt);
    });

    free.forEach((s) => {
      const label =
        "N° " + s.slot + (s.slot === 6 ? " (SOS)" : "") + " — " + (s.tech_name || "Sin asignar");
      const opt = el("option", "", label);
      opt.value = String(s.slot);
      els.handoffTo.appendChild(opt);
    });

    els.handoffModal.classList.remove("hidden");
  }

  async function confirmHandoff() {
    const fromSlot = Number(els.handoffFrom.value);
    const toSlot = Number(els.handoffTo.value);
    if (!fromSlot || !toSlot) return;

    els.btnHandoffConfirm.disabled = true;
    try {
      const { error } = await client.rpc("rpc_handoff", {
        p_from_slot: fromSlot,
        p_to_slot: toSlot
      });
      if (error) throw error;
      els.handoffModal.classList.add("hidden");
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Relevo ejecutado: N° " + toSlot + " relevó a N° " + fromSlot);
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al ejecutar relevo");
    } finally {
      els.btnHandoffConfirm.disabled = false;
    }
  }

  async function confirmResetShift() {
    els.btnResetConfirm.disabled = true;
    try {
      const { error } = await client.rpc("rpc_admin_reset_shift", {
        p_clear_names: Boolean(els.resetClearNames.checked)
      });
      if (error) throw error;
      els.inputSurgery.value = "";
      els.resetModal.classList.add("hidden");
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast("Turno reiniciado correctamente");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al reiniciar turno");
    } finally {
      els.btnResetConfirm.disabled = false;
    }
  }

  async function assignSlotName(slot, rawName) {
    try {
      const cleanName = String(rawName || "").trim();
      const { error } = await client.rpc("rpc_admin_assign_slot", {
        p_slot: slot,
        p_tech_name: cleanName || null
      });
      if (error) throw error;
      if (realtimeSub) await realtimeSub.refresh();
      window.ORClient.showToast(
        cleanName ? "N° " + slot + " asignado a " + cleanName : "N° " + slot + " liberado sin nombre"
      );
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al asignar N°");
    }
  }

  async function handlePinSubmit(ev) {
    ev.preventDefault();
    const newPin = els.inputNewPin.value.trim();
    if (!/^[0-9]{4,8}$/.test(newPin)) {
      window.ORClient.showToast("El PIN debe tener entre 4 y 8 dígitos numéricos.");
      return;
    }
    els.btnPinSave.disabled = true;
    try {
      const { error } = await client.rpc("rpc_admin_set_pin", { p_new_pin: newPin });
      if (error) throw error;
      els.inputNewPin.value = "";
      els.pinModal.classList.add("hidden");
      window.ORClient.showToast("PIN actualizado correctamente");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al cambiar el PIN");
    } finally {
      els.btnPinSave.disabled = false;
    }
  }

  const AUDIT_LABELS = Object.freeze({
    assign_slot: "Asignación de N°",
    tech_login: "Ingreso de tecnólogo",
    update_name: "Cambio de nombre",
    call_1: "1° llamado",
    call_2: "2° llamado",
    call_3: "3° llamado",
    cancel_call: "Llamado cancelado",
    confirm_going_up: "Confirmó VOY SUBIENDO",
    mark_down: "Marcó BAJÉ (Libre)",
    handoff: "Relevo ejecutado",
    update_lunch: "Cambio de almuerzo",
    set_pointer: "Puntero movido",
    reset_shift: "Reinicio manual de turno",
    auto_reset_shift: "Reinicio automático fin de jornada",
    change_pin: "Cambio de PIN"
  });

  async function loadAuditLog() {
    const { el, clearNode } = window.ORClient;
    clearNode(els.auditList);
    els.auditList.appendChild(el("div", "helper-text", "Cargando registros..."));

    try {
      const { data, error } = await client
        .from("or_audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) throw error;
      clearNode(els.auditList);

      if (!data || data.length === 0) {
        els.auditList.appendChild(el("div", "helper-text", "Sin registros operacionales todavía."));
        return;
      }

      data.forEach((entry) => {
        const item = el("div", entry.actor_role === "admin" ? "audit-item is-admin" : "audit-item");
        const top = el("div", "audit-top");

        const actionLabel = AUDIT_LABELS[entry.action] || entry.action;
        const slotTag = entry.slot ? " · N° " + entry.slot : "";
        top.appendChild(el("span", "", actionLabel + slotTag));

        const timeStr = entry.created_at
          ? new Date(entry.created_at).toLocaleString("es-CL", {
              day: "2-digit",
              month: "2-digit",
              hour: "2-digit",
              minute: "2-digit"
            })
          : "";
        top.appendChild(el("span", "audit-time", timeStr));

        const who = entry.actor_label ? entry.actor_label + " — " : "";
        const detail = el("div", "audit-detail", who + (entry.detail || ""));

        item.appendChild(top);
        item.appendChild(detail);
        els.auditList.appendChild(item);
      });
    } catch (err) {
      clearNode(els.auditList);
      els.auditList.appendChild(
        el("div", "alert-box alert-error", "No se pudieron cargar los registros: " + (err.message || ""))
      );
    }
  }

  async function tryRestoreAdminSession() {
    try {
      const { data } = await client.auth.getSession();
      if (!data || !data.session || !data.session.user) return;
      const isAdmin = await verifyAdminAccount(data.session.user);
      if (isAdmin) {
        enterDashboard(data.session.user.email);
      }
    } catch (_err) {
      // Permanecer en pantalla de login si falla la verificación de sesión previa
    }
  }

  function init() {
    cacheDom();
    if (window.LocalDirectory) {
      window.LocalDirectory.init({
        onOpenAnexos: () => switchView("anexos")
      });
    }

    if (!window.ORClient.isConfigured()) {
      els.configWarning.classList.remove("hidden");
      els.btnLogin.disabled = true;
      return;
    }

    client = window.ORClient.createSupabaseClient();

    // Navegación menú lateral
    els.btnMenu.addEventListener("click", () => setSidebarOpen(!els.sidebar.classList.contains("open")));
    els.btnCloseSidebar.addEventListener("click", () => setSidebarOpen(false));
    els.overlay.addEventListener("click", () => setSidebarOpen(false));
    els.btnNavPabellon.addEventListener("click", () => switchView("pabellon"));
    if (els.btnNavAnexos) {
      els.btnNavAnexos.addEventListener("click", () => switchView("anexos"));
    }
    els.btnBrandHome.addEventListener("click", () => {
      if (!els.dashboard.classList.contains("hidden")) switchView("anexos");
    });
    els.btnBackAnexos.addEventListener("click", () => switchView("anexos"));

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") setSidebarOpen(false);
    });

    // Auth y acciones de Pabellón
    els.loginForm.addEventListener("submit", handleAdminLogin);
    els.btnLogout.addEventListener("click", handleLogout);
    els.callForm.addEventListener("submit", handleCallSubmit);
    els.btnCancelActiveCall.addEventListener("click", () => {
      const active = getActiveCallRow();
      if (active) cancelCall(Number(active.slot));
    });
    els.pointerSelect.addEventListener("change", handlePointerChange);

    els.btnOpenHandoff.addEventListener("click", openHandoffModal);
    els.btnHandoffCancel.addEventListener("click", () => els.handoffModal.classList.add("hidden"));
    els.btnHandoffConfirm.addEventListener("click", confirmHandoff);

    els.btnOpenReset.addEventListener("click", () => els.resetModal.classList.remove("hidden"));
    els.btnResetCancel.addEventListener("click", () => els.resetModal.classList.add("hidden"));
    els.btnResetConfirm.addEventListener("click", confirmResetShift);

    els.btnOpenPin.addEventListener("click", () => {
      els.inputNewPin.value = "";
      els.pinModal.classList.remove("hidden");
      els.inputNewPin.focus();
    });
    els.btnPinCancel.addEventListener("click", () => els.pinModal.classList.add("hidden"));
    els.pinForm.addEventListener("submit", handlePinSubmit);

    els.btnOpenAudit.addEventListener("click", () => {
      els.auditModal.classList.remove("hidden");
      loadAuditLog();
    });
    els.btnAuditRefresh.addEventListener("click", loadAuditLog);
    els.btnAuditClose.addEventListener("click", () => els.auditModal.classList.add("hidden"));

    els.btnOpenQr.addEventListener("click", () => els.qrModal.classList.remove("hidden"));
    els.btnQrClose.addEventListener("click", () => els.qrModal.classList.add("hidden"));
    els.qrModal.addEventListener("click", (ev) => {
      if (ev.target === els.qrModal) els.qrModal.classList.add("hidden");
    });

    tryRestoreAdminSession();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
