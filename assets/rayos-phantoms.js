/**
 * Motor de Fantomas Radiográficos (Beer-Lambert en Canvas 2D) y Siluetas Anatómicas de Posicionamiento.
 * - 100% código liviano sin imágenes externas ni fotos.
 * - Física diferencial por tejido (aire, tejido blando, hueso trabecular y cortical) según kVp, mAs y DFI.
 * - Ruido cuántico real píxel a píxel dependiente de fotones incidentes.
 * - Prevención estricta de XSS/CSP: solo createElement/createElementNS y textContent.
 */
(function (global) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const CW = 440;
  const CH = 330;

  // Buffers reutilizables para evitar asignaciones en cada movimiento de slider
  let softCanvas = null;
  let boneCanvas = null;
  let softCtx = null;
  let boneCtx = null;

  function ensureOffscreen() {
    if (!softCanvas) {
      softCanvas = document.createElement("canvas");
      softCanvas.width = CW;
      softCanvas.height = CH;
      softCtx = softCanvas.getContext("2d", { willReadFrequently: true });

      boneCanvas = document.createElement("canvas");
      boneCanvas.width = CW;
      boneCanvas.height = CH;
      boneCtx = boneCanvas.getContext("2d", { willReadFrequently: true });
    }
    softCtx.clearRect(0, 0, CW, CH);
    boneCtx.clearRect(0, 0, CW, CH);
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => node.setAttribute(k, String(attrs[k])));
    }
    return node;
  }

  /* ==========================================================================
     1. ESQUEMA DE TOMA CON SILUETAS HUMANAS ANATÓMICAS CLARAS
     ========================================================================== */

  function getTargetZone(phantom) {
    switch (phantom) {
      case "skull":
        return { standY: 66, supineX: 88, label: "Cráneo / CPN" };
      case "spine_ap":
      case "spine_lat":
        return { standY: 118, supineX: 172, label: "Columna" };
      case "shoulder":
        return { standY: 96, supineX: 132, label: "Hombro" };
      case "chest_pa":
      case "chest_lat":
        return { standY: 116, supineX: 146, label: "Tórax" };
      case "abdomen":
        return { standY: 142, supineX: 176, label: "Abdomen" };
      case "pelvis":
        return { standY: 162, supineX: 202, label: "Pelvis / Caderas" };
      case "knee_ap":
      case "knee_lat":
        return { standY: 202, supineX: 256, label: "Articulación" };
      case "ankle":
      case "foot":
        return { standY: 228, supineX: 292, label: "Tobillo / Pie" };
      case "hand":
        return { standY: 144, supineX: 210, label: "Mano / Muñeca" };
      default:
        return { standY: 126, supineX: 170, label: "Región" };
    }
  }

  function renderSetup(host, proj, simState) {
    const { clearNode } = global.ORClient;
    clearNode(host);

    const svg = svgEl("svg", { viewBox: "0 0 400 280" });
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: 400, height: 280, fill: "#070c18" }));

    // Grilla sutil de sala RX
    for (let gx = 40; gx < 400; gx += 40) {
      svg.appendChild(svgEl("line", { x1: gx, y1: 0, x2: gx, y2: 280, stroke: "#0f1a2e", "stroke-width": 1 }));
    }
    for (let gy = 40; gy < 280; gy += 40) {
      svg.appendChild(svgEl("line", { x1: 0, y1: gy, x2: 400, y2: gy, stroke: "#0f1a2e", "stroke-width": 1 }));
    }

    const posture = (proj.posture || "").toLowerCase();
    const isStanding = posture.indexOf("biped") !== -1;
    const isSeated = posture.indexOf("sedest") !== -1;
    const angle = Number(proj.angle) || 0;
    const sid = Number(simState.sid) || Number(proj.sid) || 100;
    const zone = getTargetZone(proj.phantom);

    // Barra superior informativa
    const hdr = svgEl("text", { x: 14, y: 20, fill: "#94a3b8", "font-size": 11, "font-weight": "bold" });
    hdr.textContent =
      (proj.posture || "Estación") +
      " · DFI " +
      sid +
      " cm · RC " +
      (angle >= 0 ? "+" + angle : angle) +
      "°";
    svg.appendChild(hdr);

    if (isStanding) {
      // ===== BIPEDESTACIÓN FRENTE A ESTATIVO MURAL =====
      const detX = 330;
      const tubeX = Math.max(54, Math.min(148, 320 - sid * 1.32));
      const targetY = zone.standY;
      const dy = Math.tan((angle * Math.PI) / 180) * (detX - tubeX) * 0.35;

      // Suelo
      svg.appendChild(svgEl("line", { x1: 24, y1: 248, x2: 376, y2: 248, stroke: "#334155", "stroke-width": 2 }));

      // Haz colimado
      svg.appendChild(
        svgEl("polygon", {
          points: `${tubeX + 26},${targetY} ${detX},${targetY - 46 - dy} ${detX},${targetY + 46 - dy}`,
          fill: "rgba(250, 204, 21, 0.13)",
          stroke: "rgba(250, 204, 21, 0.48)",
          "stroke-width": 1
        })
      );

      // Rayo central
      svg.appendChild(
        svgEl("line", {
          x1: tubeX + 26,
          y1: targetY,
          x2: detX,
          y2: targetY - dy,
          stroke: "#facc15",
          "stroke-width": 2,
          "stroke-dasharray": "6 4"
        })
      );

      // Columna del tubo y cabezal RX
      svg.appendChild(svgEl("line", { x1: tubeX, y1: 26, x2: tubeX, y2: targetY - 18, stroke: "#475569", "stroke-width": 5 }));
      const tubeG = svgEl("g", { transform: `translate(${tubeX}, ${targetY}) rotate(${-angle})` });
      tubeG.appendChild(svgEl("rect", { x: -24, y: -16, width: 44, height: 32, rx: 6, fill: "#334155", stroke: "#cbd5e1", "stroke-width": 1.5 }));
      tubeG.appendChild(svgEl("rect", { x: 18, y: -11, width: 12, height: 22, rx: 2, fill: "#facc15" }));
      tubeG.appendChild(svgEl("circle", { cx: -4, cy: 0, r: 5, fill: "#38bdf8" }));
      svg.appendChild(tubeG);

      // Silueta humana anatómica de perfil junto al estativo
      const px = 292;
      const isLat = proj.phantom === "chest_lat" || proj.phantom === "spine_lat";
      const sil = svgEl("g", { fill: "#1e3a5f", stroke: "#38bdf8", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
      // Cabeza y cuello (mirando hacia el estativo en PA/Waters, o perfil)
      sil.appendChild(svgEl("ellipse", { cx: px + 3, cy: 62, rx: 13, ry: 16 }));
      sil.appendChild(svgEl("path", { d: `M ${px - 2} 77 L ${px + 6} 77 L ${px + 8} 89 L ${px - 5} 89 Z` }));
      // Torso anatómico (pecho + espalda + abdomen + pelvis)
      sil.appendChild(
        svgEl("path", {
          d: `M ${px - 14} 91 C ${px - 16} 118 ${px - 14} 145 ${px - 11} 166 L ${px + 13} 166 C ${px + 18} 142 ${px + 19} 115 ${px + 15} 91 Z`
        })
      );
      // Piernas y pies apoyados en el suelo
      sil.appendChild(
        svgEl("path", {
          d: `M ${px - 10} 166 L ${px - 12} 206 L ${px - 10} 244 L ${px + 6} 244 L ${px + 2} 237 L ${px + 3} 206 L ${px + 10} 166 Z`
        })
      );
      // Brazos según proyección
      if (isLat) {
        // Brazos elevados sobre la cabeza en Tórax Lateral
        sil.appendChild(
          svgEl("path", {
            d: `M ${px} 96 L ${px - 12} 66 L ${px + 6} 42`,
            fill: "none",
            stroke: "#7dd3fc",
            "stroke-width": 7
          })
        );
      } else if (proj.phantom === "chest_pa") {
        // Manos en caderas rotando hombros hacia adelante
        sil.appendChild(
          svgEl("path", {
            d: `M ${px - 4} 98 L ${px - 20} 126 L ${px - 6} 152`,
            fill: "none",
            stroke: "#7dd3fc",
            "stroke-width": 7
          })
        );
      } else {
        // Brazo relajado al costado
        sil.appendChild(
          svgEl("path", {
            d: `M ${px - 3} 98 L ${px - 6} 156`,
            fill: "none",
            stroke: "#7dd3fc",
            "stroke-width": 7
          })
        );
      }
      svg.appendChild(sil);

      // Resaltado de zona anatómica en estudio
      svg.appendChild(
        svgEl("circle", {
          cx: px + 2,
          cy: targetY,
          r: 18,
          fill: "rgba(250, 204, 21, 0.22)",
          stroke: "#facc15",
          "stroke-width": 1.6,
          "stroke-dasharray": "3 3"
        })
      );

      // Estativo mural + Bucky
      svg.appendChild(svgEl("rect", { x: detX, y: 60, width: 14, height: 146, rx: 3, fill: "#0f172a", stroke: "#10b981", "stroke-width": 2 }));
      svg.appendChild(svgEl("rect", { x: detX + 16, y: 36, width: 8, height: 212, rx: 2, fill: "#475569" }));

      // Cota DFI
      svg.appendChild(svgEl("line", { x1: tubeX, y1: 262, x2: detX, y2: 262, stroke: "#64748b", "stroke-width": 1.5 }));
      const dfiTxt = svgEl("text", { x: (tubeX + detX) / 2, y: 274, fill: "#cbd5e1", "font-size": 11, "text-anchor": "middle" });
      dfiTxt.textContent = "DFI = " + sid + " cm · Zona: " + zone.label;
      svg.appendChild(dfiTxt);
    } else if (isSeated) {
      // ===== SEDESTACIÓN JUNTO A MESA (Mano, Muñeca, Codo, Pie) =====
      const detY = 198;
      const tubeY = Math.max(46, Math.min(104, detY - sid * 1.1));
      const cx = 236;
      const dx = Math.tan((angle * Math.PI) / 180) * (detY - tubeY) * 0.45;

      // Suelo
      svg.appendChild(svgEl("line", { x1: 24, y1: 252, x2: 376, y2: 252, stroke: "#334155", "stroke-width": 2 }));

      // Haz colimado
      svg.appendChild(
        svgEl("polygon", {
          points: `${cx},${tubeY + 20} ${cx - 46 + dx},${detY} ${cx + 46 + dx},${detY}`,
          fill: "rgba(250, 204, 21, 0.13)",
          stroke: "rgba(250, 204, 21, 0.48)",
          "stroke-width": 1
        })
      );
      svg.appendChild(
        svgEl("line", {
          x1: cx,
          y1: tubeY + 20,
          x2: cx + dx,
          y2: detY,
          stroke: "#facc15",
          "stroke-width": 2,
          "stroke-dasharray": "6 4"
        })
      );

      // Tubo RX superior
      const tubeG = svgEl("g", { transform: `translate(${cx}, ${tubeY}) rotate(${-angle})` });
      tubeG.appendChild(svgEl("rect", { x: -24, y: -14, width: 48, height: 28, rx: 6, fill: "#334155", stroke: "#cbd5e1", "stroke-width": 1.5 }));
      tubeG.appendChild(svgEl("rect", { x: -12, y: 12, width: 24, height: 10, rx: 2, fill: "#facc15" }));
      svg.appendChild(tubeG);

      // Silla / taburete
      svg.appendChild(svgEl("rect", { x: 76, y: 204, width: 52, height: 8, rx: 3, fill: "#475569" }));
      svg.appendChild(svgEl("line", { x1: 102, y1: 212, x2: 102, y2: 252, stroke: "#475569", "stroke-width": 5 }));

      // Silueta sentada junto a la mesa
      const sil = svgEl("g", { fill: "#1e3a5f", stroke: "#38bdf8", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
      sil.appendChild(svgEl("ellipse", { cx: 104, cy: 106, rx: 13, ry: 16 }));
      sil.appendChild(svgEl("path", { d: "M 92 126 L 116 126 L 122 198 L 90 198 Z" }));
      if (proj.phantom === "foot") {
        // Pierna flexionada apoyando pie sobre detector en mesa
        sil.appendChild(svgEl("path", { d: "M 118 190 L 182 154 L 228 192 L 254 192", fill: "none", stroke: "#7dd3fc", "stroke-width": 10 }));
      } else {
        // Piernas abajo y brazo/mano apoyado sobre detector en mesa
        sil.appendChild(svgEl("path", { d: "M 118 194 L 154 198 L 156 248", fill: "none", stroke: "#38bdf8", "stroke-width": 9 }));
        sil.appendChild(svgEl("path", { d: "M 114 138 L 164 190 L 246 190", fill: "none", stroke: "#7dd3fc", "stroke-width": 8 }));
      }
      svg.appendChild(sil);

      // Resaltado zona anatómica sobre detector
      svg.appendChild(
        svgEl("circle", {
          cx: cx,
          cy: detY - 6,
          r: 16,
          fill: "rgba(250, 204, 21, 0.22)",
          stroke: "#facc15",
          "stroke-width": 1.6,
          "stroke-dasharray": "3 3"
        })
      );

      // Mesa + detector directo
      svg.appendChild(svgEl("rect", { x: 166, y: detY + 4, width: 174, height: 12, rx: 4, fill: "#334155" }));
      svg.appendChild(svgEl("rect", { x: cx - 36, y: detY - 2, width: 72, height: 6, rx: 2, fill: "#0f172a", stroke: "#10b981", "stroke-width": 2 }));
      svg.appendChild(svgEl("rect", { x: 244, y: detY + 16, width: 18, height: 36, fill: "#475569" }));

      const dfiTxt = svgEl("text", { x: 200, y: 272, fill: "#cbd5e1", "font-size": 11, "text-anchor": "middle" });
      dfiTxt.textContent = "DFI = " + sid + " cm · Sin Bucky (mesa directa) · Zona: " + zone.label;
      svg.appendChild(dfiTxt);
    } else {
      // ===== DECÚBITO SUPINO / LATERAL SOBRE MESA RX =====
      const detY = 204;
      const tubeY = Math.max(46, Math.min(104, detY - sid * 1.1));
      const cx = zone.supineX;
      const dx = Math.tan((angle * Math.PI) / 180) * (detY - tubeY) * 0.45;

      // Suelo
      svg.appendChild(svgEl("line", { x1: 24, y1: 256, x2: 376, y2: 256, stroke: "#334155", "stroke-width": 2 }));

      // Haz colimado
      svg.appendChild(
        svgEl("polygon", {
          points: `${cx},${tubeY + 20} ${cx - 52 + dx},${detY} ${cx + 52 + dx},${detY}`,
          fill: "rgba(250, 204, 21, 0.13)",
          stroke: "rgba(250, 204, 21, 0.48)",
          "stroke-width": 1
        })
      );
      svg.appendChild(
        svgEl("line", {
          x1: cx,
          y1: tubeY + 20,
          x2: cx + dx,
          y2: detY,
          stroke: "#facc15",
          "stroke-width": 2,
          "stroke-dasharray": "6 4"
        })
      );

      // Tubo RX
      svg.appendChild(svgEl("line", { x1: cx, y1: 22, x2: cx, y2: tubeY - 14, stroke: "#475569", "stroke-width": 5 }));
      const tubeG = svgEl("g", { transform: `translate(${cx}, ${tubeY}) rotate(${-angle})` });
      tubeG.appendChild(svgEl("rect", { x: -24, y: -14, width: 48, height: 28, rx: 6, fill: "#334155", stroke: "#cbd5e1", "stroke-width": 1.5 }));
      tubeG.appendChild(svgEl("rect", { x: -12, y: 12, width: 24, height: 10, rx: 2, fill: "#facc15" }));
      tubeG.appendChild(svgEl("circle", { cx: 0, cy: -2, r: 4.5, fill: "#38bdf8" }));
      svg.appendChild(tubeG);

      // Silueta humana en decúbito sobre mesa
      const sil = svgEl("g", { fill: "#1e3a5f", stroke: "#38bdf8", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
      // Almohada bajo cabeza
      sil.appendChild(svgEl("rect", { x: 64, y: 194, width: 32, height: 8, rx: 4, fill: "#334155", stroke: "none" }));
      // Cabeza + cuello
      sil.appendChild(svgEl("ellipse", { cx: 86, cy: 184, rx: 15, ry: 12 }));
      // Torso + abdomen + pelvis
      sil.appendChild(
        svgEl("path", {
          d: "M 104 176 C 134 171 178 173 212 178 L 214 200 L 104 200 Z"
        })
      );
      // Piernas (flexionadas en Lumbar para rectificar lordosis, extendidas en resto)
      if (proj.id === "lumbar-ap" || proj.id === "lumbar-lat") {
        sil.appendChild(svgEl("path", { d: "M 212 190 L 258 164 L 292 196 L 306 196", fill: "none", stroke: "#7dd3fc", "stroke-width": 11 }));
      } else {
        sil.appendChild(svgEl("path", { d: "M 212 188 L 266 190 L 314 192 L 318 178", fill: "none", stroke: "#7dd3fc", "stroke-width": 11 }));
      }
      // Brazo
      sil.appendChild(svgEl("path", { d: "M 116 184 L 184 188", fill: "none", stroke: "#bae6fd", "stroke-width": 6 }));
      svg.appendChild(sil);

      // Resaltado zona anatómica
      svg.appendChild(
        svgEl("circle", {
          cx: cx,
          cy: 188,
          r: 18,
          fill: "rgba(250, 204, 21, 0.22)",
          stroke: "#facc15",
          "stroke-width": 1.6,
          "stroke-dasharray": "3 3"
        })
      );

      // Mesa RX + bandeja Bucky + pedestal
      svg.appendChild(svgEl("rect", { x: 46, y: detY, width: 308, height: 12, rx: 4, fill: "#334155" }));
      svg.appendChild(svgEl("rect", { x: cx - 44, y: detY + 14, width: 88, height: 9, rx: 2, fill: "#0f172a", stroke: "#10b981", "stroke-width": 2 }));
      svg.appendChild(svgEl("rect", { x: 162, y: detY + 25, width: 76, height: 31, rx: 3, fill: "#475569" }));

      const dfiTxt = svgEl("text", { x: 200, y: 274, fill: "#cbd5e1", "font-size": 11, "text-anchor": "middle" });
      dfiTxt.textContent = "DFI = " + sid + " cm · Zona: " + zone.label;
      svg.appendChild(dfiTxt);
    }

    host.appendChild(svg);
  }

  /* ==========================================================================
     2. MAPAS DE DENSIDAD ANATÓMICA (TEJIDO BLANDO + HUESO) PARA BEER-LAMBERT
     softCtx: brillo 0..255 => espesor equivalente de tejido blando
     boneCtx: brillo 0..255 => espesor equivalente de hueso (trabecular + cortical)
     ========================================================================== */

  function drawSoftGlow(ctx, x, y, rx, ry, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.7, `rgba(255,255,255,${alpha * 0.65})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBoneCapsule(ctx, x1, y1, x2, y2, width, trabAlpha, cortAlpha) {
    ctx.save();
    ctx.lineCap = "round";
    // Cortical exterior más densa
    ctx.strokeStyle = `rgba(255,255,255,${cortAlpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Canal medular / trabecular ligeramente menos denso en el centro
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = `rgba(0,0,0,${Math.max(0.08, cortAlpha - trabAlpha)})`;
    ctx.lineWidth = Math.max(2, width * 0.45);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function buildDensityMaps(phantomType, rotDeg) {
    ensureOffscreen();
    const rot = (rotDeg || 0) * 1.45;
    const s = softCtx;
    const b = boneCtx;

    // Fondo de aire (0) en ambos mapas
    if (phantomType === "chest_pa") {
      // Silueta corporal torácica + hombros + cuello
      s.fillStyle = "rgba(255,255,255,0.48)";
      s.beginPath();
      s.roundRect(78, 34, 284, 276, 56);
      s.fill();
      // Cuello
      s.fillStyle = "rgba(255,255,255,0.38)";
      s.fillRect(190, 6, 60, 40);

      // Campos pulmonares llenos de aire (restamos densidad de tejido blando)
      s.save();
      s.globalCompositeOperation = "destination-out";
      drawSoftGlow(s, 158, 158, 66, 108, 0.88);
      drawSoftGlow(s, 282, 158, 66, 108, 0.88);
      s.restore();

      // Trama broncovascular sutil (hilio hacia periferia)
      s.strokeStyle = "rgba(255,255,255,0.16)";
      s.lineWidth = 2;
      for (let i = -3; i <= 3; i += 1) {
        s.beginPath();
        s.moveTo(196, 150 + i * 10);
        s.quadraticCurveTo(156, 145 + i * 20, 118, 155 + i * 26);
        s.stroke();
        s.beginPath();
        s.moveTo(244, 150 + i * 10);
        s.quadraticCurveTo(284, 145 + i * 20, 322, 155 + i * 26);
        s.stroke();
      }

      // Mediastino + silueta cardíaca (más denso hacia izquierda del paciente = derecha en PA)
      drawSoftGlow(s, 222, 128, 34, 88, 0.56);
      drawSoftGlow(s, 248, 198, 46, 48, 0.65);
      // Cúpulas diafragmáticas y abdomen superior
      drawSoftGlow(s, 156, 288, 92, 54, 0.72);
      drawSoftGlow(s, 284, 294, 92, 52, 0.72);

      // Tráquea (columna aérea central)
      s.save();
      s.globalCompositeOperation = "destination-out";
      s.fillStyle = "rgba(0,0,0,0.45)";
      s.fillRect(214 + rot * 0.25, 16, 12, 86);
      s.restore();

      // HUESOS: Columna dorsal + apófisis espinosas (se desplazan con rotación)
      for (let i = 0; i < 11; i += 1) {
        const y = 34 + i * 22;
        b.fillStyle = "rgba(255,255,255,0.34)";
        b.beginPath();
        b.roundRect(204 + rot * 0.3, y, 32, 17, 4);
        b.fill();
        b.fillStyle = "rgba(255,255,255,0.55)";
        b.beginPath();
        b.ellipse(220 + rot * 0.75, y + 9, 3.5, 6, 0, 0, Math.PI * 2);
        b.fill();
      }

      // 10 arcos costales posteriores + arcos anteriores tenues
      b.lineCap = "round";
      for (let i = 0; i < 10; i += 1) {
        const y = 52 + i * 20;
        b.strokeStyle = "rgba(255,255,255,0.38)";
        b.lineWidth = 5;
        b.beginPath();
        b.moveTo(212, y);
        b.quadraticCurveTo(148, y - 10, 96, y + 16);
        b.stroke();
        b.beginPath();
        b.moveTo(228, y);
        b.quadraticCurveTo(292, y - 10, 344, y + 16);
        b.stroke();

        // Costillas anteriores oblicuas descendentes
        if (i < 6) {
          b.strokeStyle = "rgba(255,255,255,0.22)";
          b.lineWidth = 4;
          b.beginPath();
          b.moveTo(104, y + 20);
          b.quadraticCurveTo(148, y + 40, 186, y + 48);
          b.stroke();
          b.beginPath();
          b.moveTo(336, y + 20);
          b.quadraticCurveTo(292, y + 40, 254, y + 48);
          b.stroke();
        }
      }

      // Clavículas (asimetría respecto a espinosas evidencia rotación)
      drawBoneCapsule(b, 206 - rot * 0.35, 68, 102, 56, 8, 0.55, 0.78);
      drawBoneCapsule(b, 234 - rot * 0.35, 68, 338, 56, 8, 0.55, 0.78);

      // Cabezas humerales en los bordes
      drawSoftGlow(b, 80, 92, 18, 22, 0.45);
      drawSoftGlow(b, 360, 92, 18, 22, 0.45);
      return;
    }

    if (phantomType === "chest_lat") {
      // Silueta torácica lateral
      s.fillStyle = "rgba(255,255,255,0.52)";
      s.beginPath();
      s.roundRect(126, 22, 194, 286, 44);
      s.fill();
      // Espacio pulmonar retroesternal y retrocardíaco
      s.save();
      s.globalCompositeOperation = "destination-out";
      drawSoftGlow(s, 214, 152, 68, 104, 0.82);
      s.restore();
      // Corazón anterior y diafragma
      drawSoftGlow(s, 178, 198, 42, 46, 0.62);
      drawSoftGlow(s, 222, 288, 94, 52, 0.75);

      // Esternón anterior
      drawBoneCapsule(b, 146, 56, 142, 190, 9, 0.5, 0.72);
      // Columna dorsal posterior
      for (let i = 0; i < 11; i += 1) {
        const y = 36 + i * 21;
        b.fillStyle = "rgba(255,255,255,0.48)";
        b.beginPath();
        b.roundRect(262, y, 28, 16, 3);
        b.fill();
      }
      // Arcos costales posteriores (se desdoblan con rotación)
      b.strokeStyle = "rgba(255,255,255,0.34)";
      b.lineWidth = 4;
      for (let i = 0; i < 9; i += 1) {
        const y = 52 + i * 21;
        b.beginPath();
        b.moveTo(278, y);
        b.quadraticCurveTo(306, y + 10, 272, y + 26);
        b.stroke();
        if (Math.abs(rotDeg) > 2) {
          b.beginPath();
          b.moveTo(278 + rot * 0.65, y);
          b.quadraticCurveTo(306 + rot * 0.65, y + 10, 272 + rot * 0.65, y + 26);
          b.stroke();
        }
      }
      return;
    }

    if (phantomType === "abdomen") {
      // Silueta abdominal
      s.fillStyle = "rgba(255,255,255,0.62)";
      s.beginPath();
      s.roundRect(88, 16, 264, 300, 42);
      s.fill();
      // Hígado (cuadrante superior derecho) y sombras renales / psoas
      drawSoftGlow(s, 148, 86, 56, 42, 0.34);
      drawSoftGlow(s, 162, 146, 22, 34, 0.22);
      drawSoftGlow(s, 278, 140, 22, 34, 0.22);
      // Gas intestinal / cámara gástrica radiolúcida
      s.save();
      s.globalCompositeOperation = "destination-out";
      drawSoftGlow(s, 284, 78, 28, 20, 0.58);
      drawSoftGlow(s, 156, 184, 24, 16, 0.45);
      drawSoftGlow(s, 264, 194, 22, 14, 0.42);
      s.restore();

      // Costillas inferiores
      b.strokeStyle = "rgba(255,255,255,0.35)";
      b.lineWidth = 6;
      for (let i = 0; i < 3; i += 1) {
        const y = 30 + i * 18;
        b.beginPath();
        b.moveTo(208, y);
        b.quadraticCurveTo(148, y + 4, 102, y + 26);
        b.stroke();
        b.beginPath();
        b.moveTo(232, y);
        b.quadraticCurveTo(292, y + 4, 338, y + 26);
        b.stroke();
      }
      // Columna lumbar
      for (let i = 0; i < 6; i += 1) {
        const y = 44 + i * 32;
        b.fillStyle = "rgba(255,255,255,0.52)";
        b.beginPath();
        b.roundRect(194 + rot * 0.35, y, 52, 24, 5);
        b.fill();
        b.fillStyle = "rgba(255,255,255,0.72)";
        b.beginPath();
        b.ellipse(220 + rot * 0.7, y + 12, 4, 8, 0, 0, Math.PI * 2);
        b.fill();
      }
      // Crestas ilíacas inferiores
      drawSoftGlow(b, 146, 268, 54, 42, 0.62);
      drawSoftGlow(b, 294, 268, 54, 42, 0.62);
      return;
    }

    if (phantomType === "pelvis") {
      s.fillStyle = "rgba(255,255,255,0.58)";
      s.beginPath();
      s.roundRect(44, 28, 352, 274, 46);
      s.fill();

      // Alas ilíacas (asimetría con rotación)
      const rxL = Math.max(36, 70 - rot * 0.8);
      const rxR = Math.max(36, 70 + rot * 0.8);
      drawSoftGlow(b, 134, 128, rxL, 62, 0.72);
      drawSoftGlow(b, 306, 128, rxR, 62, 0.72);
      // Sacro
      b.fillStyle = "rgba(255,255,255,0.58)";
      b.beginPath();
      b.moveTo(186, 74);
      b.lineTo(254, 74);
      b.lineTo(238, 178);
      b.lineTo(202, 178);
      b.closePath();
      b.fill();
      // Anillo pélvico y ramas pubianas
      b.strokeStyle = "rgba(255,255,255,0.78)";
      b.lineWidth = 11;
      b.beginPath();
      b.ellipse(174, 212, 24, 17, 0, 0, Math.PI * 2);
      b.stroke();
      b.beginPath();
      b.ellipse(266, 212, 24, 17, 0, 0, Math.PI * 2);
      b.stroke();
      // Cabezas, cuellos y diáfisis femorales
      drawSoftGlow(b, 122, 198, 25, 25, 0.88);
      drawBoneCapsule(b, 122, 198, 86, 296, 22, 0.62, 0.9);
      drawSoftGlow(b, 318, 198, 25, 25, 0.88);
      drawBoneCapsule(b, 318, 198, 354, 296, 22, 0.62, 0.9);
      return;
    }

    if (phantomType === "spine_ap" || phantomType === "spine_lat") {
      s.fillStyle = "rgba(255,255,255,0.54)";
      s.beginPath();
      s.roundRect(124, 14, 192, 302, 24);
      s.fill();

      for (let i = 0; i < 6; i += 1) {
        const y = 30 + i * 46;
        if (phantomType === "spine_ap") {
          b.fillStyle = "rgba(255,255,255,0.56)";
          b.beginPath();
          b.roundRect(182, y, 76, 35, 6);
          b.fill();
          b.strokeStyle = "rgba(255,255,255,0.84)";
          b.lineWidth = 3;
          b.stroke();
          // Pedículos y espinosa
          b.fillStyle = "rgba(255,255,255,0.88)";
          b.beginPath();
          b.ellipse(198 + rot * 0.45, y + 16, 6, 9, 0, 0, Math.PI * 2);
          b.ellipse(242 + rot * 0.45, y + 16, 6, 9, 0, 0, Math.PI * 2);
          b.fill();
          b.beginPath();
          b.ellipse(220 + rot * 0.75, y + 20, 4.5, 11, 0, 0, Math.PI * 2);
          b.fill();
        } else {
          b.fillStyle = "rgba(255,255,255,0.6)";
          b.beginPath();
          b.roundRect(166, y, 56, 34, 5);
          b.fill();
          b.strokeStyle = "rgba(255,255,255,0.86)";
          b.lineWidth = 3;
          b.stroke();
          if (Math.abs(rotDeg) > 2) {
            b.strokeStyle = "rgba(255,255,255,0.55)";
            b.strokeRect(166 + rot * 0.45, y + 2, 56, 34);
          }
          // Apófisis espinosa posterior
          drawBoneCapsule(b, 224, y + 16, 266, y + 26, 9, 0.48, 0.74);
        }
      }
      return;
    }

    if (phantomType === "hand") {
      // Silueta de partes blandas de mano y muñeca
      s.fillStyle = "rgba(255,255,255,0.34)";
      s.beginPath();
      s.roundRect(142, 186, 156, 136, 34);
      s.fill();
      const fingers = [
        { x1: 162, y1: 204, x2: 118, y2: 132, w: 12 },
        { x1: 184, y1: 194, x2: 164, y2: 46, w: 11 },
        { x1: 212, y1: 188, x2: 212, y2: 28, w: 11 },
        { x1: 240, y1: 194, x2: 256, y2: 44, w: 10 },
        { x1: 264, y1: 204, x2: 294, y2: 84, w: 9 }
      ];
      fingers.forEach((f) => {
        s.strokeStyle = "rgba(255,255,255,0.32)";
        s.lineWidth = f.w * 2.1;
        s.lineCap = "round";
        s.beginPath();
        s.moveTo(f.x1, f.y1);
        s.lineTo(f.x2 + rot * 0.4, f.y2);
        s.stroke();
        drawBoneCapsule(b, f.x1, f.y1, f.x2 + rot * 0.4, f.y2, f.w, 0.55, 0.88);
      });
      // Carpo + radio + cúbito distales
      drawSoftGlow(b, 214, 216, 48, 22, 0.74);
      drawBoneCapsule(b, 192, 246, 184, 322, 28, 0.6, 0.9);
      drawBoneCapsule(b, 240, 248, 246, 322, 18, 0.56, 0.86);
      return;
    }

    if (phantomType === "knee_ap" || phantomType === "knee_lat") {
      s.fillStyle = "rgba(255,255,255,0.46)";
      s.beginPath();
      s.roundRect(136, 12, 168, 306, 36);
      s.fill();

      if (phantomType === "knee_ap") {
        // Fémur distal
        drawBoneCapsule(b, 220, 12, 220, 140, 62, 0.62, 0.9);
        drawSoftGlow(b, 192, 140, 32, 24, 0.78);
        drawSoftGlow(b, 248, 140, 32, 24, 0.78);
        // Rótula (se descentra al rotar)
        drawSoftGlow(b, 220 + rot * 0.85, 114, 26, 32, 0.46);
        // Tibia proximal + peroné
        drawSoftGlow(b, 220, 184, 58, 22, 0.76);
        drawBoneCapsule(b, 220, 186, 220, 322, 54, 0.62, 0.9);
        drawBoneCapsule(b, 274, 200, 278, 322, 16, 0.54, 0.84);
      } else {
        // Lateral de rodilla / codo
        drawBoneCapsule(b, 212, 12, 218, 146, 44, 0.6, 0.88);
        drawSoftGlow(b, 222, 148, 34, 30, 0.84);
        if (Math.abs(rotDeg) > 2) {
          drawSoftGlow(b, 222 + rot * 0.6, 148 + rot * 0.35, 34, 30, 0.48);
        }
        // Rótula anterior de perfil
        drawSoftGlow(b, 152, 134, 14, 28, 0.76);
        // Tibia flexionada
        drawBoneCapsule(b, 216, 186, 252, 322, 46, 0.6, 0.88);
      }
      return;
    }

    if (phantomType === "ankle") {
      s.fillStyle = "rgba(255,255,255,0.42)";
      s.beginPath();
      s.roundRect(142, 12, 156, 306, 34);
      s.fill();
      // Tibia distal + maléolo medial
      drawBoneCapsule(b, 206, 12, 206, 188, 50, 0.62, 0.9);
      drawSoftGlow(b, 174, 198, 16, 22, 0.82);
      // Peroné distal (se superpone más o menos según rotación)
      drawBoneCapsule(b, 258 - rot * 0.5, 12, 260 - rot * 0.5, 212, 18, 0.56, 0.86);
      // Astrágalo y calcáneo
      drawSoftGlow(b, 214, 226, 34, 26, 0.82);
      drawSoftGlow(b, 214, 276, 46, 28, 0.72);
      return;
    }

    if (phantomType === "foot") {
      s.fillStyle = "rgba(255,255,255,0.36)";
      s.beginPath();
      s.roundRect(138, 24, 164, 286, 48);
      s.fill();
      drawSoftGlow(b, 218, 238, 52, 54, 0.72);
      const toes = [174, 198, 218, 236, 254];
      toes.forEach((x, idx) => {
        drawBoneCapsule(b, x, 206, x + rot * 0.35, 52 + idx * 14, idx === 0 ? 15 : 9, 0.54, 0.86);
      });
      return;
    }

    if (phantomType === "shoulder") {
      s.fillStyle = "rgba(255,255,255,0.5)";
      s.beginPath();
      s.roundRect(54, 26, 326, 280, 44);
      s.fill();
      drawBoneCapsule(b, 74, 88, 264, 96, 14, 0.56, 0.84);
      // Escápula
      b.fillStyle = "rgba(255,255,255,0.44)";
      b.beginPath();
      b.moveTo(126, 110);
      b.lineTo(234, 120);
      b.lineTo(206, 274);
      b.closePath();
      b.fill();
      // Cabeza y diáfisis humeral
      drawSoftGlow(b, 276 + rot * 0.4, 152, 34, 34, 0.88);
      drawBoneCapsule(b, 278, 174, 286, 316, 34, 0.62, 0.9);
      return;
    }

    // Cráneo / CPN (Waters)
    drawSoftGlow(s, 220, 166, 118, 134, 0.58);
    // Calota craneal
    b.strokeStyle = "rgba(255,255,255,0.88)";
    b.lineWidth = 14;
    b.beginPath();
    b.ellipse(220, 162, 102, 122, 0, 0, Math.PI * 2);
    b.stroke();
    drawSoftGlow(b, 220, 162, 92, 112, 0.42);
    // Órbitas y senos maxilares (cavidades aéreas)
    b.save();
    b.globalCompositeOperation = "destination-out";
    drawSoftGlow(b, 176 + rot * 0.45, 132, 28, 22, 0.72);
    drawSoftGlow(b, 264 + rot * 0.45, 132, 28, 22, 0.72);
    drawSoftGlow(b, 182 + rot * 0.45, 192, 24, 26, 0.78);
    drawSoftGlow(b, 258 + rot * 0.45, 192, 24, 26, 0.78);
    b.restore();
    // Peñascos bajo senos maxilares + tabique nasal
    drawBoneCapsule(b, 128, 226, 312, 226, 11, 0.62, 0.88);
    drawBoneCapsule(b, 220 + rot * 0.55, 122, 220 + rot * 0.55, 206, 6, 0.6, 0.86);
  }

  function renderRadiograph(host, proj, optTech, simState) {
    let canvas = host.querySelector("canvas.rg-rad-canvas");
    if (!canvas) {
      const { clearNode } = global.ORClient;
      clearNode(host);
      canvas = document.createElement("canvas");
      canvas.width = CW;
      canvas.height = CH;
      canvas.className = "rg-rad-canvas";
      host.appendChild(canvas);
    }

    buildDensityMaps(proj.phantom || "chest_pa", simState.rotation);

    const softData = softCtx.getImageData(0, 0, CW, CH).data;
    const boneData = boneCtx.getImageData(0, 0, CW, CH).data;

    const ctx = canvas.getContext("2d");
    const out = ctx.createImageData(CW, CH);
    const dst = out.data;

    const optKvp = Math.max(35, Number(optTech.kvp) || 70);
    const optMas = Math.max(0.5, Number(optTech.mas) || 10);
    const optSid = Math.max(60, Number(proj.sid) || 100);

    const kvp = Math.max(35, Number(simState.kvp) || optKvp);
    const mas = Math.max(0.2, Number(simState.mas) || optMas);
    const sid = Math.max(60, Number(simState.sid) || optSid);

    // Física Beer-Lambert dependiente de kVp:
    // - Efecto fotoeléctrico en hueso cae rápido al subir kVp (menor contraste óseo a alto kVp)
    // - Efecto Compton en tejido blando varía más suave
    const kvpRatio = kvp / optKvp;
    const masRatio = mas / optMas;
    const sidRatio = optSid / sid;

    const relExposure = Math.pow(kvpRatio, 4) * masRatio * Math.pow(sidRatio, 2);
    const ei = Math.round(350 * relExposure);

    const muSoft = 1.05 * Math.pow(optKvp / kvp, 0.55);
    const muBone = 2.05 * Math.pow(optKvp / kvp, 1.45);

    // Fotones efectivos -> ruido cuántico real (moteado cuando falta mAs o DFI muy alta)
    const photonFactor = Math.max(0.12, relExposure);
    const noiseAmp = Math.min(42, 7.5 / Math.sqrt(photonFactor));

    // Generador pseudoaleatorio rápido (determinista por frame para no parpadear si no cambia nada)
    let seed = (Math.round(kvp * 10) * 73856093) ^ (Math.round(mas * 10) * 19349663) ^ (Math.round(sid) * 83492791);

    for (let i = 0; i < softData.length; i += 4) {
      const dSoft = softData[i + 3] / 255;
      const dBone = boneData[i + 3] / 255;

      // Atenuación Beer-Lambert: I = I0 * exp(-(muSoft*dSoft + muBone*dBone))
      const atten = Math.exp(-(muSoft * dSoft + muBone * dBone));
      const transmitted = relExposure * atten;

      // Curva característica de detector digital (negativo radiográfico: alta transmisión => negro, hueso denso => blanco)
      // log-compression suave tipo LUT clínica
      const norm = 1 - transmitted / (transmitted + 0.34);

      // Moteado cuántico mayor en regiones atenuadas o subexpuestas
      seed = (seed * 1664525 + 1013904223) | 0;
      const rand = ((seed >>> 16) / 32768) - 1; // -1..1
      const localNoise = rand * noiseAmp * (0.45 + 0.55 * (1 - atten));

      let gray = Math.round(norm * 248 + localNoise);
      if (gray < 4) gray = 4;
      if (gray > 250) gray = 250;

      // Tinte frío muy sutil tipo monitor diagnóstico DICOM (azul-grisáceo imperceptible)
      dst[i] = Math.max(0, gray - 3);
      dst[i + 1] = gray;
      dst[i + 2] = Math.min(255, gray + 5);
      dst[i + 3] = 255;
    }

    ctx.putImageData(out, 0, 0);

    // Viñeta sutil de colimación y marcas de consola
    const vig = ctx.createRadialGradient(CW / 2, CH / 2, CH * 0.34, CW / 2, CH / 2, CW * 0.62);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, CW, CH);

    // Marca de plomo "D"
    ctx.fillStyle = "#facc15";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.fillText("D", 16, 26);

    // Datos técnicos en esquina inferior derecha (estilo visor PACS)
    ctx.fillStyle = "rgba(226, 232, 240, 0.82)";
    ctx.font = "600 11px monospace";
    ctx.textAlign = "right";
    ctx.fillText(`${kvp} kVp · ${mas} mAs · DFI ${sid} cm`, CW - 12, CH - 12);
    ctx.textAlign = "left";

    return { relExposure, ei };
  }

  global.RayosPhantoms = Object.freeze({
    renderSetup,
    renderRadiograph
  });
})(window);
