/**
 * Estación Scaner (TC) — Módulo Clínico Local:
 * 1. Calculadora de TFG / eGFR (CKD-EPI 2021 sin raza + Cockcroft-Gault) con semáforo editable.
 * 2. Calculadora de Volumen y Caudal de Contraste + Simulador visual de jeringas 200 mL y curva de realce.
 * 3. Medidor Rápido de Dosis Efectiva (mSv) para DLP (TC) y DAP/KAP (Rx/Fluoro) con suma de fases.
 *
 * Privacidad: ningún dato del paciente se envía a servidores ni se guarda en localStorage.
 * Solo los protocolos/factores configurables del servicio se guardan localmente en localStorage.
 * Renderizado seguro exclusivamente con createElement / createElementNS y textContent.
 */
(function (global) {
  "use strict";

  const CFG_KEY = "scaner_protocols_cfg_v1";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const DEFAULT_CFG = {
    tfg: {
      greenMin: 45,
      yellowMin: 30
    },
    contrast: {
      defaultConc: 300,
      syringeMaxMl: 200,
      dualContrastRatio: 0.7,
      protocols: [
        { id: "abd_pelvis", name: "Abdomen / Pelvis", mlPerKg: 1.5, maxMl: 130, flow: 3.2, salineMl: 40 },
        { id: "torax", name: "Tórax", mlPerKg: 1.2, maxMl: 100, flow: 3.0, salineMl: 40 },
        { id: "angio_tep", name: "Angio-TC TEP", mlPerKg: 1.0, maxMl: 90, flow: 4.5, salineMl: 50 },
        { id: "angio_aorta", name: "Angio-TC Aorta", mlPerKg: 1.3, maxMl: 120, flow: 4.5, salineMl: 50 },
        { id: "cerebro", name: "Cerebro", mlPerKg: 1.0, maxMl: 80, flow: 2.5, salineMl: 30 }
      ]
    },
    dose: {
      dlpAdult: {
        cabeza: 0.0021,
        cuello: 0.0059,
        torax: 0.014,
        abdomen: 0.015,
        pelvis: 0.015,
        abd_pelvis: 0.015
      },
      dlpPeds: {
        cabeza: 0.0040,
        cuello: 0.011,
        torax: 0.026,
        abdomen: 0.028,
        pelvis: 0.028,
        abd_pelvis: 0.028
      },
      dapAdult: {
        cabeza: 0.04,
        cuello: 0.12,
        torax: 0.18,
        abdomen: 0.26,
        pelvis: 0.24,
        abd_pelvis: 0.25
      },
      dapPeds: {
        cabeza: 0.08,
        cuello: 0.20,
        torax: 0.32,
        abdomen: 0.42,
        pelvis: 0.38,
        abd_pelvis: 0.40
      }
    }
  };

  const REGIONS = [
    { id: "cabeza", label: "Cabeza" },
    { id: "cuello", label: "Cuello" },
    { id: "torax", label: "Tórax" },
    { id: "abdomen", label: "Abdomen" },
    { id: "pelvis", label: "Pelvis" },
    { id: "abd_pelvis", label: "Abdomen y Pelvis" }
  ];

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.tfg && parsed.contrast && parsed.dose) {
          return parsed;
        }
      }
    } catch (_err) {
      // Usar valores por defecto
    }
    return clone(DEFAULT_CFG);
  }

  function saveCfg(cfg) {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    } catch (_err) {
      // Ignorar si almacenamiento local no está disponible
    }
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, String(attrs[k])));
    return node;
  }

  function mount(container) {
    const { el, clearNode } = global.ORClient;
    let cfg = loadCfg();
    let activeTab = "tfg"; // "tfg" | "contrast" | "dose"
    let simTimer = null;
    let dosePhases = []; // Solo en RAM, se borra al limpiar o recargar

    clearNode(container);

    const wrap = el("div", "sc-wrap");

    // Header
    const header = el("div", "sc-header");
    const titleGroup = el("div", "sc-title-group");
    const titleText = el("div");
    const h1 = el("h1", "sc-title");
    h1.appendChild(document.createTextNode("Estación "));
    h1.appendChild(el("span", "", "Scaner (TC)"));
    titleText.appendChild(h1);
    titleText.appendChild(el("div", "sc-subtitle", "Cálculo rápido local · Sin almacenamiento de datos de pacientes"));
    titleGroup.appendChild(titleText);

    const rightControls = el("div", "row-actions");
    rightControls.appendChild(el("span", "sc-privacy-pill", "🔒 100% Local · Sin historial"));
    const btnProtocols = el("button", "btn btn-secondary btn-sm", "⚙️ Protocolos");
    btnProtocols.type = "button";
    rightControls.appendChild(btnProtocols);

    header.appendChild(titleGroup);
    header.appendChild(rightControls);
    wrap.appendChild(header);

    // Selector de pestañas
    const tabsBar = el("div", "sc-tabs");
    const tabDefs = [
      { id: "tfg", label: "1. TFG / eGFR" },
      { id: "contrast", label: "2. Contraste + Simulador" },
      { id: "dose", label: "3. Dosis Efectiva (mSv)" }
    ];
    const tabButtons = {};
    tabDefs.forEach((t) => {
      const btn = el("button", t.id === activeTab ? "sc-tab active" : "sc-tab", t.label);
      btn.type = "button";
      btn.addEventListener("click", () => switchTab(t.id));
      tabButtons[t.id] = btn;
      tabsBar.appendChild(btn);
    });
    wrap.appendChild(tabsBar);

    const panelHost = el("div");
    wrap.appendChild(panelHost);

    // Modal de edición de protocolos locales
    const cfgModal = el("div", "modal-backdrop hidden");
    cfgModal.setAttribute("role", "dialog");
    cfgModal.setAttribute("aria-modal", "true");
    wrap.appendChild(cfgModal);

    container.appendChild(wrap);

    function stopSim() {
      if (simTimer) {
        global.clearInterval(simTimer);
        simTimer = null;
      }
    }

    function switchTab(id) {
      stopSim();
      activeTab = id;
      Object.keys(tabButtons).forEach((k) => tabButtons[k].classList.toggle("active", k === id));
      renderActiveTab();
    }

    /* ======================================================================
       1. CALCULADORA DE TFG / eGFR
       ====================================================================== */
    function renderTfgTab() {
      clearNode(panelHost);
      const card = el("section", "sc-card");

      const head = el("div", "sc-card-head");
      const headText = el("div");
      headText.appendChild(el("h2", "", "Calculadora de Tasa de Filtración Glomerular (TFG / eGFR)"));
      headText.appendChild(el("p", "", "Evaluación rápida de función renal previa a medio de contraste yodado."));
      const btnClear = el("button", "btn btn-secondary btn-sm", "Limpiar");
      btnClear.type = "button";
      head.appendChild(headText);
      head.appendChild(btnClear);
      card.appendChild(head);

      const grid = el("div", "sc-grid-2");

      // Método (por defecto MDRD-4 IDMS de la Sociedad Española de Nefrología)
      const fMethod = el("div", "sc-field");
      fMethod.appendChild(el("label", "", "Fórmula"));
      const selMethod = el("select", "sc-select");
      [
        { v: "mdrd4_idms", l: "MDRD-4 IDMS (S.E.N. · Estándar)" },
        { v: "mdrd4", l: "MDRD-4 Clásico (S.E.N. · Factor 186)" },
        { v: "ckd2021", l: "CKD-EPI 2021 (sin raza)" },
        { v: "cg", l: "Cockcroft-Gault (requiere peso)" }
      ].forEach((o) => {
        const opt = el("option", "", o.l);
        opt.value = o.v;
        selMethod.appendChild(opt);
      });
      fMethod.appendChild(selMethod);

      // Creatinina + unidad
      const fCr = el("div", "sc-field");
      fCr.appendChild(el("label", "", "Creatinina sérica"));
      const crGroup = el("div", "sc-input-group");
      const inCr = el("input", "sc-input");
      inCr.type = "number";
      inCr.step = "0.01";
      inCr.min = "0.05";
      inCr.placeholder = "Ej. 1.1";
      const selCrUnit = el("select", "sc-select sc-unit-select");
      ["mg/dL", "µmol/L"].forEach((u) => {
        const opt = el("option", "", u);
        opt.value = u;
        selCrUnit.appendChild(opt);
      });
      crGroup.appendChild(inCr);
      crGroup.appendChild(selCrUnit);
      fCr.appendChild(crGroup);

      // Edad
      const fAge = el("div", "sc-field");
      fAge.appendChild(el("label", "", "Edad (años)"));
      const inAge = el("input", "sc-input");
      inAge.type = "number";
      inAge.min = "1";
      inAge.max = "120";
      inAge.placeholder = "Ej. 64";
      fAge.appendChild(inAge);

      // Sexo biológico
      const fSex = el("div", "sc-field");
      fSex.appendChild(el("label", "", "Sexo biológico"));
      const selSex = el("select", "sc-select");
      [
        { v: "F", l: "Mujer" },
        { v: "M", l: "Hombre" }
      ].forEach((o) => {
        const opt = el("option", "", o.l);
        opt.value = o.v;
        selSex.appendChild(opt);
      });
      fSex.appendChild(selSex);

      // Factor afrodescendiente (solo MDRD S.E.N., por defecto NO)
      const fRace = el("div", "sc-field");
      fRace.appendChild(el("label", "", "Afrodescendiente (factor MDRD S.E.N.)"));
      const selRace = el("select", "sc-select");
      [
        { v: "no", l: "No (× 1.0)" },
        { v: "yes", l: "Sí (× 1.212)" }
      ].forEach((o) => {
        const opt = el("option", "", o.l);
        opt.value = o.v;
        selRace.appendChild(opt);
      });
      fRace.appendChild(selRace);

      // Peso (solo Cockcroft-Gault)
      const fWeight = el("div", "sc-field hidden");
      fWeight.appendChild(el("label", "", "Peso (kg) — solo Cockcroft-Gault"));
      const inWeight = el("input", "sc-input");
      inWeight.type = "number";
      inWeight.step = "0.5";
      inWeight.min = "10";
      inWeight.max = "300";
      inWeight.placeholder = "Ej. 72";
      fWeight.appendChild(inWeight);

      grid.appendChild(fMethod);
      grid.appendChild(fCr);
      grid.appendChild(fAge);
      grid.appendChild(fSex);
      grid.appendChild(fRace);
      grid.appendChild(fWeight);
      card.appendChild(grid);

      // Resultado + Semáforo
      const hero = el("div", "sc-result-hero");
      const leftRes = el("div");
      const bigNum = el("div", "sc-big-num", "—");
      const bigUnit = el("div", "sc-big-unit", "mL/min/1.73 m² (MDRD-4 IDMS · S.E.N.)");
      leftRes.appendChild(bigNum);
      leftRes.appendChild(bigUnit);

      const rightRes = el("div", "sc-semaphore-box");
      const semTitle = el("div", "sc-semaphore-title", "Ingresa creatinina y edad");
      const semDesc = el(
        "div",
        "sc-semaphore-desc",
        "Cortes actuales: Verde ≥ " + cfg.tfg.greenMin + " · Amarillo " + cfg.tfg.yellowMin + "–" + (cfg.tfg.greenMin - 1) + " · Rojo < " + cfg.tfg.yellowMin
      );
      rightRes.appendChild(semTitle);
      rightRes.appendChild(semDesc);

      hero.appendChild(leftRes);
      hero.appendChild(rightRes);
      card.appendChild(hero);
      panelHost.appendChild(card);

      function recalcTfg() {
        const method = selMethod.value;
        const isMdrd = method === "mdrd4_idms" || method === "mdrd4";
        fWeight.classList.toggle("hidden", method !== "cg");
        fRace.classList.toggle("hidden", !isMdrd);
        if (method === "mdrd4_idms") {
          bigUnit.textContent = "mL/min/1.73 m² (MDRD-4 IDMS · S.E.N.)";
        } else if (method === "mdrd4") {
          bigUnit.textContent = "mL/min/1.73 m² (MDRD-4 Clásico · S.E.N.)";
        } else if (method === "cg") {
          bigUnit.textContent = "mL/min (Cockcroft-Gault)";
        } else {
          bigUnit.textContent = "mL/min/1.73 m² (CKD-EPI 2021)";
        }

        const crRaw = parseFloat(inCr.value);
        const age = parseFloat(inAge.value);
        const weight = parseFloat(inWeight.value);
        const isFemale = selSex.value === "F";
        const isAfro = selRace.value === "yes";

        hero.classList.remove("is-green", "is-yellow", "is-red");

        if (!Number.isFinite(crRaw) || crRaw <= 0 || !Number.isFinite(age) || age <= 0) {
          bigNum.textContent = "—";
          semTitle.textContent = "Ingresa creatinina y edad";
          semDesc.textContent =
            "Cortes locales: Verde ≥ " + cfg.tfg.greenMin + " · Amarillo " + cfg.tfg.yellowMin + "–" + (cfg.tfg.greenMin - 1) + " · Rojo < " + cfg.tfg.yellowMin;
          return;
        }

        const scr = selCrUnit.value === "µmol/L" ? crRaw / 88.4 : crRaw;
        let value = null;

        if (method === "mdrd4_idms" || method === "mdrd4") {
          // Ecuación oficial Sociedad Española de Nefrología (S.E.N.):
          // MDRD-4 IDMS: 175 × Cr^-1.154 × Edad^-0.203 × (0.742 si mujer) × (1.212 si afrodescendiente)
          // MDRD-4 clásico (no IDMS): factor inicial 186
          const kMdrd = method === "mdrd4_idms" ? 175 : 186;
          value =
            kMdrd *
            Math.pow(scr, -1.154) *
            Math.pow(age, -0.203) *
            (isFemale ? 0.742 : 1.0) *
            (isAfro ? 1.212 : 1.0);
        } else if (method === "ckd2021") {
          const kappa = isFemale ? 0.7 : 0.9;
          const alpha = isFemale ? -0.241 : -0.302;
          const sexFactor = isFemale ? 1.012 : 1.0;
          const ratio = scr / kappa;
          value =
            142 *
            Math.pow(Math.min(ratio, 1), alpha) *
            Math.pow(Math.max(ratio, 1), -1.2) *
            Math.pow(0.9938, age) *
            sexFactor;
        } else {
          if (!Number.isFinite(weight) || weight <= 0) {
            bigNum.textContent = "—";
            semTitle.textContent = "Falta ingresar el peso (kg)";
            semDesc.textContent = "Cockcroft-Gault requiere el peso corporal en kilogramos.";
            return;
          }
          value = ((140 - age) * weight) / (72 * scr) * (isFemale ? 0.85 : 1.0);
        }

        const rounded = Math.max(0, Math.round(value * 10) / 10);
        bigNum.textContent = rounded.toFixed(1);

        if (rounded >= cfg.tfg.greenMin) {
          hero.classList.add("is-green");
          semTitle.textContent = "🟢 Riesgo habitual bajo (≥ " + cfg.tfg.greenMin + ")";
          semDesc.textContent = "Función renal en rango habitual para administración estándar según protocolo.";
        } else if (rounded >= cfg.tfg.yellowMin) {
          hero.classList.add("is-yellow");
          semTitle.textContent = "🟡 Zona de precaución (" + cfg.tfg.yellowMin + " – " + (cfg.tfg.greenMin - 1) + ")";
          semDesc.textContent = "Evaluar hidratación preventiva, volumen ajustado o criterio médico.";
        } else {
          hero.classList.add("is-red");
          semTitle.textContent = "🔴 Alerta de riesgo renal alto (< " + cfg.tfg.yellowMin + ")";
          semDesc.textContent = "Confirmar obligatoriamente con médico radiólogo / tratante antes de contrastar.";
        }
      }

      [selMethod, inCr, selCrUnit, inAge, selSex, selRace, inWeight].forEach((ctrl) =>
        ctrl.addEventListener("input", recalcTfg)
      );
      selMethod.addEventListener("change", recalcTfg);
      selCrUnit.addEventListener("change", recalcTfg);
      selSex.addEventListener("change", recalcTfg);
      selRace.addEventListener("change", recalcTfg);

      btnClear.addEventListener("click", () => {
        inCr.value = "";
        inAge.value = "";
        inWeight.value = "";
        selRace.value = "no";
        recalcTfg();
        inCr.focus();
      });

      recalcTfg();
    }

    /* ======================================================================
       2. CALCULADORA DE CONTRASTE + SIMULADOR VISUAL (JERINGAS 200 mL + CURVA)
       ====================================================================== */
    function renderContrastTab() {
      clearNode(panelHost);
      const card = el("section", "sc-card");

      const head = el("div", "sc-card-head");
      const headText = el("div");
      headText.appendChild(el("h2", "", "Volumen y Caudal de Contraste (+ Simulador de Inyectora)"));
      headText.appendChild(el("p", "", "Cálculo para inyectora de doble cabezal (200 mL por jeringa) y perfil de realce."));
      const btnClear = el("button", "btn btn-secondary btn-sm", "Limpiar");
      btnClear.type = "button";
      head.appendChild(headText);
      head.appendChild(btnClear);
      card.appendChild(head);

      const grid = el("div", "sc-grid-2");

      // Peso
      const fWeight = el("div", "sc-field");
      fWeight.appendChild(el("label", "", "Peso del paciente (kg)"));
      const inWeight = el("input", "sc-input");
      inWeight.type = "number";
      inWeight.min = "5";
      inWeight.max = "250";
      inWeight.step = "1";
      inWeight.placeholder = "Ej. 75";
      inWeight.value = "75";
      fWeight.appendChild(inWeight);

      // Protocolo TC
      const fProto = el("div", "sc-field");
      fProto.appendChild(el("label", "", "Protocolo de TC"));
      const selProto = el("select", "sc-select");
      cfg.contrast.protocols.forEach((p) => {
        const opt = el("option", "", p.name + " (" + p.mlPerKg + " mL/kg · máx " + p.maxMl + " mL)");
        opt.value = p.id;
        selProto.appendChild(opt);
      });
      fProto.appendChild(selProto);

      // Concentración
      const fConc = el("div", "sc-field");
      fConc.appendChild(el("label", "", "Concentración de yodo (mgI/mL)"));
      const inConc = el("input", "sc-input");
      inConc.type = "number";
      inConc.min = "150";
      inConc.max = "400";
      inConc.step = "10";
      inConc.value = String(cfg.contrast.defaultConc || 300);
      fConc.appendChild(inConc);

      // Modo Jeringa B
      const fModeB = el("div", "sc-field");
      fModeB.appendChild(el("label", "", "Modo Jeringa B (Suero NaCl 0.9%)"));
      const selModeB = el("select", "sc-select");
      [
        { v: "chaser", l: "Empuje (Saline Chaser)" },
        { v: "dual", l: "Mezcla (Dual-flow 70/30 + Empuje)" }
      ].forEach((m) => {
        const opt = el("option", "", m.l);
        opt.value = m.v;
        selModeB.appendChild(opt);
      });
      fModeB.appendChild(selModeB);

      grid.appendChild(fWeight);
      grid.appendChild(fProto);
      grid.appendChild(fConc);
      grid.appendChild(fModeB);
      card.appendChild(grid);

      // KPIs resumen
      const kpiGrid = el("div", "sc-kpi-grid");
      function makeKpi(label, cls) {
        const box = el("div", "sc-kpi " + (cls || ""));
        box.appendChild(el("div", "sc-kpi-label", label));
        const val = el("div", "sc-kpi-val", "—");
        box.appendChild(val);
        kpiGrid.appendChild(box);
        return { box, val };
      }
      const kpiVolA = makeKpi("Volumen A (Contraste)");
      const kpiVolB = makeKpi("Volumen B (Suero)", "is-ok");
      const kpiFlow = makeKpi("Caudal", "is-accent");
      const kpiDur = makeKpi("Duración total");
      const kpiCannula = makeKpi("Bránula sugerida", "is-accent");
      card.appendChild(kpiGrid);

      // Simulador visual (2 jeringas 200 mL + curva comparativa)
      const simGrid = el("div", "sc-sim-grid");

      // Caja 1: Jeringas 200 mL
      const syrBox = el("div", "sc-sim-box");
      const syrHead = el("div", "sc-sim-head");
      syrHead.appendChild(el("span", "sc-sim-title", "Inyectora (200 mL c/u)"));
      const syrBtns = el("div", "row-actions");
      const btnSim = el("button", "btn btn-primary btn-sm", "▶ Simular");
      btnSim.type = "button";
      const btnSimReset = el("button", "btn btn-secondary btn-sm", "↺");
      btnSimReset.type = "button";
      btnSimReset.title = "Reiniciar simulación";
      syrBtns.appendChild(btnSim);
      syrBtns.appendChild(btnSimReset);
      syrHead.appendChild(syrBtns);
      syrBox.appendChild(syrHead);

      // Switch deslizable para activar/desactivar Jeringa B (Suero)
      const switchRow = el("div", "sc-switch-row");
      const switchText = el("label", "sc-switch-label", "Usar suero (Jeringa B)");
      switchText.htmlFor = "sc-saline-toggle";
      const switchWrap = el("label", "sc-switch");
      const chkSaline = el("input");
      chkSaline.type = "checkbox";
      chkSaline.id = "sc-saline-toggle";
      chkSaline.checked = true;
      chkSaline.setAttribute("aria-label", "Usar suero en Jeringa B");
      const switchSlider = el("span", "sc-switch-slider");
      switchWrap.appendChild(chkSaline);
      switchWrap.appendChild(switchSlider);
      switchRow.appendChild(switchText);
      switchRow.appendChild(switchWrap);
      syrBox.appendChild(switchRow);

      const syringes = el("div", "sc-syringes");

      const colA = el("div", "sc-syr-col");
      const barrelA = el("div", "sc-syr-barrel");
      const fillA = el("div", "sc-syr-fill is-contrast");
      barrelA.appendChild(fillA);
      const capA = el("div", "sc-syr-cap", "0 / 200 mL");
      colA.appendChild(barrelA);
      colA.appendChild(el("div", "sc-syr-label", "Jeringa A · Contraste"));
      colA.appendChild(capA);

      const colB = el("div", "sc-syr-col");
      const barrelB = el("div", "sc-syr-barrel");
      const fillB = el("div", "sc-syr-fill is-saline");
      barrelB.appendChild(fillB);
      const capB = el("div", "sc-syr-cap", "0 / 200 mL");
      colB.appendChild(barrelB);
      colB.appendChild(el("div", "sc-syr-label", "Jeringa B · Suero"));
      colB.appendChild(capB);

      syringes.appendChild(colA);
      syringes.appendChild(colB);
      syrBox.appendChild(syringes);

      const simClock = el("div", "helper-text", "Listo para simular inyección.");
      syrBox.appendChild(simClock);

      // Caja 2: Curva comparativa de realce vs tiempo
      const curveBox = el("div", "sc-sim-box");
      const curveHead = el("div", "sc-sim-head");
      curveHead.appendChild(el("span", "sc-sim-title", "Curva de Realce vs. Tiempo"));
      const iodineNote = el("span", "helper-text", "");
      curveHead.appendChild(iodineNote);
      curveBox.appendChild(curveHead);

      const curveHost = el("div");
      curveBox.appendChild(curveHost);

      const legend = el("div", "sc-legend");
      const lCur = el("span", "sc-legend-item");
      lCur.appendChild(el("span", "sc-legend-swatch is-cur"));
      lCur.appendChild(document.createTextNode("Configuración actual"));
      const lRef = el("span", "sc-legend-item");
      lRef.appendChild(el("span", "sc-legend-swatch is-ref"));
      lRef.appendChild(document.createTextNode("Referencia sin suero"));
      legend.appendChild(lCur);
      legend.appendChild(lRef);
      curveBox.appendChild(legend);

      simGrid.appendChild(syrBox);
      simGrid.appendChild(curveBox);
      card.appendChild(simGrid);
      panelHost.appendChild(card);

      let latestCalc = null;
      let simDot = null;

      function getCannula(flow) {
        if (flow >= 4.5) return "18G (pref.) / 20G AP";
        if (flow >= 4.0) return "18G / 20G";
        if (flow >= 2.5) return "20G";
        return "20G / 22G";
      }

      function computeContrast() {
        const weight = parseFloat(inWeight.value);
        const conc = Math.max(100, parseFloat(inConc.value) || 300);
        const proto = cfg.contrast.protocols.find((p) => p.id === selProto.value) || cfg.contrast.protocols[0];
        const useSaline = chkSaline.checked;
        const modeB = useSaline ? selModeB.value : "none";
        const maxSyr = cfg.contrast.syringeMaxMl || 200;

        if (!Number.isFinite(weight) || weight <= 0) return null;

        const rawContrast = weight * proto.mlPerKg * (300 / conc);
        const volA = Math.min(proto.maxMl, Math.max(15, Math.round(rawContrast)));
        const flow = Number(proto.flow) || 3.0;

        let volB = 0;
        let durContrast = volA / flow;
        let durSaline = 0;

        if (modeB === "chaser") {
          volB = proto.salineMl || 40;
          durSaline = volB / flow;
        } else if (modeB === "dual") {
          const dualSaline = Math.round(volA * 0.3);
          const chaser = Math.round((proto.salineMl || 40) * 0.75);
          volB = dualSaline + chaser;
          durContrast = (volA + dualSaline) / flow;
          durSaline = chaser / flow;
        }

        const totalDur = durContrast + durSaline;
        const gramsIodine = (volA * conc) / 1000;

        return {
          volA,
          volB,
          flow,
          durContrast,
          durSaline,
          totalDur,
          gramsIodine,
          useSaline,
          modeB,
          maxSyr,
          cannula: getCannula(flow)
        };
      }

      function renderCurve(calc, markerTime) {
        clearNode(curveHost);
        const W = 420;
        const H = 180;
        const padL = 32;
        const padR = 14;
        const padT = 14;
        const padB = 26;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        const maxT = Math.max(60, Math.ceil((calc ? calc.totalDur : 40) * 1.75));

        const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, class: "sc-curve-svg" });
        // Ejes
        svg.appendChild(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - padB, stroke: "#334155", "stroke-width": 1 }));
        svg.appendChild(svgEl("line", { x1: padL, y1: H - padB, x2: W - padR, y2: H - padB, stroke: "#334155", "stroke-width": 1 }));

        // Etiquetas ejes
        const lblY = svgEl("text", { x: 6, y: padT + 10, fill: "#94a3b8", "font-size": 10 });
        lblY.textContent = "UH";
        svg.appendChild(lblY);

        const lblX = svgEl("text", { x: W - 46, y: H - 6, fill: "#94a3b8", "font-size": 10 });
        lblX.textContent = maxT + " s";
        svg.appendChild(lblX);

        if (!calc) {
          curveHost.appendChild(svg);
          return;
        }

        // Función gamma-variate simplificada para realce arterial/parenquimatoso
        const peakRef = Math.min(0.82, 0.45 + calc.flow * 0.07);
        const tPeakRef = 10 + calc.durContrast * 0.65;

        const peakCur =
          calc.modeB === "chaser"
            ? Math.min(0.96, peakRef * 1.15)
            : calc.modeB === "dual"
            ? Math.min(0.9, peakRef * 1.04)
            : peakRef;
        const tPeakCur =
          calc.modeB === "chaser"
            ? Math.max(12, tPeakRef - 2.5)
            : calc.modeB === "dual"
            ? tPeakRef + 1.5
            : tPeakRef;
        const widthCur = calc.modeB === "chaser" ? 0.85 : calc.modeB === "dual" ? 1.12 : 1.0;

        function evalCurve(t, peak, tPeak, spread) {
          if (t <= 6) return 0;
          const x = (t - 6) / Math.max(4, (tPeak - 6) * spread);
          if (x <= 0) return 0;
          const y = Math.pow(x, 2.2) * Math.exp(2.2 * (1 - x));
          return Math.min(1, y * peak);
        }

        function buildPoints(peak, tPeak, spread) {
          const pts = [];
          for (let i = 0; i <= 60; i += 1) {
            const t = (i / 60) * maxT;
            const yNorm = evalCurve(t, peak, tPeak, spread);
            const px = padL + (t / maxT) * plotW;
            const py = H - padB - yNorm * plotH;
            pts.push(px.toFixed(1) + "," + py.toFixed(1));
          }
          return pts.join(" ");
        }

        svg.appendChild(
          svgEl("polyline", {
            points: buildPoints(peakRef, tPeakRef, 1.0),
            fill: "none",
            stroke: "#64748b",
            "stroke-width": 2,
            "stroke-dasharray": "5 4"
          })
        );

        svg.appendChild(
          svgEl("polyline", {
            points: buildPoints(peakCur, tPeakCur, widthCur),
            fill: "none",
            stroke: "#facc15",
            "stroke-width": 2.8
          })
        );

        const mt = Number.isFinite(markerTime) ? markerTime : 0;
        const mx = padL + (Math.min(mt, maxT) / maxT) * plotW;
        const my = H - padB - evalCurve(mt, peakCur, tPeakCur, widthCur) * plotH;
        simDot = svgEl("circle", {
          cx: mx.toFixed(1),
          cy: my.toFixed(1),
          r: mt > 0 ? 5 : 0,
          fill: "#38bdf8",
          stroke: "#0f172a",
          "stroke-width": 1.5
        });
        svg.appendChild(simDot);

        curveHost.appendChild(svg);
      }

      function setSyringeVisual(remA, remB, maxSyr) {
        const useSaline = chkSaline.checked;
        const pctA = Math.min(100, Math.max(0, (remA / maxSyr) * 100));
        const pctB = useSaline ? Math.min(100, Math.max(0, (remB / maxSyr) * 100)) : 0;
        fillA.style.height = pctA.toFixed(1) + "%";
        fillB.style.height = pctB.toFixed(1) + "%";
        fillA.classList.toggle("is-over", remA > maxSyr);
        fillB.classList.toggle("is-over", useSaline && remB > maxSyr);
        colB.classList.toggle("is-disabled", !useSaline);
        capA.textContent = Math.round(remA) + " / " + maxSyr + " mL";
        capB.textContent = useSaline ? Math.round(remB) + " / " + maxSyr + " mL" : "Desactivada";
      }

      function updateContrastUI() {
        stopSim();
        const useSaline = chkSaline.checked;
        selModeB.disabled = !useSaline;
        colB.classList.toggle("is-disabled", !useSaline);
        kpiVolB.box.classList.toggle("is-muted", !useSaline);

        latestCalc = computeContrast();
        if (!latestCalc) {
          kpiVolA.val.textContent = "—";
          kpiVolB.val.textContent = useSaline ? "—" : "Sin suero";
          kpiFlow.val.textContent = "—";
          kpiDur.val.textContent = "—";
          kpiCannula.val.textContent = "—";
          iodineNote.textContent = "";
          setSyringeVisual(0, 0, cfg.contrast.syringeMaxMl || 200);
          renderCurve(null, 0);
          return;
        }

        kpiVolA.val.textContent = latestCalc.volA + " mL";
        kpiVolA.box.classList.toggle("is-danger", latestCalc.volA > latestCalc.maxSyr);
        kpiVolB.val.textContent = useSaline ? latestCalc.volB + " mL" : "Sin suero";
        kpiVolB.box.classList.toggle("is-danger", useSaline && latestCalc.volB > latestCalc.maxSyr);
        kpiFlow.val.textContent = latestCalc.flow.toFixed(1) + " mL/s";
        kpiDur.val.textContent = latestCalc.totalDur.toFixed(1) + " s";
        kpiCannula.val.textContent = latestCalc.cannula;
        iodineNote.textContent = "Carga total: " + latestCalc.gramsIodine.toFixed(1) + " gI";

        setSyringeVisual(latestCalc.volA, latestCalc.volB, latestCalc.maxSyr);
        simClock.textContent = "Listo · Inyección estimada: " + latestCalc.totalDur.toFixed(1) + " s.";
        renderCurve(latestCalc, 0);
      }

      btnSim.addEventListener("click", () => {
        if (!latestCalc) return;
        stopSim();
        let t = 0;
        const maxT = Math.max(60, Math.ceil(latestCalc.totalDur * 1.75));
        const speed = 4; // 4x tiempo real para visualización ágil
        const stepSec = 0.25;

        simTimer = global.setInterval(() => {
          t += stepSec * speed;
          let remA = latestCalc.volA;
          let remB = latestCalc.volB;

          if (latestCalc.modeB === "dual") {
            const dualRatioA = latestCalc.volA / (latestCalc.durContrast * latestCalc.flow);
            const dualRatioB = 1 - dualRatioA;
            if (t <= latestCalc.durContrast) {
              remA = Math.max(0, latestCalc.volA - t * latestCalc.flow * dualRatioA);
              remB = Math.max(0, latestCalc.volB - t * latestCalc.flow * dualRatioB);
            } else {
              remA = 0;
              const tChaser = t - latestCalc.durContrast;
              const dualSalineUsed = latestCalc.durContrast * latestCalc.flow * dualRatioB;
              remB = Math.max(0, latestCalc.volB - dualSalineUsed - tChaser * latestCalc.flow);
            }
          } else {
            if (t <= latestCalc.durContrast) {
              remA = Math.max(0, latestCalc.volA - t * latestCalc.flow);
            } else {
              remA = 0;
              const tSal = t - latestCalc.durContrast;
              remB = Math.max(0, latestCalc.volB - tSal * latestCalc.flow);
            }
          }

          setSyringeVisual(remA, remB, latestCalc.maxSyr);
          renderCurve(latestCalc, t);
          simClock.textContent = "Simulando (4x): t = " + Math.min(t, maxT).toFixed(1) + " s";

          if (t >= maxT) {
            stopSim();
            simClock.textContent = "Simulación completada (" + latestCalc.totalDur.toFixed(1) + " s de inyección).";
          }
        }, 125);
      });

      btnSimReset.addEventListener("click", updateContrastUI);
      btnClear.addEventListener("click", () => {
        inWeight.value = "";
        updateContrastUI();
        inWeight.focus();
      });

      [inWeight, selProto, inConc, selModeB, chkSaline].forEach((ctrl) => {
        ctrl.addEventListener("input", updateContrastUI);
        ctrl.addEventListener("change", updateContrastUI);
      });

      updateContrastUI();
    }

    /* ======================================================================
       3. MEDIDOR RÁPIDO DE DOSIS EFECTIVA (mSv) CON SUMA DE FASES
       ====================================================================== */
    function renderDoseTab() {
      clearNode(panelHost);
      const card = el("section", "sc-card");

      const head = el("div", "sc-card-head");
      const headText = el("div");
      headText.appendChild(el("h2", "", "Medidor Rápido de Dosis Efectiva (mSv)"));
      headText.appendChild(el("p", "", "Convierte DLP (TC) o DAP/KAP (Rayos X / Fluoroscopía) y acumula múltiples fases."));
      const btnClear = el("button", "btn btn-secondary btn-sm", "Limpiar todo");
      btnClear.type = "button";
      head.appendChild(headText);
      head.appendChild(btnClear);
      card.appendChild(head);

      const grid = el("div", "sc-grid-3");

      const fMod = el("div", "sc-field");
      fMod.appendChild(el("label", "", "Modalidad / Unidad"));
      const selMod = el("select", "sc-select");
      [
        { v: "dlp", l: "TC — DLP (mGy·cm)" },
        { v: "dap", l: "Rx / Fluoro — DAP (Gy·cm²)" }
      ].forEach((m) => {
        const opt = el("option", "", m.l);
        opt.value = m.v;
        selMod.appendChild(opt);
      });
      fMod.appendChild(selMod);

      const fProf = el("div", "sc-field");
      fProf.appendChild(el("label", "", "Perfil"));
      const selProf = el("select", "sc-select");
      [
        { v: "adult", l: "Adulto" },
        { v: "peds", l: "Pediátrico" }
      ].forEach((p) => {
        const opt = el("option", "", p.l);
        opt.value = p.v;
        selProf.appendChild(opt);
      });
      fProf.appendChild(selProf);

      const fReg = el("div", "sc-field");
      fReg.appendChild(el("label", "", "Región anatómica"));
      const selReg = el("select", "sc-select");
      REGIONS.forEach((r) => {
        const opt = el("option", "", r.label);
        opt.value = r.id;
        selReg.appendChild(opt);
      });
      fReg.appendChild(selReg);

      grid.appendChild(fMod);
      grid.appendChild(fProf);
      grid.appendChild(fReg);
      card.appendChild(grid);

      const addForm = el("form", "sc-input-group");
      addForm.setAttribute("autocomplete", "off");
      const inVal = el("input", "sc-input");
      inVal.type = "number";
      inVal.step = "any";
      inVal.min = "0";
      inVal.placeholder = "Ingresa valor DLP (mGy·cm)...";
      const btnAdd = el("button", "btn btn-primary", "+ Agregar fase");
      btnAdd.type = "submit";
      addForm.appendChild(inVal);
      addForm.appendChild(btnAdd);
      card.appendChild(addForm);

      const kNote = el("div", "helper-text", "");
      card.appendChild(kNote);

      // Total estimado
      const hero = el("div", "sc-result-hero");
      const leftRes = el("div");
      const bigTotal = el("div", "sc-big-num", "0.00");
      leftRes.appendChild(bigTotal);
      leftRes.appendChild(el("div", "sc-big-unit", "mSv — Dosis efectiva total estimada"));
      const rightRes = el("div", "sc-semaphore-box");
      const phaseCountTitle = el("div", "sc-semaphore-title", "0 fases acumuladas");
      const phaseCountDesc = el("div", "sc-semaphore-desc", "Agrega cada adquisición (ej. Tórax + Abdomen y Pelvis) para sumar la dosis total.");
      rightRes.appendChild(phaseCountTitle);
      rightRes.appendChild(phaseCountDesc);
      hero.appendChild(leftRes);
      hero.appendChild(rightRes);
      card.appendChild(hero);

      const phaseList = el("div", "sc-phase-list");
      card.appendChild(phaseList);
      panelHost.appendChild(card);

      function getCurrentK() {
        const key =
          selMod.value === "dlp"
            ? selProf.value === "peds"
              ? "dlpPeds"
              : "dlpAdult"
            : selProf.value === "peds"
            ? "dapPeds"
            : "dapAdult";
        return Number((cfg.dose[key] && cfg.dose[key][selReg.value]) || 0);
      }

      function updateHint() {
        const k = getCurrentK();
        const unit = selMod.value === "dlp" ? "mGy·cm" : "Gy·cm²";
        inVal.placeholder = "Ingresa valor (" + unit + ")...";
        kNote.textContent = "Factor k aplicado: " + k + " mSv / (" + unit + ")";
      }

      function renderPhases() {
        clearNode(phaseList);
        let total = 0;
        dosePhases.forEach((ph, idx) => {
          total += ph.msv;
          const row = el("div", "sc-phase-row");
          const info = el("div", "sc-phase-info");
          info.appendChild(el("div", "sc-phase-title", "Fase " + (idx + 1) + " · " + ph.regionLabel + " (" + ph.profileLabel + ")"));
          info.appendChild(el("div", "sc-phase-meta", ph.val + " " + ph.unit + " × k=" + ph.k));

          const right = el("div", "row-actions");
          right.appendChild(el("span", "sc-phase-dose", ph.msv.toFixed(2) + " mSv"));
          const btnDel = el("button", "btn btn-ghost btn-sm", "✕");
          btnDel.type = "button";
          btnDel.addEventListener("click", () => {
            dosePhases.splice(idx, 1);
            renderPhases();
          });
          right.appendChild(btnDel);

          row.appendChild(info);
          row.appendChild(right);
          phaseList.appendChild(row);
        });

        bigTotal.textContent = total.toFixed(2);
        phaseCountTitle.textContent = dosePhases.length + (dosePhases.length === 1 ? " fase acumulada" : " fases acumuladas");
      }

      addForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const val = parseFloat(inVal.value);
        if (!Number.isFinite(val) || val <= 0) return;
        const k = getCurrentK();
        const regObj = REGIONS.find((r) => r.id === selReg.value);
        dosePhases.push({
          regionLabel: regObj ? regObj.label : selReg.value,
          profileLabel: selProf.value === "peds" ? "Pediátrico" : "Adulto",
          val,
          unit: selMod.value === "dlp" ? "mGy·cm" : "Gy·cm²",
          k,
          msv: val * k
        });
        inVal.value = "";
        renderPhases();
        inVal.focus();
      });

      btnClear.addEventListener("click", () => {
        dosePhases = [];
        inVal.value = "";
        renderPhases();
      });

      [selMod, selProf, selReg].forEach((c) => c.addEventListener("change", updateHint));
      updateHint();
      renderPhases();
    }

    /* ======================================================================
       MODAL DE CONFIGURACIÓN LOCAL DE PROTOCOLOS (TFG / TC / FACTORES k)
       ====================================================================== */
    function openProtocolsModal() {
      clearNode(cfgModal);
      const modalCard = el("div", "modal-card modal-card-wide");
      modalCard.appendChild(el("h3", "panel-title", "⚙️ Protocolos y Factores Locales (Scaner)"));
      modalCard.appendChild(
        el("p", "panel-caption", "Ajusta los cortes de TFG, topes de contraste y factores k según el protocolo oficial del hospital. Se guarda solo en este navegador.")
      );

      // Bloque TFG
      const tfgBlock = el("div", "sc-cfg-block");
      tfgBlock.appendChild(el("h4", "", "Cortes de Semáforo TFG"));
      const tfgRow = el("div", "sc-grid-2");
      const inGreen = el("input", "sc-input");
      inGreen.type = "number";
      inGreen.value = String(cfg.tfg.greenMin);
      const fG = el("div", "sc-field");
      fG.appendChild(el("label", "", "Verde desde (≥)"));
      fG.appendChild(inGreen);

      const inYellow = el("input", "sc-input");
      inYellow.type = "number";
      inYellow.value = String(cfg.tfg.yellowMin);
      const fY = el("div", "sc-field");
      fY.appendChild(el("label", "", "Amarillo desde (≥)"));
      fY.appendChild(inYellow);

      tfgRow.appendChild(fG);
      tfgRow.appendChild(fY);
      tfgBlock.appendChild(tfgRow);
      modalCard.appendChild(tfgBlock);

      // Bloque Protocolos TC
      const ctBlock = el("div", "sc-cfg-block");
      ctBlock.appendChild(el("h4", "", "Protocolos de Contraste TC (mL/kg · Máx mL · Caudal mL/s · Suero mL)"));
      const protoInputs = cfg.contrast.protocols.map((p) => {
        const r = el("div", "sc-cfg-row");
        const iName = el("input", "sc-input");
        iName.type = "text";
        iName.value = p.name;
        const iMlKg = el("input", "sc-input");
        iMlKg.type = "number";
        iMlKg.step = "0.1";
        iMlKg.value = String(p.mlPerKg);
        const iMax = el("input", "sc-input");
        iMax.type = "number";
        iMax.value = String(p.maxMl);
        const iFlow = el("input", "sc-input");
        iFlow.type = "number";
        iFlow.step = "0.1";
        iFlow.value = String(p.flow);
        const iSal = el("input", "sc-input");
        iSal.type = "number";
        iSal.value = String(p.salineMl);
        r.appendChild(iName);
        r.appendChild(iMlKg);
        r.appendChild(iMax);
        r.appendChild(iFlow);
        r.appendChild(iSal);
        ctBlock.appendChild(r);
        return { id: p.id, iName, iMlKg, iMax, iFlow, iSal };
      });
      modalCard.appendChild(ctBlock);

      const footer = el("div", "modal-footer");
      const btnReset = el("button", "btn btn-danger btn-sm", "Restaurar defaults");
      btnReset.type = "button";
      btnReset.addEventListener("click", () => {
        cfg = clone(DEFAULT_CFG);
        saveCfg(cfg);
        cfgModal.classList.add("hidden");
        renderActiveTab();
        global.ORClient.showToast("Protocolos restaurados");
      });

      const btnCancel = el("button", "btn btn-secondary btn-sm", "Cancelar");
      btnCancel.type = "button";
      btnCancel.addEventListener("click", () => cfgModal.classList.add("hidden"));

      const btnSave = el("button", "btn btn-primary btn-sm", "Guardar protocolos");
      btnSave.type = "button";
      btnSave.addEventListener("click", () => {
        cfg.tfg.greenMin = Math.max(10, parseInt(inGreen.value, 10) || 45);
        cfg.tfg.yellowMin = Math.max(5, parseInt(inYellow.value, 10) || 30);
        cfg.contrast.protocols = protoInputs.map((item) => ({
          id: item.id,
          name: item.iName.value.trim() || "Protocolo",
          mlPerKg: Math.max(0.2, parseFloat(item.iMlKg.value) || 1.2),
          maxMl: Math.max(20, parseInt(item.iMax.value, 10) || 120),
          flow: Math.max(0.5, parseFloat(item.iFlow.value) || 3.0),
          salineMl: Math.max(0, parseInt(item.iSal.value, 10) || 40)
        }));
        saveCfg(cfg);
        cfgModal.classList.add("hidden");
        renderActiveTab();
        global.ORClient.showToast("Protocolos locales guardados");
      });

      footer.appendChild(btnReset);
      footer.appendChild(btnCancel);
      footer.appendChild(btnSave);
      modalCard.appendChild(footer);

      cfgModal.appendChild(modalCard);
      cfgModal.classList.remove("hidden");
    }

    btnProtocols.addEventListener("click", openProtocolsModal);

    function renderActiveTab() {
      if (activeTab === "tfg") renderTfgTab();
      else if (activeTab === "contrast") renderContrastTab();
      else renderDoseTab();
    }

    renderActiveTab();

    return {
      destroy() {
        stopSim();
        clearNode(container);
      }
    };
  }

  global.ScanerTools = Object.freeze({ mount });
})(window);
