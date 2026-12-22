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

  const STORAGE_KEY = "rayos_guide_catalog_v2_xr646";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const REGIONS = [
    "Todas",
    "Tórax",
    "Abdomen",
    "Columna",
    "Stitching / Largo",
    "Pelvis/Cadera",
    "Ext. Superior",
    "Ext. Inferior",
    "Cráneo/Cara",
    "Pediátrico"
  ];

  const PHANTOM_OPTIONS = [
    { value: "chest_pa", label: "Tórax PA / AP" },
    { value: "chest_lat", label: "Tórax Lateral" },
    { value: "abdomen", label: "Abdomen" },
    { value: "spine_ap", label: "Columna AP" },
    { value: "spine_lat", label: "Columna Lateral" },
    { value: "whole_spine_ap", label: "Columna Total AP (Stitching)" },
    { value: "whole_spine_lat", label: "Columna Total Lat (Stitching)" },
    { value: "long_legs_ap", label: "Telemetría EEII (Stitching)" },
    { value: "pelvis", label: "Pelvis / Caderas" },
    { value: "shoulder", label: "Hombro" },
    { value: "hand", label: "Mano / Muñeca" },
    { value: "knee_ap", label: "Rodilla AP" },
    { value: "knee_lat", label: "Rodilla / Codo Lateral" },
    { value: "ankle", label: "Tobillo / Mortaja" },
    { value: "foot", label: "Pie" },
    { value: "skull", label: "Cráneo / CPN" }
  ];

  const DEFAULT_CATALOG = [
    {
      id: "torax-pa",
      name: "Tórax PA",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_pa",
      posture: "Bipedestación",
      patientPosition: "Pecho apoyado en Estativo Mural Digital (Wallstand 41×41 cm), mentón elevado, dorsos de manos en caderas rotando hombros hacia adelante para desplazar escápulas.",
      centralRay: "Perpendicular (0°) al plano medio sagital a nivel de T7 (ángulos inferiores de escápulas).",
      angle: 0,
      sid: 180,
      detector: "FPD a-Si/CsI:Tl 41×41 cm · Rejilla 13:1 (Wallstand)",
      collimation: "Desde vértices pulmonares hasta ángulos costofrénicos laterales, incluyendo piel lateral.",
      respiration: "Apnea en segunda inspiración máxima profunda (~3–5 ms).",
      focus: "1.2 mm · AEC cámaras laterales (DEI ~1.0)",
      focusMm: 1.2,
      cuMm: 0.1,
      tech: {
        slim: { kvp: 115, mas: 1.6 },
        std: { kvp: 120, mas: 2.0 },
        large: { kvp: 125, mas: 2.5 }
      },
      criteria: [
        "9 a 10 arcos costales posteriores visibles sobre el diafragma.",
        "Clavículas equidistantes de las apófisis espinosas (sin rotación).",
        "Escápulas proyectadas fuera de los campos pulmonares.",
        "Vértices pulmonares y ambos senos costofrénicos incluidos completos.",
        "Columna dorsal apenas visible a través de la silueta cardíaca (Tissue Equalization 14-bit)."
      ],
      errors: [
        "Rotación: si una clavícula queda más cerca de la línea media, re-alinear hombros paralelos al Wallstand.",
        "Escasa inspiración (< 8 arcos): repetir instruyendo inspiración profunda sostenida."
      ],
      notes: "GE Optima XR646 (DQE ~68%): 115–125 kVp, 1.6–2.5 mAs, foco 1.2 mm (~3–5 ms), objetivo AEC 2.5–3.5 µGy (DEI ~1.0)."
    },
    {
      id: "stitch-spine-ap",
      name: "Columna Total AP (Auto-Image Paste / Stitching)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "whole_spine_ap",
      posture: "Bipedestación (GE Long-Length Stand)",
      patientPosition: "De pie sobre base en U graduada del GE Long-Length Patient Stand, espalda contra Wallstand, manos suaves en la barra de apoyo sin elevar hombros ni rotar pelvis.",
      centralRay: "3 exposiciones secuenciales sincronizadas (inclinación OTS + seguimiento vertical Wallstand) cubriendo C1 a pelvis (~120 cm).",
      angle: 0,
      sid: 180,
      detector: "FPD 41×41 cm · 3 segmentos solapados · Rejilla 13:1 + regla fiducial",
      collimation: "Estrecha lateralmente a la columna y crestas ilíacas; longitud total C1–sacro/pelvis.",
      respiration: "Apnea suave y sin movimiento durante los 3 disparos secuenciales.",
      focus: "1.2 mm · Modulación mAs por segmento + LUT 14-bit",
      focusMm: 1.2,
      cuMm: 0.1,
      tech: {
        slim: { kvp: 76, mas: 15 },
        std: { kvp: 82, mas: 24 },
        large: { kvp: 90, mas: 38 }
      },
      criteria: [
        "Continuidad anatómica exacta desde C1 hasta pelvis/cabezas femorales sin escalones de ensamblaje.",
        "Marcadores fiduciales visibles y alineados para calibración de ángulos de Cobb.",
        "Densidad homogénea entre segmento cérvico-torácico (75–85 kVp) y lumbo-pélvico (85–95 kVp) vía LUT 14-bit.",
        "Ausencia de movimiento entre exposiciones secuenciales."
      ],
      errors: [
        "Escalón en unión de segmentos: reforzar inmovilización en el GE Patient Stand y apnea sostenida.",
        "Sobre/subexposición lumbar: activar modulación de mAs por segmento (15–40 mAs)."
      ],
      notes: "GE Auto-Image Paste: 180 cm SID, rejilla 13:1, foco 1.2 mm. Seg. 1–2 (cervical/torácica): 75–85 kVp; Seg. 3 (lumbar/pelvis): 85–95 kVp."
    },
    {
      id: "stitch-spine-lat",
      name: "Columna Total Lateral (Auto-Image Paste / Stitching)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "whole_spine_lat",
      posture: "Bipedestación (GE Long-Length Stand)",
      patientPosition: "Lateral estricta en GE Long-Length Patient Stand, brazos apoyados adelante sobre la barra/manillar o puños en clavículas para despejar columna dorsal sin proyectar húmeros.",
      centralRay: "3 exposiciones secuenciales sincronizadas (OTS tilting + Wallstand tracking) en línea medio axilar.",
      angle: 0,
      sid: 180,
      detector: "FPD 41×41 cm · 3 segmentos solapados · Rejilla 13:1 + regla fiducial",
      collimation: "Desde conducto auditivo externo / C1 hasta cabezas femorales y sacro.",
      respiration: "Apnea tranquila y postura fija durante los 3 segmentos.",
      focus: "1.2 mm · Modulación mAs por segmento + LUT 14-bit",
      focusMm: 1.2,
      cuMm: 0.1,
      tech: {
        slim: { kvp: 80, mas: 18 },
        std: { kvp: 88, mas: 28 },
        large: { kvp: 95, mas: 40 }
      },
      criteria: [
        "Evaluación completa del balance sagital desde C2 hasta cabezas femorales superpuestas.",
        "Curvas cervical, cifosis dorsal y lordosis lumbar continuas sin artefacto de unión.",
        "Marcadores fiduciales nítidos y densidad equilibrada en toda la longitud."
      ],
      errors: [
        "Cabezas femorales no incluidas: extender límite inferior del segmento 3 por debajo de trocánteres.",
        "Húmeros tapan columna dorsal: adelantar codos apoyando manos en la barra frontal."
      ],
      notes: "GE Auto-Image Paste Lateral: 180 cm SID, 75–85 kVp (cervico-torácica) a 85–95 kVp (lumbar/pelvis), 15–40 mAs por segmento."
    },
    {
      id: "stitch-eeii",
      name: "Telemetría EEII / Escanograma (Auto-Image Paste)",
      region: "Stitching / Largo",
      pediatric: false,
      phantom: "long_legs_ap",
      posture: "Bipedestación (GE Long-Length Stand)",
      patientPosition: "De pie con carga simétrica sobre la base en U graduada del GE Long-Length Stand, rótulas estrictamente al frente (evitar rotación de caderas/rodillas), manos en la barra superior.",
      centralRay: "3 exposiciones secuenciales sincronizadas (OTS tilting + Wallstand tracking) cubriendo caderas, rodillas y tobillos.",
      angle: 0,
      sid: 180,
      detector: "FPD 41×41 cm · 3 segmentos solapados · Rejilla 13:1 + regla fiducial",
      collimation: "Incluir ambas extremidades inferiores desde techos acetabulares hasta mortajas tibioperoneas.",
      respiration: "Inmovilización completa durante la secuencia.",
      focus: "1.2 mm · Modulación mAs por segmento (8–20 mAs)",
      focusMm: 1.2,
      cuMm: 0,
      tech: {
        slim: { kvp: 70, mas: 8 },
        std: { kvp: 75, mas: 14 },
        large: { kvp: 80, mas: 20 }
      },
      criteria: [
        "Inclusión completa bilateral de cabezas femorales, interlíneas de rodillas y tobillos en un solo eje.",
        "Rótulas centradas sobre cóndilos femorales (fundamental para medición de eje mecánico / varo-valgo).",
        "Regla graduada y marcadores fiduciales calibrados sin desplazamiento entre segmentos."
      ],
      errors: [
        "Rotación externa de piernas falsea medición de alineación: verificar rótulas al frente antes de iniciar.",
        "Tobillos cortados: alinear pies sobre las marcas graduadas de la base en U."
      ],
      notes: "GE Auto-Image Paste EEII: 180 cm SID, rejilla 13:1, foco 1.2 mm, 70–80 kVp y 8–20 mAs modulados por segmento (cadera a tobillo)."
    },
    {
      id: "torax-lat",
      name: "Tórax Lateral Izquierda",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_lat",
      posture: "Bipedestación",
      patientPosition: "Costado izquierdo apoyado contra el estativo, brazos elevados por encima de la cabeza, plano medio sagital paralelo al detector.",
      centralRay: "Perpendicular (0°) a nivel de T7, línea medio axilar.",
      angle: 0,
      sid: 180,
      detector: "35 × 43 cm vertical · Con Bucky",
      collimation: "Desde vértices hasta senos costofrénicos posteriores, incluyendo esternón y columna dorsal.",
      respiration: "Apnea en segunda inspiración profunda.",
      focus: "Grueso · AEC cámara central",
      tech: {
        slim: { kvp: 115, mas: 4.0 },
        std: { kvp: 120, mas: 6.3 },
        large: { kvp: 125, mas: 10.0 }
      },
      criteria: [
        "Arcos costales posteriores superpuestos (separación < 1 cm).",
        "Esternón de perfil verdadero sin rotación.",
        "Espacios retroesternal y retrocardíaco despejados.",
        "Húmeros elevados fuera de los vértices pulmonares."
      ],
      errors: [
        "Doble contorno costal posterior amplio: corregir giro de pelvis y hombros.",
        "Brazos caídos sobre ápices: elevar codos cruzados sobre la cabeza."
      ],
      notes: "Preferir lateral izquierda para minimizar magnificación cardíaca."
    },
    {
      id: "torax-ap",
      name: "Tórax AP (Decúbito / Portátil)",
      region: "Tórax",
      pediatric: false,
      phantom: "chest_pa",
      posture: "Decúbito / Semisentado",
      patientPosition: "Decúbito supino o semisentado (Fowler). Hombros rotados hacia adelante si el paciente coopera; detector centrado 5 cm sobre hombros.",
      centralRay: "Perpendicular al eje largo del esternón (usualmente 5° caudal en semisentado para evitar proyección lordótica), 8–10 cm bajo escotadura yugular.",
      angle: -5,
      sid: 110,
      detector: "35 × 43 cm horizontal · Sin Bucky o rejilla portátil alineada",
      collimation: "Campos pulmonares completos y ángulos costofrénicos.",
      respiration: "Apnea en inspiración máxima posible.",
      focus: "Grueso · Técnica libre",
      tech: {
        slim: { kvp: 85, mas: 2.0 },
        std: { kvp: 95, mas: 3.2 },
        large: { kvp: 105, mas: 5.0 }
      },
      criteria: [
        "Clavículas por debajo de los vértices (evitar aspecto lordótico).",
        "Sin rotación significativa (tráquea centrada).",
        "Campos pulmonares completos y tubos/catéteres visibles si existen."
      ],
      errors: [
        "Proyección lordótica (clavículas sobre ápices): angular 5° caudal acompañando inclinación del respaldo."
      ],
      notes: "Registrar siempre 'AP' y posición (supino/semisentado) por magnificación cardíaca esperada."
    },
    {
      id: "torax-ped",
      name: "Tórax Pediátrico AP",
      region: "Pediátrico",
      pediatric: true,
      phantom: "chest_pa",
      posture: "Decúbito / Bipedestación",
      patientPosition: "Decúbito supino (lactantes) o bipedestación (escolares). Brazos elevados suavemente sujetando cabeza/hombros simétricos sin rotar.",
      centralRay: "Perpendicular (0°) a línea intermamilar (nivel T4–T5).",
      angle: 0,
      sid: 120,
      detector: "24 × 30 cm · Sin Bucky en menores de 6 años",
      collimation: "Estricta a caja torácica (excluir cuello innecesario y abdomen inferior).",
      respiration: "Disparar en el pico de inspiración (observar expansión abdominal/torácica).",
      focus: "Fino · Tiempo más corto posible (< 10 ms)",
      tech: {
        slim: { kvp: 66, mas: 1.2 },
        std: { kvp: 70, mas: 1.6 },
        large: { kvp: 78, mas: 2.5 }
      },
      criteria: [
        "8 a 9 arcos costales posteriores visibles (inspiración adecuada en pediatría).",
        "Extremos anteriores de costillas simétricos (sin rotación).",
        "Sin borrosidad cinética (diafragmas nítidos).",
        "Colimación ajustada con mínima dosis."
      ],
      errors: [
        "Espiración (falsa cardiomegalia y pseudoinfiltrados): esperar el pico inspiratorio antes del disparo."
      ],
      notes: "Priorizar tiempo de exposición mínimo para congelar movimiento respiratorio."
    },
    {
      id: "abdomen-pie",
      name: "Abdomen Simple de Pie",
      region: "Abdomen",
      pediatric: false,
      phantom: "abdomen",
      posture: "Bipedestación",
      patientPosition: "De pie con espalda apoyada en estativo mural, peso repartido en ambos pies, brazos a los costados ligeramente separados.",
      centralRay: "Perpendicular (0°), 5 cm sobre crestas ilíacas para asegurar inclusión de ambas cúpulas diafragmáticas.",
      angle: 0,
      sid: 100,
      detector: "35 × 43 cm vertical · Con Bucky",
      collimation: "Desde cúpulas diafragmáticas hasta lo más bajo posible de la pelvis.",
      respiration: "Apnea en espiración completa (esperar 1 s tras espirar).",
      focus: "Grueso · AEC cámara central",
      tech: {
        slim: { kvp: 74, mas: 16 },
        std: { kvp: 80, mas: 25 },
        large: { kvp: 86, mas: 40 }
      },
      criteria: [
        "Ambas cúpulas diafragmáticas visibles (clave para neumoperitoneo).",
        "Columna vertebral centrada y crestas ilíacas simétricas.",
        "Niveles hidroaéreos nítidos si están presentes.",
        "Sin borrosidad por movimiento."
      ],
      errors: [
        "Diafragmas cortados: subir centrado 3–5 cm sobre crestas ilíacas."
      ],
      notes: "Ideal mantener al paciente de pie 5 minutos previos ante sospecha de perforación."
    },
    {
      id: "abdomen-decubito",
      name: "Abdomen Simple Decúbito Supino",
      region: "Abdomen",
      pediatric: false,
      phantom: "abdomen",
      posture: "Decúbito",
      patientPosition: "Decúbito supino centrado en línea media de la mesa, piernas extendidas con soporte bajo rodillas, brazos a los lados.",
      centralRay: "Perpendicular (0°) a nivel de las crestas ilíacas en plano medio sagital.",
      angle: 0,
      sid: 100,
      detector: "35 × 43 cm vertical · Con Bucky",
      collimation: "Desde bordes costales inferiores hasta sínfisis púbica.",
      respiration: "Apnea en espiración completa.",
      focus: "Grueso · AEC cámara central",
      tech: {
        slim: { kvp: 72, mas: 14 },
        std: { kvp: 78, mas: 22 },
        large: { kvp: 85, mas: 36 }
      },
      criteria: [
        "Sínfisis púbica incluida en el borde inferior.",
        "Contornos de músculos psoas, riñones y borde hepático visibles.",
        "Columna centrada, alas ilíacas simétricas.",
        "Sin rotación pélvica."
      ],
      errors: [
        "Sínfisis púbica cortada: bajar ligeramente el centrado en pacientes altos."
      ],
      notes: "Si el paciente es muy alto, complementar con placa alta para incluir diafragmas."
    },
    {
      id: "cervical-ap",
      name: "Columna Cervical AP",
      region: "Columna",
      pediatric: false,
      phantom: "spine_ap",
      posture: "Bipedestación",
      patientPosition: "De pie o supino con espalda apoyada, mentón levemente elevado para alinear borde inferior de incisivos con base occipital.",
      centralRay: "15° a 20° cefálico dirigido a C4 (borde inferior del cartílago tiroides).",
      angle: 15,
      sid: 100,
      detector: "24 × 30 cm vertical · Con Bucky",
      collimation: "Ancho del cuello desde base occipital hasta T2.",
      respiration: "Apnea simple (no tragar durante disparo).",
      focus: "Fino · AEC central o libre",
      tech: {
        slim: { kvp: 68, mas: 7 },
        std: { kvp: 72, mas: 10 },
        large: { kvp: 76, mas: 16 }
      },
      criteria: [
        "Cuerpos vertebrales C3 a T2 con espacios intervertebrales abiertos.",
        "Apófisis espinosas alineadas en la línea media.",
        "Mandíbula y base occipital superpuestas despejando C3."
      ],
      errors: [
        "Espacios cerrados: verificar angulación cefálica de 15°–20°."
      ],
      notes: "No movilizar cuello en trauma sin autorización médica."
    },
    {
      id: "cervical-lat",
      name: "Columna Cervical Lateral",
      region: "Columna",
      pediatric: false,
      phantom: "spine_lat",
      posture: "Bipedestación",
      patientPosition: "Lateral estricta con hombro apoyado, relajar y descender ambos hombros (puede sostener peso suave en manos), mentón ligeramente adelantado.",
      centralRay: "Perpendicular (0°) dirigido a C4 (nivel del cartílago tiroides).",
      angle: 0,
      sid: 150,
      detector: "24 × 30 cm vertical · Con Bucky",
      collimation: "Desde conducto auditivo externo hasta unión C7–T1.",
      respiration: "Apnea en espiración completa (ayuda a descender hombros).",
      focus: "Fino · DFI larga para compensar distancia objeto-detector",
      tech: {
        slim: { kvp: 70, mas: 8 },
        std: { kvp: 74, mas: 12 },
        large: { kvp: 78, mas: 18 }
      },
      criteria: [
        "Visualización completa desde C1 hasta la unión C7–T1.",
        "Ramas mandibulares y pilares articulares superpuestos.",
        "Espacios intervertebrales y tejidos blandos prevertebrales nítidos."
      ],
      errors: [
        "C7–T1 oculto por hombros: reforzar espiración y tracción caudal de brazos, o complementar con nadador."
      ],
      notes: "Usar DFI 150–180 cm para reducir magnificación."
    },
    {
      id: "lumbar-ap",
      name: "Columna Lumbar AP",
      region: "Columna",
      pediatric: false,
      phantom: "spine_ap",
      posture: "Bipedestación (Wallstand)",
      patientPosition: "Decúbito supino sobre mesa móvil radiolúcida con detector FPD bajo el tablero (o de pie en Estativo Mural Digital); rodillas ligeramente flexionadas para reducir lordosis.",
      centralRay: "Perpendicular (0°) a nivel de crestas ilíacas (L4) o 3 cm arriba para incluir T12–S1.",
      angle: 0,
      sid: 100,
      detector: "FPD a-Si/CsI:Tl 41×41 cm · Rejilla 13:1 (Wallstand)",
      collimation: "Estrecha lateralmente a bordes de psoas/articulaciones sacroilíacas (mejora drásticamente el contraste).",
      respiration: "Apnea en espiración.",
      focus: "1.2 mm · AEC cámara central (DEI ~1.0)",
      focusMm: 1.2,
      cuMm: 0,
      tech: {
        slim: { kvp: 75, mas: 16 },
        std: { kvp: 78, mas: 20 },
        large: { kvp: 80, mas: 25 }
      },
      criteria: [
        "Cuerpos vertebrales desde T12 hasta S1 incluidos.",
        "Apófisis espinosas centradas y pedículos simétricos.",
        "Articulaciones sacroilíacas equidistantes.",
        "Espacios intervertebrales abiertos."
      ],
      errors: [
        "Espacios cerrados por lordosis: relajar rodillas y alinear espalda contra el Wallstand."
      ],
      notes: "GE Optima XR646 (100 cm SID): 75–80 kVp, 16–25 mAs, foco 1.2 mm. Colimar lateralmente reduce dispersión."
    },
    {
      id: "lumbar-lat",
      name: "Columna Lumbar Lateral",
      region: "Columna",
      pediatric: false,
      phantom: "spine_lat",
      posture: "Decúbito",
      patientPosition: "Decúbito lateral verdadero (izquierdo), rodillas flexionadas con almohada entre ellas, soporte radiolúcido bajo cintura para mantener columna paralela a la mesa.",
      centralRay: "Perpendicular (0°) a nivel de crestas ilíacas (L4), 5 cm anterior a línea posterior de piel (5° caudal si cintura cae).",
      angle: 0,
      sid: 100,
      detector: "35 × 43 cm vertical · Con Bucky",
      collimation: "Desde T12 hasta sacro, ajustada anterior/posteriormente a columna.",
      respiration: "Apnea en espiración.",
      focus: "Grueso · AEC cámara central",
      tech: {
        slim: { kvp: 82, mas: 32 },
        std: { kvp: 88, mas: 50 },
        large: { kvp: 94, mas: 80 }
      },
      criteria: [
        "Cuerpos vertebrales L1–S1 de perfil estricto sin doble contorno posterior.",
        "Agujeros de conjunción y espacios intervertebrales abiertos.",
        "Crestas ilíacas superpuestas."
      ],
      errors: [
        "Doble borde posterior: corregir rotación de hombros y pelvis a 90° exactos."
      ],
      notes: "Colocar tira de plomo posterior sobre la mesa si el equipo no filtra radiación dispersa lateral."
    },
    {
      id: "pelvis-ap",
      name: "Pelvis AP (Adulto)",
      region: "Pelvis/Cadera",
      pediatric: false,
      phantom: "pelvis",
      posture: "Decúbito",
      patientPosition: "Decúbito supino, plano medio sagital centrado, rotación interna de ambos miembros inferiores 15°–20° (unir dedos gordos) salvo sospecha de fractura.",
      centralRay: "Perpendicular (0°) al punto medio entre EIAS y sínfisis púbica.",
      angle: 0,
      sid: 100,
      detector: "35 × 43 cm horizontal · Con Bucky",
      collimation: "Incluir crestas ilíacas completas hasta tercio proximal de fémures.",
      respiration: "Apnea tranquila.",
      focus: "Grueso · AEC cámaras laterales o central",
      tech: {
        slim: { kvp: 75, mas: 16 },
        std: { kvp: 80, mas: 25 },
        large: { kvp: 86, mas: 40 }
      },
      criteria: [
        "Alas ilíacas y agujeros obturadores simétricos.",
        "Cuellos femorales desplegados de perfil sin acortamiento.",
        "Trocánteres menores apenas visibles en borde medial.",
        "Trocánteres mayores y crestas ilíacas completos."
      ],
      errors: [
        "Trocánter menor muy prominente: faltó rotación interna de 15°–20° (no forzar si hay trauma)."
      ],
      notes: "En trauma de cadera, nunca rotar internamente la extremidad afectada."
    },
    {
      id: "pelvis-ped",
      name: "Pelvis / Caderas Pediátricas AP",
      region: "Pediátrico",
      pediatric: true,
      phantom: "pelvis",
      posture: "Decúbito",
      patientPosition: "Decúbito supino simétrico, piernas extendidas en posición neutra (rótulas al techo) sin rotación pélvica.",
      centralRay: "Perpendicular (0°) al punto medio entre EIAS y sínfisis púbica.",
      angle: 0,
      sid: 100,
      detector: "24 × 30 cm horizontal · Sin Bucky en lactantes",
      collimation: "Ajustada desde crestas ilíacas hasta tercio proximal femoral.",
      respiration: "Disparo rápido sin movimiento.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 60, mas: 2.5 },
        std: { kvp: 64, mas: 4.0 },
        large: { kvp: 70, mas: 7.0 }
      },
      criteria: [
        "Simetría exacta de alas ilíacas y agujeros obturadores (fundamental para medir índice acetabular).",
        "Línea de Hilgenreiner y Perkins evaluables.",
        "Cabezas/núcleos femorales y techos acetabulares nítidos."
      ],
      errors: [
        "Rotación pélvica invalida medición de displasia: verificar pelvis nivelada antes de disparar."
      ],
      notes: "Seguir norma local vigente respecto a blindaje gonadal (evitar tapar reparos acetabulares)."
    },
    {
      id: "hombro-ap",
      name: "Hombro AP (Rotación Externa)",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "shoulder",
      posture: "Bipedestación",
      patientPosition: "De pie o supino, ligera rotación del cuerpo 10°–15° hacia el lado afectado si se busca espacio glenohumeral (Grashey) o plano coronal neutro; palma hacia adelante (epicóndilos paralelos al detector).",
      centralRay: "Perpendicular (0°), 2.5 cm inferior a la apófisis coracoides.",
      angle: 0,
      sid: 100,
      detector: "24 × 30 cm horizontal · Con Bucky",
      collimation: "Incluir clavícula distal, articulación AC, escápula superior y tercio proximal humeral.",
      respiration: "Apnea durante disparo.",
      focus: "Fino · AEC central o libre",
      tech: {
        slim: { kvp: 66, mas: 7 },
        std: { kvp: 70, mas: 10 },
        large: { kvp: 76, mas: 16 }
      },
      criteria: [
        "Troquíter (tubérculo mayor) de perfil en borde lateral.",
        "Cabeza humeral, clavícula distal y articulación acromioclavicular completas.",
        "Trabécula ósea y partes blandas periarticulares nítidas."
      ],
      errors: [
        "Troquíter superpuesto: girar palma completamente hacia adelante (rotación externa)."
      ],
      notes: "En trauma agudo realizar en posición neutra sin forzar rotación."
    },
    {
      id: "codo-ped",
      name: "Codo Pediátrico AP / Lateral",
      region: "Pediátrico",
      pediatric: true,
      phantom: "knee_lat",
      posture: "Sedestación",
      patientPosition: "Sentado junto a mesa. Lateral: codo flexionado a 90° exactos, hombro descendido al mismo plano del codo, pulgar hacia arriba.",
      centralRay: "Perpendicular (0°) al epicóndilo lateral / interlínea del codo.",
      angle: 0,
      sid: 100,
      detector: "18 × 24 cm directo sobre mesa · Sin Bucky",
      collimation: "Tercio distal del húmero hasta tercio proximal de radio y cúbito.",
      respiration: "Inmovilización suave.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 50, mas: 1.6 },
        std: { kvp: 54, mas: 2.2 },
        large: { kvp: 58, mas: 3.2 }
      },
      criteria: [
        "En lateral: flexión de 90° que permita evaluar signo de almohadilla grasa (fat pad).",
        "Cóndilos humerales superpuestos en lateral.",
        "Núcleos de osificación (CRITOE) y línea humeral anterior nítidos."
      ],
      errors: [
        "Extensión excesiva en lateral borra el signo de la almohadilla grasa."
      ],
      notes: "Clave en urgencia pediátrica para descartar fractura supracondílea oculta."
    },
    {
      id: "muneca-pa",
      name: "Muñeca PA / Escafoides",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "hand",
      posture: "Sedestación",
      patientPosition: "Sentado al costado de la mesa, hombro-codo-muñeca en el mismo plano, antebrazo pronado y dedos semiflexionados para apoyar bien el carpo (para escafoides añadir desviación cubital).",
      centralRay: "Perpendicular (0°) al centro del carpo (en escafoides dedicado: 10°–15° proximal hacia codo).",
      angle: 0,
      sid: 100,
      detector: "18 × 24 cm directo sobre mesa · Sin Bucky",
      collimation: "Tercio distal de radio/cúbito hasta mitad proximal de metacarpianos.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 50, mas: 2.2 },
        std: { kvp: 54, mas: 3.2 },
        large: { kvp: 58, mas: 4.5 }
      },
      criteria: [
        "Huesos del carpo despejados y sin superposición excesiva.",
        "Tercio distal de radio y cúbito + bases metacarpianas visibles.",
        "Partes blandas y cortical fina nítidas."
      ],
      errors: [
        "Escafoides acortado: sumar desviación cubital y ligera angulación proximal."
      ],
      notes: "Flexionar levemente los dedos acerca el carpo al detector."
    },
    {
      id: "mano-pa",
      name: "Mano PA y Oblicua",
      region: "Ext. Superior",
      pediatric: false,
      phantom: "hand",
      posture: "Sedestación (Wallstand inclinado / apoyo)",
      patientPosition: "Antebrazo y palma planos sobre el FPD (Wallstand en posición horizontal o apoyo sin rejilla), dedos ligeramente separados (en oblicua: rotar 45° con cuña escalonada).",
      centralRay: "Perpendicular (0°) a la 3ª articulación metacarpofalángica.",
      angle: 0,
      sid: 100,
      detector: "FPD a-Si/CsI:Tl 41×41 cm · Sin rejilla (colimado)",
      collimation: "Desde puntas de falanges distales hasta 2 cm proximal a la muñeca.",
      respiration: "No requiere.",
      focus: "0.6 mm (fino) · Técnica libre",
      focusMm: 0.6,
      cuMm: 0,
      tech: {
        slim: { kvp: 50, mas: 1.2 },
        std: { kvp: 52, mas: 1.6 },
        large: { kvp: 55, mas: 2.0 }
      },
      criteria: [
        "Todas las falanges, metacarpianos y carpo incluidos.",
        "Espacios interfalángicos y MCF abiertos sin superposición de partes blandas.",
        "Concavidades simétricas de diáfisis metacarpianas en PA."
      ],
      errors: [
        "Dedos superpuestos en oblicua: usar cuña de 45° manteniendo dedos paralelos al detector."
      ],
      notes: "GE Optima XR646 (100 cm SID, sin rejilla): 50–55 kVp, 1.2–2.0 mAs, foco fino 0.6 mm (mínima penumbra, 2.5 lp/mm Nyquist)."
    },
    {
      id: "rodilla-ap",
      name: "Rodilla AP",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "knee_ap",
      posture: "Decúbito / Bipedestación",
      patientPosition: "Supino (o de pie con carga si se solicita), pierna extendida con ligera rotación interna de 3°–5° para alinear línea interepicondílea paralela al detector.",
      centralRay: "Perpendicular (0°) o 5° cefálico/caudal según espesor del muslo, 1.5 cm debajo del ápice rotuliano.",
      angle: 0,
      sid: 100,
      detector: "24 × 30 cm vertical · Con Bucky (o sin Bucky en pacientes delgados)",
      collimation: "Tercio distal de fémur hasta tercio proximal de tibia y peroné.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 60, mas: 4.5 },
        std: { kvp: 64, mas: 6.3 },
        large: { kvp: 70, mas: 10.0 }
      },
      criteria: [
        "Interlínea femorotibial completamente abierta y simétrica.",
        "Rótula centrada sobre cóndilos femorales.",
        "Superposición mínima de cabeza del peroné con cóndilo tibial lateral."
      ],
      errors: [
        "Interlínea cerrada: ajustar angulación 5° cefálico (muslo grueso) o 5° caudal (muslo delgado)."
      ],
      notes: "Para evaluación de artrosis preferir AP bilateral en carga."
    },
    {
      id: "rodilla-lat",
      name: "Rodilla Lateral",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "knee_lat",
      posture: "Decúbito",
      patientPosition: "Decúbito lateral sobre lado afectado, rodilla flexionada 20°–30° (máximo 10° si sospecha fractura de rótula), pierna contralateral detrás con soporte.",
      centralRay: "5° a 7° cefálico entrando 2.5 cm distal al epicóndilo medial.",
      angle: 5,
      sid: 100,
      detector: "24 × 30 cm vertical · Con Bucky o mesa directa",
      collimation: "Incluir rótula completa, fémur distal y tibia proximal.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 58, mas: 3.6 },
        std: { kvp: 62, mas: 5.0 },
        large: { kvp: 68, mas: 8.0 }
      },
      criteria: [
        "Cóndilos femorales perfectamente superpuestos.",
        "Espacio femororrotuliano abierto con rótula de perfil.",
        "Cabeza del peroné levemente superpuesta a tibia proximal."
      ],
      errors: [
        "Cóndilos desdoblados en sentido craneocaudal: verificar angulación de 5°–7° cefálica."
      ],
      notes: "Si hay derrame articular, observar almohadilla grasa suprarrotuliana."
    },
    {
      id: "tobillo-mortaja",
      name: "Tobillo AP / Mortaja (15° RI)",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "ankle",
      posture: "Decúbito",
      patientPosition: "Pierna extendida, pie en dorsiflexión neutra (90°), rotar toda la pierna internamente 15°–20° hasta que línea intermaleolar quede paralela al detector.",
      centralRay: "Perpendicular (0°) al punto medio entre ambos maléolos.",
      angle: 0,
      sid: 100,
      detector: "24 × 30 cm directo sobre mesa · Sin Bucky",
      collimation: "Tercio distal de tibia y peroné hasta base del 5° metatarsiano/astrágalo.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 54, mas: 2.8 },
        std: { kvp: 58, mas: 4.0 },
        large: { kvp: 64, mas: 6.3 }
      },
      criteria: [
        "Mortaja tibioperoneo-astragalina abierta en forma uniforme (espacios medial, superior y lateral).",
        "Maléolos medial y lateral de perfil sin superposición excesiva del peroné.",
        "Sindesmosis evaluable."
      ],
      errors: [
        "Espacio lateral cerrado: aumentar rotación interna de toda la pierna (no solo el pie) a 15°–20°."
      ],
      notes: "Siempre complementar con lateral estricta incluyendo base del 5° metatarsiano."
    },
    {
      id: "pie-ap",
      name: "Pie AP (Dorsoplantar) y Oblicua",
      region: "Ext. Inferior",
      pediatric: false,
      phantom: "foot",
      posture: "Sedestación",
      patientPosition: "Planta del pie apoyada plana sobre el detector con rodilla flexionada (en oblicua: rotar pie medialmente 30°–40°).",
      centralRay: "10° posterior (hacia el talón) dirigido a la base del 3er metatarsiano.",
      angle: 10,
      sid: 100,
      detector: "24 × 30 cm directo sobre mesa · Sin Bucky",
      collimation: "Desde falanges distales hasta tarso posterior.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 50, mas: 2.2 },
        std: { kvp: 54, mas: 3.2 },
        large: { kvp: 58, mas: 4.5 }
      },
      criteria: [
        "Todos los dedos, metatarsianos y tarso incluidos sin cortes.",
        "Espacios tarsometatarsianos e intermetatarsianos abiertos.",
        "Densidad equilibrada entre falanges y tarso."
      ],
      errors: [
        "Articulaciones tarsometatarsianas cerradas: aplicar angulación de 10° hacia el talón."
      ],
      notes: "La oblicua medial de 30°–40° despeja cuboides y base del 5° metatarsiano."
    },
    {
      id: "cpn-waters",
      name: "Cavidades Paranasales (Waters)",
      region: "Cráneo/Cara",
      pediatric: false,
      phantom: "skull",
      posture: "Bipedestación",
      patientPosition: "De pie o sentado frente al estativo, mentón apoyado y cuello extendido para que línea orbitomeatal forme 37° con el detector (punta nasal a ~2 cm del estativo).",
      centralRay: "Perpendicular (0°) saliendo por el acantión.",
      angle: 0,
      sid: 100,
      detector: "24 × 30 cm vertical · Con Bucky",
      collimation: "Ajustada al macizo facial y senos paranasales.",
      respiration: "Apnea durante el disparo.",
      focus: "Fino · Técnica libre o AEC central",
      tech: {
        slim: { kvp: 72, mas: 12 },
        std: { kvp: 76, mas: 18 },
        large: { kvp: 82, mas: 26 }
      },
      criteria: [
        "Peñascos proyectados inmediatamente por debajo de los pisos de senos maxilares.",
        "Distancia igual entre borde lateral orbitario y tabla craneal (sin rotación).",
        "Senos maxilares despejados permitiendo ver niveles hidroaéreos."
      ],
      errors: [
        "Peñascos tapan senos maxilares: extender un poco más el mentón."
      ],
      notes: "Realizar siempre en posición erecta para demostrar niveles líquidos."
    },
    {
      id: "antebrazo-ped",
      name: "Antebrazo / Muñeca Pediátrica",
      region: "Pediátrico",
      pediatric: true,
      phantom: "hand",
      posture: "Sedestación",
      patientPosition: "Brazo apoyado plano sobre detector directo en mesa; incluir siempre articulación proximal y distal cuando se evalúa antebrazo completo.",
      centralRay: "Perpendicular (0°) al punto medio del antebrazo o carpo.",
      angle: 0,
      sid: 100,
      detector: "18 × 24 cm o 24 × 30 cm · Sin Bucky",
      collimation: "Estricta a la extremidad en estudio.",
      respiration: "No requiere.",
      focus: "Fino · Técnica libre",
      tech: {
        slim: { kvp: 48, mas: 1.4 },
        std: { kvp: 50, mas: 1.8 },
        large: { kvp: 54, mas: 2.5 }
      },
      criteria: [
        "Cortical ósea fina nítida para detectar fracturas en tallo verde o torus.",
        "Fisis (cartílago de crecimiento) claramente delimitada.",
        "Articulación adyacente incluida según indicación."
      ],
      errors: [
        "Rotación del antebrazo en AP (cruce de radio sobre cúbito): asegurar palma completamente supinada en AP."
      ],
      notes: "Usar baja dosis y colimación ajustada en pacientes pediátricos."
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

    function syncSimToOptimum(proj) {
      if (!proj) return;
      const t = (proj.tech && proj.tech[habitus]) || (proj.tech && proj.tech.std) || { kvp: 75, mas: 10 };
      const bf = getHabitusFactor(habitus);
      simState = {
        kvp: Math.max(40, Math.min(150, Number(t.kvp) || 75)),
        mas: Math.max(0.25, Math.min(630, Number(t.mas) || 10)),
        sid: Number(proj.sid) || 100,
        rotation: 0,
        angle: Number(proj.angle) || 0,
        bodyFactor: bf,
        bodyRef: bf,
        focusMm: getDefaultFocusMm(proj),
        cuMm: getDefaultCuMm(proj)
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

      // ==================== BANDA 3: CONSOLA XR646 (DEI + SLIDERS) ====================
      const simCard = el("section", "rg-console-strip");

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

      const slKvp = makeSlider("kVp (JEDI HF)", kvpMin, kvpMax, 1, simState.kvp, "kVp", (v) => {
        simState.kvp = v;
        refreshSimulator();
      });
      const slMas = makeSlider("mAs (DQE 68%)", masMin, masMax, masStep, simState.mas, "mAs", (v) => {
        simState.mas = v;
        refreshSimulator();
      });
      const slSid = makeSlider("DFI / SID", 80, 200, 5, simState.sid, "cm", (v) => {
        simState.sid = v;
        refreshSimulator();
      });
      const slRot = makeSlider("Rotación fantoma", -15, 15, 1, simState.rotation, "°", (v) => {
        simState.rotation = v;
        refreshSimulator();
      });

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

      const slBody = makeSlider(
        "Contextura corporal",
        75,
        135,
        1,
        Math.round((simState.bodyFactor || 1.0) * 100),
        "%",
        (v) => {
          simState.bodyFactor = v / 100;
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
        const saturated = Boolean(simOut.saturated);

        eiBar.classList.remove("is-ok", "is-warn", "is-bad");
        const absRot = Math.abs(simState.rotation);

        if (absRot >= 7) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Imagen no diagnóstica: rotación excesiva (" + simState.rotation + "°)";
        } else if (saturated) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Saturación 14-bit (> 65 µGy): reduce mAs o kVp";
        } else if (dei < 0.6) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Subexpuesta (DEI < 0.60): ruido cuántico visible — sube mAs/kVp";
        } else if (dei > 1.65) {
          eiBar.classList.add("is-bad");
          eiStatus.textContent = "🔴 Sobreexpuesta (DEI > 1.65): dosis innecesaria al paciente";
        } else if (absRot >= 4 || dei < 0.78 || dei > 1.3) {
          eiBar.classList.add("is-warn");
          eiStatus.textContent = "🟡 En límite diagnóstico: ajustar exposición (DEI ~1.0) o alineación";
        } else {
          eiBar.classList.add("is-ok");
          eiStatus.textContent = "🟢 Óptima GE XR646 (Tissue Equalization 14-bit · DQE 68%)";
        }

        eiNum.textContent =
          "GE DEI: " +
          dei.toFixed(2) +
          " · " +
          doseUgy.toFixed(1) +
          " µGy (obj. 2.5–3.5) · Ug " +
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
        const pctBody = Math.round((simState.bodyFactor || 1.0) * 100);
        slBody.inp.value = String(pctBody);
        slBody.valEl.textContent = pctBody + " %";
        selFocus.value = String(simState.focusMm);
        valFocus.textContent = simState.focusMm + " mm";
        selCu.value = String(simState.cuMm);
        valCu.textContent = simState.cuMm + " mm Cu";
        refreshSimulator();
      });

      btnErr.addEventListener("click", () => {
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
