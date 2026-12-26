/**
 * Motor 3D Anatómico + Simulador DRR de Rayos X (Three.js + WebGL + BodyParts3D 3.0)
 * - Modelo 3D real: /assets/models/skeleton.glb (242 huesos derivados de TC, CC BY-SA 2.1 Japan).
 * - Panel izquierdo: Vista 3D interactiva (OrbitControls) con esqueleto anatómico, tubo RX,
 *   haz colimado amarillo y detector/Bucky.
 * - Panel derecho: Radiografía DRR en tiempo real por acumulación de atenuación ósea (WebGL Additive)
 *   + curva física Beer-Lambert (kVp, mAs, DFI) + moteado cuántico real píxel a píxel.
 * - Prevención estricta de XSS/CSP: 100% local ('self'), sin innerHTML ni CDNs externos.
 */
(function (global) {
  "use strict";

  const MODEL_URL = "/assets/models/skeleton.glb";
  const DRR_W = 880;
  const DRR_H = 660;
  const DRR_SCALE = DRR_W / 440;

  let sharedModelPromise = null;
  let sharedModelScene = null;

  // GE Optima XR646 (OTS + Wallstand Digital 5136848-2, FPD a-Si/CsI:Tl 41×41 cm, 200 µm, DQE 0.68)
  // Escala skeleton.glb: 4.10 u ≈ 170 cm => 1 u ≈ 41.5 cm | FPD 41×41 cm = 0.98 × 0.98 u
  const FPD_SIZE_U = 0.98;
  const XR646_DQE = 0.68;
  const XR646_TARGET_UGY = 3.0; // Objetivo AEC 2.5–3.5 µGy (GE DEI ~1.0)
  const XR646_SAT_UGY = 65.0;   // Rango dinámico lineal hasta ~50–80 µGy (14-bit)
  const XR646_PITCH_MM = 0.2;   // 200 µm pixel pitch (Nyquist 2.5 lp/mm)

  function getRegionPreset(proj) {
    const id = (proj && proj.id) || "";
    const ph = (proj && proj.phantom) || "chest_pa";
    const mode = (proj && proj.mode) || "";
    const isTableFree = mode === "Table_Free";

    if (ph === "whole_spine_ap" || id === "stitch-spine-ap") {
      return { target: [0, 0.78, -0.08], span: 1.02, azim: 0, elev: 0, pa: false, colW: 0.78, colH: 0.96, detDist: 0.45, oidCm: 14, stitching: true, segments: 3, label: "Columna Total AP/PA (Auto Image Paste)" };
    }
    if (ph === "whole_spine_lat" || id === "stitch-spine-lat") {
      return { target: [0, 0.78, -0.08], span: 1.02, azim: 90, elev: 0, pa: false, colW: 0.76, colH: 0.96, detDist: 0.50, oidCm: 22, stitching: true, segments: 3, label: "Columna Total Lat (Auto Image Paste)" };
    }
    if (ph === "long_legs_ap" || id === "stitch-eeii") {
      return { target: [0, -0.92, -0.08], span: 1.15, azim: 0, elev: 0, pa: false, colW: 0.86, colH: 0.96, detDist: 0.45, oidCm: 12, stitching: true, segments: 3, label: "Telemetría EEII (Auto Image Paste)" };
    }
    if (id === "cervical-ap") {
      return { target: [0, 1.54, -0.09], span: 0.28, azim: 0, elev: -15, pa: false, colW: 0.54, colH: 0.68, detDist: 0.28, oidCm: 10, label: "Columna Cervical AP (+15°)" };
    }
    if (id === "cervical-lat") {
      return { target: [0, 1.54, -0.09], span: 0.28, azim: 90, elev: 0, pa: false, colW: 0.54, colH: 0.68, detDist: 0.48, oidCm: 20, label: "Columna Cervical Lateral" };
    }
    if (id === "dorsal-ap") {
      return { target: [0, 0.96, -0.08], span: 0.50, azim: 0, elev: 0, pa: false, colW: 0.72, colH: 0.94, detDist: 0.36, oidCm: 14, label: "Columna Dorsal AP" };
    }
    if (id === "dorsal-lat") {
      return { target: [0, 0.96, -0.08], span: 0.50, azim: 90, elev: 0, pa: false, colW: 0.70, colH: 0.94, detDist: 0.48, oidCm: 22, label: "Columna Dorsal Lateral" };
    }
    if (id === "lumbar-ap") {
      return { target: [0, 0.44, -0.08], span: 0.44, azim: 0, elev: 0, pa: false, colW: 0.74, colH: 0.94, detDist: 0.36, oidCm: 14, table: isTableFree, label: "Columna Lumbar AP" };
    }
    if (id === "lumbar-lat") {
      return { target: [0, 0.44, -0.08], span: 0.44, azim: 90, elev: 0, pa: false, colW: 0.72, colH: 0.94, detDist: 0.48, oidCm: 22, table: isTableFree, tableLateral: isTableFree ? "left" : null, label: "Columna Lumbar Lateral" };
    }
    if (id === "craneo-caldwell") {
      return { target: [0, 1.84, -0.02], span: 0.30, azim: 0, elev: 15, pa: true, colW: 0.58, colH: 0.70, detDist: 0.28, oidCm: 10, label: "Cráneo / CPN Caldwell (-15°)" };
    }
    if (id === "hombro-y") {
      return { target: [-0.36, 1.22, -0.07], span: 0.36, azim: 52, elev: 0, pa: true, colW: 0.68, colH: 0.56, detDist: 0.34, oidCm: 12, label: "Hombro Y Escapular" };
    }
    if (id === "rodilla-rosenberg") {
      return { target: [-0.21, -1.03, -0.08], span: 0.34, azim: 0, elev: 10, pa: true, colW: 0.60, colH: 0.70, detDist: 0.24, oidCm: 7, label: "Rodilla Rosenberg (PA 45°, -10°)" };
    }
    if (id === "codo-ped") {
      return { target: [-0.94, 0.76, -0.04], span: 0.28, azim: -90, elev: 0, pa: false, colW: 0.44, colH: 0.56, detDist: 0.16, oidCm: 4, label: "Antebrazo / Codo Lateral 90°" };
    }

    switch (ph) {
      case "chest_pa":
        return {
          target: [0, 1.06, -0.02],
          span: 0.62,
          azim: 0,
          elev: 0,
          pa: id === "torax-pa",
          colW: 0.88,
          colH: 0.94,
          detDist: 0.36,
          oidCm: 12,
          table: isTableFree || id === "torax-ap",
          label: id === "torax-pa" ? "Tórax PA" : "Tórax AP (Camilla)"
        };
      case "chest_lat":
        return { target: [0, 1.06, -0.02], span: 0.62, azim: 90, elev: 0, pa: false, colW: 0.82, colH: 0.94, detDist: 0.48, oidCm: 20, label: "Tórax Lateral Izq." };
      case "abdomen":
        return { target: [0, 0.48, -0.04], span: 0.68, azim: 0, elev: 0, pa: false, colW: 0.86, colH: 0.96, detDist: 0.36, oidCm: 14, table: isTableFree || id === "abdomen-decubito", label: id === "abdomen-decubito" ? "Abdomen Decúbito" : "Abdomen de Pie" };
      case "spine_ap":
        return { target: [0, 0.44, -0.08], span: 0.44, azim: 0, elev: 0, pa: false, colW: 0.74, colH: 0.94, detDist: 0.36, oidCm: 14, table: isTableFree, label: "Columna AP" };
      case "spine_lat":
        return { target: [0, 0.44, -0.08], span: 0.44, azim: 90, elev: 0, pa: false, colW: 0.72, colH: 0.94, detDist: 0.48, oidCm: 22, table: isTableFree, tableLateral: isTableFree ? "left" : null, label: "Columna Lateral" };
      case "pelvis":
        return { target: [0, 0.08, -0.07], span: 0.48, azim: 0, elev: 0, pa: false, colW: 0.96, colH: 0.82, detDist: 0.36, oidCm: 14, table: isTableFree, label: "Pelvis AP" };
      case "shoulder":
        return { target: [-0.36, 1.22, -0.07], span: 0.36, azim: -35, elev: 0, pa: false, colW: 0.68, colH: 0.56, detDist: 0.34, oidCm: 10, label: "Hombro Grashey" };
      case "hand":
        return { target: [-0.66, -0.1, 0.03], span: 0.28, azim: 0, elev: 0, pa: true, colW: 0.46, colH: 0.58, detDist: 0.16, oidCm: 2.5, label: "Mano / Muñeca PA" };
      case "knee_ap":
        return { target: [-0.21, -1.03, -0.08], span: 0.32, azim: 0, elev: 0, pa: false, colW: 0.56, colH: 0.70, detDist: 0.22, oidCm: 7, table: isTableFree, label: "Rodilla AP con Carga" };
      case "knee_lat":
        return { target: [-0.21, -1.03, -0.08], span: 0.32, azim: -90, elev: -5, pa: false, colW: 0.56, colH: 0.70, detDist: 0.20, oidCm: 6, table: isTableFree, tableLateral: isTableFree ? "right" : null, label: "Rodilla Lateral" };
      case "ankle":
        return { target: [-0.19, -1.88, -0.1], span: 0.26, azim: -15, elev: 0, pa: false, colW: 0.52, colH: 0.66, detDist: 0.20, oidCm: 5, table: isTableFree || true, label: "Tobillo / Pie" };
      case "foot":
        return { target: [-0.23, -1.96, 0.04], span: 0.28, azim: 0, elev: 62, pa: false, colW: 0.52, colH: 0.66, detDist: 0.18, oidCm: 3, table: true, label: "Pie Dorsoplantar" };
      case "skull":
        return { target: [0, 1.84, -0.02], span: 0.3, azim: 0, elev: -28, pa: true, colW: 0.58, colH: 0.70, detDist: 0.28, oidCm: 10, label: "Cráneo / CPN Waters" };
      default:
        return { target: [0, 1.04, -0.02], span: 0.62, azim: 0, elev: 0, pa: false, colW: 0.88, colH: 0.94, detDist: 0.36, oidCm: 12, label: "Región" };
    }
  }

  function loadSkeletonOnce() {
    if (sharedModelScene) return Promise.resolve(sharedModelScene);
    if (sharedModelPromise) return sharedModelPromise;

    const { GLTFLoader } = global.THREE_LIB;
    const loader = new GLTFLoader();
    sharedModelPromise = new Promise((resolve, reject) => {
      loader.load(
        MODEL_URL,
        (gltf) => {
          sharedModelScene = gltf.scene;
          resolve(sharedModelScene);
        },
        undefined,
        (err) => {
          sharedModelPromise = null;
          reject(err);
        }
      );
    });
    return sharedModelPromise;
  }

  // Contorno corporal antropomórfico 3D construido directamente sobre las medidas exactas
  // y los mismos pivotes articulares de skeleton.glb (100% misma altura y articulación perfecta)
  function attachPhantomBodyShell(THREE, rig) {
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.22,
      roughness: 0.38,
      metalness: 0.04,
      depthWrite: false,
      side: THREE.FrontSide
    });

    const scalableParts = []; // { mesh, baseX, baseY, baseZ, weightX, weightZ }

    function addLimbSegment(parent, p1, p2, rTop, rBot, weightGirth) {
      const a = new THREE.Vector3(p1[0], p1[1], p1[2]);
      const b = new THREE.Vector3(p2[0], p2[1], p2[2]);
      const dir = b.clone().sub(a);
      const len = dir.length();
      const mid = a.clone().add(b).multiplyScalar(0.5);

      const geo = new THREE.CylinderGeometry(rTop, rBot, len, 18, 1, false);
      const mesh = new THREE.Mesh(geo, shellMat);
      mesh.renderOrder = 2;

      const wrap = new THREE.Group();
      wrap.position.copy(mid);
      wrap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      wrap.add(mesh);

      // Esferas suaves en ambos extremos para continuidad articular
      const capTop = new THREE.Mesh(new THREE.SphereGeometry(rTop, 14, 12), shellMat);
      capTop.position.set(0, len / 2, 0);
      capTop.renderOrder = 2;
      const capBot = new THREE.Mesh(new THREE.SphereGeometry(rBot, 14, 12), shellMat);
      capBot.position.set(0, -len / 2, 0);
      capBot.renderOrder = 2;
      wrap.add(capTop, capBot);

      parent.add(wrap);
      scalableParts.push({ mesh: wrap, baseX: 1, baseY: 1, baseZ: 1, weightX: weightGirth, weightZ: weightGirth });
      return wrap;
    }

    const { staticGroup } = rig;
    const { rShoulder, lShoulder, rElbow, rKnee, lHip } = rig.joints;

    // 1. Cabeza y cuello (y: 1.42 a 2.09, envuelve cráneo 1.55..2.05)
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 18), shellMat);
    headMesh.position.set(0, 1.81, -0.04);
    headMesh.scale.set(0.22, 0.285, 0.265);
    headMesh.renderOrder = 2;
    staticGroup.add(headMesh);
    scalableParts.push({ mesh: headMesh, baseX: 0.22, baseY: 0.285, baseZ: 0.265, weightX: 0.12, weightZ: 0.12 });

    addLimbSegment(staticGroup, [0, 1.66, -0.10], [0, 1.38, -0.08], 0.12, 0.145, 0.22);

    // 2. Torso anatómico continuo (LatheGeometry suave: pelvis -> abdomen -> tórax -> hombros)
    const torsoPts = [
      new THREE.Vector2(0.02, -0.22),
      new THREE.Vector2(0.32, -0.16),
      new THREE.Vector2(0.41, 0.08),
      new THREE.Vector2(0.38, 0.34),
      new THREE.Vector2(0.36, 0.56),
      new THREE.Vector2(0.43, 0.88),
      new THREE.Vector2(0.46, 1.18),
      new THREE.Vector2(0.42, 1.34),
      new THREE.Vector2(0.18, 1.42),
      new THREE.Vector2(0.02, 1.44)
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPts, 28);
    const torsoMesh = new THREE.Mesh(torsoGeo, shellMat);
    torsoMesh.position.set(0, 0, -0.045);
    torsoMesh.scale.set(1.0, 1.0, 0.68);
    torsoMesh.renderOrder = 2;
    staticGroup.add(torsoMesh);
    scalableParts.push({ mesh: torsoMesh, baseX: 1.0, baseY: 1.0, baseZ: 0.68, weightX: 0.42, weightZ: 0.58 });

    // 3. Miembro superior derecho articulado (Hombro -> Codo -> Antebrazo -> Mano)
    // rShoulder pivote = (-0.44, 1.26, -0.09); codo relativo = (-0.12, -0.70, -0.01)
    addLimbSegment(rShoulder, [0, 0, 0], [-0.12, -0.70, -0.01], 0.125, 0.095, 0.36);
    // rElbow pivote = (-0.56, 0.56, -0.10); muñeca relativa = (-0.10, -0.57, 0.12)
    addLimbSegment(rElbow, [0, 0, 0], [-0.10, -0.57, 0.12], 0.092, 0.068, 0.30);
    // Mano derecha dentro de rElbow
    const rHand = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), shellMat);
    rHand.position.set(-0.10, -0.75, 0.20);
    rHand.scale.set(0.055, 0.20, 0.11);
    rHand.renderOrder = 2;
    rElbow.add(rHand);
    scalableParts.push({ mesh: rHand, baseX: 0.055, baseY: 0.20, baseZ: 0.11, weightX: 0.16, weightZ: 0.16 });

    // 4. Miembro superior izquierdo articulado (unido a lShoulder en (+0.44, 1.26, -0.09))
    addLimbSegment(lShoulder, [0, 0, 0], [0.12, -0.70, -0.01], 0.125, 0.095, 0.36);
    addLimbSegment(lShoulder, [0.12, -0.70, -0.01], [0.22, -1.27, 0.11], 0.092, 0.068, 0.30);
    const lHand = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), shellMat);
    lHand.position.set(0.22, -1.45, 0.19);
    lHand.scale.set(0.055, 0.20, 0.11);
    lHand.renderOrder = 2;
    lShoulder.add(lHand);
    scalableParts.push({ mesh: lHand, baseX: 0.055, baseY: 0.20, baseZ: 0.11, weightX: 0.16, weightZ: 0.16 });

    // 5. Miembro inferior derecho articulado (Muslo en staticGroup + Pantorrilla/Pie en rKnee)
    addLimbSegment(staticGroup, [-0.22, 0.02, -0.08], [-0.20, -1.03, -0.09], 0.175, 0.125, 0.44);
    // rKnee pivote = (-0.20, -1.03, -0.09); tobillo relativo = (0.01, -0.89, -0.01)
    addLimbSegment(rKnee, [0, 0, 0], [0.01, -0.89, -0.01], 0.12, 0.085, 0.34);
    // Pie derecho dentro de rKnee
    addLimbSegment(rKnee, [0.01, -0.94, -0.08], [-0.01, -0.96, 0.30], 0.075, 0.065, 0.18);

    // 6. Miembro inferior izquierdo articulado (unido a lHip en (+0.22, -0.02, -0.08))
    addLimbSegment(lHip, [0, 0, 0], [-0.02, -1.01, -0.01], 0.175, 0.125, 0.44);
    addLimbSegment(lHip, [-0.02, -1.01, -0.01], [-0.03, -1.90, -0.02], 0.12, 0.085, 0.34);
    addLimbSegment(lHip, [-0.03, -1.95, -0.09], [-0.01, -1.97, 0.29], 0.075, 0.065, 0.18);

    return { shellMat, scalableParts };
  }

  function updatePhantomShellHabitus(shell, simState) {
    if (!shell) return;
    const bf = Math.max(0.72, Math.min(1.4, Number(simState && simState.bodyFactor) || 1.0));
    const delta = bf - 1.0;
    shell.scalableParts.forEach((p) => {
      const sx = p.baseX * Math.max(0.65, 1 + delta * p.weightX * 1.45);
      const sz = p.baseZ * Math.max(0.65, 1 + delta * p.weightZ * 1.45);
      p.mesh.scale.set(sx, p.baseY, sz);
    });
  }

  // Clasificación anatómica de las 242 mallas nombradas de BodyParts3D
  const HAND_KEYS = ["scaphoid", "lunate", "triquetral", "pisiform", "trapezium", "trapezoid", "capitate", "hamate", "metacarpal", "thumb", "index-finger", "middle-finger", "ring-finger", "little-finger"];
  const FOOT_KEYS = ["talus", "calcaneus", "navicular", "cuboid", "cuneiform", "metatarsal", "toe", "sesamoid-bones-of-the-foot"];

  function classifyBone(rawName) {
    const n = (rawName || "").toLowerCase();
    const isRight = n.indexOf("right-") === 0;
    const isLeft = n.indexOf("left-") === 0;
    const side = isRight ? "R" : isLeft ? "L" : "C";

    const isHand = HAND_KEYS.some((k) => n.indexOf(k) !== -1);
    const isFoot = FOOT_KEYS.some((k) => n.indexOf(k) !== -1);
    const isForearm = n.indexOf("radius") !== -1 || n.indexOf("ulna") !== -1;
    const isHumerus = n.indexOf("humerus") !== -1;
    const isUpperLimb = isHumerus || isForearm || isHand;

    const isLowerLeg = n.indexOf("tibia") !== -1 || n.indexOf("fibula") !== -1 || isFoot;
    const isFemur = n.indexOf("femur") !== -1 || n.indexOf("patella") !== -1;
    const isLowerLimb = isFemur || isLowerLeg;

    return { side, isHumerus, isForearm, isHand, isUpperLimb, isFemur, isLowerLeg, isFoot, isLowerLimb };
  }

  // Envuelve cada esqueleto clonado con pivotes articulares reales para codo, rodilla, cadera izq y hombros
  function buildArticulatedRig(THREE, origScene, material) {
    const root = new THREE.Group();
    const staticGroup = new THREE.Group();
    root.add(staticGroup);

    // Pivotes articulares en coordenadas exactas de skeleton.glb
    const rShoulder = new THREE.Group();
    rShoulder.position.set(-0.44, 1.26, -0.09);
    const lShoulder = new THREE.Group();
    lShoulder.position.set(0.44, 1.26, -0.09);

    const rElbow = new THREE.Group();
    rElbow.position.set(-0.56 - -0.44, 0.56 - 1.26, -0.10 - -0.09); // relativo a rShoulder
    rShoulder.add(rElbow);

    const rKnee = new THREE.Group();
    rKnee.position.set(-0.20, -1.03, -0.09);

    const lHip = new THREE.Group();
    lHip.position.set(0.22, -0.02, -0.08);

    root.add(rShoulder);
    root.add(lShoulder);
    root.add(rKnee);
    root.add(lHip);

    const entries = [];
    const clone = origScene.clone(true);
    const meshes = [];
    clone.traverse((obj) => {
      if (obj.isMesh) meshes.push(obj);
    });

    meshes.forEach((mesh) => {
      mesh.material = material;
      const info = classifyBone(mesh.name);
      entries.push({ mesh, info });

      if (info.side === "R" && (info.isForearm || info.isHand)) {
        mesh.position.set(0.56, -0.56, 0.10);
        rElbow.add(mesh);
      } else if (info.side === "R" && info.isHumerus) {
        mesh.position.set(0.44, -1.26, 0.09);
        rShoulder.add(mesh);
      } else if (info.side === "L" && info.isUpperLimb) {
        mesh.position.set(-0.44, -1.26, 0.09);
        lShoulder.add(mesh);
      } else if (info.side === "R" && info.isLowerLeg) {
        mesh.position.set(0.20, 1.03, 0.09);
        rKnee.add(mesh);
      } else if (info.side === "L" && info.isLowerLimb) {
        mesh.position.set(-0.22, 0.02, 0.08);
        lHip.add(mesh);
      } else {
        staticGroup.add(mesh);
      }
    });

    return { root, staticGroup, entries, joints: { rShoulder, lShoulder, rElbow, rKnee, lHip } };
  }

  function applyPoseAndIsolation(rig, proj, isolateContralateral) {
    if (!rig) return;
    const ph = (proj && proj.phantom) || "chest_pa";
    const id = (proj && proj.id) || "";
    const { rShoulder, lShoulder, rElbow, rKnee, lHip } = rig.joints;

    // 1. Resetear articulaciones a posición anatómica neutra
    rShoulder.rotation.set(0, 0, 0);
    lShoulder.rotation.set(0, 0, 0);
    rElbow.rotation.set(0, 0, 0);
    rKnee.rotation.set(0, 0, 0);
    lHip.rotation.set(0, 0, 0);

    // 2. Aplicar postura articular real según proyección
    if (ph === "chest_lat") {
      // Elevar ambos brazos hacia adelante y arriba para despejar campos pulmonares
      rShoulder.rotation.x = (-145 * Math.PI) / 180;
      lShoulder.rotation.x = (-145 * Math.PI) / 180;
    } else if (id === "dorsal-lat" || id === "lumbar-lat" || ph === "whole_spine_lat") {
      // Elevar brazos 90° adelante para despejar cuerpos vertebrales dorsolumbares
      rShoulder.rotation.x = (-90 * Math.PI) / 180;
      lShoulder.rotation.x = (-90 * Math.PI) / 180;
    } else if (ph === "chest_pa") {
      // Separar ligeramente brazos hacia afuera despejando campos pulmonares
      rShoulder.rotation.z = (-16 * Math.PI) / 180;
      lShoulder.rotation.z = (16 * Math.PI) / 180;
    } else if (id === "codo-ped") {
      // Abducir brazo derecho fuera del tórax y flexionar codo a 90° exactos
      rShoulder.rotation.z = (-36 * Math.PI) / 180;
      rElbow.rotation.x = (-90 * Math.PI) / 180;
    } else if (id === "rodilla-rosenberg") {
      // Flexión de rodilla 45° en carga (Rosenberg PA)
      rKnee.rotation.x = (42 * Math.PI) / 180;
      lHip.rotation.z = (12 * Math.PI) / 180;
    } else if (ph === "knee_lat") {
      // Rodilla derecha flexionada 25° + apartar pierna izquierda atrás para dejar espacio limpio al detector
      rKnee.rotation.x = (25 * Math.PI) / 180;
      lHip.rotation.z = (22 * Math.PI) / 180;
      lHip.rotation.x = (18 * Math.PI) / 180;
    } else if (ph === "knee_ap" || ph === "ankle" || ph === "foot") {
      // Separar ligeramente pierna izquierda para despejar el detector de la extremidad derecha
      lHip.rotation.z = (12 * Math.PI) / 180;
    }

    // 3. Aislamiento unilateral en DRR para evitar superposición del miembro contralateral o tronco
    const isRightLowerOnly =
      ph === "knee_ap" || ph === "knee_lat" || ph === "ankle" || ph === "foot";
    const isRightUpperOnly = ph === "hand" || id === "codo-ped";
    const isRightShoulder = ph === "shoulder";

    rig.entries.forEach(({ mesh, info }) => {
      if (!isolateContralateral) {
        mesh.visible = true;
        return;
      }
      if (isRightLowerOnly) {
        mesh.visible = info.side === "R" && info.isLowerLimb;
      } else if (isRightUpperOnly) {
        mesh.visible = info.side === "R" && info.isUpperLimb;
      } else if (isRightShoulder) {
        mesh.visible = !(info.side === "L" && info.isUpperLimb);
      } else {
        mesh.visible = true;
      }
    });
  }

  function createEngine(setupHost, radHost) {
    if (!global.THREE_LIB || !global.THREE_LIB.THREE) return null;
    const { THREE, OrbitControls } = global.THREE_LIB;
    const { el, clearNode } = global.ORClient;

    let destroyed = false;
    let modelLoaded = false;
    let rafId = null;

    // Estado actual para re-renderizar al cargar o mover sliders
    let currentProj = null;
    let currentOpt = null;
    let currentSim = null;
    let lastPresetKey = "";
    let setupRig = null;
    let drrRig = null;

    // ================= PANEL IZQUIERDO: VISTA 3D POSICIONAMIENTO =================
    clearNode(setupHost);
    const setupCanvas = document.createElement("canvas");
    setupCanvas.className = "rg-rad-canvas";
    setupHost.appendChild(setupCanvas);

    const loadingBadge = el("div", "rg-3d-badge", "Cargando modelo 3D anatómico (242 huesos)...");
    setupHost.appendChild(loadingBadge);

    const orbitHint = el("div", "rg-3d-hint", "Arrastra para rotar 3D · Rueda para zoom");
    setupHost.appendChild(orbitHint);

    let setupRenderer;
    try {
      setupRenderer = new THREE.WebGLRenderer({ canvas: setupCanvas, antialias: true, alpha: false });
    } catch (_err) {
      return null;
    }
    setupRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    setupRenderer.setSize(640, 480, false);
    setupRenderer.setClearColor(0x070c18, 1);

    const setupScene = new THREE.Scene();
    const setupCam = new THREE.PerspectiveCamera(36, 4 / 3, 0.05, 30);
    setupCam.position.set(1.1, 1.35, 1.75);

    const syncSetupSize = () => {
      if (destroyed) return;
      const rect = setupHost.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || 640));
      const h = Math.max(260, Math.round(rect.height || 480));
      setupRenderer.setSize(w, h, false);
      setupCam.aspect = w / h;
      setupCam.updateProjectionMatrix();
    };
    let resizeObs = null;
    if (typeof global.ResizeObserver === "function") {
      resizeObs = new global.ResizeObserver(syncSetupSize);
      resizeObs.observe(setupHost);
    }
    global.setTimeout(syncSetupSize, 40);

    const controls = new OrbitControls(setupCam, setupCanvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.45;
    controls.maxDistance = 16.0;

    // Iluminación clínica limpia
    setupScene.add(new THREE.AmbientLight(0xdbeafe, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(2.5, 3.5, 3.0);
    setupScene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-2.5, 1.0, -2.5);
    setupScene.add(rimLight);

    // Piso de sala RX (10 u ≈ 4.15 m × 4.15 m; cada cuadro ≈ 20 cm)
    const gridHelper = new THREE.GridHelper(10.0, 20, 0x334155, 0x132038);
    gridHelper.position.y = -2.06;
    setupScene.add(gridHelper);

    // Grupo transformador de sala (erecto en Wallstand o decúbito horizontal en Mesa Móvil)
    const roomTransformGroup = new THREE.Group();
    setupScene.add(roomTransformGroup);

    // Grupo del esqueleto en vista 3D (pivoteado en la región activa para rotar limpio)
    const setupPivot = new THREE.Group();
    const setupSkelWrap = new THREE.Group();
    setupPivot.add(setupSkelWrap);
    roomTransformGroup.add(setupPivot);

    // ================= CABEZAL OTS REAL GE OPTIMA XR646 =================
    // Tubo cilíndrico blanco + colimador rectangular + manillar curvo azul-gris + pantalla LCD frontal
    const geWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.36, metalness: 0.12 });
    const geSideBlueMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.44, metalness: 0.32 });
    const geDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.25 });
    const geFaceMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.48, metalness: 0.08 });
    const colAccentMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.2 });

    const tubeGroup = new THREE.Group();
    // Tubo cilíndrico principal (eje X)
    const tubeCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.44, 18), geWhiteMat);
    tubeCyl.rotation.z = Math.PI / 2;
    tubeCyl.position.set(0, 0.06, 0.06);
    // Colimador blanco bajo el tubo (apuntando hacia -Z)
    const collimator = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.18), geWhiteMat);
    collimator.position.set(0, 0, -0.18);
    const colRim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.03), colAccentMat);
    colRim.position.set(0, 0, -0.28);
    // Consola frontal LCD con botones + manillar curvo azul-gris característico GE
    const otsConsole = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.05), geFaceMat);
    otsConsole.position.set(0, 0.04, 0.24);
    const otsScreen = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.015), geDarkMat);
    otsScreen.position.set(0, 0.07, 0.268);
    const otsHandleRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.020, 10, 20), geSideBlueMat);
    otsHandleRing.position.set(0, 0.04, 0.24);
    tubeGroup.add(tubeCyl, collimator, colRim, otsConsole, otsScreen, otsHandleRing);
    setupScene.add(tubeGroup);

    // Grupo del haz colimado + rayo central (orientado entre la cara del colimador y el centro del detector)
    const beamGroup = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const beamGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1.0, 4, 1, true);
    beamGeo.rotateY(Math.PI / 4);
    beamGeo.rotateX(Math.PI / 2);
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamGroup.add(beamMesh);

    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1)
    ]);
    const rayLine = new THREE.Line(
      rayGeo,
      new THREE.LineBasicMaterial({ color: 0xfacc15 })
    );
    beamGroup.add(rayLine);
    setupScene.add(beamGroup);

    // ================= DETECTOR DIGITAL GE 5136848-2 (41×41 cm FPD) =================
    // Tamaño real fijo 41×41 cm (0.98 × 0.98 u): carcasa blanca biselada, costado azul-gris perforado,
    // cara activa de fibra de carbono gris claro con los 3 círculos de cámaras AEC (L, R, C) + cruz central
    // y manillar curvo azul-gris posterior.
    const detGroup = new THREE.Group();
    const detCaseW = FPD_SIZE_U + 0.16; // 1.14 u (~47 cm exterior)
    const detCaseD = 0.15;              // ~6.2 cm espesor real del bucky digital
    // Carcasa blanca principal (cara activa frontal en z = 0, cuerpo hacia atrás en -Z)
    const detBody = new THREE.Mesh(new THREE.BoxGeometry(detCaseW, detCaseW, detCaseD), geWhiteMat);
    detBody.position.set(0, 0, -detCaseD / 2 - 0.008);
    // Panel lateral azul-gris perforado (lado de inserción de rejilla/cable como en foto real)
    const detSidePanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, detCaseW - 0.08, detCaseD - 0.02),
      geSideBlueMat
    );
    detSidePanel.position.set(detCaseW / 2 + 0.004, 0, -detCaseD / 2 - 0.008);
    // Cara activa 41×41 cm gris claro + marco negro interior
    const detActiveFace = new THREE.Mesh(new THREE.BoxGeometry(FPD_SIZE_U, FPD_SIZE_U, 0.014), geFaceMat);
    detActiveFace.position.set(0, 0, -0.002);
    const detBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(FPD_SIZE_U, FPD_SIZE_U, 0.018)),
      new THREE.LineBasicMaterial({ color: 0x334155 })
    );
    detBorder.position.set(0, 0, 0.002);

    // 3 círculos de cámaras AEC (L, R superiores + C central con cruz "+") impresos en cara frontal
    const aecIdleMat = new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide });
    const aecActiveMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide });
    const aecRingGeo = new THREE.RingGeometry(0.082, 0.096, 24);
    const aecChamberRings = {
      L: new THREE.Mesh(aecRingGeo, aecIdleMat),
      R: new THREE.Mesh(aecRingGeo, aecIdleMat),
      C: new THREE.Mesh(aecRingGeo, aecIdleMat)
    };
    aecChamberRings.L.position.set(-0.20, 0.16, 0.009);
    aecChamberRings.R.position.set(0.20, 0.16, 0.009);
    aecChamberRings.C.position.set(0, -0.02, 0.009);
    // Cruz central "+" dentro de la cámara C
    const crossH = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.011), aecIdleMat);
    crossH.position.set(0, -0.02, 0.010);
    const crossV = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 0.075), aecIdleMat);
    crossV.position.set(0, -0.02, 0.010);

    // Marco dinámico de campo colimado proyectado sobre la cara del detector (colW × colH)
    const detColField = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 0.006)),
      new THREE.LineBasicMaterial({ color: 0x10b981 })
    );
    detColField.position.set(0, 0, 0.012);

    // Manillar curvo azul-gris detrás del detector (característico del Wallstand GE 5136848-2)
    const detGripArc = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.024, 10, 22, Math.PI * 0.72), geSideBlueMat);
    detGripArc.rotation.y = Math.PI / 2;
    detGripArc.rotation.z = -Math.PI * 0.36;
    detGripArc.position.set(0.32, 0, -detCaseD - 0.10);
    const detGripArcL = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.024, 10, 22, Math.PI * 0.72), geSideBlueMat);
    detGripArcL.rotation.y = Math.PI / 2;
    detGripArcL.rotation.z = -Math.PI * 0.36;
    detGripArcL.position.set(-0.32, 0, -detCaseD - 0.10);

    detGroup.add(
      detBody,
      detSidePanel,
      detActiveFace,
      detBorder,
      aecChamberRings.L,
      aecChamberRings.R,
      aecChamberRings.C,
      crossH,
      crossV,
      detColField,
      detGripArc,
      detGripArcL
    );
    setupScene.add(detGroup);

    // ================= COLUMNA VERTICAL + CARRO DESLIZANTE + BRAZO DEL ESTATIVO GE =================
    // Basado en fotos reales: columna vertical blanca apoyada en el suelo (altura ~2.05 m = 4.95 u),
    // ranura lateral oscura, display GE superior oscuro, carro móvil a la altura exacta del detector
    // y brazo horizontal en voladizo que sostiene el detector (tanto vertical como horizontal bajo mesa).
    const wallstandColGroup = new THREE.Group();
    const wsColH = 4.95;
    const wsPillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, wsColH, 0.44), geWhiteMat);
    wsPillar.position.set(0, wsColH / 2, 0);
    const wsSlotL = new THREE.Mesh(new THREE.BoxGeometry(0.03, wsColH - 0.55, 0.06), geDarkMat);
    wsSlotL.position.set(-0.215, wsColH / 2 - 0.15, 0.08);
    const wsSlotR = new THREE.Mesh(new THREE.BoxGeometry(0.03, wsColH - 0.55, 0.06), geDarkMat);
    wsSlotR.position.set(0.215, wsColH / 2 - 0.15, 0.08);
    const wsBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.10, 0.62), geSideBlueMat);
    wsBase.position.set(0, 0.05, 0.04);
    const wsTopDisplay = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.04), geDarkMat);
    wsTopDisplay.position.set(0, wsColH - 0.28, 0.22);

    // Carro deslizante vertical + brazo horizontal en voladizo (se mueve en Y al nivel del detector)
    const wsCarriage = new THREE.Group();
    const wsSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.68, 0.50), geWhiteMat);
    const wsArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 1.0), geWhiteMat);
    wsArm.position.set(0, 0, 0.50);
    const wsSideHandle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 14, Math.PI), geFaceMat);
    wsSideHandle.rotation.y = Math.PI / 2;
    wsSideHandle.position.set(0.14, 0, 0.48);
    wsCarriage.add(wsSleeve, wsArm, wsSideHandle);

    wallstandColGroup.add(wsPillar, wsSlotL, wsSlotR, wsBase, wsTopDisplay, wsCarriage);
    setupScene.add(wallstandColGroup);

    // ================= PANEL DERECHO: RADIOGRAFÍA DRR EN WEBGL =================
    clearNode(radHost);
    const drrOutCanvas = document.createElement("canvas");
    drrOutCanvas.width = DRR_W;
    drrOutCanvas.height = DRR_H;
    drrOutCanvas.className = "rg-rad-canvas";
    radHost.appendChild(drrOutCanvas);
    const drrOutCtx = drrOutCanvas.getContext("2d");

    // Renderer offscreen WebGL para acumular atenuación ósea real
    const drrWebglCanvas = document.createElement("canvas");
    drrWebglCanvas.width = DRR_W;
    drrWebglCanvas.height = DRR_H;
    const drrRenderer = new THREE.WebGLRenderer({
      canvas: drrWebglCanvas,
      antialias: false,
      preserveDrawingBuffer: true,
      alpha: false
    });
    drrRenderer.setPixelRatio(1);
    drrRenderer.setSize(DRR_W, DRR_H, false);
    drrRenderer.setClearColor(0x000000, 1);

    const drrScene = new THREE.Scene();
    const drrCam = new THREE.OrthographicCamera(-0.6, 0.6, 0.45, -0.45, 0.05, 12);
    const drrPivot = new THREE.Group();
    const drrSkelWrap = new THREE.Group();
    drrPivot.add(drrSkelWrap);
    drrScene.add(drrPivot);

    // Shader de atenuación ósea (acumula cortical en bordes rasantes + trabécula interior)
    const xrayMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uBoneWeight: { value: 0.22 }
      },
      vertexShader: [
        "varying vec3 vNormalView;",
        "void main() {",
        "  vNormalView = normalize(normalMatrix * normal);",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}"
      ].join("\n"),
      fragmentShader: [
        "uniform float uBoneWeight;",
        "varying vec3 vNormalView;",
        "void main() {",
        "  float ndotv = abs(vNormalView.z);",
        "  float cortex = pow(1.0 - ndotv, 1.65) * 0.42;",
        "  float trab = (0.14 + 0.16 * ndotv) * uBoneWeight;",
        "  float density = clamp(trab + cortex * uBoneWeight * 1.4, 0.02, 0.45);",
        "  gl_FragColor = vec4(density, density, density, 1.0);",
        "}"
      ].join("\n"),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });

    // Buffer reusable para readPixels
    const pixelBuf = new Uint8Array(DRR_W * DRR_H * 4);
    const outImgData = drrOutCtx.createImageData(DRR_W, DRR_H);

    // Materiales para la vista 3D anatómica
    const bone3DMat = new THREE.MeshStandardMaterial({
      color: 0xe6dcc8,
      roughness: 0.55,
      metalness: 0.05
    });

    // Contorno corporal antropomórfico soldado a los mismos pivotes articulares de setupRig
    let phantomShell = null;

    // ================= ADITAMENTO REAL GE LONG-LENGTH (COLUMNA TOTAL / EEII) =================
    // Basado en equipo real de sala: panel radiolúcido blanco con marco de aluminio,
    // esquinas superiores redondeadas gris oscuro, base en U gris oscura graduada
    // con pedales de freno, manillar lateral derecho y barra lateral izquierda.
    const standGroup = new THREE.Group();
    standGroup.visible = false;
    const standPanelMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.42,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    const standAlumMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.32, metalness: 0.58 });
    const standDarkMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.22 });
    const standRulerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.15 });
    const standPedalRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });

    // Panel vertical radiolúcido (z = -0.36, desde y = -1.86 hasta y = +1.82)
    const standPanelZ = -0.36;
    const panelMesh = new THREE.Mesh(new THREE.BoxGeometry(1.10, 3.68, 0.032), standPanelMat);
    panelMesh.position.set(0, -0.02, standPanelZ);
    standGroup.add(panelMesh);

    // Rieles laterales de aluminio cepillado + barra superior
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.54, 0.085), standAlumMat);
    railL.position.set(-0.58, -0.10, standPanelZ);
    const railR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.54, 0.085), standAlumMat);
    railR.position.set(0.58, -0.10, standPanelZ);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.085, 0.09), standAlumMat);
    topBar.position.set(0, 1.85, standPanelZ);
    standGroup.add(railL, railR, topBar);

    // Esquinas superiores redondeadas gris oscuro (característico del stand GE)
    const cornerGeo = new THREE.TorusGeometry(0.14, 0.048, 10, 14, Math.PI / 2);
    const cornerR = new THREE.Mesh(cornerGeo, standDarkMat);
    cornerR.position.set(0.44, 1.71, standPanelZ);
    const cornerL = new THREE.Mesh(cornerGeo, standDarkMat);
    cornerL.rotation.z = Math.PI / 2;
    cornerL.position.set(-0.44, 1.71, standPanelZ);
    standGroup.add(cornerL, cornerR);

    // Base en U esculpida gris oscura apoyada en el suelo (y = -2.05)
    const uRear = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 0.22), standDarkMat);
    uRear.position.set(0, -1.94, standPanelZ - 0.02);
    const uArmL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.94), standDarkMat);
    uArmL.position.set(-0.56, -1.965, standPanelZ + 0.44);
    const uArmR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.94), standDarkMat);
    uArmR.position.set(0.56, -1.965, standPanelZ + 0.44);
    // Puntas biseladas de la base en U
    const uTipL = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.12, 0.15, 12), standDarkMat);
    uTipL.position.set(-0.56, -1.975, standPanelZ + 0.90);
    const uTipR = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.12, 0.15, 12), standDarkMat);
    uTipR.position.set(0.56, -1.975, standPanelZ + 0.90);
    // Reglas graduadas sobre ambos brazos de la U
    const rulerL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.72), standRulerMat);
    rulerL.position.set(-0.56, -1.876, standPanelZ + 0.46);
    const rulerR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.72), standRulerMat);
    rulerR.position.set(0.56, -1.876, standPanelZ + 0.46);
    // Pedales traseros de freno en ambos costados
    const brakeL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.14), standDarkMat);
    brakeL.position.set(-0.73, -1.97, standPanelZ - 0.10);
    const brakeTabL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.06), standPedalRedMat);
    brakeTabL.position.set(-0.73, -1.92, standPanelZ - 0.12);
    const brakeR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.14), standDarkMat);
    brakeR.position.set(0.73, -1.97, standPanelZ - 0.10);
    const brakeTabR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.06), standPedalRedMat);
    brakeTabR.position.set(0.73, -1.92, standPanelZ - 0.12);
    standGroup.add(uRear, uArmL, uArmR, uTipL, uTipR, rulerL, rulerR, brakeL, brakeTabL, brakeR, brakeTabR);

    // Manillar lateral derecho regulable (abrazadera + barra de agarre + palanca de bloqueo)
    const gripClamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.09), standDarkMat);
    gripClamp.position.set(0.64, 0.92, standPanelZ + 0.02);
    const gripBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.56, 10), standAlumMat);
    gripBar.position.set(0.69, 1.10, standPanelZ + 0.12);
    gripBar.rotation.x = 0.22;
    const gripLever = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 8), standDarkMat);
    gripLever.position.set(0.69, 0.72, standPanelZ + 0.09);
    gripLever.rotation.z = -0.55;
    standGroup.add(gripClamp, gripBar, gripLever);

    // Barra de apoyo / regla lateral izquierda inferior
    const sideMountL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.06), standDarkMat);
    sideMountL.position.set(-0.64, -1.46, standPanelZ + 0.02);
    const sideArmL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 10), standRulerMat);
    sideArmL.rotation.x = Math.PI / 2;
    sideArmL.position.set(-0.66, -1.32, standPanelZ + 0.24);
    standGroup.add(sideMountL, sideArmL);

    setupScene.add(standGroup);

    // ================= MESA MÓVIL RADIOLÚCIDA (PROYECCIONES RECOSTADO) =================
    // Basada en mesa real de sala: tablero plano blanco radiolúcido con marco perimetral de aluminio,
    // estructura metálica blanca en H con travesaño inferior central y 4 ruedas giratorias con freno.
    // Superficie superior exacta en y = 0 local; base de ruedas en y = -1.80 local.
    const tableGroup = new THREE.Group();
    tableGroup.visible = false;
    const tblTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.36, metalness: 0.04 });
    const tblTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.1 });
    const tblAlumMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.32, metalness: 0.62 });
    const tblFrameMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.18 });
    const tblWheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8, metalness: 0.08 });
    const tblCasterMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.45 });

    const tblW = 1.66;
    const tblL = 4.65;
    // Tablero radiolúcido plano (superficie en y = 0)
    const tblSlab = new THREE.Mesh(new THREE.BoxGeometry(tblW - 0.04, 0.055, tblL - 0.04), tblTopMat);
    tblSlab.position.set(0, -0.028, 0);
    // Borde oscuro superior + riel perimetral de aluminio cepillado
    const tblEdge = new THREE.Mesh(new THREE.BoxGeometry(tblW, 0.022, tblL), tblTrimMat);
    tblEdge.position.set(0, -0.015, 0);
    const tblRailL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, tblL + 0.02), tblAlumMat);
    tblRailL.position.set(-tblW / 2 - 0.01, -0.042, 0);
    const tblRailR = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, tblL + 0.02), tblAlumMat);
    tblRailR.position.set(tblW / 2 + 0.01, -0.042, 0);
    const tblRailHead = new THREE.Mesh(new THREE.BoxGeometry(tblW + 0.04, 0.05, 0.035), tblAlumMat);
    tblRailHead.position.set(0, -0.042, -tblL / 2 - 0.01);
    const tblRailFoot = new THREE.Mesh(new THREE.BoxGeometry(tblW + 0.04, 0.05, 0.035), tblAlumMat);
    tblRailFoot.position.set(0, -0.042, tblL / 2 + 0.01);
    tableGroup.add(tblSlab, tblEdge, tblRailL, tblRailR, tblRailHead, tblRailFoot);

    // Estructura metálica blanca en H (2 columnas + travesaño longitudinal central + 2 pies transversales)
    const legZ = 1.68;
    [-legZ, legZ].forEach((lz) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.43, 0.13), tblFrameMat);
      col.position.set(0, -0.825, lz);
      const footBar = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.10, 0.11), tblFrameMat);
      footBar.position.set(0, -1.50, lz);
      tableGroup.add(col, footBar);

      // 2 ruedas giratorias con horquilla y palanca de freno en cada extremo
      [-0.66, 0.66].forEach((wx) => {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.09), tblCasterMat);
        fork.position.set(wx, -1.61, lz);
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.065, 16), tblWheelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, -1.685, lz);
        const brakePedal = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 0.11), standDarkMat);
        brakePedal.position.set(wx, -1.58, lz + (lz > 0 ? 0.08 : -0.08));
        tableGroup.add(fork, wheel, brakePedal);
      });
    });
    const centerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.10, legZ * 2), tblFrameMat);
    centerBeam.position.set(0, -1.36, 0);
    tableGroup.add(centerBeam);

    setupScene.add(tableGroup);

    // ================= ESCALÓN CLÍNICO DE 2 PELDAÑOS (EXTREMIDAD INFERIOR EN ESTATIVO) =================
    // Dimensiones compactas para encajar limpiamente dentro de la base en U del aditamento GE (hueco interno ±0.44)
    // sin chocar con los brazos ni el panel trasero.
    // Superficie del último peldaño (superior) en y = 0 local; base de regatones en el suelo en y = -0.68 local.
    const stepStoolGroup = new THREE.Group();
    stepStoolGroup.visible = false;
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.85 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.92, metalness: 0.04 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88, metalness: 0.05 });

    const stW = 0.78;
    const stD = 0.42;
    const topZ = 0.02;
    const lowZ = 0.43;
    const lowY = -0.34;
    const legX = 0.35;
    const tubeR = 0.020;

    // Peldaño superior (último peldaño, donde se para el paciente en y = 0)
    const topRim = new THREE.Mesh(new THREE.BoxGeometry(stW, 0.058, stD), chromeMat);
    topRim.position.set(0, -0.029, topZ);
    const topTread = new THREE.Mesh(new THREE.BoxGeometry(stW - 0.06, 0.014, stD - 0.06), treadMat);
    topTread.position.set(0, 0.002, topZ);
    stepStoolGroup.add(topRim, topTread);

    // Peldaño inferior (primer peldaño en y = -0.34)
    const lowRim = new THREE.Mesh(new THREE.BoxGeometry(stW, 0.058, stD), chromeMat);
    lowRim.position.set(0, lowY - 0.029, lowZ);
    const lowTread = new THREE.Mesh(new THREE.BoxGeometry(stW - 0.06, 0.014, stD - 0.06), treadMat);
    lowTread.position.set(0, lowY + 0.002, lowZ);
    stepStoolGroup.add(lowRim, lowTread);

    // Estructura tubular cromada lateral (izquierda y derecha) con patas rectas y regatones negros
    [-legX, legX].forEach((sx) => {
      const rearZ = topZ - 0.18;  // -0.16
      const frontZ = lowZ + 0.17; // +0.60 (bajo las esquinas delanteras del peldaño inferior)

      // Pata trasera vertical (desde marco superior y=-0.03 hasta regatón y=-0.63)
      const rearLeg = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, 0.60, 12), chromeMat);
      rearLeg.position.set(sx, -0.33, rearZ);
      // Poste intermedio (frente del peldaño superior hasta barra lateral)
      const midPost = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, 0.38, 12), chromeMat);
      midPost.position.set(sx, -0.22, topZ + 0.18);
      // Barra lateral horizontal uniendo pata trasera, poste intermedio y pata delantera
      const sideBar = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, frontZ - rearZ, 12), chromeMat);
      sideBar.rotation.x = Math.PI / 2;
      sideBar.position.set(sx, lowY - 0.08, (rearZ + frontZ) / 2);
      // Pata delantera recta conectada directamente hasta la parte metálica del peldaño inferior
      const frontLeg = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, 0.27, 12), chromeMat);
      frontLeg.position.set(sx, -0.505, frontZ);
      // Regatones de goma negra antideslizante (base en y = -0.68)
      const tipRear = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.030, 0.055, 12), tipMat);
      tipRear.position.set(sx, -0.652, rearZ);
      const tipFront = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.030, 0.055, 12), tipMat);
      tipFront.position.set(sx, -0.652, frontZ);

      stepStoolGroup.add(rearLeg, midPost, sideBar, frontLeg, tipRear, tipFront);
    });

    // Travesaño horizontal central entre ambos marcos
    const crossTube = new THREE.Mesh(new THREE.CylinderGeometry(tubeR * 0.9, tubeR * 0.9, legX * 2, 12), chromeMat);
    crossTube.rotation.z = Math.PI / 2;
    crossTube.position.set(0, lowY - 0.08, topZ + 0.05);
    stepStoolGroup.add(crossTube);

    setupScene.add(stepStoolGroup);

    // Marcos de los 3 segmentos solapados del Wallstand 41×41 cm en Stitching (siempre verticales sobre el detector)
    const stitchFramesGroup = new THREE.Group();
    setupScene.add(stitchFramesGroup);
    const stitchSegFrames = [];
    for (let sIdx = 0; sIdx < 3; sIdx += 1) {
      const f = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(FPD_SIZE_U, FPD_SIZE_U, 0.02)),
        new THREE.LineBasicMaterial({ color: sIdx === 1 ? 0x10b981 : 0x38bdf8 })
      );
      f.visible = false;
      stitchFramesGroup.add(f);
      stitchSegFrames.push(f);
    }

    // Helper exacto de extensión del paciente (huesos + silueta blanda) a lo largo de cualquier eje en espacio mundo
    const _bbCorner = new THREE.Vector3();
    const _bbCenter = new THREE.Vector3();
    const _bbDiff = new THREE.Vector3();
    const UP_Y = new THREE.Vector3(0, 1, 0);

    function getPatientExtentAlongAxis(rootObj, axisDir, targetPos, max3dDist) {
      let minP = Infinity;
      let maxP = -Infinity;
      if (modelLoaded) {
        rootObj.traverse((obj) => {
          if (!obj.isMesh || !obj.visible || !obj.geometry) return;
          if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          const bb = obj.geometry.boundingBox;
          if (!bb || bb.isEmpty()) return;

          if (max3dDist > 0 && targetPos) {
            bb.getCenter(_bbCenter).applyMatrix4(obj.matrixWorld);
            if (_bbCenter.distanceTo(targetPos) > max3dDist) return;
          }

          const xs = [bb.min.x, bb.max.x];
          const ys = [bb.min.y, bb.max.y];
          const zs = [bb.min.z, bb.max.z];
          for (let ix = 0; ix < 2; ix += 1) {
            for (let iy = 0; iy < 2; iy += 1) {
              for (let iz = 0; iz < 2; iz += 1) {
                _bbCorner.set(xs[ix], ys[iy], zs[iz]).applyMatrix4(obj.matrixWorld);
                const p = _bbCorner.dot(axisDir);
                if (p < minP) minP = p;
                if (p > maxP) maxP = p;
              }
            }
          }
        });
      }
      if (!Number.isFinite(minP)) {
        const ref = targetPos ? targetPos.dot(axisDir) : 0;
        return { min: ref - 0.36, max: ref + 0.36 };
      }
      return { min: minP, max: maxP };
    }

    // Canvas auxiliar para desenfoque geométrico MTF (foco 0.6/1.2 mm + pitch 200 µm)
    const blurCanvas = document.createElement("canvas");
    blurCanvas.width = DRR_W;
    blurCanvas.height = DRR_H;
    const blurCtx = blurCanvas.getContext("2d");

    let lastRealOidCm = 10;
    let lastMagFactor = 1.08;

    function positionRigAndCameras(proj, simState, resetOrbit) {
      applyPoseAndIsolation(setupRig, proj, false);
      applyPoseAndIsolation(drrRig, proj, true);
      updatePhantomShellHabitus(phantomShell, simState);

      const preset = getRegionPreset(proj);
      const tx = preset.target[0];
      const ty = preset.target[1];
      const tz = preset.target[2];

      // Pivotear ambos esqueletos en el centro anatómico de la región
      setupPivot.position.set(tx, ty, tz);
      setupSkelWrap.position.set(-tx, -ty, -tz);
      drrPivot.position.set(tx, ty, tz);
      drrSkelWrap.position.set(-tx, -ty, -tz);

      // Rotación del fantoma (rango completo 0°–360°)
      const rotRad = ((Number(simState.rotation) || 0) * Math.PI) / 180;
      setupPivot.rotation.set(0, rotRad, 0);
      drrPivot.rotation.set(0, rotRad, 0);

      // Escala física real 1:1 (1 u = 41.5 cm => 100 cm = 2.41 u, 180 cm = 4.34 u)
      const sidCm = Math.max(80, Number(simState.sid) || 100);
      const sidU = sidCm / 41.5;
      const colW = preset.colW || 0.8;
      const colH = preset.colH || 0.9;
      const isStitch = Boolean(preset.stitching);
      const activeMode = (simState && simState.mode) || (proj && proj.mode) || (preset.table ? "Table_Free" : "Wallstand");
      const isIsolatedLimb = Boolean(proj && (proj.id === "mano-pa" || proj.id === "codo-ped"));
      const isTable = !isStitch && activeMode === "Table_Free" && !isIsolatedLimb;

      // Rotación mediolateral del tubo OTS (eje horizontal desde vista del paciente):
      // Mesa Móvil: -90°..+90° (Cross-Table / rayo horizontal sin mover al paciente); Estativo: -45°..+45°
      const maxRoll = isTable ? 90 : 45;
      const tubeRollDeg = Math.max(-maxRoll, Math.min(maxRoll, Number(simState && simState.tubeRoll) || 0));
      const isCrossTable = isTable && Math.abs(tubeRollDeg) >= 60;

      // Dirección del haz: azimut base + rotación del tubo + angulación cráneo-caudal (+ cefálico / - caudal)
      const baseAzimDeg = preset.azim;
      const azimDeg = baseAzimDeg + tubeRollDeg;
      const baseAngle = Number(proj.angle) || 0;
      const rcAngle = typeof simState.angle === "number" ? simState.angle : baseAngle;
      const deltaRc = rcAngle - baseAngle;
      // +cefálico => tubo más abajo mirando hacia craneal (-elev); -caudal => tubo más arriba mirando hacia caudal (+elev)
      const elevDeg = Math.max(-75, Math.min(75, preset.elev !== 0 ? preset.elev - deltaRc : -rcAngle));

      const azRad = (azimDeg * Math.PI) / 180;
      const elRad = (elevDeg * Math.PI) / 180;
      const dist = 2.6;

      // Vector unitario hacia el lado anterior (AP); en PA se invierte el eje tubo-detector
      const dir = new THREE.Vector3(
        Math.sin(azRad) * Math.cos(elRad),
        Math.sin(elRad),
        Math.cos(azRad) * Math.cos(elRad)
      ).normalize();

      // Incidencia AP o PA seleccionable en vivo (pega cara posterior en AP o cara anterior en PA al estativo/mesa)
      const usePa =
        simState && (simState.incidence === "PA" || simState.incidence === "AP")
          ? simState.incidence === "PA"
          : Boolean(preset.pa);
      const localTubeDir = usePa ? dir.clone().negate() : dir.clone();

      const fpdH = isStitch ? FPD_SIZE_U * 2.55 : detCaseW;
      // Mantener el detector GE 5136848-2 en su tamaño físico real 41×41 cm (sin deformar círculos AEC)
      detGroup.scale.set(1, 1, 1);
      detColField.scale.set(
        Math.max(0.28, Math.min(FPD_SIZE_U, colW)),
        Math.max(0.28, Math.min(FPD_SIZE_U, colH)),
        1
      );
      // Iluminar en el frente del detector 3D las cámaras AEC activas (L, C, R)
      const activeAecList =
        !isTable && simState && simState.aecActive && Array.isArray(simState.aecChambers)
          ? simState.aecChambers
          : [];
      ["L", "C", "R"].forEach((ch) => {
        if (aecChamberRings[ch]) {
          aecChamberRings[ch].material = activeAecList.includes(ch) ? aecActiveMat : aecIdleMat;
        }
      });
      detGripArc.visible = !isTable || isCrossTable;
      detGripArcL.visible = !isTable || isCrossTable;

      // 1. Orientar paciente (bipedestación vs decúbito supino/prono/lateral en Mesa Móvil — no gira al mover el tubo)
      if (isTable) {
        const tableLat =
          preset.tableLateral || (baseAzimDeg === 90 ? "left" : baseAzimDeg === -90 ? "right" : null);
        const basis = new THREE.Matrix4();
        if (tableLat === "left") {
          basis.makeBasis(
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(-1, 0, 0)
          );
        } else if (tableLat === "right") {
          basis.makeBasis(
            new THREE.Vector3(0, -1, 0),
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(1, 0, 0)
          );
        } else if (usePa) {
          // Decúbito prono (PA en mesa): cara anterior pegada al tablero/detector, espalda hacia arriba (tubo)
          basis.makeBasis(
            new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(0, -1, 0)
          );
        } else {
          // Decúbito supino (AP en mesa): espalda pegada al tablero/detector, cara anterior hacia arriba (tubo)
          basis.makeBasis(
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(0, 1, 0)
          );
        }
        roomTransformGroup.quaternion.setFromRotationMatrix(basis);
        roomTransformGroup.position.set(0, 0, 0);
      } else {
        roomTransformGroup.quaternion.identity();
        roomTransformGroup.position.set(0, 0, 0);
      }
      roomTransformGroup.updateMatrixWorld(true);

      const worldTarget = new THREE.Vector3(tx, ty, tz).applyMatrix4(roomTransformGroup.matrixWorld);
      const worldTubeDir = localTubeDir.clone().applyQuaternion(roomTransformGroup.quaternion).normalize();

      let detCenterWorld = new THREE.Vector3();
      let detNormal = new THREE.Vector3(0, 0, 1);
      let realOidU = 0.24;

      // 2. Posicionar Mesa / Estativo / Detector pegado al máximo a la estructura sin intersecciones
      if (isTable) {
        const yExt = getPatientExtentAlongAxis(setupPivot, UP_Y, worldTarget, 0);
        // Pegar el tablero justo bajo la superficie más baja del paciente (~3 mm de holgura) para minimizar OID
        const tableTopY = yExt.min - 0.008;
        tableGroup.visible = true;
        tableGroup.position.set(0, tableTopY, 0);
        stepStoolGroup.visible = false;
        standGroup.visible = false;
        gridHelper.position.y = tableTopY - 1.81;

        if (isCrossTable) {
          // MODO CROSS-TABLE / RAYO HORIZONTAL (|rotación tubo| ≥ 60°):
          // El tubo jamás dispara desde abajo del tablero; el FPD se ubica VERTICAL sobre la mesa
          // pegado al costado opuesto del paciente inmovilizado.
          if (worldTubeDir.y < 0) {
            worldTubeDir.y = 0;
            worldTubeDir.normalize();
          }
          detNormal.set(worldTubeDir.x, 0, worldTubeDir.z);
          if (detNormal.lengthSq() < 1e-4) detNormal.set(1, 0, 0);
          detNormal.normalize();

          const patExt = getPatientExtentAlongAxis(setupPivot, detNormal, worldTarget, 0);
          const detPlaneOffset = patExt.min - 0.015;
          const denom = Math.max(0.32, worldTubeDir.dot(detNormal));
          const tDet = (detPlaneOffset - worldTarget.dot(detNormal)) / denom;
          detCenterWorld.copy(worldTarget).addScaledVector(worldTubeDir, tDet);
          // Apoyar el borde inferior del FPD vertical sobre la superficie del tablero (nunca atraviesa la mesa)
          const minCrossDetY = tableTopY + detCaseW / 2 + 0.012;
          if (detCenterWorld.y < minCrossDetY) detCenterWorld.y = minCrossDetY;
          detCenterWorld.z = Math.max(-1.65, Math.min(1.65, detCenterWorld.z));

          realOidU = Math.max(0.05, worldTarget.dot(detNormal) - detPlaneOffset);

          detGroup.position.copy(detCenterWorld);
          detGroup.up.set(0, 1, 0);
          detGroup.lookAt(detCenterWorld.clone().add(detNormal));

          // Columna vertical del estativo detrás del detector vertical Cross-Table
          const colDist = 1.15;
          wallstandColGroup.visible = true;
          wallstandColGroup.position.set(
            detCenterWorld.x - detNormal.x * colDist,
            gridHelper.position.y,
            detCenterWorld.z - detNormal.z * colDist
          );
          wallstandColGroup.rotation.set(0, Math.atan2(detNormal.x, detNormal.z), 0);
          wsCarriage.position.set(0, Math.max(0.45, Math.min(wsColH - 0.55, detCenterWorld.y - gridHelper.position.y)), 0);
          wsArm.scale.set(1, 1, colDist - detCaseD);
          wsArm.position.set(0, 0, (colDist - detCaseD) / 2);
        } else {
          // MODO CENITAL / OBLICUO EN MESA (|rotación tubo| < 60°):
          // Garantizar que el tubo siempre dispare desde arriba de la camilla (nunca rasante ni desde el suelo)
          if (worldTubeDir.y < 0.45) {
            worldTubeDir.y = 0.45;
            worldTubeDir.normalize();
          }
          // Detector GE 5136848-2 basculado 90° HORIZONTAL bajo el tablero radiolúcido de la mesa móvil
          const detPlaneY = tableTopY - 0.072;
          detNormal.set(0, 1, 0);
          const tDet = (detPlaneY - worldTarget.y) / Math.max(0.45, worldTubeDir.y);
          detCenterWorld.copy(worldTarget).addScaledVector(worldTubeDir, tDet);
          detCenterWorld.y = detPlaneY;
          detCenterWorld.x = Math.max(-0.45, Math.min(0.45, detCenterWorld.x));
          detCenterWorld.z = Math.max(-1.55, Math.min(1.55, detCenterWorld.z));

          realOidU = Math.max(0.05, worldTarget.y - detPlaneY);

          detGroup.position.copy(detCenterWorld);
          detGroup.up.set(0, 0, -1);
          detGroup.lookAt(detCenterWorld.clone().add(detNormal));

          // Columna del estativo al costado de la mesa móvil (como en foto real) con brazo horizontal bajo el tablero
          const colX = -1.42;
          const armReach = Math.max(0.55, detCenterWorld.x - colX - detCaseW / 2 + 0.06);
          wallstandColGroup.visible = true;
          wallstandColGroup.position.set(colX, gridHelper.position.y, detCenterWorld.z);
          wallstandColGroup.rotation.set(0, Math.PI / 2, 0);
          wsCarriage.position.set(0, Math.max(0.45, detCenterWorld.y - gridHelper.position.y - detCaseD / 2), 0);
          wsArm.scale.set(1, 0.55, armReach);
          wsArm.position.set(0, 0, armReach / 2);
        }
      } else {
        tableGroup.visible = false;

        // Mostrar escalón de 2 peldaños en radiografías de extremidad inferior de pie (paciente en último peldaño)
        const pid = (proj && proj.id) || "";
        const pph = (proj && proj.phantom) || "";
        const useStepStool =
          pid === "stitch-eeii" ||
          pid === "rodilla-ap" ||
          pid === "rodilla-rosenberg" ||
          pph === "long_legs_ap" ||
          pph === "knee_ap";

        stepStoolGroup.visible = useStepStool;
        if (useStepStool) {
          stepStoolGroup.position.set(0, -2.05, 0);
          stepStoolGroup.rotation.set(0, usePa ? Math.PI : 0, 0);
          gridHelper.position.y = -2.74;
        } else {
          gridHelper.position.y = -2.06;
        }

        // Detector estrictamente VERTICAL (normal horizontal en XZ, jamás inclinado por angulación del tubo)
        detNormal.set(worldTubeDir.x, 0, worldTubeDir.z);
        if (detNormal.lengthSq() < 1e-4) detNormal.set(0, 0, 1);
        detNormal.normalize();

        const patExt = getPatientExtentAlongAxis(setupPivot, detNormal, worldTarget, isIsolatedLimb ? 0.45 : 0);
        // Pegar el estativo lo más cerca posible de la estructura anatómica (~6 mm de margen) para no magnificar
        let detPlaneOffset = patExt.min - 0.015;

        // Aditamento GE Long-Length Patient Stand en modo Auto-Image Paste (pegado a la estructura sin atravesarla)
        standGroup.visible = isStitch;
        if (isStitch) {
          const standPanelOffset = patExt.min - 0.015;
          const extraShift = standPanelOffset - (-0.36);
          const standRotY = Math.atan2(detNormal.x, detNormal.z);
          standGroup.rotation.set(0, standRotY, 0);
          standGroup.position.set(
            detNormal.x * extraShift,
            useStepStool ? -0.68 : 0,
            detNormal.z * extraShift
          );
          // FPD del Wallstand inmediatamente detrás del panel acrílico del aditamento GE
          detPlaneOffset = standPanelOffset - 0.065;
        }

        const denom = Math.max(0.32, worldTubeDir.dot(detNormal));
        const tDet = (detPlaneOffset - worldTarget.dot(detNormal)) / denom;
        detCenterWorld.copy(worldTarget).addScaledVector(worldTubeDir, tDet);
        // Evitar que el borde inferior del detector atraviese el piso de la sala
        const minDetY = gridHelper.position.y + detCaseW / 2 + 0.05;
        if (detCenterWorld.y < minDetY) detCenterWorld.y = minDetY;

        realOidU = Math.max(0.05, worldTarget.dot(detNormal) - detPlaneOffset);

        detGroup.position.copy(detCenterWorld);
        detGroup.up.set(0, 1, 0);
        detGroup.lookAt(detCenterWorld.clone().add(detNormal));

        // Columna vertical del Estativo Mural Digital GE 5136848-2 detrás del detector
        const colDist = 1.12;
        wallstandColGroup.visible = !isIsolatedLimb;
        if (wallstandColGroup.visible) {
          wallstandColGroup.position.set(
            detCenterWorld.x - detNormal.x * colDist,
            gridHelper.position.y,
            detCenterWorld.z - detNormal.z * colDist
          );
          wallstandColGroup.rotation.set(0, Math.atan2(detNormal.x, detNormal.z), 0);
          wsCarriage.position.set(0, Math.max(0.45, Math.min(wsColH - 0.55, detCenterWorld.y - gridHelper.position.y)), 0);
          wsArm.scale.set(1, 1, colDist - detCaseD);
          wsArm.position.set(0, 0, (colDist - detCaseD) / 2);
        }
      }

      // Calcular OID real (cm) y factor de magnificación geométrica M = SID / (SID - OID)
      lastRealOidCm = Math.max(2, Math.min(45, realOidU * 41.5));
      lastMagFactor = sidCm / Math.max(20, sidCm - lastRealOidCm);
      const refSidCm = Math.max(80, Number(proj.sid) || 100);
      const refOidCm = preset.oidCm || 10;
      const refMag = refSidCm / Math.max(20, refSidCm - refOidCm);
      const magRatio = Math.max(0.82, Math.min(1.38, lastMagFactor / refMag));

      // Cámara DRR ortográfica reflejando la magnificación geométrica real (OID / SID)
      const span = preset.span / magRatio;
      const aspect = DRR_W / DRR_H;
      drrCam.left = -span * aspect;
      drrCam.right = span * aspect;
      drrCam.top = span;
      drrCam.bottom = -span;
      drrCam.updateProjectionMatrix();
      drrCam.position.set(tx + dir.x * dist, ty + dir.y * dist, tz + dir.z * dist);
      drrCam.lookAt(tx, ty, tz);

      // Marcos de los 3 segmentos solapados del Wallstand 41×41 cm en Stitching
      stitchFramesGroup.visible = isStitch;
      if (isStitch) {
        stitchFramesGroup.position.copy(detCenterWorld);
        stitchFramesGroup.quaternion.copy(detGroup.quaternion);
      }
      stitchSegFrames.forEach((f, idx) => {
        f.visible = isStitch;
        if (isStitch) {
          f.position.set(0, (1 - idx) * (FPD_SIZE_U * 0.78), 0.02);
        }
      });

      // 3. Posicionar Tubo OTS a distancia SID 1:1 exacta con límite físico estricto sobre piso/tablero
      const tubePosWorld = detCenterWorld.clone().addScaledVector(worldTubeDir, sidU);
      const minTubeY = isTable ? tableGroup.position.y + 0.14 : gridHelper.position.y + 0.65;
      if (tubePosWorld.y < minTubeY) {
        tubePosWorld.y = minTubeY;
        worldTubeDir.subVectors(tubePosWorld, detCenterWorld).normalize();
        tubePosWorld.copy(detCenterWorld).addScaledVector(worldTubeDir, sidU);
      }
      const safeUp = Math.abs(worldTubeDir.y) > 0.95
        ? new THREE.Vector3(0, 0, -1)
        : new THREE.Vector3(0, 1, 0);

      tubeGroup.position.copy(tubePosWorld);
      tubeGroup.up.copy(safeUp);
      tubeGroup.lookAt(tubePosWorld.clone().add(worldTubeDir));

      const colFaceWorld = tubePosWorld.clone().addScaledVector(worldTubeDir, -0.30);
      const beamMid = colFaceWorld.clone().add(detCenterWorld).multiplyScalar(0.5);
      const beamLen = Math.max(0.2, colFaceWorld.distanceTo(detCenterWorld));

      beamGroup.position.copy(beamMid);
      beamGroup.up.copy(safeUp);
      beamGroup.lookAt(colFaceWorld);
      beamMesh.scale.set(colW, isStitch ? fpdH * 0.95 : colH, beamLen);
      beamMesh.position.set(0, 0, 0);

      const rayPos = rayLine.geometry.attributes.position;
      rayPos.setXYZ(0, 0, 0, beamLen / 2);
      rayPos.setXYZ(1, 0, 0, -beamLen / 2);
      rayPos.needsUpdate = true;

      // 4. Encuadrar cámara orbital en plano general amplio mostrando paciente, estativo/mesa y tubo OTS a SID real
      const presetKey = (proj.id || "") + "|" + preset.label + "|" + activeMode;
      if (resetOrbit || presetKey !== lastPresetKey) {
        lastPresetKey = presetKey;
        const camAim = worldTarget.clone().addScaledVector(worldTubeDir, sidU * 0.24);
        controls.target.copy(camAim);
        const orbitDist = isStitch
          ? Math.max(5.8, sidU * 1.48, span * 4.4)
          : isTable
            ? Math.max(5.0, sidU * 1.75, span * 6.0)
            : Math.max(4.6, sidU * 1.48, span * 5.2);
        if (isTable) {
          setupCam.position.set(
            camAim.x + orbitDist * 0.80,
            camAim.y + orbitDist * 0.50,
            camAim.z + orbitDist * 0.62
          );
        } else {
          const sideVec = new THREE.Vector3(-detNormal.z, 0, detNormal.x).normalize();
          setupCam.position.set(
            camAim.x + sideVec.x * orbitDist * 0.84 + detNormal.x * orbitDist * 0.34,
            camAim.y + orbitDist * 0.20,
            camAim.z + sideVec.z * orbitDist * 0.84 + detNormal.z * orbitDist * 0.34
          );
        }
        controls.update();
      }
    }

    function renderDrrFrame(proj, optTech, simState) {
      const preset = getRegionPreset(proj);
      const optKvp = Math.max(40, Math.min(150, Number(optTech.kvp) || 75));
      const optMas = Math.max(0.25, Math.min(630, Number(optTech.mas) || 10));
      const optSid = Math.max(80, Number(proj.sid) || 100);

      const kvp = Math.max(40, Math.min(150, Number(simState.kvp) || optKvp));
      const mas = Math.max(0.25, Math.min(630, Number(simState.mas) || optMas));
      const sid = Math.max(80, Number(simState.sid) || optSid);
      const focusMm = Number(simState.focusMm) === 0.6 ? 0.6 : 1.2;
      const cuMm = Math.max(0, Math.min(0.3, Number(simState.cuMm) || 0));
      const bodyFactor = Math.max(0.72, Math.min(1.4, Number(simState.bodyFactor) || 1.0));
      const bodyRef = Math.max(0.72, Math.min(1.4, Number(simState.bodyRef) || 1.0));

      // 1. Física de exposición GE Optima XR646 (JEDI HF + FPD a-Si/CsI:Tl DQE 0.68)
      const kvpRatio = kvp / optKvp;
      const masRatio = mas / optMas;
      const sidRatio = optSid / sid;
      // Filtración adicional Cu (endurece el haz y reduce dosis incidente en detector)
      const cuAtten = Math.exp(-cuMm * 1.9 * (70 / kvp));
      // Atenuación adicional de tejido blando según contextura corporal gradual
      const softAtten = Math.exp(-1.65 * (bodyFactor - bodyRef) * (optKvp / kvp));

      const relExposure = Math.pow(kvpRatio, 4) * masRatio * Math.pow(sidRatio, 2) * softAtten * cuAtten;
      const doseUgy = XR646_TARGET_UGY * relExposure; // Objetivo 2.5–3.5 µGy => 3.0 µGy en técnica óptima
      const dei = doseUgy / XR646_TARGET_UGY;         // GE DEI ~1.0 objetivo
      const saturated = doseUgy >= XR646_SAT_UGY;     // Rango lineal 14-bit hasta ~50–80 µGy

      // 2. MTF / Penumbra geométrica real usando el OID físico medido en la escena 3D
      const oidCm = lastRealOidCm || (preset.oidCm || 10) * (0.75 + 0.25 * bodyFactor);
      const magFactor = lastMagFactor || sid / Math.max(20, sid - oidCm);
      const penumbraMm = focusMm * (oidCm / Math.max(20, sid - oidCm));
      const totalBlurMm = Math.sqrt(penumbraMm * penumbraMm + XR646_PITCH_MM * XR646_PITCH_MM);

      if (!modelLoaded) {
        drrOutCtx.fillStyle = "#050811";
        drrOutCtx.fillRect(0, 0, DRR_W, DRR_H);
        drrOutCtx.fillStyle = "#94a3b8";
        drrOutCtx.font = "600 13px system-ui, sans-serif";
        drrOutCtx.textAlign = "center";
        drrOutCtx.fillText("Cargando fantoma 3D GE Optima XR646...", DRR_W / 2, DRR_H / 2);
        drrOutCtx.textAlign = "left";
        return { relExposure, dei, doseUgy, penumbraMm, totalBlurMm, oidCm, magFactor, focusMm, cuMm, saturated };
      }

      // 3. Render WebGL de atenuación ósea acumulada
      xrayMaterial.uniforms.uBoneWeight.value = 0.26;
      drrRenderer.render(drrScene, drrCam);

      const gl = drrRenderer.getContext();
      gl.readPixels(0, 0, DRR_W, DRR_H, gl.RGBA, gl.UNSIGNED_BYTE, pixelBuf);

      // 4. Física Beer-Lambert + DQE 0.68 (ruido cuántico ~ sqrt(1 / (doseUgy * DQE)))
      //    + Rango dinámico lineal 14-bit hasta ~65 µGy + LUT Tissue Equalization WW/WL
      const beamHardening = 1 - cuMm * 0.35; // Cu endurece el haz => reduce contraste óseo levemente
      const muBone = 2.65 * Math.pow(optKvp / kvp, 1.35) * beamHardening;
      const gridStr = String((simState && simState.grid) || (proj && proj.grid) || "13:1");
      const gridScatterBase = gridStr === "None" ? (preset.oidCm >= 10 ? 11 : 2) : gridStr === "8:1" ? 4.5 : 0;
      const scatterVeil = Math.min(28, gridScatterBase + Math.max(0, (bodyFactor - 0.95) * 16));

      // Con DQE 0.68 (~45% menos mAs que CR), el ruido a DEI=1.0 es muy bajo y crece con 1/sqrt(mAs*DQE)
      const effectivePhotons = Math.max(0.08, (doseUgy / XR646_TARGET_UGY) * (XR646_DQE / 0.68));
      const noiseAmp = Math.min(46, 5.4 / Math.sqrt(effectivePhotons));
      const dst = outImgData.data;

      let seed =
        (Math.round(kvp * 10) * 73856093) ^
        (Math.round(mas * 100) * 19349663) ^
        (Math.round(sid) * 83492791);

      // Ecualización automática de ventana (GE Tissue Equalization) en 14-bit lineal:
      // Mantiene imagen legible en gran latitud, pero muestra ruido en subexposición y saturación > 65 µGy
      const lutPivot = Math.max(0.45, Math.min(8.5, XR646_TARGET_UGY * 0.36 * Math.pow(Math.max(0.35, dei), 0.55)));

      for (let y = 0; y < DRR_H; y += 1) {
        const srcRow = (DRR_H - 1 - y) * DRR_W * 4;
        const dstRow = y * DRR_W * 4;
        // En Stitching, modulación leve por segmento (mAs modulada + ecualización 14-bit)
        const segMod = preset.stitching ? (y < DRR_H * 0.33 ? 0.94 : y > DRR_H * 0.66 ? 1.06 : 1.0) : 1.0;

        for (let x = 0; x < DRR_W; x += 1) {
          const si = srcRow + x * 4;
          const di = dstRow + x * 4;

          const dBone = pixelBuf[si] / 255;
          const dSoft = dBone > 0.01 ? 0.22 * bodyFactor : 0.0;

          const atten = Math.exp(-(muBone * dBone + 0.55 * dSoft));
          // Señal lineal del detector en µGy, recortada en el techo de saturación (65 µGy)
          const rawSignalUgy = Math.min(XR646_SAT_UGY, doseUgy * segMod * atten);

          // LUT 14-bit WW/WL estilo Tissue Equalization (negativo radiográfico)
          const satClip = rawSignalUgy >= XR646_SAT_UGY * 0.98 ? 0.0 : 1 - rawSignalUgy / (rawSignalUgy + lutPivot);

          seed = (seed * 1664525 + 1013904223) | 0;
          const rand = (seed >>> 16) / 32768 - 1;
          const localNoise = rand * noiseAmp * (0.35 + 0.65 * (1 - atten));

          let gray = Math.round(satClip * (246 - scatterVeil) + scatterVeil * 0.5 + localNoise);
          if (gray < 4) gray = 4;
          if (gray > 250) gray = 250;

          dst[di] = Math.max(0, gray - 3);
          dst[di + 1] = gray;
          dst[di + 2] = Math.min(255, gray + 6);
          dst[di + 3] = 255;
        }
      }

      // 5. Aplicar desenfoque geométrico proporcional a penumbra + pitch 200 µm si supera umbral
      const blurPx = Math.max(0, Math.min(2.4, (totalBlurMm - 0.22) * 3.2)) * DRR_SCALE * 0.65;
      if (blurPx > 0.16) {
        blurCtx.putImageData(outImgData, 0, 0);
        drrOutCtx.save();
        drrOutCtx.filter = `blur(${blurPx.toFixed(2)}px)`;
        drrOutCtx.drawImage(blurCanvas, 0, 0);
        drrOutCtx.restore();
      } else {
        drrOutCtx.putImageData(outImgData, 0, 0);
      }

      // Viñeta de colimación
      const vig = drrOutCtx.createRadialGradient(DRR_W / 2, DRR_H / 2, DRR_H * 0.36, DRR_W / 2, DRR_H / 2, DRR_W * 0.62);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.42)");
      drrOutCtx.fillStyle = vig;
      drrOutCtx.fillRect(0, 0, DRR_W, DRR_H);

      // Overlays específicos de Long-Length Imaging (Auto-Image Paste / Stitching)
      if (preset.stitching) {
        drrOutCtx.save();
        drrOutCtx.strokeStyle = "rgba(56, 189, 248, 0.45)";
        drrOutCtx.setLineDash([5 * DRR_SCALE, 5 * DRR_SCALE]);
        drrOutCtx.lineWidth = DRR_SCALE;
        [0.33, 0.67].forEach((frac) => {
          const ly = Math.round(DRR_H * frac);
          drrOutCtx.beginPath();
          drrOutCtx.moveTo(42 * DRR_SCALE, ly);
          drrOutCtx.lineTo(DRR_W - 12 * DRR_SCALE, ly);
          drrOutCtx.stroke();
        });
        drrOutCtx.setLineDash([]);

        // Regla fiducial graduada en borde izquierdo (~120 cm)
        drrOutCtx.strokeStyle = "rgba(250, 204, 21, 0.78)";
        drrOutCtx.fillStyle = "rgba(250, 204, 21, 0.9)";
        drrOutCtx.lineWidth = 1.2 * DRR_SCALE;
        const rTop = 36 * DRR_SCALE;
        const rBot = DRR_H - 32 * DRR_SCALE;
        const rX = 28 * DRR_SCALE;
        drrOutCtx.beginPath();
        drrOutCtx.moveTo(rX, rTop);
        drrOutCtx.lineTo(rX, rBot);
        drrOutCtx.stroke();
        drrOutCtx.font = `600 ${Math.round(9 * DRR_SCALE)}px monospace`;
        for (let cm = 0; cm <= 120; cm += 20) {
          const ty = rTop + (cm / 120) * (rBot - rTop);
          drrOutCtx.beginPath();
          drrOutCtx.moveTo(22 * DRR_SCALE, ty);
          drrOutCtx.lineTo(34 * DRR_SCALE, ty);
          drrOutCtx.stroke();
          drrOutCtx.fillText(String(cm), 4 * DRR_SCALE, ty + 3 * DRR_SCALE);
        }

        // Etiquetas de segmentos 1, 2, 3 con mAs modulados por segmento
        const segs = Array.isArray(simState && simState.segmentMas)
          ? simState.segmentMas
          : Array.isArray(proj && proj.segmentMas)
            ? proj.segmentMas
            : null;
        drrOutCtx.fillStyle = "rgba(56, 189, 248, 0.88)";
        drrOutCtx.font = `700 ${Math.round(9.5 * DRR_SCALE)}px monospace`;
        drrOutCtx.textAlign = "right";
        drrOutCtx.fillText(
          segs ? `SEG 1 (OTS+) · ${segs[0]} mAs` : "SEG 1 (OTS+)",
          DRR_W - 10 * DRR_SCALE,
          48 * DRR_SCALE
        );
        drrOutCtx.fillText(
          segs ? `SEG 2 (0°) · ${segs[1]} mAs` : "SEG 2 (0°)",
          DRR_W - 10 * DRR_SCALE,
          Math.round(DRR_H * 0.52)
        );
        drrOutCtx.fillText(
          segs ? `SEG 3 (OTS-) · ${segs[2]} mAs` : "SEG 3 (OTS-)",
          DRR_W - 10 * DRR_SCALE,
          Math.round(DRR_H * 0.84)
        );
        drrOutCtx.textAlign = "left";
        drrOutCtx.restore();
      }

      // Marca de plomo "D"
      drrOutCtx.fillStyle = "#facc15";
      drrOutCtx.font = `bold ${Math.round(16 * DRR_SCALE)}px system-ui, sans-serif`;
      drrOutCtx.fillText("D", (preset.stitching ? 42 : 14) * DRR_SCALE, 24 * DRR_SCALE);

      // Datos técnicos estilo consola GE Optima XR646 (Incidencia, AEC, DEI, µGy, foco, Cu)
      const xrMode = (simState && simState.mode) || (proj && proj.mode) || "Wallstand";
      const incTag = (simState && simState.incidence) || (preset.pa ? "PA" : "AP");
      const aecTag =
        xrMode === "Table_Free"
          ? "MANUAL"
          : simState && simState.aecActive && Array.isArray(simState.aecChambers) && simState.aecChambers.length
            ? "AEC[" + simState.aecChambers.join("+") + "]"
            : "MANUAL";
      drrOutCtx.fillStyle = "rgba(148, 163, 184, 0.84)";
      drrOutCtx.font = `600 ${Math.round(9.0 * DRR_SCALE)}px monospace`;
      drrOutCtx.fillText(
        `XR646 · ${incTag} · ${aecTag} · DEI ${dei.toFixed(2)} · Mag ${magFactor.toFixed(2)}×`,
        12 * DRR_SCALE,
        DRR_H - 10 * DRR_SCALE
      );

      drrOutCtx.fillStyle = "rgba(226, 232, 240, 0.92)";
      drrOutCtx.font = `600 ${Math.round(10.0 * DRR_SCALE)}px monospace`;
      drrOutCtx.textAlign = "right";
      drrOutCtx.fillText(
        `${kvp} kVp · ${mas} mAs${cuMm > 0 ? " · " + cuMm + "Cu" : ""} · ${sid} cm`,
        DRR_W - 12 * DRR_SCALE,
        DRR_H - 10 * DRR_SCALE
      );
      drrOutCtx.textAlign = "left";

      return { relExposure, dei, doseUgy, penumbraMm, totalBlurMm, oidCm, magFactor, focusMm, cuMm, saturated };
    }

    function animate() {
      if (destroyed) return;
      rafId = global.requestAnimationFrame(animate);
      controls.update();
      setupRenderer.render(setupScene, setupCam);
    }
    animate();

    // Cargar esqueleto 3D y construir su contorno corporal articulado 1:1
    loadSkeletonOnce()
      .then((origScene) => {
        if (destroyed) return;

        setupRig = buildArticulatedRig(THREE, origScene, bone3DMat);
        phantomShell = attachPhantomBodyShell(THREE, setupRig);
        setupSkelWrap.add(setupRig.root);

        drrRig = buildArticulatedRig(THREE, origScene, xrayMaterial);
        drrSkelWrap.add(drrRig.root);

        modelLoaded = true;
        loadingBadge.classList.add("hidden");

        if (currentProj && currentOpt && currentSim) {
          positionRigAndCameras(currentProj, currentSim, true);
          renderDrrFrame(currentProj, currentOpt, currentSim);
        }
      })
      .catch(() => {
        if (destroyed) return;
        loadingBadge.textContent = "No se pudo cargar el modelo 3D.";
      });

    return {
      update(proj, optTech, simState) {
        currentProj = proj;
        currentOpt = optTech;
        currentSim = simState;
        positionRigAndCameras(proj, simState, false);
        return renderDrrFrame(proj, optTech, simState);
      },
      destroy() {
        destroyed = true;
        if (rafId) global.cancelAnimationFrame(rafId);
        if (resizeObs) resizeObs.disconnect();
        if (phantomShell && phantomShell.shellMat) phantomShell.shellMat.dispose();
        controls.dispose();
        setupRenderer.dispose();
        drrRenderer.dispose();
        xrayMaterial.dispose();
        bone3DMat.dispose();
      }
    };
  }

  global.Rayos3D = Object.freeze({ createEngine });
})(window);
