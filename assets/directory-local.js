/**
 * Buscador de Anexos Imagenología para /admin.
 * - Conserva todas las secciones originales (Imagenología, Urgencia Adulto, Urgencia Pediátrica,
 *   Recuperación, Apoyo, Segundo Piso, Tercer Piso y Cuarto Piso) en el buscador y menú lateral.
 * - Guardado local en localStorage (anexos_data_v2) + Exportar / Importar JSON.
 * - Renderizado seguro exclusivamente con createElement y textContent.
 */
(function (global) {
  "use strict";

  const DEFAULT_DATA = [
    {
      section: "Imagenología",
      items: [
        { name: "Ecografía 3", nums: "221650" },
        { name: "Eco PED", nums: "221367" },
        { name: "TC", nums: "221306" },
        { name: "Procedimientos", nums: "281881" },
        { name: "Admisión Imágenes", nums: "221382 / 221336" },
        { name: "Secretaría Imagen", nums: "221395" },
        { name: "TM jefe", nums: "221597" },
        { name: "TM Ris-Pacs / Calidad", nums: "221653" },
        { name: "Radiólogo", nums: "281883" },
        { name: "TC urgencia Sótano del Río", nums: "262651 / 262466" },
        { name: "TC Padre Hurtado", nums: "260511 / 9225760509" },
        { name: "Hospital Luis Tisné", nums: "9225688270" },
        { name: "Celular de Turno TM", nums: "9 7708 8529" }
      ]
    },
    {
      section: "Urgencia Adulto",
      items: [
        { name: "Reanimador", nums: "281636" },
        { name: "Sala Verde", nums: "221231" },
        { name: "Sala Azul / Poli Médico", nums: "221596" },
        { name: "Sala Blanca", nums: "281625" },
        { name: "Box reparatorio / OH", nums: "221711" },
        { name: "Triage", nums: "221860 – 222184 – 221328" },
        { name: "Box cirugía y Trauma", nums: "221233 – 281657" },
        { name: "UHT", nums: "221517 / 221507" },
        { name: "Urgencia Maternidad", nums: "221851 / 221468" },
        { name: "Médico jefe de turno", nums: "9 2247 2252" }
      ]
    },
    {
      section: "Urgencia Pediátrica",
      items: [
        { name: "Reanimador", nums: "221230" },
        { name: "Triage", nums: "221364" },
        { name: "Trauma", nums: "221663 – 221519" },
        { name: "Hospitalización", nums: "221633" },
        { name: "Sala tratamiento", nums: "221633" }
      ]
    },
    {
      section: "Recuperación",
      items: [
        { name: "Recuperación Central", nums: "221481", alias: "R1", range: "" },
        { name: "Recuperación Ambulatoria", nums: "221409", alias: "R2", range: "" },
        { name: "Recuperación Ginecológica", nums: "221535-221544", alias: "R3", range: "" }
      ]
    },
    {
      section: "Apoyo",
      items: [
        { name: "Toma de muestra", nums: "220615" },
        { name: "Laboratorio", nums: "221615" },
        { name: "Salud Mental", nums: "221452" },
        { name: "UMT", nums: "221290" },
        { name: "GES Mama", nums: "221872" },
        { name: "Atención Inmediata", nums: "221483" },
        { name: "Operaciones", nums: "221509 / 221300" },
        { name: "Solicitud de ambulancia", nums: "2211345" },
        { name: "Seguridad Emergencias", nums: "221391" },
        { name: "CCTV", nums: "221607" },
        { name: "Aseo", nums: "26119820-26" },
        { name: "Ropería", nums: "26119837" },
        { name: "Abastecimiento", nums: "221552" },
        { name: "Informática", nums: "221550" },
        { name: "CAU", nums: "221390" },
        { name: "CAU entrega de alimentos", nums: "221683" },
        { name: "OIRS hall central", nums: "221299" },
        { name: "Equipos médicos", nums: "221294" },
        { name: "Mantención", nums: "221398 / 221392" },
        { name: "CAIF", nums: "221252" },
        { name: "Transporte", nums: "221362" },
        { name: "Endoscopia", nums: "221526" },
        { name: "Oftalmología", nums: "221718 / 221385 / 221380" },
        { name: "Hofter", nums: "221717" },
        { name: "Electroencefalograma", nums: "221242" },
        { name: "Electrocardiograma", nums: "221717-19" },
        { name: "Otorrino", nums: "221402" },
        { name: "Broncoscopia", nums: "221265" },
        { name: "Neurología", nums: "221298" },
        { name: "Fibrobroncoscopia", nums: "221708" },
        { name: "Hospital de día", nums: "221514" },
        { name: "Hosp. Domiciliaria", nums: "221704" },
        { name: "Psiquiatría", nums: "221743" },
        { name: "HELO", nums: "281594" },
        { name: "PRE ALTA", nums: "221326" }
      ]
    },
    {
      section: "Segundo Piso",
      items: [
        { name: "UCI Pediátrica", nums: "221768 / 221500" },
        { name: "Intermedio Pediátrico 201 (13-19)", nums: "221409" },
        { name: "Neonatología", nums: "221403 – 281785" },
        { name: "Atención Inmediata", nums: "221483" },
        { name: "UCI Adulto 1-12", nums: "221700 / 221347", range: "1-12" },
        { name: "UCI Adulto 13-24", nums: "221287 / 221697", range: "13-24" },
        { name: "Recuperación Central", nums: "221481", alias: "R1" },
        { name: "Recuperación Ambulatoria", nums: "221409", alias: "R2" },
        { name: "Recuperación Ginecológica", nums: "221535-221544", alias: "R3" },
        { name: "Pensionados", nums: "281620" },
        { name: "Ginecología", nums: "221641" },
        { name: "Maternidad", nums: "221642" },
        { name: "Alto Riesgo Obstétrico", nums: "221641" },
        { name: "Pabellón Maternidad", nums: "221486" },
        { name: "Pabellón", nums: "221481-221487" },
        { name: "Pre parto", nums: "221486" },
        { name: "Puerperio", nums: "221642" }
      ]
    },
    {
      section: "Tercer Piso",
      items: [
        { name: "UCM Pediátrica 300-310", nums: "221771", range: "300-310" },
        { name: "UCM Adulto 311-317", nums: "221639 / 221769", range: "311-317" },
        { name: "UMQ 318-324", nums: "221435 / 221638", range: "318-324" },
        { name: "UMQ 325-334", nums: "221561 / 281615", range: "325-334" },
        { name: "UMQ Adulto 335-348", nums: "221641", range: "335-348" },
        { name: "Pensionado 349-355", nums: "281620", range: "349-355" }
      ]
    },
    {
      section: "Cuarto Piso",
      items: [
        { name: "UCM Adulto 400-412", nums: "221724", range: "400-412" },
        { name: "Sala Médicos 400-412", nums: "281602" },
        { name: "UTI Adulto 413-416", nums: "", range: "413-416" },
        { name: "UTI Adulto 417-424", nums: "281583", range: "417-424" },
        { name: "Sala Médicos UTI", nums: "281611" },
        { name: "UMQ Adulto 425-432", nums: "221296", range: "425-432" },
        { name: "UMQ Adulto 433-444", nums: "221433", range: "433-444" },
        { name: "UMQ Adulto 445-458", nums: "221636-221439-221644", range: "445-458" }
      ]
    }
  ];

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
    els.btnResetDefault = document.getElementById("btnResetDefault");
  }

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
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
    if (raw.length > 0 && raw[0] && Array.isArray(raw[0].items)) {
      return raw
        .map((sec) => ({
          section: String(sec.section || sec.seccion || "General").trim() || "General",
          items: Array.isArray(sec.items) ? sec.items.map(normalizeItem).filter(Boolean) : []
        }))
        .filter((sec) => sec.section);
    }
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
      if (raw) {
        const parsed = normalizeDataset(JSON.parse(raw));
        if (parsed.length > 0) {
          data = parsed;
          return;
        }
      }
    } catch (_err) {
      // Usar valores por defecto
    }
    data = cloneDefaults();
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
    window.ORClient.showToast("Respaldo anexos.json exportado");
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
        window.ORClient.showToast("Datos importados correctamente");
      } catch (err) {
        window.ORClient.showToast(err.message || "Archivo JSON inválido");
      }
    };
    reader.readAsText(file, "UTF-8");
  }

  function resetToDefaults() {
    if (!global.confirm("¿Restaurar todos los valores originales? Se perderán tus cambios.")) return;
    const favs = [];
    data.forEach((sec) =>
      sec.items.forEach((it) => {
        if (it.fav) favs.push(it.name);
      })
    );
    data = cloneDefaults();
    data.forEach((sec) =>
      sec.items.forEach((it) => {
        if (favs.includes(it.name)) it.fav = true;
      })
    );
    persist();
    renderConfig();
    render();
    window.ORClient.showToast("Valores originales restaurados");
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
      window.ORClient.showToast("Cambios guardados");
    });
    els.btnExportJson.addEventListener("click", exportJson);
    els.btnImportJson.addEventListener("click", () => els.importFile.click());
    els.importFile.addEventListener("change", importJson);
    els.btnResetDefault.addEventListener("click", resetToDefaults);
  }

  global.LocalDirectory = Object.freeze({ init, toggleConfig });
})(window);
