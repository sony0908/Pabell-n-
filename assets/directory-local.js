/**
 * Directorio Telefónico 100% Local (Offline) para /admin.
 * - Persistencia exclusiva en localStorage del navegador del PC.
 * - Importación y exportación de respaldos .json locales (FileReader / Blob).
 * - NUNCA envía datos a Supabase, Vercel ni GitHub.
 * - Prevención estricta de XSS: únicamente textContent (cero innerHTML).
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "or_offline_phone_directory_v1";

  let contacts = [];
  let searchQuery = "";

  const els = {};

  function cacheDom() {
    els.search = document.getElementById("dir-search");
    els.btnAdd = document.getElementById("btn-dir-add");
    els.btnImport = document.getElementById("btn-dir-import");
    els.btnExport = document.getElementById("btn-dir-export");
    els.fileInput = document.getElementById("dir-file-input");
    els.countLabel = document.getElementById("dir-count-label");
    els.list = document.getElementById("dir-list");

    els.modal = document.getElementById("dir-modal");
    els.modalTitle = document.getElementById("dir-modal-title");
    els.form = document.getElementById("dir-contact-form");
    els.inputId = document.getElementById("dir-contact-id");
    els.inputName = document.getElementById("dir-name");
    els.inputPhone = document.getElementById("dir-phone");
    els.inputArea = document.getElementById("dir-area");
    els.btnCancel = document.getElementById("btn-dir-modal-cancel");
  }

  function makeId() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return "loc-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  function normalizeContact(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name || raw.nombre || raw.titulo || "").trim().slice(0, 80);
    const phone = String(raw.phone || raw.telefono || raw.anexo || raw.numero || "").trim().slice(0, 40);
    const area = String(raw.area || raw.unidad || raw.servicio || raw.department || "").trim().slice(0, 60);
    if (!name && !phone) return null;
    return {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : makeId(),
      name: name || "Sin nombre",
      phone: phone || "Sin número",
      area
    };
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        contacts = [];
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        contacts = parsed.map(normalizeContact).filter(Boolean);
      } else {
        contacts = [];
      }
    } catch (_err) {
      contacts = [];
    }
  }

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
    } catch (_err) {
      window.ORClient.showToast("No se pudo guardar en almacenamiento local del navegador.");
    }
  }

  function render() {
    const { el, clearNode } = window.ORClient;
    const q = searchQuery.toLowerCase();

    const filtered = contacts
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.area.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es"));

    els.countLabel.textContent =
      filtered.length + " de " + contacts.length + " contacto(s) guardados localmente";

    clearNode(els.list);

    if (filtered.length === 0) {
      const msg =
        contacts.length === 0
          ? "Directorio vacío. Importa tu archivo .json local o agrega contactos."
          : "Sin coincidencias para la búsqueda.";
      els.list.appendChild(el("div", "dir-empty", msg));
      return;
    }

    filtered.forEach((contact) => {
      const item = el("div", "dir-item");

      const info = el("div", "dir-item-info");
      info.appendChild(el("div", "dir-item-name", contact.name));
      info.appendChild(el("div", "dir-item-phone", contact.phone));
      if (contact.area) {
        info.appendChild(el("div", "dir-item-area", contact.area));
      }

      const actions = el("div", "row-actions");
      const btnEdit = el("button", "btn btn-ghost btn-sm", "Editar");
      btnEdit.type = "button";
      btnEdit.addEventListener("click", () => openModal(contact));

      const btnDelete = el("button", "btn btn-ghost btn-sm", "Eliminar");
      btnDelete.type = "button";
      btnDelete.addEventListener("click", () => {
        contacts = contacts.filter((c) => c.id !== contact.id);
        saveToStorage();
        render();
        window.ORClient.showToast("Contacto eliminado del equipo");
      });

      actions.appendChild(btnEdit);
      actions.appendChild(btnDelete);

      item.appendChild(info);
      item.appendChild(actions);
      els.list.appendChild(item);
    });
  }

  function openModal(contact) {
    if (contact) {
      els.modalTitle.textContent = "Editar contacto local";
      els.inputId.value = contact.id;
      els.inputName.value = contact.name;
      els.inputPhone.value = contact.phone;
      els.inputArea.value = contact.area || "";
    } else {
      els.modalTitle.textContent = "Nuevo contacto local";
      els.inputId.value = "";
      els.inputName.value = "";
      els.inputPhone.value = "";
      els.inputArea.value = "";
    }
    els.modal.classList.remove("hidden");
    els.inputName.focus();
  }

  function closeModal() {
    els.modal.classList.add("hidden");
  }

  function handleSaveContact(ev) {
    ev.preventDefault();
    const id = els.inputId.value.trim();
    const normalized = normalizeContact({
      id: id || undefined,
      name: els.inputName.value,
      phone: els.inputPhone.value,
      area: els.inputArea.value
    });

    if (!normalized) return;

    if (id) {
      contacts = contacts.map((c) => (c.id === id ? normalized : c));
    } else {
      contacts.push(normalized);
    }

    saveToStorage();
    render();
    closeModal();
    window.ORClient.showToast("Contacto guardado localmente");
  }

  function handleExportJson() {
    const payload = {
      exported_at: new Date().toISOString(),
      local_only: true,
      contacts
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = "directorio-pabellon-" + dateStamp + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.ORClient.showToast("Respaldo .json exportado localmente");
  }

  function handleImportFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const rawList = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.contacts)
          ? parsed.contacts
          : Array.isArray(parsed.directorio)
          ? parsed.directorio
          : null;

        if (!rawList) {
          throw new Error("El archivo JSON debe ser una lista de contactos o contener { contacts: [...] }.");
        }

        const imported = rawList.map(normalizeContact).filter(Boolean);
        if (imported.length === 0) {
          throw new Error("No se encontraron contactos válidos en el archivo.");
        }

        contacts = imported;
        saveToStorage();
        render();
        window.ORClient.showToast("Importados " + imported.length + " contactos (100% local)");
      } catch (err) {
        window.ORClient.showToast(err.message || "Archivo JSON inválido");
      }
    };
    reader.readAsText(file, "UTF-8");
  }

  function init() {
    cacheDom();
    if (!els.list) return;

    loadFromStorage();
    render();

    els.search.addEventListener("input", () => {
      searchQuery = els.search.value.trim();
      render();
    });
    els.btnAdd.addEventListener("click", () => openModal(null));
    els.btnCancel.addEventListener("click", closeModal);
    els.form.addEventListener("submit", handleSaveContact);
    els.btnExport.addEventListener("click", handleExportJson);
    els.btnImport.addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", handleImportFile);
  }

  global.LocalDirectory = Object.freeze({ init });
})(window);
