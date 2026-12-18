/**
 * Vista Administrador (/admin) — PC.
 * - Auth Email/Password + verificación en tabla public.admin_users.
 * - Monitor en tiempo real (cupos 1–5 regulares + 6 SOS).
 * - Botón dinámico: Primer llamado -> Segundo llamado -> Tercer llamado.
 * - Edición de almuerzos, relevos, ajuste de puntero y reinicio de turno.
 * - Prevención estricta de XSS: únicamente textContent (cero innerHTML).
 */
(function () {
  "use strict";

  let client = null;
  let realtimeSub = null;
  let boardSlots = [];
  let boardState = null;

  const els = {};

  function cacheDom() {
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

    if (boardState) {
      els.pointerSelect.value = String(boardState.next_pointer);
    }

    // 1. Consola de llamado dinámico (1° -> 2° -> 3° llamado)
    els.btnDynamicCall.className = "btn btn-lg";
    if (activeCall) {
      const slotLabel = activeCall.slot === 6 ? "Cupo 6 (SOS)" : "Cupo " + activeCall.slot;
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
          "Cupo 6 (SOS) — " + ((suggestedRow && suggestedRow.tech_name) || "Sin asignar");
        els.btnDynamicCall.classList.add("btn-warning");
        els.btnDynamicCall.textContent = "Primer llamado (SOS)";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "Cupos 1–5 ocupados: se asignará automáticamente el cupo 6 (SOS).";
      } else if (suggestedSlot) {
        els.suggestedDisplay.textContent =
          "Cupo " + suggestedSlot + " — " + ((suggestedRow && suggestedRow.tech_name) || "Sin asignar");
        els.btnDynamicCall.classList.add("btn-primary");
        els.btnDynamicCall.textContent = "Primer llamado";
        els.btnDynamicCall.disabled = false;
        els.activeCallHint.textContent =
          "Al emitir el Primer llamado, el puntero avanzará automáticamente al siguiente cupo (1→2→3→4→5→1).";
      } else {
        els.suggestedDisplay.textContent = "Todos los cupos (1–6) ocupados";
        els.btnDynamicCall.classList.add("btn-secondary");
        els.btnDynamicCall.textContent = "Sin cupos libres";
        els.btnDynamicCall.disabled = true;
        els.activeCallHint.textContent = "Espera a que un tecnólogo marque BAJÉ o ejecuta un relevo.";
      }
    }

    // 2. Tabla en vivo de cupos 1–6 (estrictamente textContent)
    clearNode(els.tbody);
    boardSlots.forEach((row) => {
      const slotNum = Number(row.slot);
      const isSos = slotNum === 6;

      const tr = el("tr");
      if (row.status === "llamado") tr.classList.add("row-llamado");
      if (isSos) tr.classList.add("row-sos");

      // Columna Cupo
      const tdSlot = el("td");
      const slotWrap = el("div", "row-actions");
      slotWrap.appendChild(el("strong", "", isSos ? "6 (SOS)" : String(slotNum)));
      if (!activeCall && suggestedSlot === slotNum) {
        slotWrap.appendChild(el("span", "badge badge-next", "Próximo"));
      }
      tdSlot.appendChild(slotWrap);

      // Columna Tecnólogo
      const tdName = el(
        "td",
        row.tech_name ? "slot-name" : "slot-name is-empty",
        row.tech_name || "Sin asignar"
      );

      // Columna Estado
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

      // Columna Cirugía
      const tdSurgery = el("td", "", row.surgery || "—");

      // Columna Almuerzo (editable por Admin para cualquier cupo)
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

      // Columna Acciones rápidas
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
    els.connPill.classList.remove("hidden");
    els.adminEmailLabel.textContent = email || "";
    els.adminEmailLabel.classList.remove("hidden");
    els.btnLogout.classList.remove("hidden");

    if (realtimeSub) realtimeSub.destroy();
    realtimeSub = window.ORClient.subscribeRealtime(client, {
      onSync: ({ slots, state }) => {
        boardSlots = slots;
        boardState = state;
        renderDashboard();
      },
      onStatusChange: (isOnline) => {
        window.ORClient.updateConnectionPill(els.connPill, els.connText, isOnline);
      }
    });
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
    await client.auth.signOut();
    els.dashboard.classList.add("hidden");
    els.connPill.classList.add("hidden");
    els.adminEmailLabel.classList.add("hidden");
    els.btnLogout.classList.add("hidden");
    els.loginView.classList.remove("hidden");
    window.ORClient.updateConnectionPill(els.connPill, els.connText, false);
  }

  async function handleCallSubmit(ev) {
    ev.preventDefault();
    const surgery = els.inputSurgery.value.trim();
    if (!surgery) {
      window.ORClient.showToast("Ingresa la descripción operacional de la cirugía.");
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

      if (data && data.action === "escalated") {
        window.ORClient.showToast(
          window.ORClient.formatCallOrdinal(data.call_level) + " enviado al Cupo " + data.slot
        );
      } else if (data && data.action === "called") {
        window.ORClient.showToast("Primer llamado enviado al Cupo " + data.slot);
      }
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al emitir llamado");
    } finally {
      renderDashboard();
    }
  }

  async function cancelCall(slot) {
    try {
      const { error } = await client.rpc("rpc_admin_cancel_call", { p_slot: slot });
      if (error) throw error;
      els.inputSurgery.value = "";
      window.ORClient.showToast("Llamado cancelado (Cupo " + slot + " Libre)");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al cancelar llamado");
    }
  }

  async function markGoingUp(slot) {
    try {
      const { error } = await client.rpc("rpc_tech_confirm_going_up", { p_slot: slot });
      if (error) throw error;
      els.inputSurgery.value = "";
      window.ORClient.showToast("Cupo " + slot + " marcado en pabellón");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al confirmar");
    }
  }

  async function markDown(slot) {
    try {
      const { error } = await client.rpc("rpc_tech_mark_down", { p_slot: slot });
      if (error) throw error;
      window.ORClient.showToast("Cupo " + slot + " vuelto a Libre");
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
      window.ORClient.showToast("Almuerzo actualizado para Cupo " + slot);
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al actualizar almuerzo");
    }
  }

  async function handlePointerChange() {
    const ptr = Number(els.pointerSelect.value);
    try {
      const { error } = await client.rpc("rpc_admin_set_pointer", { p_pointer: ptr });
      if (error) throw error;
      window.ORClient.showToast("Puntero fijado en Cupo " + ptr);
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
      window.ORClient.showToast("Se requiere al menos un cupo en pabellón y un cupo Libre para relevar.");
      return;
    }

    occupied.forEach((s) => {
      const label =
        "Cupo " + s.slot + (s.slot === 6 ? " (SOS)" : "") + " — " + (s.tech_name || "Sin asignar") +
        (s.surgery ? " (" + s.surgery + ")" : "");
      const opt = el("option", "", label);
      opt.value = String(s.slot);
      els.handoffFrom.appendChild(opt);
    });

    free.forEach((s) => {
      const label =
        "Cupo " + s.slot + (s.slot === 6 ? " (SOS)" : "") + " — " + (s.tech_name || "Sin asignar");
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
      window.ORClient.showToast("Relevo ejecutado: Cupo " + toSlot + " relevó a Cupo " + fromSlot);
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
      window.ORClient.showToast("Turno reiniciado correctamente");
    } catch (err) {
      window.ORClient.showToast(err.message || "Error al reiniciar turno");
    } finally {
      els.btnResetConfirm.disabled = false;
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
      window.LocalDirectory.init();
    }

    if (!window.ORClient.isConfigured()) {
      els.configWarning.classList.remove("hidden");
      els.btnLogin.disabled = true;
      return;
    }

    client = window.ORClient.createSupabaseClient();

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

    tryRestoreAdminSession();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
