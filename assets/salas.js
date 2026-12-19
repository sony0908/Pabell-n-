/**
 * Vista Salas (/salas) — Para los PCs de cada sala (Scaner, Rayos 3–5, Eco 3, Eco 2 Pediátrica, Thalamus).
 * - Buscador de Anexos 100% local + Dock flotante estilo Facebook para Avisos entre Salas.
 * - Sin acceso a /admin ni a Gestión de Pabellón.
 */
(function () {
  "use strict";

  async function init() {
    const sidebar = document.getElementById("sidebar");
    const overlay = document.getElementById("overlay");
    const btnMenu = document.getElementById("btnMenu");
    const btnCloseSidebar = document.getElementById("btnCloseSidebar");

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

    if (window.LocalDirectory) {
      window.LocalDirectory.init({ onOpenAnexos: () => setSidebar(false) });
    }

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
      window.RoomsDock.mount({ client, mode: "room" });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
