/**
 * Guía Interactiva de Radiología Convencional + Simulador de Fantomas SVG
 * Exclusivo para salas de Rayos (/salas cuando room_code inicia con RAYOS).
 *
 * - Catálogo base de 20+ proyecciones (adulto + pediátricas), 100% editable.
 * - Exportar / Importar JSON local (sin subir nada a servidores ni GitHub).
 * - Simulador interactivo con fantomas vectoriales SVG (liviano, sin fotos):
 *   sliders de kVp, mAs, DFI y Rotación precargados con la técnica óptima.
 * - Prevención estricta de XSS/CSP: únicamente createElement/createElementNS y textContent.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "rayos_guide_catalog_v3_xr646_apr";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const REGIONS = [
    "Todas",
    "Tórax",
    "Abdomen",
    "Stitching / Largo",
    "Columna",
    "Pelvis/Cadera",
    "Cráneo/Cara",
    "Ext. Superior",
    "Ext. Inferior"
  ];

  const PHANTOM_OPTIONS = [
    { value: "chest_pa", label: "Tórax PA / AP" },
    { value: "chest_lat", label: "Tórax Lateral" },
    { value: "abdomen", label: "Abdomen" },
    { value: "whole_spine_ap", label: "Columna Total AP/PA (Auto Image Paste)" },
    { value: "whole_spine_lat", label: "Columna Total Lat (Auto Image Paste)" },
    { value: "long_legs_ap", label: "Telemetría EEII (Auto Image Paste)" },
    { value: "spine_ap", label: "Columna AP" },
    { value: "spine_lat", label: "Columna Lateral" },
    { value: "pelvis", label: "Pelvis AP" },
    { value: "skull", label: "Cráneo / CPN" },
    { value: "shoulder", label: "Hombro" },
    { value: "hand", label: "Mano / Muñeca" },
    { value: "knee_ap", label: "Rodilla AP / Rosenberg" },
    { value: "knee_lat", label: "Codo / Rodilla Lat" },
    { value: "ankle", label: "Tobillo / Pie" }
  ];

  const DEFAULT_CATALOG = [
    {
      id: "torax-pa",
      name: "Tórax PA",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_pa",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "Pecho apoyado en Estativo Mural Digital 5136848-2 (41×41 cm), mentón elevado, dorsos de manos en caderas rotando hombros adelante para despejar escápulas.",
      centralRay: "Perpendicular (0°) al plano medio sagital a nivel de T7 (ángulos inferiores de escápulas).",
      angle: 0,
      sid: 180,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["L", "R"],
      cuMm: 0.1,
      collimation: "Desde vértices pulmonares (C7) hasta ángulos costofrénicos; bordes laterales ajustados a parrilla costal.",
      respiration: "Segunda inspiración profunda sostenida.",
      tech: {
        slim: { kvp: 115, mas: 1.4 },
        std: { kvp: 120, mas: 2.0 },
        large: { kvp: 125, mas: 3.2 }
      },
      criteria: [
        "10 arcos costales posteriores visibles sobre el diafragma (inspiración adecuada).",
        "Extremos internos de clavículas equidistantes a apófisis espinosas (sin rotación).",
        "Escápulas fuera de los campos pulmonares; trama vascular nítida hasta periferia."
      ],
      errors: [
        "Rotación del paciente: clavículas asimétricas y falsa cardiomegalia.",
        "Inspiración insuficiente (< 9 arcos posteriores): simula congestión basal."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, AEC cámaras L+R, +0.1 mm Cu, objetivo DEI ~1.0 (2.5–3.5 µGy)."
    },
    {
      id: "torax-lat",
      name: "Tórax Lateral Izquierda",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_lat",
      mode: "Wallstand",
      posture: "Wallstand (Lateral Izq.)",
      patientPosition: "Costado izquierdo apoyado contra Estativo Mural Digital, brazos elevados sobre la cabeza, plano medio sagital paralelo al detector.",
      centralRay: "Perpendicular (0°) a nivel de T7, línea axilar media.",
      angle: 0,
      sid: 180,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0.1,
      collimation: "Desde vértices hasta ángulos costofrénicos posteriores, incluyendo esternón y columna dorsal.",
      respiration: "Inspiración profunda sostenida.",
      tech: {
        slim: { kvp: 120, mas: 3.5 },
        std: { kvp: 125, mas: 5.0 },
        large: { kvp: 130, mas: 8.0 }
      },
      criteria: [
        "Arcos costales posteriores superpuestos (separación < 1 cm).",
        "Espacios retroesternal y retrocardíaco despejados sin superposición de húmeros.",
        "Esternón de perfil verdadero y ángulos costofrénicos posteriores libres."
      ],
      errors: [
        "Brazos mal elevados: húmeros y partes blandas oscurecen vértices.",
        "Paciente rotado: doble contorno marcado de arcos costales posteriores."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, AEC cámara C, +0.1 mm Cu."
    },
    {
      id: "torax-ap",
      name: "Tórax AP (Camilla / Mesa Libre)",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_pa",
      mode: "Table_Free",
      posture: "Mesa Libre (Decúbito / Camilla)",
      patientPosition: "Decúbito supino o semisentado en mesa móvil radiolúcida (sin Bucky ni AEC). Detector FPD libre centrado 5 cm sobre hombros.",
      centralRay: "Perpendicular (0°) al esternón, 8–10 cm bajo la escotadura yugular.",
      angle: 0,
      sid: 110,
      receptor: "FPD libre 41×41 cm (Sin Bucky)",
      grid: "None",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: [],
      cuMm: 0,
      collimation: "Campos pulmonares completos desde vértices hasta senos costofrénicos.",
      respiration: "Inspiración máxima posible.",
      tech: {
        slim: { kvp: 85, mas: 1.8 },
        std: { kvp: 90, mas: 2.5 },
        large: { kvp: 96, mas: 4.0 }
      },
      criteria: [
        "Clavículas simétricas sin rotación, ambos senos costofrénicos incluidos.",
        "Tráquea centrada y catéteres/sondas evaluables con claridad."
      ],
      errors: [
        "Exceso de kVp sin rejilla: velo de dispersión reduce contraste pulmonar.",
        "En mesa móvil radiolúcida el AEC está deshabilitado: ajustar kVp/mAs manual."
      ],
      notes: "Modo Table_Free: sin rejilla y sin AEC (técnica manual 90 kVp / 2.5 mAs a 110 cm)."
    },
    {
      id: "abdomen-pie",
      name: "Abdomen Simple de Pie",
      region: "Abdomen",
      pediatric: false,
      phantom: "abdomen",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital 5136848-2, peso simétrico en ambos pies, brazos separados del tronco.",
      centralRay: "Perpendicular (0°) en línea media, 5 cm por encima de crestas ilíacas para incluir hemidiafragmas.",
      angle: 0,
      sid: 110,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde cúpulas diafragmáticas hasta crestas ilíacas / sínfisis según altura del paciente.",
      respiration: "Apnea en espiración completa (esperar 5 min de pie para neumoperitoneo).",
      tech: {
        slim: { kvp: 76, mas: 10 },
        std: { kvp: 80, mas: 16 },
        large: { kvp: 86, mas: 28 }
      },
      criteria: [
        "Ambos hemidiafragmas completamente incluidos para descartar aire libre subdiafragmático.",
        "Niveles hidroaéreos nítidos sin borrosidad cinética.",
        "Columna vertebral centrada y crestas ilíacas simétricas."
      ],
      errors: [
        "Centraje demasiado bajo: corta los hemidiafragmas impidiendo ver neumoperitoneo."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 110 cm, AEC cámara C."
    },
    {
      id: "abdomen-decubito",
      name: "Abdomen Decúbito Supino (Mesa Libre)",
      region: "Abdomen",
      pediatric: false,
      phantom: "abdomen",
      mode: "Table_Free",
      posture: "Mesa Libre (Decúbito Supino)",
      patientPosition: "Decúbito supino sobre mesa móvil radiolúcida (sin Bucky ni AEC), rejilla portátil 8:1 sobre FPD centrada en línea media.",
      centralRay: "Perpendicular (0°) al plano medio sagital a nivel de crestas ilíacas.",
      angle: 0,
      sid: 100,
      receptor: "FPD libre + Rejilla 8:1 (Sin AEC)",
      grid: "8:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: [],
      cuMm: 0,
      collimation: "Desde apófisis xifoides hasta sínfisis púbica, incluyendo paredes abdominales laterales.",
      respiration: "Apnea en espiración.",
      tech: {
        slim: { kvp: 72, mas: 12 },
        std: { kvp: 75, mas: 20 },
        large: { kvp: 82, mas: 34 }
      },
      criteria: [
        "Sínfisis púbica incluida en el borde inferior; siluetas renales y líneas del psoas visibles.",
        "Sin corte de rejilla portátil 8:1 (rayo estrictamente centrado y perpendicular)."
      ],
      errors: [
        "Desalineación con rejilla portátil 8:1 produce atenuación asimétrica (grid cutoff).",
        "Olvidar ajustar mAs manual según contextura (no hay AEC en mesa móvil)."
      ],
      notes: "Modo Table_Free con rejilla portátil 8:1, sin AEC (75 kVp / 20 mAs a 100 cm)."
    },
    {
      id: "stitch-spine-ap",
      name: "Columna Total AP / PA (Auto Image Paste)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "whole_spine_ap",
      mode: "Auto_Image_Paste",
      posture: "GE Long-Length Stand (Bipedestación)",
      patientPosition: "De pie sobre la base en U graduada del GE Long-Length Patient Stand frente al Wallstand 41×41 cm, espalda o pecho contra el panel radiolúcido, sin rotar pelvis.",
      centralRay: "3 exposiciones solapadas con basculación sincronizada del OTS y seguimiento vertical del Wallstand (180 cm SID).",
      angle: 0,
      sid: 180,
      receptor: "Wallstand 41×41 cm · 3 seg. Auto Image Paste",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0.1,
      segmentMas: [16, 25, 35],
      collimation: "Ancho estricto a columna y crestas ilíacas; longitud panorámica C1–S1 (~110–120 cm).",
      respiration: "Apnea suave en posición neutra durante los 3 disparos consecutivos.",
      tech: {
        slim: { kvp: 76, mas: 18 },
        std: { kvp: 80, mas: 25 },
        large: { kvp: 86, mas: 38 }
      },
      criteria: [
        "Inclusión continua desde C1/occipital hasta cabezas femorales y crestas ilíacas (Risser).",
        "Empalme perfecto sin escalones en vértebras ni artefactos de movimiento.",
        "Densidad homogénea cérvico-dorso-lumbar gracias a mAs por segmento (16 / 25 / 35 mAs) + LUT 14-bit."
      ],
      errors: [
        "Movimiento del paciente entre disparos rompe el algoritmo Auto Image Paste.",
        "Misma técnica fija en todos los segmentos sobreexpone cuello o subexpone pelvis."
      ],
      notes: "Auto Image Paste · 180 cm SID, 13:1, 80 kVp, mAs por segmento: 16 / 25 / 35 mAs, +0.1 mm Cu."
    },
    {
      id: "stitch-spine-lat",
      name: "Columna Total Lateral (Auto Image Paste)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "whole_spine_lat",
      mode: "Auto_Image_Paste",
      posture: "GE Long-Length Stand (Lateral Estricta)",
      patientPosition: "Lateral estricta en GE Long-Length Patient Stand, brazos apoyados adelante en el manillar lateral o puños en clavículas para despejar columna dorsal sin proyectar húmeros.",
      centralRay: "3 exposiciones solapadas con OTS sincronizado y Wallstand vertical a 180 cm SID.",
      angle: 0,
      sid: 180,
      receptor: "Wallstand 41×41 cm · 3 seg. Auto Image Paste",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0.1,
      segmentMas: [20, 35, 55],
      collimation: "Desde conducto auditivo externo (C1) hasta ambas cabezas femorales (balance sagital SVA).",
      respiration: "Apnea suave sin balanceo anteroposterior.",
      tech: {
        slim: { kvp: 80, mas: 24 },
        std: { kvp: 85, mas: 35 },
        large: { kvp: 92, mas: 52 }
      },
      criteria: [
        "Visualización continua C1 a cabezas femorales para medir balance sagital e incidencia pélvica.",
        "Cuerpos vertebrales de perfil verdadero con superposición de arcos posteriores.",
        "Equilibrio tonal dorsal-lumbosacro mediante mAs por segmento (20 / 35 / 55 mAs)."
      ],
      errors: [
        "Brazos caídos ocultan la columna dorsal media y alteran el eje sagital."
      ],
      notes: "Auto Image Paste · 180 cm SID, 13:1, 85 kVp, mAs por segmento: 20 / 35 / 55 mAs, +0.1 mm Cu."
    },
    {
      id: "stitch-eeii",
      name: "Telemetría EEII / Escanograma (Auto Image Paste)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "long_legs_ap",
      mode: "Auto_Image_Paste",
      posture: "GE Long-Length Stand (Carga Simétrica)",
      patientPosition: "De pie con carga bipodal simétrica dentro de la base en U graduada del GE Long-Length Stand, rótulas estrictamente al frente (sin rotación de caderas/rodillas).",
      centralRay: "3 disparos solapados (Caderas → Rodillas → Tobillos) a 180 cm SID con regla fiducial lateral.",
      angle: 0,
      sid: 180,
      receptor: "Wallstand 41×41 cm · 3 seg. Auto Image Paste",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0.1,
      segmentMas: [25, 16, 10],
      collimation: "Desde crestas/cabezas femorales hasta articulaciones tibioastragalinas bilaterales.",
      respiration: "Mantener inmovilidad total durante la secuencia completa.",
      tech: {
        slim: { kvp: 72, mas: 12 },
        std: { kvp: 75, mas: 16 },
        large: { kvp: 80, mas: 24 }
      },
      criteria: [
        "Inclusión bilateral desde cabezas femorales hasta tobillos en un solo eje mecánico.",
        "Rótulas centradas en cóndilos femorales (evita falso varo/valgo).",
        "Modulación descendente de mAs (25 / 16 / 10 mAs) evita quemar tobillos."
      ],
      errors: [
        "Rotación externa de pies/caderas distorsiona la medición de eje mecánico."
      ],
      notes: "Auto Image Paste · 180 cm SID, 13:1, 75 kVp, mAs por segmento: 25 / 16 / 10 mAs, +0.1 mm Cu."
    },
    {
      id: "cervical-ap",
      name: "Columna Cervical AP",
      region: "Columna",
      pediatric: false,
      phantom: "spine_ap",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital, mentón levemente elevado para alinear borde inferior de incisivos con base occipital.",
      centralRay: "Angulación cefálica +15° dirigida a C4 (borde inferior del cartílago tiroides).",
      angle: 15,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde base del cráneo hasta T2, colimación lateral ajustada al cuello.",
      respiration: "Apnea breve (sin tragar).",
      tech: {
        slim: { kvp: 66, mas: 5 },
        std: { kvp: 70, mas: 8 },
        large: { kvp: 75, mas: 12 }
      },
      criteria: [
        "Cuerpos C3–T2 y espacios intervertebrales abiertos gracias a angulación +15° cefálica.",
        "Apófisis espinosas centradas en línea media; mandíbula superpuesta a occipital sin tapar C3."
      ],
      errors: [
        "Olvidar angulación +15° cefálica cierra los espacios discales cervicales."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, +15° cefálico, AEC cámara C."
    },
    {
      id: "cervical-lat",
      name: "Columna Cervical Lateral",
      region: "Columna",
      pediatric: false,
      phantom: "spine_lat",
      mode: "Wallstand",
      posture: "Wallstand (Lateral Estricta)",
      patientPosition: "Lateral estricta con hombro apoyado en Estativo Mural Digital, relajar y descender ambos hombros (puede sostener peso suave), mentón levemente adelantado.",
      centralRay: "Perpendicular (0°) a nivel de C4 a 180 cm SID para compensar OID.",
      angle: 0,
      sid: 180,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde conducto auditivo externo hasta unión cervicotorácica C7–T1.",
      respiration: "Apnea al final de espiración (favorece descenso de hombros).",
      tech: {
        slim: { kvp: 72, mas: 7 },
        std: { kvp: 75, mas: 10 },
        large: { kvp: 80, mas: 16 }
      },
      criteria: [
        "Las 7 vértebras cervicales y el espacio C7–T1 completamente visibles.",
        "Ramas mandibulares y pilares articulares superpuestos (sin rotación)."
      ],
      errors: [
        "Hombros elevados ocultan C7–T1; usar 180 cm SID reduce magnificación geométrica."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 180 cm, AEC cámara C."
    },
    {
      id: "dorsal-ap",
      name: "Columna Dorsal AP",
      region: "Columna",
      pediatric: false,
      phantom: "spine_ap",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital, plano medio sagital centrado, brazos relajados a los costados.",
      centralRay: "Perpendicular (0°) a nivel de T7 (8–10 cm bajo la escotadura yugular).",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde C7 hasta L1; colimación lateral estrecha (15–18 cm) para reducir radiación dispersa.",
      respiration: "Apnea en espiración (homogeneiza densidad torácica) o respiración suave.",
      tech: {
        slim: { kvp: 72, mas: 10 },
        std: { kvp: 75, mas: 16 },
        large: { kvp: 82, mas: 26 }
      },
      criteria: [
        "Vértebras T1–T12 completas con pedículos simétricos y apófisis espinosas centradas.",
        "Densidad equilibrada entre dorsal alta y baja (Tissue Equalization 14-bit)."
      ],
      errors: [
        "Colimación demasiado ancha incrementa scatter y degrada contraste óseo."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámara C, 75 kVp / 16 mAs."
    },
    {
      id: "dorsal-lat",
      name: "Columna Dorsal Lateral",
      region: "Columna",
      pediatric: false,
      phantom: "spine_lat",
      mode: "Wallstand",
      posture: "Wallstand (Lateral Izq.)",
      patientPosition: "Lateral estricta con costado izquierdo contra Estativo Mural Digital, brazos elevados a 90° hacia adelante para despejar cuerpos vertebrales dorsales.",
      centralRay: "Perpendicular (0°) a nivel de T7 (mitad posterior del tórax).",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde T3 hasta L1, colimación anteroposterior ajustada a la columna.",
      respiration: "Respiración superficial suave (técnica de borramiento costal) o apnea en espiración.",
      tech: {
        slim: { kvp: 76, mas: 16 },
        std: { kvp: 80, mas: 25 },
        large: { kvp: 86, mas: 40 }
      },
      criteria: [
        "Cuerpos vertebrales T4–T12 nítidos con espacios intervertebrales y agujeros de conjunción abiertos.",
        "Arcos costales posteriores superpuestos sin rotación."
      ],
      errors: [
        "Húmeros sin elevar se superponen sobre T3–T6 impidiendo evaluar altura vertebral."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámara C, 80 kVp / 25 mAs."
    },
    {
      id: "lumbar-ap",
      name: "Columna Lumbar AP",
      region: "Columna",
      pediatric: false,
      phantom: "spine_ap",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital 5136848-2, peso equilibrado y rodillas levemente relajadas para atenuar lordosis.",
      centralRay: "Perpendicular (0°) a nivel de crestas ilíacas (L4) o 3 cm arriba para T12–S1.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde T12 hasta sacro/articulaciones sacroilíacas, colimación lateral ajustada.",
      respiration: "Apnea en espiración.",
      tech: {
        slim: { kvp: 74, mas: 12 },
        std: { kvp: 78, mas: 20 },
        large: { kvp: 84, mas: 34 }
      },
      criteria: [
        "Inclusión completa T12–S1 con articulaciones sacroilíacas y músculos psoas.",
        "Pedículos equidistantes y apófisis espinosas centradas en la línea media."
      ],
      errors: [
        "Colimación excesiva en ancho aumenta radiación dispersa y reduce definición trabecular."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámara C, 78 kVp / 20 mAs."
    },
    {
      id: "lumbar-lat",
      name: "Columna Lumbar Lateral",
      region: "Columna",
      pediatric: false,
      phantom: "spine_lat",
      mode: "Wallstand",
      posture: "Wallstand (Lateral Izq.)",
      patientPosition: "Lateral estricta apoyada en Estativo Mural Digital, brazos elevados adelante o cruzados sobre pecho, plano coronal perpendicular al detector.",
      centralRay: "Perpendicular (0°) a nivel de cresta ilíaca (L4), 5 cm anterior a la línea de apófisis espinosas.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Desde T12 hasta S1–S2, colimación anterior/posterior ceñida a cuerpos y apófisis espinosas.",
      respiration: "Apnea en espiración.",
      tech: {
        slim: { kvp: 80, mas: 26 },
        std: { kvp: 85, mas: 40 },
        large: { kvp: 92, mas: 64 }
      },
      criteria: [
        "Espacios intervertebrales L1–S1 abiertos y agujeros intervertebrales despejados.",
        "Bordes posteriores de cuerpos vertebrales y crestas ilíacas superpuestos."
      ],
      errors: [
        "Rotación pélvica produce doble contorno de cuerpos vertebrales y cierra espacios."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámara C, 85 kVp / 40 mAs."
    },
    {
      id: "pelvis-ap",
      name: "Pelvis AP",
      region: "Pelvis/Cadera",
      pediatric: false,
      phantom: "pelvis",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital 5136848-2, plano medio sagital centrado, rotación interna de ambos miembros inferiores 15°–20° salvo sospecha de fractura.",
      centralRay: "Perpendicular (0°) en punto medio entre EIAS y sínfisis púbica.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["L", "R"],
      cuMm: 0,
      collimation: "Desde crestas ilíacas completas hasta tercio proximal de ambos fémures.",
      respiration: "Apnea breve.",
      tech: {
        slim: { kvp: 72, mas: 10 },
        std: { kvp: 75, mas: 16 },
        large: { kvp: 82, mas: 28 }
      },
      criteria: [
        "Agujeros obturadores y alas ilíacas simétricas (sin rotación pélvica).",
        "Cuellos femorales en perfil completo con trocánteres menores apenas visibles."
      ],
      errors: [
        "Sin rotación interna: trocánter menor prominente y cuello femoral acortado."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámaras L+R, 75 kVp / 16 mAs."
    },
    {
      id: "cpn-waters",
      name: "Cráneo / CPN Waters",
      region: "Cráneo/Cara",
      pediatric: false,
      phantom: "skull",
      mode: "Wallstand",
      posture: "Wallstand (PA · Mentón apoyado)",
      patientPosition: "De pie frente al Estativo Mural Digital, mentón apoyado extendiendo el cuello hasta que línea orbitomeatal forme 37° con el detector (LMM perpendicular).",
      centralRay: "Perpendicular (0°) emergiendo por el acantion.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Estricta a macizo facial y senos paranasales.",
      respiration: "Apnea breve.",
      tech: {
        slim: { kvp: 72, mas: 8 },
        std: { kvp: 75, mas: 12 },
        large: { kvp: 80, mas: 18 }
      },
      criteria: [
        "Peñascos proyectados inmediatamente por debajo del piso de los senos maxilares.",
        "Distancia simétrica desde bordes laterales orbitarios a tabla externa del cráneo."
      ],
      errors: [
        "Extensión insuficiente del cuello proyecta peñascos sobre senos maxilares."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, AEC cámara C, 75 kVp / 12 mAs."
    },
    {
      id: "craneo-caldwell",
      name: "Cráneo / CPN Caldwell (-15° Caudal)",
      region: "Cráneo/Cara",
      pediatric: false,
      phantom: "skull",
      mode: "Wallstand",
      posture: "Wallstand (PA · Frente y Nariz)",
      patientPosition: "De pie frente al Estativo Mural Digital, frente y nariz apoyadas con línea orbitomeatal (LOM) estrictamente perpendicular al detector.",
      centralRay: "Angulación caudal -15° emergiendo por el nasion.",
      angle: -15,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "1.2 mm (Grueso)",
      focusMm: 1.2,
      aec: ["C"],
      cuMm: 0,
      collimation: "Ajustada a bóveda craneana, órbitas y senos frontales/etmoidales.",
      respiration: "Apnea breve.",
      tech: {
        slim: { kvp: 72, mas: 7 },
        std: { kvp: 75, mas: 10 },
        large: { kvp: 80, mas: 16 }
      },
      criteria: [
        "Peñascos proyectados en el tercio inferior de las órbitas.",
        "Senos frontales y celdillas etmoidales despejados y simétricos."
      ],
      errors: [
        "Sin angulación -15° caudal: los peñascos llenan completamente las órbitas."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, SID 100 cm, -15° caudal, AEC cámara C, 75 kVp / 10 mAs."
    },
    {
      id: "hombro-ap",
      name: "Hombro AP Verdadera (Grashey)",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "shoulder",
      mode: "Wallstand",
      posture: "Wallstand (Oblicua Post. 35°–45°)",
      patientPosition: "De pie con espalda apoyada en Estativo Mural Digital, rotar cuerpo 35°–45° hacia el lado afectado para alinear escápula paralela al detector, palma neutra/externa.",
      centralRay: "Perpendicular (0°) a la articulación glenohumeral (2 cm inferior y medial a borde superolateral de cabeza humeral).",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: ["C"],
      cuMm: 0,
      collimation: "Incluir clavícula lateral, acromion, glenoides y tercio proximal de húmero.",
      respiration: "Apnea breve.",
      tech: {
        slim: { kvp: 62, mas: 5 },
        std: { kvp: 65, mas: 8 },
        large: { kvp: 70, mas: 12 }
      },
      criteria: [
        "Espacio articular glenohumeral completamente abierto (sin superposición cabeza-glenoides).",
        "Cavidad glenoidea de perfil verdadero y espacio subacromial despejado."
      ],
      errors: [
        "Rotación insuficiente (< 30°): cabeza humeral superpuesta sobre glenoides."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, foco fino 0.6 mm, AEC cámara C, 65 kVp / 8 mAs."
    },
    {
      id: "hombro-y",
      name: "Hombro Outlet / Y Escapular",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "shoulder",
      mode: "Wallstand",
      posture: "Wallstand (Oblicua Ant. 45°–60°)",
      patientPosition: "De pie en PA oblicua apoyando hombro afectado en Estativo Mural Digital, rotar tronco 45°–60° hasta que cuerpo escapular quede perpendicular al detector.",
      centralRay: "Perpendicular (0°) entrando por borde medial de la escápula hacia la articulación escapulohumeral.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: ["C"],
      cuMm: 0,
      collimation: "Escápula completa, acromion, coracoides y cabeza humeral.",
      respiration: "Apnea breve.",
      tech: {
        slim: { kvp: 66, mas: 6 },
        std: { kvp: 70, mas: 10 },
        large: { kvp: 76, mas: 16 }
      },
      criteria: [
        "Acromion y coracoides forman brazos superiores de la 'Y' con cuerpo escapular vertical.",
        "Cabeza humeral centrada sobre la intersección de la 'Y' (descarta luxación anterior/posterior)."
      ],
      errors: [
        "Rotación incorrecta superpone la escápula sobre la parrilla costal."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, foco fino 0.6 mm, AEC cámara C, 70 kVp / 10 mAs."
    },
    {
      id: "rodilla-ap",
      name: "Rodilla AP con Carga",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "knee_ap",
      mode: "Wallstand",
      posture: "Wallstand (Bipedestación con Carga)",
      patientPosition: "De pie con carga simétrica apoyando cara posterior de rodillas contra Estativo Mural Digital, leve rotación interna 3°–5° para línea interepicondílea paralela al detector.",
      centralRay: "Perpendicular (0°) a 1.5 cm bajo el vértice rotuliano.",
      angle: 0,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: ["C"],
      cuMm: 0,
      collimation: "Tercio distal de fémur y tercio proximal de tibia/peroné.",
      respiration: "No aplica (inmovilidad).",
      tech: {
        slim: { kvp: 60, mas: 3.5 },
        std: { kvp: 62, mas: 5 },
        large: { kvp: 66, mas: 8 }
      },
      criteria: [
        "Espacios femorotibiales medial y lateral reales bajo carga fisiológica.",
        "Rótula centrada y ligera superposición normal de cabeza del peroné con tibia."
      ],
      errors: [
        "Sin carga real subestima el pinzamiento articular por artrosis."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, foco fino 0.6 mm, AEC cámara C, 62 kVp / 5 mAs."
    },
    {
      id: "rodilla-rosenberg",
      name: "Rodilla Rosenberg (PA 45° Carga, -10°)",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "knee_ap",
      mode: "Wallstand",
      posture: "Wallstand (PA con Carga · Flexión 45°)",
      patientPosition: "De pie de frente al Estativo Mural Digital, rótulas apoyadas en el panel, rodillas flexionadas a 45° con carga simétrica.",
      centralRay: "Angulación caudal -10° dirigida a la fosa poplítea (línea articular femorotibial).",
      angle: -10,
      sid: 100,
      receptor: "FPD 41×41 cm · Wallstand",
      grid: "13:1",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: ["C"],
      cuMm: 0,
      collimation: "Articulación femorotibial y fosa intercondílea centradas.",
      respiration: "No aplica (inmovilidad).",
      tech: {
        slim: { kvp: 62, mas: 4 },
        std: { kvp: 65, mas: 6 },
        large: { kvp: 70, mas: 10 }
      },
      criteria: [
        "Fosa intercondílea amplia y despejada (sin superposición rotuliana).",
        "Alta sensibilidad para pinzamiento compartimental posterior en artrosis."
      ],
      errors: [
        "Olvidar angulación -10° caudal cierra las mesetas tibiales posteriores."
      ],
      notes: "GE Optima XR646 · Wallstand 13:1, foco fino 0.6 mm, -10° caudal, AEC cámara C, 65 kVp / 6 mAs."
    },
    {
      id: "mano-pa",
      name: "Mano / Muñeca PA (Mesa Libre)",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "hand",
      mode: "Table_Free",
      posture: "Mesa Libre (Sin Bucky / Sin AEC)",
      patientPosition: "Sentado junto a la mesa móvil radiolúcida; antebrazo y palma planos sobre FPD libre (sin rejilla), dedos levemente separados.",
      centralRay: "Perpendicular (0°) a la 3.ª articulación metacarpofalángica (o centro del carpo en muñeca).",
      angle: 0,
      sid: 100,
      receptor: "FPD libre 41×41 cm (Sin rejilla / Sin AEC)",
      grid: "None",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: [],
      cuMm: 0,
      collimation: "Desde puntas de falanges distales hasta tercio distal de radio y cúbito.",
      respiration: "No aplica (inmovilidad).",
      tech: {
        slim: { kvp: 50, mas: 1.2 },
        std: { kvp: 52, mas: 1.6 },
        large: { kvp: 55, mas: 2.2 }
      },
      criteria: [
        "Espacios interfalángicos, MCF y carpianos abiertos con trabécula fina nítida (foco 0.6 mm).",
        "Sin superposición de partes blandas entre dedos."
      ],
      errors: [
        "Usar foco 1.2 mm degrada la nitidez de fracturas sutiles de escafoides."
      ],
      notes: "Modo Table_Free · Sin rejilla, sin AEC, foco fino 0.6 mm, 52 kVp / 1.6 mAs."
    },
    {
      id: "codo-ped",
      name: "Antebrazo / Codo AP y Lateral (Mesa Libre)",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "knee_lat",
      mode: "Table_Free",
      posture: "Mesa Libre (Codo 90° · Sin Bucky)",
      patientPosition: "Sentado junto a la mesa móvil radiolúcida; hombro al mismo plano que el codo. En Lateral: codo flexionado a 90° exactos y pulgar hacia arriba sobre FPD libre.",
      centralRay: "Perpendicular (0°) al epicóndilo lateral / línea articular del codo.",
      angle: 0,
      sid: 100,
      receptor: "FPD libre 41×41 cm (Sin rejilla / Sin AEC)",
      grid: "None",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: [],
      cuMm: 0,
      collimation: "Tercio distal de húmero y tercio proximal de radio/cúbito (incluir ambas articulaciones en antebrazo).",
      respiration: "No aplica (inmovilidad).",
      tech: {
        slim: { kvp: 52, mas: 1.8 },
        std: { kvp: 55, mas: 2.5 },
        large: { kvp: 58, mas: 3.5 }
      },
      criteria: [
        "Signo del ocho (superposición estricta de epicóndilos humerales) en lateral verdadera.",
        "Almohadillas grasas anterior/posterior evaluables con claridad."
      ],
      errors: [
        "Hombro más alto que el codo rota los cóndilos y falsea el signo de la almohadilla grasa."
      ],
      notes: "Modo Table_Free · Sin rejilla, sin AEC, foco fino 0.6 mm, 55 kVp / 2.5 mAs."
    },
    {
      id: "tobillo-mortaja",
      name: "Tobillo / Pie AP, Oblicua y Lateral (Mesa Libre)",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "ankle",
      mode: "Table_Free",
      posture: "Mesa Libre (Decúbito · Sin Bucky)",
      patientPosition: "Sobre mesa móvil radiolúcida con FPD libre (sin rejilla ni AEC). En Mortaja: dorsiflexión neutra 90° y rotación interna 15°–20° de toda la pierna.",
      centralRay: "Perpendicular (0°) al punto medio entre ambos maléolos (o base del 3.er metatarsiano en pie).",
      angle: 0,
      sid: 100,
      receptor: "FPD libre 41×41 cm (Sin rejilla / Sin AEC)",
      grid: "None",
      focus: "0.6 mm (Fino)",
      focusMm: 0.6,
      aec: [],
      cuMm: 0,
      collimation: "Tercio distal de tibia/peroné, mortaja y tarso/metatarsianos según indicación.",
      respiration: "No aplica (inmovilidad).",
      tech: {
        slim: { kvp: 55, mas: 1.8 },
        std: { kvp: 58, mas: 2.5 },
        large: { kvp: 62, mas: 3.6 }
      },
      criteria: [
        "Mortaja tibio-peroneo-astragalina uniformemente abierta sin superposición tibioperonea.",
        "Detalle cortical y trabecular fino en maléolos y base del 5.° metatarsiano."
      ],
      errors: [
        "Rotación interna insuficiente deja el maléolo lateral superpuesto al astrágalo."
      ],
      notes: "Modo Table_Free · Sin rejilla, sin AEC, foco fino 0.6 mm, 58 kVp / 2.5 mAs."
    }
  ];

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadCatalog() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_err) {
      // Usar catálogo por defecto
    }
    return deepClone(DEFAULT_CATALOG);
  }

  function saveCatalog(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (_err) {
      // Ignorar si el navegador bloquea storage
    }
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => node.setAttribute(k, String(attrs[k])));
    }
    return node;
  }

  /* ==========================================================================
     RENDER DE FANTOMAS VECTORIALES (Esquema de toma + Radiografía simulada)
     ========================================================================== */

  function renderSetupSvg(host, proj, simState) {
    const { clearNode } = global.ORClient;
    clearNode(host);

    const svg = svgEl("svg", { viewBox: "0 0 360 270" });
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: 360, height: 270, fill: "#070c18" }));

    const isStanding = (proj.posture || "").toLowerCase().indexOf("biped") !== -1;
    const angle = Number(proj.angle) || 0;
    const sid = Number(simState.sid) || Number(proj.sid) || 100;

    // Etiqueta superior
    const hdr = svgEl("text", { x: 14, y: 22, fill: "#94a3b8", "font-size": 11, "font-weight": "bold" });
    hdr.textContent = (proj.posture || "Estación") + " · DFI " + sid + " cm · RC " + (angle >= 0 ? "+" + angle : angle) + "°";
    svg.appendChild(hdr);

    if (isStanding) {
      // Estativo mural a la derecha, tubo a la izquierda
      const detX = 296;
      const tubeX = Math.max(46, Math.min(130, 296 - sid * 1.15));
      const cy = 142;
      const dy = Math.tan((angle * Math.PI) / 180) * (detX - tubeX) * 0.45;

      // Haz colimado
      svg.appendChild(
        svgEl("polygon", {
          points: `${tubeX + 26},${cy} ${detX},${cy - 56 - dy} ${detX},${cy + 56 - dy}`,
          fill: "rgba(250, 204, 21, 0.12)",
          stroke: "rgba(250, 204, 21, 0.45)",
          "stroke-width": 1
        })
      );
      // Rayo central
      svg.appendChild(
        svgEl("line", {
          x1: tubeX + 26,
          y1: cy,
          x2: detX,
          y2: cy - dy,
          stroke: "#facc15",
          "stroke-width": 2,
          "stroke-dasharray": "6 4"
        })
      );

      // Tubo RX
      const tubeG = svgEl("g", { transform: `translate(${tubeX}, ${cy}) rotate(${-angle})` });
      tubeG.appendChild(svgEl("rect", { x: -22, y: -16, width: 44, height: 32, rx: 6, fill: "#334155", stroke: "#94a3b8", "stroke-width": 1.5 }));
      tubeG.appendChild(svgEl("rect", { x: 18, y: -10, width: 10, height: 20, rx: 2, fill: "#facc15" }));
      svg.appendChild(tubeG);

      // Fantoma de pie junto al estativo
      const pX = 258;
      svg.appendChild(svgEl("circle", { cx: pX, cy: 76, r: 15, fill: "#1e293b", stroke: "#38bdf8", "stroke-width": 2 }));
      svg.appendChild(svgEl("rect", { x: pX - 16, y: 95, width: 32, height: 84, rx: 12, fill: "#1e293b", stroke: "#38bdf8", "stroke-width": 2 }));
      svg.appendChild(svgEl("line", { x1: pX - 6, y1: 179, x2: pX - 8, y2: 238, stroke: "#38bdf8", "stroke-width": 5, "stroke-linecap": "round" }));
      svg.appendChild(svgEl("line", { x1: pX + 6, y1: 179, x2: pX + 8, y2: 238, stroke: "#38bdf8", "stroke-width": 5, "stroke-linecap": "round" }));

      // Estativo / Detector
      svg.appendChild(svgEl("rect", { x: detX, y: 74, width: 14, height: 132, rx: 3, fill: "#0f172a", stroke: "#10b981", "stroke-width": 2 }));
      svg.appendChild(svgEl("line", { x1: detX + 18, y1: 44, x2: detX + 18, y2: 244, stroke: "#475569", "stroke-width": 4 }));

      // Cota DFI
      svg.appendChild(svgEl("line", { x1: tubeX, y1: 246, x2: detX, y2: 246, stroke: "#64748b", "stroke-width": 1.5 }));
      const dfiTxt = svgEl("text", { x: (tubeX + detX) / 2, y: 262, fill: "#cbd5e1", "font-size": 11, "text-anchor": "middle" });
      dfiTxt.textContent = "DFI = " + sid + " cm";
      svg.appendChild(dfiTxt);
    } else {
      // Mesa horizontal abajo, tubo arriba
      const detY = 212;
      const tubeY = Math.max(46, Math.min(115, detY - sid * 1.15));
      const cx = 180;
      const dx = Math.tan((angle * Math.PI) / 180) * (detY - tubeY) * 0.55;

      // Haz colimado
      svg.appendChild(
        svgEl("polygon", {
          points: `${cx},${tubeY + 22} ${cx - 64 + dx},${detY} ${cx + 64 + dx},${detY}`,
          fill: "rgba(250, 204, 21, 0.12)",
          stroke: "rgba(250, 204, 21, 0.45)",
          "stroke-width": 1
        })
      );
      // Rayo central
      svg.appendChild(
        svgEl("line", {
          x1: cx,
          y1: tubeY + 22,
          x2: cx + dx,
          y2: detY,
          stroke: "#facc15",
          "stroke-width": 2,
          "stroke-dasharray": "6 4"
        })
      );

      // Tubo RX
      const tubeG = svgEl("g", { transform: `translate(${cx}, ${tubeY}) rotate(${-angle})` });
      tubeG.appendChild(svgEl("rect", { x: -24, y: -14, width: 48, height: 28, rx: 6, fill: "#334155", stroke: "#94a3b8", "stroke-width": 1.5 }));
      tubeG.appendChild(svgEl("rect", { x: -12, y: 12, width: 24, height: 10, rx: 2, fill: "#facc15" }));
      svg.appendChild(tubeG);

      // Fantoma sobre mesa
      svg.appendChild(svgEl("circle", { cx: 104, cy: 194, r: 13, fill: "#1e293b", stroke: "#38bdf8", "stroke-width": 2 }));
      svg.appendChild(svgEl("rect", { x: 122, y: 182, width: 104, height: 26, rx: 11, fill: "#1e293b", stroke: "#38bdf8", "stroke-width": 2 }));
      svg.appendChild(svgEl("line", { x1: 226, y1: 194, x2: 276, y2: 194, stroke: "#38bdf8", "stroke-width": 7, "stroke-linecap": "round" }));

      // Mesa + Detector
      svg.appendChild(svgEl("rect", { x: 54, y: detY, width: 252, height: 12, rx: 4, fill: "#334155" }));
      svg.appendChild(svgEl("rect", { x: 132, y: detY + 14, width: 96, height: 10, rx: 2, fill: "#0f172a", stroke: "#10b981", "stroke-width": 2 }));

      // Cota DFI
      svg.appendChild(svgEl("line", { x1: 320, y1: tubeY, x2: 320, y2: detY, stroke: "#64748b", "stroke-width": 1.5 }));
      const dfiTxt = svgEl("text", { x: 314, y: (tubeY + detY) / 2 + 4, fill: "#cbd5e1", "font-size": 11, "text-anchor": "end" });
      dfiTxt.textContent = sid + " cm";
      svg.appendChild(dfiTxt);
    }

    host.appendChild(svg);
  }

  function buildPhantomAnatomy(g, phantomType, rotDeg) {
    const rotShift = (rotDeg || 0) * 1.1; // desplazamiento visual para mostrar rotación

    if (phantomType === "chest_pa") {
      // Silueta torácica y campos pulmonares
      g.appendChild(svgEl("rect", { x: 76, y: 26, width: 208, height: 218, rx: 44, fill: "#2a3444" }));
      // Pulmones (radiolúcidos)
      g.appendChild(svgEl("ellipse", { cx: 134, cy: 130, rx: 46, ry: 82, fill: "#090d14" }));
      g.appendChild(svgEl("ellipse", { cx: 226, cy: 130, rx: 46, ry: 82, fill: "#090d14" }));
      // Costillas posteriores (9-10 arcos)
      for (let i = 0; i < 9; i += 1) {
        const y = 58 + i * 16;
        g.appendChild(svgEl("path", { d: `M 176 ${y} Q 124 ${y - 6} 88 ${y + 10}`, fill: "none", stroke: "#94a3b8", "stroke-width": 3, opacity: 0.55 }));
        g.appendChild(svgEl("path", { d: `M 184 ${y} Q 236 ${y - 6} 272 ${y + 10}`, fill: "none", stroke: "#94a3b8", "stroke-width": 3, opacity: 0.55 }));
      }
      // Silueta cardíaca + mediastino
      g.appendChild(svgEl("path", { d: "M 164 42 L 196 42 L 204 128 C 218 148 224 188 194 198 L 154 198 C 144 176 154 140 162 124 Z", fill: "#cbd5e1", opacity: 0.82 }));
      // Columna dorsal (apófisis espinosas se desplazan con rotación)
      for (let i = 0; i < 10; i += 1) {
        g.appendChild(svgEl("rect", { x: 175 + rotShift * 0.55, y: 42 + i * 17, width: 10, height: 11, rx: 2, fill: "#e2e8f0", opacity: 0.65 }));
      }
      // Clavículas (asimetría visible al rotar)
      g.appendChild(svgEl("path", { d: `M ${168 - rotShift * 0.35} 58 Q 130 48 92 62`, fill: "none", stroke: "#f8fafc", "stroke-width": 5, "stroke-linecap": "round" }));
      g.appendChild(svgEl("path", { d: `M ${192 - rotShift * 0.35} 58 Q 230 48 268 62`, fill: "none", stroke: "#f8fafc", "stroke-width": 5, "stroke-linecap": "round" }));
      // Diafragmas
      g.appendChild(svgEl("path", { d: "M 84 208 Q 132 184 178 206", fill: "none", stroke: "#e2e8f0", "stroke-width": 4 }));
      g.appendChild(svgEl("path", { d: "M 182 214 Q 228 192 276 212", fill: "none", stroke: "#e2e8f0", "stroke-width": 4 }));
      return;
    }

    if (phantomType === "chest_lat") {
      g.appendChild(svgEl("rect", { x: 108, y: 24, width: 148, height: 222, rx: 32, fill: "#283242" }));
      // Campo pulmonar lateral
      g.appendChild(svgEl("ellipse", { cx: 184, cy: 132, rx: 52, ry: 84, fill: "#0a0e16" }));
      // Esternón anterior
      g.appendChild(svgEl("line", { x1: 128, y1: 54, x2: 124, y2: 162, stroke: "#f1f5f9", "stroke-width": 6, "stroke-linecap": "round" }));
      // Corazón anterior
      g.appendChild(svgEl("ellipse", { cx: 152, cy: 164, rx: 28, ry: 34, fill: "#cbd5e1", opacity: 0.78 }));
      // Columna dorsal posterior
      for (let i = 0; i < 10; i += 1) {
        g.appendChild(svgEl("rect", { x: 218, y: 44 + i * 17, width: 20, height: 12, rx: 2, fill: "#e2e8f0", opacity: 0.75 }));
      }
      // Doble arco costal posterior si hay rotación
      g.appendChild(svgEl("path", { d: "M 238 56 Q 256 130 238 208", fill: "none", stroke: "#cbd5e1", "stroke-width": 3, opacity: 0.7 }));
      if (Math.abs(rotDeg) > 2) {
        g.appendChild(svgEl("path", { d: `M ${238 + rotShift * 0.7} 56 Q ${256 + rotShift * 0.7} 130 ${238 + rotShift * 0.7} 208`, fill: "none", stroke: "#f8fafc", "stroke-width": 2.5, opacity: 0.6 }));
      }
      return;
    }

    if (phantomType === "abdomen") {
      g.appendChild(svgEl("rect", { x: 84, y: 18, width: 192, height: 234, rx: 28, fill: "#384152" }));
      // Cúpulas diafragmáticas
      g.appendChild(svgEl("path", { d: "M 92 42 Q 136 22 180 38 Q 224 26 268 44", fill: "none", stroke: "#e2e8f0", "stroke-width": 3 }));
      // Columna lumbar centrada
      for (let i = 0; i < 7; i += 1) {
        g.appendChild(svgEl("rect", { x: 164 + rotShift * 0.4, y: 46 + i * 22, width: 32, height: 17, rx: 3, fill: "#e2e8f0", opacity: 0.85 }));
      }
      // Sombras de psoas
      g.appendChild(svgEl("line", { x1: 162, y1: 72, x2: 132, y2: 188, stroke: "#94a3b8", "stroke-width": 2, opacity: 0.6 }));
      g.appendChild(svgEl("line", { x1: 198, y1: 72, x2: 228, y2: 188, stroke: "#94a3b8", "stroke-width": 2, opacity: 0.6 }));
      // Alas ilíacas inferiores
      g.appendChild(svgEl("ellipse", { cx: 132, cy: 214, rx: 34, ry: 22, fill: "#cbd5e1", opacity: 0.78 }));
      g.appendChild(svgEl("ellipse", { cx: 228, cy: 214, rx: 34, ry: 22, fill: "#cbd5e1", opacity: 0.78 }));
      // Burbujas gaseosas intestinales (radiolúcidas)
      g.appendChild(svgEl("ellipse", { cx: 224, cy: 84, rx: 18, ry: 12, fill: "#0f172a", opacity: 0.75 }));
      g.appendChild(svgEl("ellipse", { cx: 134, cy: 134, rx: 14, ry: 10, fill: "#0f172a", opacity: 0.65 }));
      return;
    }

    if (phantomType === "pelvis") {
      g.appendChild(svgEl("rect", { x: 46, y: 36, width: 268, height: 198, rx: 24, fill: "#2e3748" }));
      // Alas ilíacas (cambian ancho aparente al rotar)
      const wL = Math.max(24, 52 - rotShift * 0.6);
      const wR = Math.max(24, 52 + rotShift * 0.6);
      g.appendChild(svgEl("ellipse", { cx: 118, cy: 108, rx: wL, ry: 44, fill: "#e2e8f0", opacity: 0.82 }));
      g.appendChild(svgEl("ellipse", { cx: 242, cy: 108, rx: wR, ry: 44, fill: "#e2e8f0", opacity: 0.82 }));
      // Sacro
      g.appendChild(svgEl("polygon", { points: "156,72 204,72 192,144 168,144", fill: "#f1f5f9", opacity: 0.85 }));
      // Agujeros obturadores
      g.appendChild(svgEl("ellipse", { cx: 146, cy: 168, rx: 18, ry: 13, fill: "#0b1220", stroke: "#e2e8f0", "stroke-width": 5 }));
      g.appendChild(svgEl("ellipse", { cx: 214, cy: 168, rx: 18, ry: 13, fill: "#0b1220", stroke: "#e2e8f0", "stroke-width": 5 }));
      // Cabezas y cuellos femorales
      g.appendChild(svgEl("circle", { cx: 106, cy: 164, r: 17, fill: "#f8fafc" }));
      g.appendChild(svgEl("line", { x1: 106, y1: 164, x2: 78, y2: 222, stroke: "#f8fafc", "stroke-width": 16, "stroke-linecap": "round" }));
      g.appendChild(svgEl("circle", { cx: 254, cy: 164, r: 17, fill: "#f8fafc" }));
      g.appendChild(svgEl("line", { x1: 254, y1: 164, x2: 282, y2: 222, stroke: "#f8fafc", "stroke-width": 16, "stroke-linecap": "round" }));
      return;
    }

    if (phantomType === "spine_ap" || phantomType === "spine_lat") {
      g.appendChild(svgEl("rect", { x: 112, y: 18, width: 136, height: 234, rx: 16, fill: "#283242" }));
      for (let i = 0; i < 6; i += 1) {
        const y = 32 + i * 36;
        if (phantomType === "spine_ap") {
          g.appendChild(svgEl("rect", { x: 152, y: y, width: 56, height: 27, rx: 5, fill: "#e2e8f0", opacity: 0.88 }));
          // Pedículos
          g.appendChild(svgEl("ellipse", { cx: 164 + rotShift * 0.4, cy: y + 12, rx: 5, ry: 7, fill: "#f8fafc" }));
          g.appendChild(svgEl("ellipse", { cx: 196 + rotShift * 0.4, cy: y + 12, rx: 5, ry: 7, fill: "#f8fafc" }));
          // Apófisis espinosa
          g.appendChild(svgEl("ellipse", { cx: 180 + rotShift * 0.65, cy: y + 15, rx: 3.5, ry: 8, fill: "#ffffff" }));
        } else {
          // Cuerpo vertebral lateral + elemento posterior
          g.appendChild(svgEl("rect", { x: 146, y: y, width: 42, height: 26, rx: 4, fill: "#e2e8f0", opacity: 0.88 }));
          if (Math.abs(rotDeg) > 2) {
            g.appendChild(svgEl("rect", { x: 146 + rotShift * 0.4, y: y + 1, width: 42, height: 26, rx: 4, fill: "none", stroke: "#f8fafc", "stroke-width": 1.5, opacity: 0.65 }));
          }
          g.appendChild(svgEl("path", { d: `M 188 ${y + 8} L 222 ${y + 18} L 218 ${y + 24} L 188 ${y + 18} Z`, fill: "#cbd5e1", opacity: 0.8 }));
        }
      }
      return;
    }

    if (phantomType === "hand") {
      g.appendChild(svgEl("rect", { x: 108, y: 18, width: 144, height: 234, rx: 20, fill: "#1e2636" }));
      // Radio y cúbito distales
      g.appendChild(svgEl("rect", { x: 148, y: 196, width: 26, height: 54, rx: 6, fill: "#e2e8f0" }));
      g.appendChild(svgEl("rect", { x: 182, y: 202, width: 18, height: 48, rx: 5, fill: "#cbd5e1" }));
      // Carpo
      g.appendChild(svgEl("rect", { x: 148, y: 162, width: 56, height: 28, rx: 8, fill: "#f1f5f9", opacity: 0.9 }));
      // 5 rayos digitales
      const fingers = [
        { x1: 142, y1: 166, x2: 118, y2: 112 },
        { x1: 156, y1: 160, x2: 146, y2: 46 },
        { x1: 172, y1: 158, x2: 172, y2: 34 },
        { x1: 188, y1: 160, x2: 196, y2: 46 },
        { x1: 202, y1: 166, x2: 218, y2: 72 }
      ];
      fingers.forEach((f) => {
        g.appendChild(svgEl("line", { x1: f.x1, y1: f.y1, x2: f.x2 + rotShift * 0.4, y2: f.y2, stroke: "#f8fafc", "stroke-width": 8, "stroke-linecap": "round" }));
      });
      return;
    }

    if (phantomType === "knee_ap" || phantomType === "knee_lat") {
      g.appendChild(svgEl("rect", { x: 110, y: 18, width: 140, height: 234, rx: 18, fill: "#242e3e" }));
      if (phantomType === "knee_ap") {
        // Fémur distal
        g.appendChild(svgEl("path", { d: "M 154 22 L 206 22 L 214 120 Q 180 132 146 120 Z", fill: "#e2e8f0" }));
        // Rótula
        g.appendChild(svgEl("ellipse", { cx: 180 + rotShift * 0.7, cy: 96, rx: 22, ry: 26, fill: "#f8fafc", opacity: 0.55, stroke: "#ffffff", "stroke-width": 2 }));
        // Interlínea + Tibia proximal
        g.appendChild(svgEl("path", { d: "M 146 134 L 214 134 L 204 248 L 156 248 Z", fill: "#e2e8f0" }));
        // Cabeza del peroné
        g.appendChild(svgEl("rect", { x: 212, y: 146, width: 14, height: 96, rx: 6, fill: "#cbd5e1" }));
      } else {
        // Fémur distal lateral + cóndilos
        g.appendChild(svgEl("path", { d: "M 156 22 L 194 22 L 204 126 L 150 126 Z", fill: "#e2e8f0" }));
        g.appendChild(svgEl("circle", { cx: 184, cy: 118, r: 24, fill: "#f1f5f9" }));
        if (Math.abs(rotDeg) > 2) {
          g.appendChild(svgEl("circle", { cx: 184 + rotShift * 0.55, cy: 118 + rotShift * 0.35, r: 24, fill: "none", stroke: "#ffffff", "stroke-width": 2, opacity: 0.75 }));
        }
        // Rótula anterior
        g.appendChild(svgEl("ellipse", { cx: 132, cy: 108, rx: 10, ry: 22, fill: "#f8fafc" }));
        // Tibia proximal flexionada
        g.appendChild(svgEl("path", { d: "M 154 146 L 206 146 L 224 248 L 178 248 Z", fill: "#e2e8f0" }));
      }
      return;
    }

    if (phantomType === "ankle") {
      g.appendChild(svgEl("rect", { x: 112, y: 18, width: 136, height: 234, rx: 18, fill: "#232c3d" }));
      // Tibia distal + maléolo medial
      g.appendChild(svgEl("path", { d: "M 148 22 L 198 22 L 198 156 L 158 156 L 148 176 Z", fill: "#e2e8f0" }));
      // Peroné distal + maléolo lateral
      g.appendChild(svgEl("rect", { x: 204 - rotShift * 0.45, y: 22, width: 16, height: 166, rx: 6, fill: "#cbd5e1" }));
      // Astrágalo en mortaja
      g.appendChild(svgEl("rect", { x: 158, y: 166, width: 42, height: 42, rx: 10, fill: "#f8fafc" }));
      g.appendChild(svgEl("rect", { x: 146, y: 212, width: 68, height: 30, rx: 8, fill: "#cbd5e1", opacity: 0.8 }));
      return;
    }

    if (phantomType === "foot") {
      g.appendChild(svgEl("rect", { x: 104, y: 18, width: 152, height: 234, rx: 22, fill: "#202938" }));
      // Tarso
      g.appendChild(svgEl("rect", { x: 142, y: 170, width: 74, height: 64, rx: 16, fill: "#e2e8f0", opacity: 0.88 }));
      // 5 metatarsianos + dedos
      const toes = [146, 164, 180, 194, 208];
      toes.forEach((x, idx) => {
        const topY = 44 + idx * 10;
        g.appendChild(svgEl("line", { x1: x, y1: 168, x2: x + rotShift * 0.3, y2: topY, stroke: "#f8fafc", "stroke-width": idx === 0 ? 11 : 7, "stroke-linecap": "round" }));
      });
      return;
    }

    if (phantomType === "shoulder") {
      g.appendChild(svgEl("rect", { x: 64, y: 24, width: 232, height: 222, rx: 24, fill: "#263042" }));
      // Clavícula
      g.appendChild(svgEl("path", { d: "M 76 74 Q 148 56 216 78", fill: "none", stroke: "#f8fafc", "stroke-width": 10, "stroke-linecap": "round" }));
      // Escápula / Glenoides
      g.appendChild(svgEl("polygon", { points: "110,92 184,96 168,214", fill: "#cbd5e1", opacity: 0.72 }));
      // Cabeza humeral + diáfisis
      g.appendChild(svgEl("circle", { cx: 214 + rotShift * 0.35, cy: 122, r: 26, fill: "#f8fafc" }));
      g.appendChild(svgEl("rect", { x: 202, y: 138, width: 28, height: 96, rx: 10, fill: "#e2e8f0" }));
      return;
    }

    // Cráneo / CPN (Waters)
    g.appendChild(svgEl("ellipse", { cx: 180, cy: 132, rx: 84, ry: 102, fill: "#cbd5e1", opacity: 0.85, stroke: "#f8fafc", "stroke-width": 7 }));
    // Órbitas
    g.appendChild(svgEl("ellipse", { cx: 146 + rotShift * 0.4, cy: 106, rx: 22, ry: 18, fill: "#0f172a" }));
    g.appendChild(svgEl("ellipse", { cx: 214 + rotShift * 0.4, cy: 106, rx: 22, ry: 18, fill: "#0f172a" }));
    // Senos maxilares (aire = oscuros)
    g.appendChild(svgEl("polygon", { points: `${132 + rotShift * 0.4},134 ${166 + rotShift * 0.4},134 ${158 + rotShift * 0.4},172`, fill: "#0b1220" }));
    g.appendChild(svgEl("polygon", { points: `${194 + rotShift * 0.4},134 ${228 + rotShift * 0.4},134 ${202 + rotShift * 0.4},172`, fill: "#0b1220" }));
    // Tabique nasal
    g.appendChild(svgEl("line", { x1: 180 + rotShift * 0.5, y1: 102, x2: 180 + rotShift * 0.5, y2: 168, stroke: "#f8fafc", "stroke-width": 4 }));
    // Peñascos bajo pisos maxilares
    g.appendChild(svgEl("line", { x1: 112, y1: 182, x2: 248, y2: 182, stroke: "#ffffff", "stroke-width": 8, opacity: 0.78 }));
  }

  function renderRadiographSvg(host, proj, optTech, simState) {
    const { clearNode } = global.ORClient;
    clearNode(host);

    // Física simplificada de exposición relativa:
    // Regla del 15% en kVp (~(kvp/optKvp)^4), lineal en mAs, inverso del cuadrado en DFI
    const kvpRatio = Math.max(0.4, simState.kvp / Math.max(30, optTech.kvp));
    const masRatio = Math.max(0.1, simState.mas / Math.max(0.5, optTech.mas));
    const sidRatio = Math.max(0.5, (Number(proj.sid) || 100) / Math.max(60, simState.sid));

    const relExposure = Math.pow(kvpRatio, 4) * masRatio * Math.pow(sidRatio, 2);
    const ei = Math.round(350 * relExposure);

    // En radiografía: mayor exposición => imagen más oscura (menor brightness);
    // menor kVp => mayor contraste (escala corta); mayor kVp => menor contraste (escala larga).
    const brightness = Math.max(0.28, Math.min(2.15, 1 / Math.pow(relExposure, 0.42)));
    const contrast = Math.max(0.62, Math.min(1.85, 1.05 * Math.pow(optTech.kvp / Math.max(30, simState.kvp), 0.75)));

    const svg = svgEl("svg", { viewBox: "0 0 360 270" });
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: 360, height: 270, fill: "#02040a" }));

    const imgGroup = svgEl("g");
    imgGroup.style.filter = `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)})`;
    buildPhantomAnatomy(imgGroup, proj.phantom || "chest_pa", simState.rotation);
    svg.appendChild(imgGroup);

    // Ruido cuántico visible cuando está subexpuesta
    if (relExposure < 0.55) {
      const noiseG = svgEl("g", { opacity: Math.min(0.55, (0.6 - relExposure) * 0.9) });
      for (let i = 0; i < 90; i += 1) {
        const nx = (i * 37) % 340 + 10;
        const ny = (i * 53) % 250 + 10;
        noiseG.appendChild(svgEl("circle", { cx: nx, cy: ny, r: 1.2, fill: "#e2e8f0" }));
      }
      svg.appendChild(noiseG);
    }

    // Marca radiográfica "D" / "I"
    const marker = svgEl("text", { x: 16, y: 26, fill: "#facc15", "font-size": 14, "font-weight": "bold" });
    marker.textContent = "D";
    svg.appendChild(marker);

    // Overlay sutil de técnica simulada
    const techTag = svgEl("text", { x: 344, y: 256, fill: "#94a3b8", "font-size": 10.5, "text-anchor": "end" });
    techTag.textContent = `${simState.kvp} kVp · ${simState.mas} mAs · ${simState.sid} cm`;
    svg.appendChild(techTag);

    host.appendChild(svg);

    return { relExposure, ei };
  }

  /* ==========================================================================
     MONTAJE PRINCIPAL DE LA INTERFAZ DE RAYOS
     ========================================================================== */

  function mount(container) {
    const { el, clearNode } = global.ORClient;
    const NOTES_STORAGE_KEY = "hlf_rayos_notes_v1";
    const DEFAULT_NOTES = [
      {
        id: "note-turno",
        title: "Notas del turno",
        body: "Anota aquí pendientes de sala, calibraciones, insumos o avisos para el siguiente turno.",
        color: "yellow",
        pinned: true,
        updatedAt: Date.now()
      },
      {
        id: "note-xr646",
        title: "Recordatorios GE Optima XR646",
        body: "• Wallstand 41×41 cm · Objetivo DEI ~1.0 (2.5–3.5 µGy)\n• Stitching: 180 cm DFI, rejilla 13:1, foco 1.2 mm\n• Extremidades sin rejilla: foco 0.6 mm",
        color: "blue",
        pinned: false,
        updatedAt: Date.now()
      }
    ];

    function loadNotes() {
      try {
        const raw = global.localStorage.getItem(NOTES_STORAGE_KEY);
        if (!raw) return deepClone(DEFAULT_NOTES);
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : deepClone(DEFAULT_NOTES);
      } catch (_e) {
        return deepClone(DEFAULT_NOTES);
      }
    }

    function saveNotes(list) {
      try {
        global.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(list));
      } catch (_e) {
        // Ignorar si storage está lleno
      }
    }

    let catalog = loadCatalog();
    let notes = loadNotes();
    let notesSearch = "";
    let activeTab = "notes"; // "notes" (inicio) | "simulator"
    let activeRegion = "Todas";
    let searchTerm = "";
    let selectedId = catalog[0] ? catalog[0].id : null;
    let habitus = "std"; // "slim" | "std" | "large"
    let simState = { kvp: 115, mas: 2.5, sid: 180, rotation: 0 };
    let engine3d = null;

    clearNode(container);
    const wrap = el("div", "rg-wrap");

    // ==================== MENÚ HAMBURGUESA DESLIZABLE (IZQUIERDA) ====================
    const drawerOverlay = el("div", "rg-drawer-overlay");
    const drawer = el("aside", "rg-drawer");
    drawer.setAttribute("aria-label", "Grupos de proyecciones radiográficas");

    const drawerHead = el("div", "rg-drawer-head");
    drawerHead.appendChild(el("strong", "", "☰ Proyecciones · XR646"));
    const btnCloseDrawer = el("button", "btn btn-ghost btn-sm", "✕");
    btnCloseDrawer.type = "button";
    drawerHead.appendChild(btnCloseDrawer);
    drawer.appendChild(drawerHead);

    const drawerSearch = el("div", "rg-drawer-search");
    const searchInput = el("input", "rg-search-input");
    searchInput.type = "search";
    searchInput.placeholder = "Buscar proyección (Tórax, Stitching, EEII, Mano...)";
    searchInput.autocomplete = "off";
    drawerSearch.appendChild(searchInput);

    const pillsRow = el("div", "rg-region-pills");
    drawerSearch.appendChild(pillsRow);
    drawer.appendChild(drawerSearch);

    const listPanel = el("div", "rg-drawer-list");
    drawer.appendChild(listPanel);

    const setDrawerOpen = (open) => {
      drawer.classList.toggle("is-open", open);
      drawerOverlay.classList.toggle("is-open", open);
      if (open) searchInput.focus();
    };

    btnCloseDrawer.addEventListener("click", () => setDrawerOpen(false));
    drawerOverlay.addEventListener("click", () => setDrawerOpen(false));
    const onEscDrawer = (ev) => {
      if (ev.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onEscDrawer);

    // ==================== BANDA 1: BARRA DE MANDO SUPERIOR FULL-WIDTH ====================
    const cmdbar = el("div", "rg-cmdbar");
    const cmdLeft = el("div", "rg-cmd-left");

    const btnHamburger = el("button", "rg-hamburger-btn", "☰ Proyecciones");
    btnHamburger.type = "button";
    btnHamburger.title = "Abrir menú de proyecciones por región";
    btnHamburger.addEventListener("click", () => setDrawerOpen(!drawer.classList.contains("is-open")));

    const viewTabs = el("div", "rg-view-tabs");
    const tabNotesBtn = el("button", "rg-view-tab is-active", "📝 Notas de Sala");
    tabNotesBtn.type = "button";
    const tabSimBtn = el("button", "rg-view-tab", "🩻 Simulador 3D");
    tabSimBtn.type = "button";
    viewTabs.appendChild(tabNotesBtn);
    viewTabs.appendChild(tabSimBtn);

    const activeTitleBox = el("div", "rg-active-title");
    const activeTitleH1 = el("h1", "", "Notas y Tarjetas de Sala");
    const activeTitleSub = el(
      "p",
      "",
      "Guardado local en este equipo · Sin envío a servidores"
    );
    activeTitleBox.appendChild(activeTitleH1);
    activeTitleBox.appendChild(activeTitleSub);

    cmdLeft.appendChild(btnHamburger);
    cmdLeft.appendChild(viewTabs);
    cmdLeft.appendChild(activeTitleBox);

    const cmdRight = el("div", "rg-cmd-right");
    const habBar = el("div", "rg-habitus-bar");

    // Barra de herramientas para pestaña Simulador
    const toolbar = el("div", "rg-toolbar");
    const btnEditTop = el("button", "btn btn-secondary btn-sm", "✏️ Editar");
    btnEditTop.type = "button";
    const btnNew = el("button", "btn btn-primary btn-sm", "➕ Nueva");
    btnNew.type = "button";
    const btnExport = el("button", "btn btn-secondary btn-sm", "⬇️ JSON");
    btnExport.type = "button";
    btnExport.title = "Exportar guía de Rayos en JSON";
    const btnImport = el("button", "btn btn-secondary btn-sm", "⬆️ JSON");
    btnImport.type = "button";
    btnImport.title = "Importar guía de Rayos en JSON";
    const fileInput = el("input", "hidden");
    fileInput.type = "file";
    fileInput.accept = ".json,application/json";
    const btnResetAll = el("button", "btn btn-danger btn-sm", "♻️");
    btnResetAll.type = "button";
    btnResetAll.title = "Restaurar catálogo base GE Optima XR646";

    toolbar.appendChild(btnEditTop);
    toolbar.appendChild(btnNew);
    toolbar.appendChild(btnExport);
    toolbar.appendChild(btnImport);
    toolbar.appendChild(fileInput);
    toolbar.appendChild(btnResetAll);

    // Barra de herramientas para pestaña Notas
    const notesToolbar = el("div", "rg-toolbar");
    const btnAddNoteTop = el("button", "btn btn-primary btn-sm", "➕ Nueva tarjeta");
    btnAddNoteTop.type = "button";
    const btnExportNotes = el("button", "btn btn-secondary btn-sm", "⬇️ Notas JSON");
    btnExportNotes.type = "button";
    const btnImportNotes = el("button", "btn btn-secondary btn-sm", "⬆️ Notas JSON");
    btnImportNotes.type = "button";
    const notesFileInput = el("input", "hidden");
    notesFileInput.type = "file";
    notesFileInput.accept = ".json,application/json";

    notesToolbar.appendChild(btnAddNoteTop);
    notesToolbar.appendChild(btnExportNotes);
    notesToolbar.appendChild(btnImportNotes);
    notesToolbar.appendChild(notesFileInput);

    cmdRight.appendChild(notesToolbar);
    cmdRight.appendChild(habBar);
    cmdRight.appendChild(toolbar);
    cmdbar.appendChild(cmdLeft);
    cmdbar.appendChild(cmdRight);
    wrap.appendChild(cmdbar);

    // Contenedor principal full-width (Notas de Sala o Simulador 3D + DRR)
    const detailPanel = el("div", "rg-workspace");
    wrap.appendChild(detailPanel);

    wrap.appendChild(drawerOverlay);
    wrap.appendChild(drawer);
    container.appendChild(wrap);

    function getFilteredCatalog() {
      const q = searchTerm.trim().toLowerCase();
      return catalog.filter((p) => {
        if (activeRegion === "Pediátrico") {
          if (!p.pediatric && p.region !== "Pediátrico") return false;
        } else if (activeRegion !== "Todas" && p.region !== activeRegion) {
          return false;
        }
        if (!q) return true;
        const hay = [p.name, p.region, p.posture, p.centralRay, p.patientPosition, p.notes]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.indexOf(q) !== -1;
      });
    }

    function getSelectedProj() {
      return catalog.find((p) => p.id === selectedId) || catalog[0] || null;
    }

    function getHabitusFactor(h) {
      if (h === "slim") return 0.82;
      if (h === "large") return 1.26;
      return 1.0;
    }

    function getDefaultFocusMm(proj) {
      if (proj && (proj.focusMm === 0.6 || proj.focusMm === 1.2)) return proj.focusMm;
      const txt = ((proj && proj.focus) || "").toLowerCase();
      if (txt.indexOf("0.6") !== -1 || txt.indexOf("fino") !== -1) return 0.6;
      return 1.2;
    }

    function getDefaultCuMm(proj) {
      if (proj && typeof proj.cuMm === "number") return proj.cuMm;
      return proj && proj.pediatric ? 0.1 : 0;
    }

    function getDefaultIncidence(proj) {
      const id = (proj && proj.id) || "";
      if (
        id === "torax-pa" ||
        id === "cpn-waters" ||
        id === "craneo-caldwell" ||
        id === "hombro-y" ||
        id === "rodilla-rosenberg" ||
        id === "mano-pa"
      ) {
        return "PA";
      }
      return "AP";
    }

    function syncSimToOptimum(proj) {
      if (!proj) return;
      const t = (proj.tech && proj.tech[habitus]) || (proj.tech && proj.tech.std) || { kvp: 75, mas: 10 };
      const bf = getHabitusFactor(habitus);
      const mode = proj.mode || "Wallstand";
      const isTableFree = mode === "Table_Free";
      const aecChambers = isTableFree
        ? []
        : Array.isArray(proj.aec) && proj.aec.length > 0
          ? proj.aec.slice()
          : ["C"];
      simState = {
        kvp: Math.max(40, Math.min(150, Number(t.kvp) || 75)),
        mas: Math.max(0.25, Math.min(630, Number(t.mas) || 10)),
        sid: Number(proj.sid) || 100,
        rotation: 0,
        angle: Number(proj.angle) || 0,
        tubeRoll: 0,
        bodyFactor: bf,
        bodyRef: bf,
        focusMm: getDefaultFocusMm(proj),
        cuMm: getDefaultCuMm(proj),
        mode,
        incidence: getDefaultIncidence(proj),
        grid: proj.grid || (isTableFree ? "None" : "13:1"),
        aecChambers,
        aecActive: !isTableFree && aecChambers.length > 0,
        segmentMas: Array.isArray(proj.segmentMas) ? proj.segmentMas.slice() : null
      };
    }

    function renderPills() {
      clearNode(pillsRow);
      REGIONS.forEach((reg) => {
        const b = el("button", "rg-pill" + (activeRegion === reg ? " is-active" : ""), reg);
        b.type = "button";
        b.addEventListener("click", () => {
          activeRegion = reg;
          renderPills();
          renderList();
        });
        pillsRow.appendChild(b);
      });
    }

    function renderList() {
      clearNode(listPanel);
      const items = getFilteredCatalog();

      if (items.length === 0) {
        listPanel.appendChild(el("div", "helper-text", "No hay proyecciones que coincidan."));
        return;
      }

      // Agrupar proyecciones por región anatómica dentro del menú hamburguesa
      const grouped = new Map();
      items.forEach((p) => {
        const key = p.region || "Otras";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(p);
      });

      grouped.forEach((groupItems, regionName) => {
        const grp = el("div", "rg-group-block");
        grp.appendChild(el("div", "rg-group-title", regionName + " (" + groupItems.length + ")"));

        groupItems.forEach((p) => {
          const btn = el("button", "rg-proj-item" + (p.id === selectedId ? " is-active" : ""));
          btn.type = "button";
          btn.appendChild(el("div", "rg-proj-name", p.name));
          const meta = el("div", "rg-proj-meta");
          meta.appendChild(el("span", "", "DFI " + p.sid + " cm · " + p.posture));
          if (p.pediatric) meta.appendChild(el("span", "rg-ped-badge", "Pediátrico"));
          btn.appendChild(meta);

          btn.addEventListener("click", () => {
            selectedId = p.id;
            syncSimToOptimum(p);
            renderList();
            setActiveTab("simulator");
            setDrawerOpen(false);
          });
          grp.appendChild(btn);
        });

        listPanel.appendChild(grp);
      });
    }

    btnEditTop.addEventListener("click", () => {
      const p = getSelectedProj();
      if (p) openEditModal(p);
    });

    function renderDetail() {
      if (engine3d) {
        engine3d.destroy();
        engine3d = null;
      }
      clearNode(detailPanel);
      const proj = getSelectedProj();
      if (!proj) {
        detailPanel.appendChild(el("div", "rg-console-strip", "No hay proyecciones en el catálogo."));
        return;
      }

      const optTech = (proj.tech && proj.tech[habitus]) || (proj.tech && proj.tech.std) || { kvp: 75, mas: 10 };

      // Actualizar barra de mando superior (título + selector de contextura)
      activeTitleH1.textContent = proj.name;
      activeTitleSub.textContent =
        proj.region +
        " · " +
        proj.posture +
        " · GE Optima XR646 (FPD 41×41 cm, DQE 68%)" +
        (proj.pediatric ? " · Pediátrico" : "");

      clearNode(habBar);
      [
        { k: "slim", l: proj.pediatric ? "Pequeño" : "Delgado" },
        { k: "std", l: "Estándar" },
        { k: "large", l: proj.pediatric ? "Mayor" : "Robusto" }
      ].forEach((h) => {
        const b = el("button", "rg-habitus-btn" + (habitus === h.k ? " is-active" : ""), h.l);
        b.type = "button";
        b.addEventListener("click", () => {
          habitus = h.k;
          syncSimToOptimum(proj);
          renderDetail();
        });
        habBar.appendChild(b);
      });

      // ==================== BANDA 2: SIMULADOR 3D + DRR PROTAGONISTA FULL-WIDTH ====================
      const simHero = el("section", "rg-sim-hero");

      const setupPane = el("div", "rg-viewport-pane");
      const setupBar = el("div", "rg-viewport-bar");
      setupBar.appendChild(el("span", "rg-sim-title", "Posicionamiento 3D · OTS + Wallstand Digital"));
      const simBtns = el("div", "row-actions");
      const btnOpt = el("button", "btn btn-primary btn-sm", "🎯 Técnica óptima");
      btnOpt.type = "button";
      const btnErr = el("button", "btn btn-secondary btn-sm", "⚠️ Simular error");
      btnErr.type = "button";
      simBtns.appendChild(btnOpt);
      simBtns.appendChild(btnErr);
      setupBar.appendChild(simBtns);
      const setupStage = el("div", "rg-svg-stage");
      setupPane.appendChild(setupBar);
      setupPane.appendChild(setupStage);

      const radPane = el("div", "rg-viewport-pane");
      const radBar = el("div", "rg-viewport-bar");
      radBar.appendChild(el("span", "rg-sim-title", "Radiografía DRR Simulada · 14-bit Tissue Equalization"));
      const btnDel = el("button", "btn btn-ghost btn-sm", "🗑️ Eliminar");
      btnDel.type = "button";
      btnDel.addEventListener("click", () => {
        if (catalog.length <= 1) {
          global.ORClient.showToast("Debe quedar al menos una proyección en la guía.");
          return;
        }
        if (!global.confirm('¿Eliminar la proyección "' + proj.name + '" de este navegador?')) return;
        catalog = catalog.filter((item) => item.id !== proj.id);
        saveCatalog(catalog);
        selectedId = catalog[0].id;
        syncSimToOptimum(catalog[0]);
        renderList();
        renderDetail();
        global.ORClient.showToast("Proyección eliminada.");
      });
      radBar.appendChild(btnDel);
      const radStage = el("div", "rg-svg-stage");
      radPane.appendChild(radBar);
      radPane.appendChild(radStage);

      simHero.appendChild(setupPane);
      simHero.appendChild(radPane);
      detailPanel.appendChild(simHero);

      // ==================== BANDA 3: CONSOLA XR646 (MODO + AEC 3 CÁMARAS + DEI + SLIDERS) ====================
      const simCard = el("section", "rg-console-strip");

      const isAutoPaste = (proj.mode || "") === "Auto_Image_Paste";
      const isTableFreeNow = () => (simState.mode || proj.mode || "Wallstand") === "Table_Free";

      // Barra de modo de sala (Estativo ⇄ Mesa Móvil) + rejilla + AEC 3 cámaras (L / C / R)
      const modeBar = el("div", "rg-xr-modebar");
      const modePills = el("div", "rg-mode-pills");

      let btnModeWall = null;
      let btnModeTable = null;
      if (isAutoPaste) {
        modePills.appendChild(
          el("span", "rg-mode-badge mode-paste", "📏 Auto Image Paste (GE Long-Length Stand · 180 cm)")
        );
      } else {
        const modeSwitch = el("div", "rg-mode-switch");
        btnModeWall = el("button", "rg-mode-opt", "🖥️ Estativo (De pie)");
        btnModeWall.type = "button";
        btnModeWall.title = "Wallstand Digital 5136848-2 con rejilla 13:1 y AEC 3 cámaras";
        btnModeTable = el("button", "rg-mode-opt", "🛏️ Mesa Móvil (Recostado / Politrauma)");
        btnModeTable.type = "button";
        btnModeTable.title = "Mesa móvil radiolúcida sin Bucky ni AEC (técnica manual)";
        modeSwitch.appendChild(btnModeWall);
        modeSwitch.appendChild(btnModeTable);
        modePills.appendChild(modeSwitch);
      }

      const incSwitch = el("div", "rg-mode-switch");
      const btnIncAp = el("button", "rg-mode-opt", "AP");
      btnIncAp.type = "button";
      btnIncAp.title = "Incidencia Anteroposterior (espalda/posterior pegada al estativo o mesa)";
      const btnIncPa = el("button", "rg-mode-opt", "PA");
      btnIncPa.type = "button";
      btnIncPa.title = "Incidencia Posteroanterior (pecho/anterior pegado al estativo o mesa)";
      incSwitch.appendChild(btnIncAp);
      incSwitch.appendChild(btnIncPa);
      modePills.appendChild(incSwitch);

      const gridChip = el("button", "rg-grid-chip", "");
      gridChip.type = "button";
      modePills.appendChild(gridChip);

      const segChip = isAutoPaste && Array.isArray(simState.segmentMas)
        ? el("span", "rg-seg-chip", "")
        : null;
      if (segChip) modePills.appendChild(segChip);

      const aecGroup = el("div", "rg-aec-group");
      aecGroup.appendChild(el("span", "rg-aec-label", "AEC 3 cámaras:"));
      const aecBtns = {};
      ["L", "C", "R"].forEach((ch) => {
        const b = el("button", "rg-aec-btn", ch);
        b.type = "button";
        aecBtns[ch] = b;
        aecGroup.appendChild(b);
      });
      const aecStateBtn = el("button", "rg-aec-state", "");
      aecStateBtn.type = "button";
      aecGroup.appendChild(aecStateBtn);

      modeBar.appendChild(modePills);
      modeBar.appendChild(aecGroup);
      simCard.appendChild(modeBar);

      // Aviso clínico adaptativo cuando se cambia la modalidad respecto al estado del paciente
      const adaptTip = el("div", "rg-adapt-tip hidden", "");
      simCard.appendChild(adaptTip);

      function getClinicalAdaptMessage() {
        const curMode = simState.mode || proj.mode || "Wallstand";
        const defaultMode = proj.mode || "Wallstand";
        if (isAutoPaste) return "";
        if (curMode === "Table_Free" && defaultMode === "Wallstand") {
          if (proj.phantom === "pelvis") {
            return "🛏️ Adaptación Politrauma / Decúbito (Mesa Móvil · Sin Bucky/AEC): técnica manual. Ante sospecha de fractura de cadera o pelvis, NO rotar internamente las piernas; usar rejilla portátil 8:1 centrada perpendicular.";
          }
          if (proj.phantom === "chest_pa" || proj.phantom === "chest_lat") {
            return "🛏️ Adaptación Decúbito / Camilla (Mesa Móvil · Sin Bucky/AEC): técnica manual (SID ~110 cm). Registrar siempre la incidencia real (AP/PA) y DFI por magnificación cardíaca.";
          }
          if (proj.phantom === "spine_ap" || proj.phantom === "spine_lat") {
            return "🛏️ Adaptación Politrauma / Decúbito (Mesa Móvil · Sin Bucky/AEC): inmovilización estricta, exposición manual con rejilla portátil 8:1 y rayo estrictamente perpendicular para evitar grid cutoff.";
          }
          return "🛏️ Adaptación en Mesa Móvil (Paciente que no puede mantenerse de pie): AEC deshabilitado (exposición manual). Ajusta rejilla portátil (8:1 o sin rejilla) y DFI a 100–110 cm.";
        }
        if (curMode === "Wallstand" && defaultMode === "Table_Free") {
          return "🖥️ Adaptación en Estativo Mural (Wallstand 5136848-2): rejilla 13:1 y AEC de 3 cámaras habilitados para paciente colaborador en bipedestación.";
        }
        return "";
      }

      function syncModeAndAecUi() {
        const tf = isTableFreeNow();
        if (btnModeWall && btnModeTable) {
          btnModeWall.classList.toggle("is-active", !tf);
          btnModeTable.classList.toggle("is-active", tf);
        }
        const curInc = (simState.incidence || getDefaultIncidence(proj)) === "PA" ? "PA" : "AP";
        btnIncAp.classList.toggle("is-active", curInc === "AP");
        btnIncPa.classList.toggle("is-active", curInc === "PA");

        gridChip.textContent = simState.grid === "None" ? "Sin rejilla" : "Rejilla " + (simState.grid || "13:1");
        gridChip.disabled = !tf;
        gridChip.title = tf
          ? "Haz clic para alternar entre Sin rejilla y Rejilla portátil 8:1 en Mesa Móvil"
          : "Rejilla fija 13:1 del Wallstand Digital";
        gridChip.classList.toggle("is-clickable", tf);

        const activeList = Array.isArray(simState.aecChambers) ? simState.aecChambers : [];
        ["L", "C", "R"].forEach((ch) => {
          aecBtns[ch].disabled = tf;
          aecBtns[ch].title = tf ? "AEC no disponible en Mesa Móvil" : "Cámara AEC " + ch;
          aecBtns[ch].classList.toggle("is-active", !tf && simState.aecActive && activeList.includes(ch));
        });
        aecStateBtn.disabled = tf;
        aecStateBtn.classList.remove("is-on", "is-disabled");
        if (tf) {
          aecStateBtn.classList.add("is-disabled");
          aecStateBtn.textContent = "SIN AEC · MANUAL";
        } else if (simState.aecActive && activeList.length > 0) {
          aecStateBtn.classList.add("is-on");
          aecStateBtn.textContent = "AEC ON (" + activeList.join("+") + ")";
        } else {
          aecStateBtn.textContent = "MANUAL (AEC OFF)";
        }

        const msg = getClinicalAdaptMessage();
        adaptTip.textContent = msg;
        adaptTip.classList.toggle("hidden", !msg);
      }
      const syncAecUi = syncModeAndAecUi;

      // Barra de Índice de Exposición y veredicto diagnóstico
      const eiBar = el("div", "rg-ei-bar");
      const eiStatus = el("span", "rg-ei-status", "");
      const eiNum = el("span", "rg-ei-num", "");
      eiBar.appendChild(eiStatus);
      eiBar.appendChild(eiNum);
      simCard.appendChild(eiBar);

      // Sliders sincronizados
      const slidersWrap = el("div", "rg-sliders");

      function makeSlider(label, min, max, step, val, unit, onChange) {
        const f = el("div", "rg-slider-field");
        const top = el("div", "rg-slider-top");
        top.appendChild(el("span", "", label));
        const valEl = el("strong", "", val + " " + unit);
        top.appendChild(valEl);
        const inp = el("input");
        inp.type = "range";
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(val);
        inp.addEventListener("input", () => {
          const v = parseFloat(inp.value);
          valEl.textContent = v + " " + unit;
          onChange(v);
        });
        f.appendChild(top);
        f.appendChild(inp);
        slidersWrap.appendChild(f);
        return { inp, valEl, unit };
      }

      // Límites del generador JEDI HF (40–150 kVp paso 1, 0.25–630 mAs)
      const kvpMin = Math.max(40, Math.round(optTech.kvp * 0.65));
      const kvpMax = Math.min(150, Math.round(optTech.kvp * 1.35));
      const masMin = Math.max(0.25, Math.round(optTech.mas * 0.25 * 100) / 100);
      const masMax = Math.min(630, Math.max(4, Math.round(optTech.mas * 3.0 * 10) / 10));
      const masStep = optTech.mas < 3 ? 0.1 : optTech.mas < 15 ? 0.25 : 1;

      function applyAecAutoMas() {
        if (isTableFreeNow() || !simState.aecActive) return;
        const optKvp = Math.max(40, Math.min(150, Number(optTech.kvp) || 75));
        const optMas = Math.max(0.25, Math.min(630, Number(optTech.mas) || 10));
        const optSid = Math.max(80, Number(proj.sid) || 100);
        const optCu = getDefaultCuMm(proj);
        const kvpRatio = simState.kvp / optKvp;
        const sidRatio = optSid / simState.sid;
        const cuRatio = Math.exp(-((simState.cuMm || 0) - optCu) * 1.9 * (70 / simState.kvp));
        const softAtten = Math.exp(-1.65 * ((simState.bodyFactor || 1.0) - (simState.bodyRef || 1.0)) * (optKvp / simState.kvp));
        const neededMas = optMas / Math.max(0.08, Math.pow(kvpRatio, 4) * Math.pow(sidRatio, 2) * softAtten * cuRatio);
        const clamped = Math.max(0.25, Math.min(630, Math.round(neededMas * 10) / 10));
        simState.mas = clamped;
        slMas.inp.value = String(Math.max(masMin, Math.min(masMax, clamped)));
        slMas.valEl.textContent = clamped + " mAs (AEC)";
      }

      const slKvp = makeSlider("kVp (JEDI HF)", kvpMin, kvpMax, 1, simState.kvp, "kVp", (v) => {
        simState.kvp = v;
        applyAecAutoMas();
        refreshSimulator();
      });
      const slMas = makeSlider("mAs (DQE 68%)", masMin, masMax, masStep, simState.mas, "mAs", (v) => {
        simState.mas = v;
        if (!isTableFreeNow() && simState.aecActive) {
          simState.aecActive = false;
          syncModeAndAecUi();
        }
        refreshSimulator();
      });
      const slSid = makeSlider("DFI / SID", 80, 200, 5, simState.sid, "cm", (v) => {
        simState.sid = v;
        applyAecAutoMas();
        refreshSimulator();
      });
      const slRot = makeSlider("Rotación fantoma", 0, 360, 1, simState.rotation, "°", (v) => {
        simState.rotation = v;
        refreshSimulator();
      });

      btnIncAp.addEventListener("click", () => {
        simState.incidence = "AP";
        syncModeAndAecUi();
        refreshSimulator();
      });
      btnIncPa.addEventListener("click", () => {
        simState.incidence = "PA";
        syncModeAndAecUi();
        refreshSimulator();
      });

      function switchAcquisitionMode(nextMode) {
        if (isAutoPaste) return;
        simState.mode = nextMode;
        if (nextMode === "Table_Free") {
          simState.aecActive = false;
          simState.aecChambers = [];
          const thick = ["pelvis", "abdomen", "spine_ap", "spine_lat"].includes(proj.phantom);
          simState.grid = thick ? "8:1" : "None";
          if (simState.sid > 115) {
            simState.sid = proj.phantom === "chest_pa" || proj.phantom === "chest_lat" ? 110 : 100;
            slSid.inp.value = String(simState.sid);
            slSid.valEl.textContent = simState.sid + " cm";
          }
          slMas.valEl.textContent = simState.mas + " mAs";
        } else {
          simState.grid = "13:1";
          simState.aecChambers = Array.isArray(proj.aec) && proj.aec.length ? proj.aec.slice() : ["C"];
          simState.aecActive = true;
          simState.sid = Number(proj.sid) || 100;
          slSid.inp.value = String(simState.sid);
          slSid.valEl.textContent = simState.sid + " cm";
          applyAecAutoMas();
        }
        syncModeAndAecUi();
        if (typeof syncTubeRollLimits === "function") syncTubeRollLimits();
        refreshSimulator();
      }

      if (btnModeWall && btnModeTable) {
        btnModeWall.addEventListener("click", () => switchAcquisitionMode("Wallstand"));
        btnModeTable.addEventListener("click", () => switchAcquisitionMode("Table_Free"));
      }

      gridChip.addEventListener("click", () => {
        if (!isTableFreeNow()) return;
        simState.grid = simState.grid === "8:1" ? "None" : "8:1";
        syncModeAndAecUi();
        refreshSimulator();
      });

      ["L", "C", "R"].forEach((ch) => {
        aecBtns[ch].addEventListener("click", () => {
          if (isTableFreeNow()) return;
          const list = Array.isArray(simState.aecChambers) ? simState.aecChambers.slice() : [];
          const idx = list.indexOf(ch);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(ch);
          simState.aecChambers = list;
          simState.aecActive = list.length > 0;
          syncModeAndAecUi();
          if (simState.aecActive) applyAecAutoMas();
          refreshSimulator();
        });
      });
      aecStateBtn.addEventListener("click", () => {
        if (isTableFreeNow()) return;
        if (simState.aecActive) {
          simState.aecActive = false;
        } else {
          if (!simState.aecChambers || simState.aecChambers.length === 0) {
            simState.aecChambers = Array.isArray(proj.aec) && proj.aec.length ? proj.aec.slice() : ["C"];
          }
          simState.aecActive = true;
          applyAecAutoMas();
        }
        syncModeAndAecUi();
        refreshSimulator();
      });
      syncModeAndAecUi();

      const formatAngle = (deg) => {
        if (deg > 0) return "+" + deg + "° Cef.";
        if (deg < 0) return deg + "° Caud.";
        return "0° (Perp.)";
      };
      const initAngle = typeof simState.angle === "number" ? simState.angle : Number(proj.angle) || 0;
      const slAngle = makeSlider("Angulación Cráneo-Caudal", -30, 30, 1, initAngle, "°", (v) => {
        simState.angle = v;
        slAngle.valEl.textContent = formatAngle(v);
        refreshSimulator();
      });
      slAngle.valEl.textContent = formatAngle(initAngle);

      const formatTubeRoll = (deg) => {
        if (Math.abs(deg) >= 85) return (deg > 0 ? "+" : "") + deg + "° Cross-Table";
        if (deg > 0) return "+" + deg + "° Izq.";
        if (deg < 0) return deg + "° Der.";
        return "0° (Neutro)";
      };
      const maxRollInit = isTableFreeNow() ? 90 : 45;
      const initRoll = Math.max(-maxRollInit, Math.min(maxRollInit, Number(simState.tubeRoll) || 0));
      simState.tubeRoll = initRoll;
      const slTubeRoll = makeSlider(
        "Rotación tubo (Cross-Table)",
        -maxRollInit,
        maxRollInit,
        1,
        initRoll,
        "°",
        (v) => {
          simState.tubeRoll = v;
          slTubeRoll.valEl.textContent = formatTubeRoll(v);
          refreshSimulator();
        }
      );
      slTubeRoll.valEl.textContent = formatTubeRoll(initRoll);

      function syncTubeRollLimits() {
        const lim = isTableFreeNow() ? 90 : 45;
        slTubeRoll.inp.min = String(-lim);
        slTubeRoll.inp.max = String(lim);
        simState.tubeRoll = Math.max(-lim, Math.min(lim, Number(simState.tubeRoll) || 0));
        slTubeRoll.inp.value = String(simState.tubeRoll);
        slTubeRoll.valEl.textContent = formatTubeRoll(simState.tubeRoll);
      }

      const slBody = makeSlider(
        "Contextura corporal",
        75,
        135,
        1,
        Math.round((simState.bodyFactor || 1.0) * 100),
        "%",
        (v) => {
          simState.bodyFactor = v / 100;
          applyAecAutoMas();
          refreshSimulator();
        }
      );

      // Selectores de hardware XR646: Foco dual (0.6 / 1.2 mm) y Filtración adicional Cu
      const fFocus = el("div", "rg-slider-field");
      const topFocus = el("div", "rg-slider-top");
      topFocus.appendChild(el("span", "", "Foco tubo (penumbra)"));
      const valFocus = el("strong", "", (simState.focusMm || 1.2) + " mm");
      topFocus.appendChild(valFocus);
      const selFocus = el("select", "sc-select");
      [
        { v: "0.6", l: "0.6 mm (Fino · Ext./Ped.)" },
        { v: "1.2", l: "1.2 mm (Grueso · Alta pot.)" }
      ].forEach((o) => {
        const opt = el("option", "", o.l);
        opt.value = o.v;
        selFocus.appendChild(opt);
      });
      selFocus.value = String(simState.focusMm || 1.2);
      selFocus.addEventListener("change", () => {
        simState.focusMm = parseFloat(selFocus.value);
        valFocus.textContent = simState.focusMm + " mm";
        refreshSimulator();
      });
      fFocus.appendChild(topFocus);
      fFocus.appendChild(selFocus);
      slidersWrap.appendChild(fFocus);

      const fCu = el("div", "rg-slider-field");
      const topCu = el("div", "rg-slider-top");
      topCu.appendChild(el("span", "", "Filtro Cu (+2.5 mm Al)"));
      const valCu = el("strong", "", (simState.cuMm || 0) + " mm Cu");
      topCu.appendChild(valCu);
      const selCu = el("select", "sc-select");
      [
        { v: "0", l: "Sin Cu (2.5 mm Al inh.)" },
        { v: "0.1", l: "+0.1 mm Cu" },
        { v: "0.2", l: "+0.2 mm Cu" },
        { v: "0.3", l: "+0.3 mm Cu" }
      ].forEach((o) => {
        const opt = el("option", "", o.l);
        opt.value = o.v;
        selCu.appendChild(opt);
      });
      selCu.value = String(simState.cuMm || 0);
      selCu.addEventListener("change", () => {
        simState.cuMm = parseFloat(selCu.value);
        valCu.textContent = simState.cuMm + " mm Cu";
        applyAecAutoMas();
        refreshSimulator();
      });
      fCu.appendChild(topCu);
      fCu.appendChild(selCu);
      slidersWrap.appendChild(fCu);

      simCard.appendChild(slidersWrap);

      if (global.Rayos3D) {
        engine3d = global.Rayos3D.createEngine(setupStage, radStage);
      }

      function refreshSimulator() {
        // Actualizar mAs por segmento en Auto Image Paste (escalado proporcional al mAs activo)
        if (segChip && Array.isArray(proj.segmentMas)) {
          const baseMas = Math.max(0.25, Number(optTech.mas) || 20);
          const scale = (Number(simState.mas) || baseMas) / baseMas;
          const liveSegs = proj.segmentMas.map((m) => Math.max(1, Math.round(m * scale)));
          simState.segmentMas = liveSegs;
          segChip.textContent = "mAs/seg: " + liveSegs.join(" / ") + " mAs";
        }

        let simOut;
        if (engine3d) {
          simOut = engine3d.update(proj, optTech, simState);
        } else if (global.RayosPhantoms) {
          global.RayosPhantoms.renderSetup(setupStage, proj, simState);
          simOut = global.RayosPhantoms.renderRadiograph(radStage, proj, optTech, simState);
        } else {
          renderSetupSvg(setupStage, proj, simState);
          simOut = renderRadiographSvg(radStage, proj, optTech, simState);
        }
        const relExposure = simOut.relExposure || 1;
        const dei = typeof simOut.dei === "number" ? simOut.dei : relExposure;
        const doseUgy = typeof simOut.doseUgy === "number" ? simOut.doseUgy : 3.0 * relExposure;
        const penumbraMm = typeof simOut.penumbraMm === "number" ? simOut.penumbraMm : 0.12;
        const oidCm = typeof simOut.oidCm === "number" ? simOut.oidCm : 10;
        const magFactor = typeof simOut.magFactor === "number" ? simOut.magFactor : 1.0;
        const saturated = Boolean(simOut.saturated);

        eiBar.classList.remove("is-ok", "is-warn", "is-bad");
        const rotMod = ((Number(simState.rotation) || 0) % 360 + 360) % 360;
        const mildMisalign = (rotMod >= 4 && rotMod <= 14) || (rotMod >= 346 && rotMod <= 356);

        if (saturated) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Saturación 14-bit (> 65 µGy): reduce mAs o kVp";
        } else if (dei < 0.6) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Subexpuesta (DEI < 0.60): ruido cuántico visible — sube mAs/kVp";
        } else if (dei > 1.65) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Sobreexpuesta (DEI > 1.65): dosis innecesaria al paciente";
        } else if (mildMisalign || dei < 0.78 || dei > 1.3) {
          eiBar.classList.add("is-warn");
          eiStatus.textContent = mildMisalign
            ? "🟡 Rotación leve (" + rotMod + "°): revisar simetría o usar oblicua intencional"
            : "🟡 En límite diagnóstico: ajustar exposición (DEI ~1.0)";
        } else {
          eiBar.classList.add("is-ok");
          eiStatus.textContent =
            "🟢 Óptima GE XR646 · " +
            (simState.incidence || "AP") +
            " (Tissue Equalization 14-bit · DQE 68%)";
        }

        eiNum.textContent =
          "GE DEI: " +
          dei.toFixed(2) +
          " · " +
          doseUgy.toFixed(1) +
          " µGy · OID " +
          oidCm.toFixed(0) +
          " cm · Mag " +
          magFactor.toFixed(2) +
          "× · Ug " +
          penumbraMm.toFixed(2) +
          " mm";
      }

      btnOpt.addEventListener("click", () => {
        syncSimToOptimum(proj);
        slKvp.inp.value = String(simState.kvp);
        slKvp.valEl.textContent = simState.kvp + " kVp";
        slMas.inp.value = String(simState.mas);
        slMas.valEl.textContent = simState.mas + " mAs";
        slSid.inp.value = String(simState.sid);
        slSid.valEl.textContent = simState.sid + " cm";
        slRot.inp.value = "0";
        slRot.valEl.textContent = "0 °";
        slAngle.inp.value = String(simState.angle);
        slAngle.valEl.textContent = formatAngle(simState.angle);
        syncTubeRollLimits();
        const pctBody = Math.round((simState.bodyFactor || 1.0) * 100);
        slBody.inp.value = String(pctBody);
        slBody.valEl.textContent = pctBody + " %";
        selFocus.value = String(simState.focusMm);
        valFocus.textContent = simState.focusMm + " mm";
        selCu.value = String(simState.cuMm);
        valCu.textContent = simState.cuMm + " mm Cu";
        syncAecUi();
        refreshSimulator();
      });

      btnErr.addEventListener("click", () => {
        simState.aecActive = false;
        syncAecUi();
        simState.rotation = 10;
        simState.mas = Math.max(masMin, Math.round(optTech.mas * 0.45 * 10) / 10);
        slMas.inp.value = String(simState.mas);
        slMas.valEl.textContent = simState.mas + " mAs";
        slRot.inp.value = "10";
        slRot.valEl.textContent = "10 °";
        refreshSimulator();
      });

      refreshSimulator();
      detailPanel.appendChild(simCard);

      // ==================== BANDA 4: GUÍA CLÍNICA EN 3 COLUMNAS FULL-WIDTH ====================
      const clinStrip = el("section", "rg-clinical-strip");

      // Columna 1: Técnica referencial + Posicionamiento
      const colPos = el("div", "rg-clinical-col");
      colPos.appendChild(el("h3", "rg-col-heading", "Técnica y Posicionamiento"));

      const techInline = el("div", "rg-tech-inline");
      function addChip(label, val, cls) {
        const c = el("div", "rg-tech-chip");
        c.appendChild(el("span", "", label));
        c.appendChild(el("strong", cls || "", val));
        techInline.appendChild(c);
      }
      addChip("kVp", optTech.kvp + " kVp");
      addChip("mAs", optTech.mas + " mAs");
      addChip("DFI", proj.sid + " cm", "is-blue");
      addChip("RC", (proj.angle >= 0 ? "+" : "") + proj.angle + "°", "is-blue");
      addChip("Foco / AEC", proj.focus || "1.2 mm / Libre", "is-white");
      colPos.appendChild(techInline);

      const kvList = el("div", "rg-kv-list");
      function addKv(lbl, txt) {
        const it = el("div", "rg-kv-item");
        it.appendChild(el("strong", "", lbl));
        it.appendChild(document.createTextNode(txt || "—"));
        kvList.appendChild(it);
      }
      addKv("Posicionamiento del paciente", proj.patientPosition);
      addKv("Rayo central (RC)", proj.centralRay);
      addKv("Detector / Wallstand", proj.detector);
      addKv("Colimación y Respiración", (proj.collimation || "") + (proj.respiration ? " · " + proj.respiration : ""));
      colPos.appendChild(kvList);

      // Columna 2: Criterios de imagen diagnóstica
      const colOk = el("div", "rg-clinical-col");
      colOk.appendChild(el("h3", "rg-col-heading", "✅ Criterios de Imagen Diagnóstica"));
      const okUl = el("ul", "rg-criteria-list");
      (proj.criteria || []).forEach((c) => okUl.appendChild(el("li", "", c)));
      colOk.appendChild(okUl);

      // Columna 3: Errores frecuentes y nota del servicio
      const colErr = el("div", "rg-clinical-col");
      colErr.appendChild(el("h3", "rg-col-heading", "⚠️ Errores Frecuentes y Notas"));
      const errUl = el("ul", "rg-criteria-list rg-errors-list");
      (proj.errors || []).forEach((e) => errUl.appendChild(el("li", "", e)));
      colErr.appendChild(errUl);
      if (proj.notes) {
        colErr.appendChild(el("div", "rg-notes-box", "💡 " + proj.notes));
      }

      clinStrip.appendChild(colPos);
      clinStrip.appendChild(colOk);
      clinStrip.appendChild(colErr);
      detailPanel.appendChild(clinStrip);
    }

    /* ======================================================================
       MODAL DE EDICIÓN / CREACIÓN DE PROYECCIÓN
       ====================================================================== */
    function openEditModal(existing) {
      const isNew = !existing;
      const draft = existing
        ? deepClone(existing)
        : {
            id: "proj-" + Date.now(),
            name: "",
            region: "Tórax",
            pediatric: false,
            phantom: "chest_pa",
            posture: "Bipedestación",
            patientPosition: "",
            centralRay: "",
            angle: 0,
            sid: 100,
            detector: "24 × 30 cm · Con Bucky",
            collimation: "",
            respiration: "Apnea",
            focus: "Fino · Técnica libre",
            tech: {
              slim: { kvp: 65, mas: 4 },
              std: { kvp: 72, mas: 8 },
              large: { kvp: 80, mas: 14 }
            },
            criteria: [],
            errors: [],
            notes: ""
          };

      const backdrop = el("div", "rg-modal-backdrop");
      const modal = el("form", "rg-modal");
      modal.setAttribute("autocomplete", "off");

      const mHead = el("div", "rg-modal-head");
      mHead.appendChild(el("h2", "", isNew ? "➕ Nueva proyección" : "✏️ Editar: " + draft.name));
      const btnClose = el("button", "btn btn-ghost btn-sm", "✕");
      btnClose.type = "button";
      btnClose.addEventListener("click", () => backdrop.remove());
      mHead.appendChild(btnClose);
      modal.appendChild(mHead);

      const grid1 = el("div", "rg-form-grid");

      function addField(parent, label, tag, value, opts) {
        const f = el("div", "rg-field");
        f.appendChild(el("label", "", label));
        let ctrl;
        if (tag === "select") {
          ctrl = el("select");
          (opts || []).forEach((o) => {
            const opt = el("option", "", typeof o === "string" ? o : o.label);
            opt.value = typeof o === "string" ? o : o.value;
            ctrl.appendChild(opt);
          });
          ctrl.value = String(value);
        } else if (tag === "textarea") {
          ctrl = el("textarea");
          ctrl.value = String(value || "");
        } else {
          ctrl = el("input");
          ctrl.type = (opts && opts.type) || "text";
          if (opts && opts.step) ctrl.step = String(opts.step);
          if (opts && opts.required) ctrl.required = true;
          ctrl.value = String(value === undefined || value === null ? "" : value);
        }
        f.appendChild(ctrl);
        parent.appendChild(f);
        return ctrl;
      }

      const inName = addField(grid1, "Nombre de la proyección", "input", draft.name, { required: true });
      const inRegion = addField(
        grid1,
        "Región anatómica",
        "select",
        draft.region,
        REGIONS.filter((r) => r !== "Todas")
      );
      const inPhantom = addField(grid1, "Fantoma SVG del simulador", "select", draft.phantom, PHANTOM_OPTIONS);
      const inPed = addField(grid1, "Perfil", "select", draft.pediatric ? "true" : "false", [
        { value: "false", label: "Adulto" },
        { value: "true", label: "Pediátrico" }
      ]);
      const inPosture = addField(grid1, "Postura", "input", draft.posture);
      const inSid = addField(grid1, "DFI / SID (cm)", "input", draft.sid, { type: "number", step: 5 });
      const inAngle = addField(grid1, "Angulación RC (°)", "input", draft.angle, { type: "number", step: 1 });
      const inFocus = addField(grid1, "Foco / AEC", "input", draft.focus);
      modal.appendChild(grid1);

      // Tabla técnica por contextura
      const techBox = el("div", "rg-tech-edit-table");
      techBox.appendChild(el("span", "", "Contextura"));
      techBox.appendChild(el("span", "", "kVp"));
      techBox.appendChild(el("span", "", "mAs"));

      function addTechRow(label, vals) {
        techBox.appendChild(el("span", "", label));
        const kIn = el("input");
        kIn.type = "number";
        kIn.step = "1";
        kIn.value = String(vals.kvp);
        const mIn = el("input");
        mIn.type = "number";
        mIn.step = "0.1";
        mIn.value = String(vals.mas);
        techBox.appendChild(kIn);
        techBox.appendChild(mIn);
        return { kIn, mIn };
      }
      const tSlim = addTechRow("Delgado / Ped.", draft.tech.slim);
      const tStd = addTechRow("Estándar", draft.tech.std);
      const tLarge = addTechRow("Robusto", draft.tech.large);
      modal.appendChild(techBox);

      const grid2 = el("div", "rg-form-grid");
      const inDetector = addField(grid2, "Detector / Bucky", "input", draft.detector);
      const inResp = addField(grid2, "Respiración / Apnea", "input", draft.respiration);
      modal.appendChild(grid2);

      const inPos = addField(modal, "Posicionamiento del paciente", "textarea", draft.patientPosition);
      const inRC = addField(modal, "Rayo central (RC)", "textarea", draft.centralRay);
      const inCol = addField(modal, "Colimación", "input", draft.collimation);
      const inCrit = addField(modal, "Criterios de imagen diagnóstica (uno por línea)", "textarea", (draft.criteria || []).join("\n"));
      const inErr = addField(modal, "Errores frecuentes y corrección (uno por línea)", "textarea", (draft.errors || []).join("\n"));
      const inNotes = addField(modal, "Nota interna del centro (opcional)", "input", draft.notes);

      const mActions = el("div", "row-actions");
      const btnSave = el("button", "btn btn-primary", "💾 Guardar proyección");
      btnSave.type = "submit";
      const btnCancel = el("button", "btn btn-secondary", "Cancelar");
      btnCancel.type = "button";
      btnCancel.addEventListener("click", () => backdrop.remove());
      mActions.appendChild(btnSave);
      mActions.appendChild(btnCancel);
      modal.appendChild(mActions);

      modal.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const updated = {
          id: draft.id,
          name: inName.value.trim() || "Sin nombre",
          region: inRegion.value,
          pediatric: inPed.value === "true" || inRegion.value === "Pediátrico",
          phantom: inPhantom.value,
          posture: inPosture.value.trim() || "Decúbito",
          patientPosition: inPos.value.trim(),
          centralRay: inRC.value.trim(),
          angle: Number(inAngle.value) || 0,
          sid: Math.max(60, Number(inSid.value) || 100),
          detector: inDetector.value.trim(),
          collimation: inCol.value.trim(),
          respiration: inResp.value.trim(),
          focus: inFocus.value.trim(),
          tech: {
            slim: { kvp: Number(tSlim.kIn.value) || 60, mas: Number(tSlim.mIn.value) || 3 },
            std: { kvp: Number(tStd.kIn.value) || 70, mas: Number(tStd.mIn.value) || 8 },
            large: { kvp: Number(tLarge.kIn.value) || 80, mas: Number(tLarge.mIn.value) || 16 }
          },
          criteria: inCrit.value
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          errors: inErr.value
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          notes: inNotes.value.trim()
        };

        if (isNew) {
          catalog.unshift(updated);
        } else {
          catalog = catalog.map((item) => (item.id === updated.id ? updated : item));
        }

        saveCatalog(catalog);
        selectedId = updated.id;
        syncSimToOptimum(updated);
        backdrop.remove();
        renderList();
        renderDetail();
        global.ORClient.showToast("Proyección guardada localmente.");
      });

      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) backdrop.remove();
      });
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);
    }

    // Listeners globales del módulo
    searchInput.addEventListener("input", () => {
      searchTerm = searchInput.value;
      renderList();
    });

    btnNew.addEventListener("click", () => openEditModal(null));

    btnExport.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(catalog, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "guia-rayos-hlf.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      global.ORClient.showToast("Guía de Rayos exportada en JSON.");
    });

    btnImport.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          if (!Array.isArray(parsed) || parsed.length === 0 || !parsed[0].name) {
            throw new Error("Formato inválido");
          }
          catalog = parsed;
          saveCatalog(catalog);
          selectedId = catalog[0].id;
          syncSimToOptimum(catalog[0]);
          renderList();
          renderDetail();
          global.ORClient.showToast("Guía de Rayos importada (" + catalog.length + " proyecciones).");
        } catch (_err) {
          global.ORClient.showToast("El archivo JSON no tiene un formato válido de Guía de Rayos.");
        } finally {
          fileInput.value = "";
        }
      };
      reader.readAsText(file);
    });

    btnResetAll.addEventListener("click", () => {
      if (!global.confirm("¿Restaurar las proyecciones originales? Se perderán los cambios locales.")) return;
      catalog = deepClone(DEFAULT_CATALOG);
      saveCatalog(catalog);
      selectedId = catalog[0].id;
      syncSimToOptimum(catalog[0]);
      renderList();
      renderDetail();
      global.ORClient.showToast("Catálogo base restaurado.");
    });

    function formatNoteTime(ts) {
      if (!ts) return "Sin fecha";
      try {
        const d = new Date(ts);
        return d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }) +
          " · " +
          d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" });
      } catch (_e) {
        return "";
      }
    }

    function addNewNote() {
      const n = {
        id: "note-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        title: "Nueva nota",
        body: "",
        color: "yellow",
        pinned: false,
        updatedAt: Date.now()
      };
      notes.unshift(n);
      saveNotes(notes);
      renderNotesBoard(n.id);
    }

    function renderNotesBoard(focusNoteId) {
      if (engine3d) {
        engine3d.destroy();
        engine3d = null;
      }
      clearNode(detailPanel);

      activeTitleH1.textContent = "Notas y Tarjetas de Sala";
      activeTitleSub.textContent =
        notes.length + " tarjeta" + (notes.length === 1 ? "" : "s") +
        " · Guardado automático local en este PC (sin nube)";

      const shell = el("div", "rg-notes-shell");

      const bar = el("div", "rg-notes-bar");
      const nSearch = el("input", "rg-notes-search");
      nSearch.type = "search";
      nSearch.placeholder = "Buscar en tarjetas y notas de sala...";
      nSearch.value = notesSearch;
      nSearch.addEventListener("input", () => {
        notesSearch = nSearch.value;
        renderNotesCards();
      });

      const quickBtns = el("div", "rg-toolbar");
      const btnAddInline = el("button", "btn btn-primary btn-sm", "➕ Agregar tarjeta");
      btnAddInline.type = "button";
      btnAddInline.addEventListener("click", addNewNote);
      const btnGoSim = el("button", "btn btn-secondary btn-sm", "🩻 Ir al Simulador 3D");
      btnGoSim.type = "button";
      btnGoSim.addEventListener("click", () => setActiveTab("simulator"));
      quickBtns.appendChild(btnAddInline);
      quickBtns.appendChild(btnGoSim);

      bar.appendChild(nSearch);
      bar.appendChild(quickBtns);
      shell.appendChild(bar);

      const grid = el("div", "rg-notes-grid");
      shell.appendChild(grid);
      detailPanel.appendChild(shell);

      function renderNotesCards() {
        clearNode(grid);
        const q = notesSearch.trim().toLowerCase();
        const filtered = notes
          .filter((n) => {
            if (!q) return true;
            return ((n.title || "") + " " + (n.body || "")).toLowerCase().indexOf(q) !== -1;
          })
          .slice()
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return (b.updatedAt || 0) - (a.updatedAt || 0);
          });

        if (filtered.length === 0) {
          grid.appendChild(
            el(
              "div",
              "rg-notes-empty",
              q
                ? "No hay notas que coincidan con la búsqueda."
                : "No hay tarjetas todavía. Pulsa «➕ Nueva tarjeta» para crear la primera."
            )
          );
          return;
        }

        const COLORS = ["yellow", "blue", "green", "red"];
        filtered.forEach((note) => {
          const card = el("article", "rg-note-card accent-" + (note.color || "yellow"));

          const head = el("div", "rg-note-head");
          const colorRow = el("div", "rg-note-colors");
          COLORS.forEach((c) => {
            const dot = el(
              "button",
              "rg-color-dot dot-" + c + ((note.color || "yellow") === c ? " is-active" : "")
            );
            dot.type = "button";
            dot.title = "Color de tarjeta";
            dot.addEventListener("click", () => {
              note.color = c;
              note.updatedAt = Date.now();
              saveNotes(notes);
              renderNotesCards();
            });
            colorRow.appendChild(dot);
          });

          const actions = el("div", "rg-note-actions");
          const btnPin = el("button", "rg-note-icon-btn" + (note.pinned ? " is-pinned" : ""), "📌");
          btnPin.type = "button";
          btnPin.title = note.pinned ? "Quitar fijado" : "Fijar arriba";
          btnPin.addEventListener("click", () => {
            note.pinned = !note.pinned;
            saveNotes(notes);
            renderNotesCards();
          });

          const btnDel = el("button", "rg-note-icon-btn", "🗑️");
          btnDel.type = "button";
          btnDel.title = "Eliminar tarjeta";
          btnDel.addEventListener("click", () => {
            if (!global.confirm("¿Eliminar la tarjeta «" + (note.title || "Sin título") + "»?")) return;
            notes = notes.filter((x) => x.id !== note.id);
            saveNotes(notes);
            activeTitleSub.textContent =
              notes.length + " tarjeta" + (notes.length === 1 ? "" : "s") +
              " · Guardado automático local en este PC (sin nube)";
            renderNotesCards();
          });

          actions.appendChild(btnPin);
          actions.appendChild(btnDel);
          head.appendChild(colorRow);
          head.appendChild(actions);

          const titleIn = el("input", "rg-note-title");
          titleIn.type = "text";
          titleIn.placeholder = "Título de la nota...";
          titleIn.value = note.title || "";

          const bodyIn = el("textarea", "rg-note-body");
          bodyIn.placeholder = "Escribe indicaciones, pendientes, claves de sala o recordatorios...";
          bodyIn.value = note.body || "";

          const foot = el("div", "rg-note-foot");
          const timeLbl = el("span", "", "Editado: " + formatNoteTime(note.updatedAt));
          const savedLbl = el("span", "", "Guardado local");
          foot.appendChild(timeLbl);
          foot.appendChild(savedLbl);

          const onEdit = () => {
            note.title = titleIn.value;
            note.body = bodyIn.value;
            note.updatedAt = Date.now();
            saveNotes(notes);
            timeLbl.textContent = "Editado: " + formatNoteTime(note.updatedAt);
          };
          titleIn.addEventListener("input", onEdit);
          bodyIn.addEventListener("input", onEdit);

          card.appendChild(head);
          card.appendChild(titleIn);
          card.appendChild(bodyIn);
          card.appendChild(foot);
          grid.appendChild(card);

          if (focusNoteId && note.id === focusNoteId) {
            global.setTimeout(() => {
              titleIn.focus();
              titleIn.select();
            }, 20);
          }
        });
      }

      renderNotesCards();
    }

    function setActiveTab(tab) {
      activeTab = tab === "simulator" ? "simulator" : "notes";
      const isNotes = activeTab === "notes";
      tabNotesBtn.classList.toggle("is-active", isNotes);
      tabSimBtn.classList.toggle("is-active", !isNotes);
      notesToolbar.classList.toggle("hidden", !isNotes);
      habBar.classList.toggle("hidden", isNotes);
      toolbar.classList.toggle("hidden", isNotes);

      if (isNotes) {
        renderNotesBoard();
      } else {
        renderDetail();
      }
    }

    tabNotesBtn.addEventListener("click", () => setActiveTab("notes"));
    tabSimBtn.addEventListener("click", () => setActiveTab("simulator"));
    btnAddNoteTop.addEventListener("click", addNewNote);

    btnExportNotes.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(notes, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "notas-rayos-hlf.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      global.ORClient.showToast("Notas de sala exportadas en JSON.");
    });

    btnImportNotes.addEventListener("click", () => notesFileInput.click());
    notesFileInput.addEventListener("change", () => {
      const file = notesFileInput.files && notesFileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          if (!Array.isArray(parsed)) throw new Error("Formato inválido");
          notes = parsed.map((n, idx) => ({
            id: n.id || "note-imp-" + Date.now() + "-" + idx,
            title: String(n.title || "Sin título"),
            body: String(n.body || ""),
            color: ["yellow", "blue", "green", "red"].includes(n.color) ? n.color : "yellow",
            pinned: Boolean(n.pinned),
            updatedAt: Number(n.updatedAt) || Date.now()
          }));
          saveNotes(notes);
          setActiveTab("notes");
          global.ORClient.showToast("Notas importadas (" + notes.length + " tarjetas).");
        } catch (_err) {
          global.ORClient.showToast("El archivo JSON de notas no es válido.");
        } finally {
          notesFileInput.value = "";
        }
      };
      reader.readAsText(file);
    });

    // Render inicial: abrir primero en Notas de Sala (el Simulador 3D se carga al seleccionarlo)
    syncSimToOptimum(getSelectedProj());
    renderPills();
    renderList();
    setActiveTab("notes");

    return {
      destroy() {
        document.removeEventListener("keydown", onEscDrawer);
        if (engine3d) {
          engine3d.destroy();
          engine3d = null;
        }
        clearNode(container);
      }
    };
  }

  global.RayosGuide = Object.freeze({ mount });
})(window);
