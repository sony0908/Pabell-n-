/**
 * Vista Salas (/salas) — Interfaz dedicada por sala:
 * - Salas de Ecografía (Eco 3, Eco 2 Pediátrica, etc.): Buscador de Anexos 100% local.
 * - Sala de Scaner (SCANER): Calculadoras clínicas (TFG, Contraste + Simulador, Dosis Efectiva).
 * - Otras salas (Rayos 3–5, Admisión, etc.): Estación limpia conectada a avisos.
 * - Dock flotante estilo Facebook para Avisos entre Salas siempre disponible.
 * - Sin acceso a /admin ni a Gestión de Pabellón.
 */
(function () {
  "use strict";

  function isEcoRoom(code) {
    if (!code) return false;
    return code === "ECO_3" || code === "ECO_2_PED" || code.indexOf("ECO") === 0;
  }

  function isRayosRoom(code) {
    if (!code) return false;
    return code.indexOf("RAYOS") === 0 || code === "RX";
  }

  async function init() {
    const sidebar = document.getElementById("sidebar");
    const overlay = document.getElementById("overlay");
    const btnMenu = document.getElementById("btnMenu");
    const btnConfig = document.getElementById("btnConfig");
    const btnCloseSidebar = document.getElementById("btnCloseSidebar");
    const topbarBrand = document.getElementById("salas-topbar-brand");
    const footerEl = document.getElementById("salas-footer");

    const viewUnlinked = document.getElementById("view-salas-unlinked");
    const viewAnexos = document.getElementById("view-anexos");
    const viewScaner = document.getElementById("view-scaner");
    const viewRayos = document.getElementById("view-rayos");
    const viewGeneric = document.getElementById("view-room-generic");
    const genericTitle = document.getElementById("generic-room-title");
    const btnOpenDock = document.getElementById("btnOpenDockFromStage");

    let directoryInitialized = false;
    let scanerInstance = null;
    let rayosInstance = null;
    let dockInstance = null;

    const setSidebar = (open) => {
      sidebar.classList.toggle("open", open);
      overlay.classList.toggle("open", open);
    };

    btnMenu.addEventListener("click", () => setSidebar(!sidebar.classList.contains("open")));
    btnCloseSidebar.addEventListener("click", () => setSidebar(false));
    overlay.addEventListener("click", () => setSidebar(false));
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") setSidebar(false);
    });

    if (btnOpenDock) {
      btnOpenDock.addEventListener("click", () => {
        if (dockInstance && typeof dockInstance.open === "function") {
          dockInstance.open();
        }
      });
    }

    function applyRoomInterface(room) {
      setSidebar(false);

      viewUnlinked.classList.add("hidden");
      viewAnexos.classList.add("hidden");
      viewScaner.classList.add("hidden");
      viewRayos.classList.add("hidden");
      viewGeneric.classList.add("hidden");
      btnMenu.classList.add("hidden");
      btnConfig.classList.add("hidden");

      const code = room && room.room_code ? String(room.room_code).toUpperCase() : "";
      const name = room && room.room_name ? String(room.room_name) : "";

      if (code !== "SCANER" && scanerInstance) {
        scanerInstance.destroy();
        scanerInstance = null;
      }

      if (!isRayosRoom(code) && rayosInstance) {
        rayosInstance.destroy();
        rayosInstance = null;
      }

      if (!room) {
        viewUnlinked.classList.remove("hidden");
        topbarBrand.textContent = "Imagenología — Salas";
        document.title = "Imagenología — Salas";
        footerEl.textContent = "Imagenología HLF · Estación de sala en tiempo real";
        return;
      }

      if (code === "SCANER") {
        viewScaner.classList.remove("hidden");
        topbarBrand.textContent = "Imagenología · " + name;
        document.title = name + " — Imagenología";
        footerEl.textContent = "Herramientas clínicas locales · Los datos del paciente nunca se envían ni se guardan";
        if (!scanerInstance && window.ScanerTools) {
          scanerInstance = window.ScanerTools.mount(viewScaner);
        }
        return;
      }

      if (isRayosRoom(code)) {
        viewRayos.classList.remove("hidden");
        topbarBrand.textContent = "Imagenología · " + name;
        document.title = name + " — Guía de Rayos";
        footerEl.textContent = "Guía de Rayos local y editable · Exportable en JSON entre salas";
        if (!rayosInstance && window.RayosGuide) {
          rayosInstance = window.RayosGuide.mount(viewRayos);
        }
        return;
      }

      if (isEcoRoom(code)) {
        if (!directoryInitialized && window.LocalDirectory) {
          window.LocalDirectory.init({ onOpenAnexos: () => setSidebar(false) });
          directoryInitialized = true;
        }
        viewAnexos.classList.remove("hidden");
        btnMenu.classList.remove("hidden");
        btnConfig.classList.remove("hidden");
        topbarBrand.textContent = "Anexos · " + name;
        document.title = name + " — Anexos Imagenología";
        footerEl.textContent = "Guardado local · Los cambios de anexos se conservan en este navegador";
        return;
      }

      // Admisión u otras salas futuras sin Anexos
      viewGeneric.classList.remove("hidden");
      genericTitle.textContent = name || "Sala";
      topbarBrand.textContent = "Imagenología · " + (name || "Sala");
      document.title = (name || "Sala") + " — Imagenología";
      footerEl.textContent = "Imagenología HLF · " + (name || "Sala") + " en tiempo real";
    }

    // Estado inicial antes de confirmar sesión/sala
    applyRoomInterface(null);

    if (!window.ORClient || !window.ORClient.isConfigured()) return;

    const client = window.ORClient.createSupabaseClient();

    try {
      const { data } = await client.auth.getSession();
      if (!data || !data.session) {
        await client.auth.signInAnonymously();
      }
    } catch (_err) {
      window.ORClient.showToast("No se pudo iniciar sesión para avisos de salas.");
      return;
    }

    if (window.RoomsDock) {
      dockInstance = window.RoomsDock.mount({
        client,
        mode: "room",
        onRoomChange: applyRoomInterface
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
