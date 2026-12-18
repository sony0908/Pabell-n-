/**
 * Buscador de Anexos 100% Local (Offline) para /admin.
 * - Compatible con el formato JSON de Buscador-de-Anexos (secciones, apodos, rangos de camas y favoritos).
 * - Persistencia exclusiva en localStorage (clave anexos_data_v2).
 * - Cero números hardcodeados en el repositorio y cero envíos a Supabase/GitHub.
 * - Renderizado seguro exclusivamente con createElement y textContent.
 */
(function (global) {
  "use strict";

  const KEY = "anexos_data_v2";
  let data = [];
  let onOpenAnexosCallback = null;

  const els = {};

  function cacheDom() {
    els.search = document.getElementById("search");
    els.results = document.getElementById("results");
    els.sideSections = document.getElementById("sideSections");
    els.configSection = document.getElementById("config");
    els.btnConfig = document.getElementById("btnConfig");
    els.cfgList = document.getElementById("cfgList");
    els.btnAddSection = document.getElementById("btnAddSection");
    els.btnSaveConfig = document.getElementById("btnSaveConfig");
    els.btnExportJson = document.getElementById("btnExportJson");
    els.btnImportJson = document.getElementById("btnImportJson");
    els.importFile = document.getElementById("importFile");
    els.btnClearLocal = document.getElementById("btnClearLocal");
  }

  function normalizeItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name || raw.nombre || "").trim();
    const nums = String(raw.nums || raw.telefono || raw.anexo || raw.phone || "").trim();
    const alias = String(raw.alias || raw.apodos || "").trim();
    const range = String(raw.range || raw.rango || "").trim();
    if (!name && !nums) return null;
    return {
      name: name || "Sin nombre",
      nums,
      alias,
      range,
      fav: Boolean(raw.fav)
    };
  }

  function normalizeDataset(raw) {
    if (!Array.isArray(raw)) return [];
    // Formato estándar: [{ section: "...", items: [...] }]
    if (raw.length > 0 && raw[0] && Array.isArray(raw[0].items)) {
      return raw
        .map((sec) => ({
          section: String(sec.section || sec.seccion || "General").trim() || "General",
          items: Array.isArray(sec.items) ? sec.items.map(normalizeItem).filter(Boolean) : []
        }))
        .filter((sec) => sec.section);
    }
    // Compatibilidad con lista plana [{ name, phone, area }]
    const grouped = new Map();
    raw.forEach((entry) => {
      const area = String((entry && (entry.area || entry.unidad || entry.section)) || "General").trim() || "General";
      const item = normalizeItem(entry);
      if (!item) return;
      if (!grouped.has(area)) grouped.set(area, []);
      grouped.get(area).push(item);
    });
    return Array.from(grouped.entries()).map(([section, items]) => ({ section, items }));
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) {
        data = [];
        return;
      }
      data = normalizeDataset(JSON.parse(raw));
    } catch (_err) {
      data = [];
    }
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (_err) {
      window.ORClient.showToast("No se pudo guardar en el navegador.");
    }
  }

  function splitNums(it) {
    return String(it.nums || "")
      .split(/[\s]*\/[\s]*|[–]|,/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function itemRanges(it) {
    const r = [];
    if (it.range && /^\s*\d{1,4}\s*[-–]\s*\d{1,4}\s*$/.test(it.range)) {
      const m = it.range.match(/(\d{1,4})\s*[-–]\s*(\d{1,4})/);
      r.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
    }
    const matches = String(it.name || "").matchAll(/(\d{1,4})\s*(?:-|–)\s*(\d{1,4})/g);
    for (const m of matches) {
      r.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
    }
    return r;
  }

  function itemAliases(it) {
    return String(it.alias || "")
      .toLowerCase()
      .split(/[\s,;]+/)
      .filter(Boolean);
  }

  function matchesItem(it, lq) {
    if (!lq) return true;
    const name = String(it.name || "").toLowerCase();
    const nums = String(it.nums || "").toLowerCase();
    const aliases = itemAliases(it);
    const ranges = itemRanges(it);
    let hayNumerico = false;
    const words = lq.split(/[\s,/;]+/).filter(Boolean);

    for (const w of words) {
      if (
        aliases.length &&
        (aliases.includes(w) ||
          aliases.some((a) => {
            const m = w.match(/^(.+?)[-–]\d{1,4}$/);
            return m && a === m[1];
          }))
      ) {
        hayNumerico = true;
        continue;
      }
      const m = w.match(/^(\d{1,4})(?:[-–](\d{1,4}))?$/);
      if (m) {
        hayNumerico = true;
        const n = parseInt(m[1], 10);
        const okNum =
          (w.length >= 4 && (nums.includes(w.replace(/^0+(?=\d)/, "")) || name.includes(w))) ||
          ranges.some((r) => n >= r[0] && n <= r[1]);
        if (!okNum) return false;
      } else if (!name.includes(w) && !nums.includes(w) && !aliases.some((a) => a.includes(w))) {
        return false;
      }
    }
    return (
      hayNumerico ||
      words.every((w) => name.includes(w) || nums.includes(w) || aliases.some((a) => a.includes(w)))
    );
  }

  /**
   * Resaltado seguro con <mark> usando nodos de texto (sin insertar HTML crudo).
   */
  function appendHighlightedText(parent, text, query) {
    const str = String(text || "");
    if (!query) {
      parent.appendChild(document.createTextNode(str));
      return;
    }
    try {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp("(" + escaped + ")", "gi");
      const parts = str.split(regex);
      parts.forEach((part, idx) => {
        if (!part) return;
        if (idx % 2 === 1) {
          const mark = document.createElement("mark");
          mark.textContent = part;
          parent.appendChild(mark);
        } else {
          parent.appendChild(document.createTextNode(part));
        }
      });
    } catch (_err) {
      parent.appendChild(document.createTextNode(str));
    }
  }

  function buildAnexoCard(it, q, sectionName, idx) {
    const { el } = window.ORClient;
    const card = el("div", it.fav ? "anexo-card fav" : "anexo-card");

    const body = el("div", "body");
    const nameDiv = el("div", "name");
    appendHighlightedText(nameDiv, it.name, q);
    body.appendChild(nameDiv);

    if (it.alias) {
      const aliasDiv = el("div", "alias");
      appendHighlightedText(aliasDiv, it.alias, q);
      body.appendChild(aliasDiv);
    }

    const numsWrap = el("div", "nums");
    splitNums(it).forEach((n) => {
      const span = el("span", "num");
      appendHighlightedText(span, n, q);
      numsWrap.appendChild(span);
    });

    const starBtn = el("button", "star", it.fav ? "★" : "☆");
    starBtn.type = "button";
    starBtn.title = it.fav ? "Quitar de favoritos" : "Agregar a favoritos";
    starBtn.addEventListener("click", () => toggleFav(sectionName, idx));

    card.appendChild(body);
    card.appendChild(numsWrap);
    card.appendChild(starBtn);
    return card;
  }

  function renderSidebar() {
    const { el, clearNode } = window.ORClient;
    clearNode(els.sideSections);

    if (data.length === 0) {
      const hint = el("div", "helper-text", "Sin anexos cargados aún. Importa tu archivo anexos.json en ⚙️.");
      els.sideSections.appendChild(hint);
      return;
    }

    data.forEach((sec) => {
      const block = el("div", "sec-block");

      const headBtn = el("button", "sec-head");
      headBtn.type = "button";
      headBtn.appendChild(document.createTextNode(sec.section + " "));
      headBtn.appendChild(el("span", "arrow", "▶"));
      headBtn.addEventListener("click", () => block.classList.toggle("open"));

      const itemsWrap = el("div", "sec-items");
      sec.items.forEach((it) => {
        const row = el("div", "side-item");
        const left = el("div");
        left.appendChild(el("div", "", it.name));
        if (it.alias) {
          left.appendChild(el("div", "alias", it.alias));
        }
        const right = el("div", "nums", splitNums(it).join(" · "));

        row.appendChild(left);
        row.appendChild(right);
        row.addEventListener("click", () => {
          if (onOpenAnexosCallback) onOpenAnexosCallback();
          els.search.value = it.name;
          render();
          els.search.focus();
        });
        itemsWrap.appendChild(row);
      });

      block.appendChild(headBtn);
      block.appendChild(itemsWrap);
      els.sideSections.appendChild(block);
    });
  }

  function render() {
    const { el, clearNode } = window.ORClient;
    const q = els.search ? els.search.value.trim() : "";
    const lq = q.toLowerCase();

    clearNode(els.results);

    if (data.length === 0) {
      const empty = el("div", "empty-box");
      empty.appendChild(
        el(
          "div",
          "",
          "Tu directorio local de anexos está vacío (por privacidad, ningún teléfono se sube a GitHub ni Supabase)."
        )
      );
      const actions = el("div", "actions");
      const btnImp = el("button", "btn btn-primary", "⬆️ Importar anexos.json local");
      btnImp.type = "button";
      btnImp.addEventListener("click", () => els.importFile.click());

      const btnCfg = el("button", "btn btn-secondary", "⚙️ Agregar anexos manualmente");
      btnCfg.type = "button";
      btnCfg.addEventListener("click", () => toggleConfig(true));

      actions.appendChild(btnImp);
      actions.appendChild(btnCfg);
      empty.appendChild(actions);
      els.results.appendChild(empty);
      renderSidebar();
      return;
    }

    let found = 0;
    const favCards = [];
    const sectionBlocks = [];

    data.forEach((sec) => {
      const matched = sec.items
        .map((it, idx) => ({ it, idx }))
        .filter((x) => matchesItem(x.it, lq));
      if (!matched.length) return;

      found += matched.length;
      const cardsGrid = el("div", "cards");
      matched.forEach(({ it, idx }) => {
        if (it.fav) {
          favCards.push(buildAnexoCard(it, q, sec.section, idx));
        }
        cardsGrid.appendChild(buildAnexoCard(it, q, sec.section, idx));
      });
      sectionBlocks.push(cardsGrid);
    });

    if (found === 0) {
      const empty = el("div", "empty-box");
      empty.appendChild(el("div", "", "🔍 Sin resultados para “" + q + "”"));
      els.results.appendChild(empty);
    } else {
      if (favCards.length > 0) {
        els.results.appendChild(el("div", "fav-title", "⭐ Favoritos"));
        const favGrid = el("div", "cards");
        favCards.forEach((c) => favGrid.appendChild(c));
        els.results.appendChild(favGrid);
        els.results.appendChild(el("div", "fav-title", "Resultados"));
      }
      sectionBlocks.forEach((grid) => els.results.appendChild(grid));
    }

    renderSidebar();
  }

  function toggleFav(sectionName, idx) {
    const sec = data.find((s) => s.section === sectionName);
    if (!sec || !sec.items[idx]) return;
    sec.items[idx].fav = !sec.items[idx].fav;
    persist();
    render();
    if (els.configSection.classList.contains("open")) renderConfig();
  }

  function collectConfigInputs() {
    data.forEach((sec, si) => {
      sec.items.forEach((it, ii) => {
        const n = document.getElementById("cfg-n-" + si + "-" + ii);
        const v = document.getElementById("cfg-v-" + si + "-" + ii);
        const a = document.getElementById("cfg-a-" + si + "-" + ii);
        const r = document.getElementById("cfg-r-" + si + "-" + ii);
        if (n) it.name = n.value;
        if (v) it.nums = v.value;
        if (a) it.alias = a.value;
        if (r) it.range = r.value;
      });
    });
  }

  function renderConfig() {
    const { el, clearNode } = window.ORClient;
    clearNode(els.cfgList);

    data.forEach((sec, si) => {
      const box = el("div", "cfg-section");
      const h3 = el("h3");
      h3.appendChild(document.createTextNode(sec.section));

      const delSecBtn = el("button", "mini del", "🗑 Eliminar sección");
      delSecBtn.type = "button";
      delSecBtn.addEventListener("click", () => {
        if (!global.confirm('¿Eliminar la sección "' + sec.section + '" y todos sus anexos?')) return;
        collectConfigInputs();
        data.splice(si, 1);
        persist();
        renderConfig();
        render();
      });
      h3.appendChild(delSecBtn);
      box.appendChild(h3);

      sec.items.forEach((it, ii) => {
        const row = el("div", "cfg-row");

        const favBtn = el("button", "mini fav", it.fav ? "★" : "☆");
        favBtn.type = "button";
        favBtn.title = "Favorito";
        favBtn.addEventListener("click", () => {
          collectConfigInputs();
          data[si].items[ii].fav = !data[si].items[ii].fav;
          persist();
          renderConfig();
          render();
        });

        const inName = el("input", "in-name");
        inName.type = "text";
        inName.id = "cfg-n-" + si + "-" + ii;
        inName.value = it.name || "";
        inName.placeholder = "Nombre";

        const inNums = el("input", "in-nums");
        inNums.type = "text";
        inNums.id = "cfg-v-" + si + "-" + ii;
        inNums.value = it.nums || "";
        inNums.placeholder = "Anexos";

        const inAlias = el("input", "in-alias");
        inAlias.type = "text";
        inAlias.id = "cfg-a-" + si + "-" + ii;
        inAlias.value = it.alias || "";
        inAlias.placeholder = "Formas de encontrarlo";

        const inRange = el("input", "in-range");
        inRange.type = "text";
        inRange.id = "cfg-r-" + si + "-" + ii;
        inRange.value = it.range || "";
        inRange.placeholder = "Rango camas";

        const delItemBtn = el("button", "mini del", "✕");
        delItemBtn.type = "button";
        delItemBtn.addEventListener("click", () => {
          collectConfigInputs();
          data[si].items.splice(ii, 1);
          persist();
          renderConfig();
          render();
        });

        row.appendChild(favBtn);
        row.appendChild(inName);
        row.appendChild(inNums);
        row.appendChild(inAlias);
        row.appendChild(inRange);
        row.appendChild(delItemBtn);
        box.appendChild(row);
      });

      const addRow = el("div", "cfg-row");
      const addItemBtn = el("button", "mini add", "➕ Agregar anexo");
      addItemBtn.type = "button";
      addItemBtn.addEventListener("click", () => {
        collectConfigInputs();
        data[si].items.push({ name: "Nuevo anexo", nums: "", alias: "", range: "", fav: false });
        persist();
        renderConfig();
        render();
      });
      addRow.appendChild(addItemBtn);
      box.appendChild(addRow);

      els.cfgList.appendChild(box);
    });
  }

  function toggleConfig(forceOpen) {
    if (onOpenAnexosCallback) onOpenAnexosCallback();
    const shouldOpen = typeof forceOpen === "boolean" ? forceOpen : !els.configSection.classList.contains("open");
    els.configSection.classList.toggle("open", shouldOpen);
    els.btnConfig.classList.toggle("spin", shouldOpen);
    if (shouldOpen) {
      renderConfig();
      els.configSection.scrollIntoView({ behavior: "smooth" });
    }
  }

  function exportJson() {
    if (els.configSection.classList.contains("open")) collectConfigInputs();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "anexos.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.ORClient.showToast("Respaldo anexos.json exportado localmente");
  }

  function importJson(ev) {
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
          : null;
        if (!rawList) throw new Error("Formato JSON no reconocido.");

        const normalized = normalizeDataset(rawList);
        if (normalized.length === 0) throw new Error("El archivo JSON no contiene anexos válidos.");

        data = normalized;
        persist();
        if (els.configSection.classList.contains("open")) renderConfig();
        render();
        window.ORClient.showToast("Directorio importado (100% local)");
      } catch (err) {
        window.ORClient.showToast(err.message || "Archivo JSON inválido");
      }
    };
    reader.readAsText(file, "UTF-8");
  }

  function init(options) {
    onOpenAnexosCallback = options && typeof options.onOpenAnexos === "function" ? options.onOpenAnexos : null;
    cacheDom();
    if (!els.results) return;

    load();
    render();

    els.search.addEventListener("input", render);
    els.btnConfig.addEventListener("click", () => toggleConfig());
    els.btnAddSection.addEventListener("click", () => {
      collectConfigInputs();
      const name = global.prompt("Nombre de la nueva sección:");
      if (!name || !name.trim()) return;
      data.push({ section: name.trim(), items: [] });
      persist();
      renderConfig();
      render();
    });
    els.btnSaveConfig.addEventListener("click", () => {
      collectConfigInputs();
      persist();
      render();
      renderConfig();
      window.ORClient.showToast("Cambios guardados localmente");
    });
    els.btnExportJson.addEventListener("click", exportJson);
    els.btnImportJson.addEventListener("click", () => els.importFile.click());
    els.importFile.addEventListener("change", importJson);
    els.btnClearLocal.addEventListener("click", () => {
      if (!global.confirm("¿Vaciar todo el directorio local de este navegador?")) return;
      data = [];
      persist();
      renderConfig();
      render();
      window.ORClient.showToast("Directorio local vaciado");
    });
  }

  global.LocalDirectory = Object.freeze({ init, toggleConfig });
})(window);
