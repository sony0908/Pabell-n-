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
  const BODY_URL = "/assets/models/body_contour.glb";
  const DRR_W = 440;
  const DRR_H = 330;

  let sharedModelPromise = null;
  let sharedModelScene = null;
  let sharedBodyPromise = null;
  let sharedBodyData = null;

  // Coordenadas calibradas sobre skeleton.glb (4.10 u ≈ 170 cm => 1 u ≈ 41.5 cm)
  // Chasis reales en unidades 3D: 35×43 cm = 0.84×1.02 | 24×30 cm = 0.56×0.70 | 18×24 cm = 0.44×0.56
  function getRegionPreset(proj) {
    const id = (proj && proj.id) || "";
    const ph = (proj && proj.phantom) || "chest_pa";

    if (id === "cervical-ap") {
      return { target: [0, 1.54, -0.09], span: 0.28, azim: 0, elev: -15, pa: false, detW: 0.56, detH: 0.70, detDist: 0.28, label: "Columna Cervical AP" };
    }
    if (id === "cervical-lat") {
      return { target: [0, 1.54, -0.09], span: 0.28, azim: 90, elev: 0, pa: false, detW: 0.56, detH: 0.70, detDist: 0.48, label: "Columna Cervical Lateral" };
    }
    if (id === "lumbar-ap") {
      return { target: [0, 0.44, -0.08], span: 0.44, azim: 0, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.36, label: "Columna Lumbar AP" };
    }
    if (id === "lumbar-lat") {
      return { target: [0, 0.44, -0.08], span: 0.44, azim: 90, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.48, label: "Columna Lumbar Lateral" };
    }
    if (id === "codo-ped") {
      // Hombro derecho abducido -36° + codo flexionado 90° => codo despejado en (-0.94, 0.76, -0.07)
      return { target: [-0.94, 0.76, -0.04], span: 0.28, azim: -90, elev: 0, pa: false, detW: 0.44, detH: 0.56, detDist: 0.16, label: "Codo Lateral 90°" };
    }

    switch (ph) {
      case "chest_pa":
        return {
          target: [0, 1.06, -0.02],
          span: 0.62,
          azim: 0,
          elev: 0,
          pa: id === "torax-pa",
          detW: 0.84,
          detH: 1.02,
          detDist: 0.36,
          label: id === "torax-pa" ? "Tórax PA" : "Tórax AP"
        };
      case "chest_lat":
        return { target: [0, 1.06, -0.02], span: 0.62, azim: 90, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.48, label: "Tórax Lateral Izq." };
      case "abdomen":
        return { target: [0, 0.48, -0.04], span: 0.68, azim: 0, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.36, label: "Abdomen" };
      case "spine_ap":
        return { target: [0, 0.44, -0.08], span: 0.44, azim: 0, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.36, label: "Columna AP" };
      case "spine_lat":
        return { target: [0, 0.44, -0.08], span: 0.44, azim: 90, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.48, label: "Columna Lateral" };
      case "pelvis":
        return { target: [0, 0.08, -0.07], span: 0.48, azim: 0, elev: 0, pa: false, detW: 1.02, detH: 0.84, detDist: 0.36, label: "Pelvis AP" };
      case "shoulder":
        return { target: [-0.36, 1.22, -0.07], span: 0.36, azim: 0, elev: 0, pa: false, detW: 0.70, detH: 0.56, detDist: 0.34, label: "Hombro AP" };
      case "hand":
        return { target: [-0.66, -0.1, 0.03], span: 0.28, azim: 0, elev: 0, pa: true, detW: 0.46, detH: 0.58, detDist: 0.16, label: "Mano / Muñeca" };
      case "knee_ap":
        return { target: [-0.21, -1.03, -0.08], span: 0.32, azim: 0, elev: 0, pa: false, detW: 0.56, detH: 0.70, detDist: 0.22, label: "Rodilla AP" };
      case "knee_lat":
        return { target: [-0.21, -1.03, -0.08], span: 0.32, azim: -90, elev: -5, pa: false, detW: 0.56, detH: 0.70, detDist: 0.16, label: "Rodilla Lateral" };
      case "ankle":
        return { target: [-0.19, -1.88, -0.1], span: 0.26, azim: -15, elev: 0, pa: false, detW: 0.54, detH: 0.66, detDist: 0.20, label: "Tobillo Mortaja (15° RI)" };
      case "foot":
        return { target: [-0.23, -1.96, 0.04], span: 0.28, azim: 0, elev: 62, pa: false, detW: 0.54, detH: 0.66, detDist: 0.16, label: "Pie Dorsoplantar" };
      case "skull":
        return { target: [0, 1.84, -0.02], span: 0.3, azim: 0, elev: -28, pa: true, detW: 0.58, detH: 0.70, detDist: 0.28, label: "Cráneo / CPN Waters" };
      default:
        return { target: [0, 1.04, -0.02], span: 0.62, azim: 0, elev: 0, pa: false, detW: 0.84, detH: 1.02, detDist: 0.36, label: "Región" };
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

  function loadBodyContourOnce() {
    if (sharedBodyData) return Promise.resolve(sharedBodyData);
    if (sharedBodyPromise) return sharedBodyPromise;

    const { THREE, GLTFLoader } = global.THREE_LIB;
    const loader = new GLTFLoader();
    sharedBodyPromise = new Promise((resolve, reject) => {
      loader.load(
        BODY_URL,
        (gltf) => {
          const scene = gltf.scene;
          const bones = {};
          const restQuats = {};
          const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0c4a6e,
            emissiveIntensity: 0.35,
            transparent: true,
            opacity: 0.22,
            roughness: 0.4,
            metalness: 0.05,
            depthWrite: false,
            side: THREE.FrontSide
          });

          scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.material = bodyMat;
              obj.renderOrder = 2;
            }
            if (obj.isBone && obj.name) {
              bones[obj.name] = obj;
              restQuats[obj.name] = obj.quaternion.clone();
            }
          });

          // Normalizar altura exactamente a skeleton.glb (4.10 u, pies en -2.05)
          const box = new THREE.Box3().setFromObject(scene);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const baseScale = size.y > 0.1 ? 4.12 / size.y : 2.12;

          sharedBodyData = { scene, bones, restQuats, baseScale, centerY: center.y, bodyMat };
          resolve(sharedBodyData);
        },
        undefined,
        (err) => {
          sharedBodyPromise = null;
          reject(err);
        }
      );
    });
    return sharedBodyPromise;
  }

  function applyBodyHabitusAndPose(THREE, bodyHolder, bodyData, proj, simState) {
    if (!bodyHolder || !bodyData) return;
    const { bones, restQuats, baseScale, centerY } = bodyData;
    const bodyFactor = Math.max(0.72, Math.min(1.4, Number(simState && simState.bodyFactor) || 1.0));

    // Escala gradual de contextura: conserva altura (Y) y ensancha/adelgaza X y Z (AP/lateral)
    const sx = baseScale * (0.58 + 0.42 * bodyFactor);
    const sz = baseScale * (0.42 + 0.58 * bodyFactor);
    bodyHolder.scale.set(sx, baseScale, sz);
    bodyHolder.position.set(0, -centerY * baseScale, -0.07);

    // Restaurar todos los huesos del contorno a su pose base antes de aplicar ángulos
    Object.keys(restQuats).forEach((k) => {
      if (bones[k]) bones[k].quaternion.copy(restQuats[k]);
    });

    const rotBone = (name, rxDeg, ryDeg, rzDeg) => {
      const bn = bones[name];
      if (!bn) return;
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler((rxDeg * Math.PI) / 180, (ryDeg * Math.PI) / 180, (rzDeg * Math.PI) / 180, "XYZ")
      );
      bn.quaternion.multiply(q);
    };

    const ph = (proj && proj.phantom) || "chest_pa";
    const id = (proj && proj.id) || "";

    // Bajar los brazos desde la T-pose original del mesh CC0 hacia los costados del cuerpo
    if (ph === "chest_lat") {
      // Brazos arriba sobre la cabeza en Tórax Lateral
      rotBone("upper_arm.L", 0, 0, -52);
      rotBone("upper_arm.R", 0, 0, 52);
    } else if (id === "codo-ped") {
      // Brazo derecho abducido 36° + antebrazo flexionado 90°
      rotBone("upper_arm.L", 0, 0, 68);
      rotBone("upper_arm.R", 0, 0, -34);
      rotBone("forearm.R", -82, 0, 0);
    } else if (ph === "chest_pa") {
      // Brazos ligeramente separados
      rotBone("upper_arm.L", 0, 0, 56);
      rotBone("upper_arm.R", 0, 0, -56);
    } else {
      // Brazos relajados al costado del cuerpo
      rotBone("upper_arm.L", 0, 0, 68);
      rotBone("upper_arm.R", 0, 0, -68);
    }

    if (ph === "knee_lat") {
      rotBone("shin.R", 25, 0, 0);
      rotBone("thigh.L", -14, 0, 18);
    } else if (ph === "knee_ap" || ph === "ankle" || ph === "foot") {
      rotBone("thigh.L", 0, 0, 10);
    }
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

    return { root, entries, joints: { rShoulder, lShoulder, rElbow, rKnee, lHip } };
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
    } else if (ph === "chest_pa") {
      // Separar ligeramente brazos hacia afuera despejando campos pulmonares
      rShoulder.rotation.z = (-16 * Math.PI) / 180;
      lShoulder.rotation.z = (16 * Math.PI) / 180;
    } else if (id === "codo-ped") {
      // Abducir brazo derecho fuera del tórax y flexionar codo a 90° exactos
      rShoulder.rotation.z = (-36 * Math.PI) / 180;
      rElbow.rotation.x = (-90 * Math.PI) / 180;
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
    setupRenderer.setSize(400, 300, false);
    setupRenderer.setClearColor(0x070c18, 1);

    const setupScene = new THREE.Scene();
    const setupCam = new THREE.PerspectiveCamera(36, 4 / 3, 0.05, 30);
    setupCam.position.set(1.1, 1.35, 1.75);

    const controls = new OrbitControls(setupCam, setupCanvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.35;
    controls.maxDistance = 6.5;

    // Iluminación clínica limpia
    setupScene.add(new THREE.AmbientLight(0xdbeafe, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(2.5, 3.5, 3.0);
    setupScene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-2.5, 1.0, -2.5);
    setupScene.add(rimLight);

    // Piso sutil de sala RX
    const gridHelper = new THREE.GridHelper(3.4, 14, 0x334155, 0x132038);
    gridHelper.position.y = -2.06;
    setupScene.add(gridHelper);

    // Grupo del esqueleto en vista 3D (pivoteado en la región activa para rotar limpio)
    const setupPivot = new THREE.Group();
    const setupSkelWrap = new THREE.Group();
    setupPivot.add(setupSkelWrap);
    setupScene.add(setupPivot);

    // Rig visual del Tubo RX + Haz colimado + Detector/Bucky
    const rigGroup = new THREE.Group();
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.5 });
    const colMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.2 });
    const tubeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.24), tubeMat);
    const collimator = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.06), colMat);
    collimator.position.z = -0.14;
    const tubeGroup = new THREE.Group();
    tubeGroup.add(tubeHousing);
    tubeGroup.add(collimator);
    rigGroup.add(tubeGroup);

    // Pirámide rectangular unitaria (base 1×1 en z=-0.5, vértice en z=+0.5 hacia el tubo)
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
    rigGroup.add(beamMesh);

    // Línea del rayo central (actualizada dinámicamente entre colimador y detector)
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1)
    ]);
    const rayLine = new THREE.Line(
      rayGeo,
      new THREE.LineBasicMaterial({ color: 0xfacc15 })
    );
    rigGroup.add(rayLine);

    // Detector / Bucky unitario 1×1 (escalado por detW × detH reales)
    const detMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 0.025),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x065f46, emissiveIntensity: 0.65, roughness: 0.45 })
    );
    const detFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 0.028)),
      new THREE.LineBasicMaterial({ color: 0x10b981 })
    );
    const detGroup = new THREE.Group();
    detGroup.add(detMesh);
    detGroup.add(detFrame);
    rigGroup.add(detGroup);
    setupScene.add(rigGroup);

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

    // Contenedor para el contorno corporal 3D translúcido (contextura gradual)
    const bodyHolder = new THREE.Group();
    setupSkelWrap.add(bodyHolder);

    function positionRigAndCameras(proj, simState, resetOrbit) {
      applyPoseAndIsolation(setupRig, proj, false);
      applyPoseAndIsolation(drrRig, proj, true);
      applyBodyHabitusAndPose(THREE, bodyHolder, sharedBodyData, proj, simState);

      const preset = getRegionPreset(proj);
      const tx = preset.target[0];
      const ty = preset.target[1];
      const tz = preset.target[2];

      // Pivotear ambos esqueletos en el centro anatómico de la región
      setupPivot.position.set(tx, ty, tz);
      setupSkelWrap.position.set(-tx, -ty, -tz);
      drrPivot.position.set(tx, ty, tz);
      drrSkelWrap.position.set(-tx, -ty, -tz);

      // Rotación del fantoma (slider de rotación del usuario)
      const rotRad = ((Number(simState.rotation) || 0) * Math.PI) / 180;
      setupPivot.rotation.set(0, rotRad, 0);
      drrPivot.rotation.set(0, rotRad, 0);

      // Dirección del haz (azimut + elevación por proyección + angulación del RC)
      const azimDeg = preset.azim;
      const rcAngle = Number(proj.angle) || 0;
      const elevDeg = preset.elev + (preset.elev === 0 ? -rcAngle * 0.65 : 0);

      const azRad = (azimDeg * Math.PI) / 180;
      const elRad = (elevDeg * Math.PI) / 180;
      const dist = 2.6;

      // Vector unitario hacia la cámara DRR (lado del tubo en AP; en PA invertimos tubo en 3D)
      const dir = new THREE.Vector3(
        Math.sin(azRad) * Math.cos(elRad),
        Math.sin(elRad),
        Math.cos(azRad) * Math.cos(elRad)
      ).normalize();

      // Cámara DRR ortográfica encuadrada exactamente en la región
      const span = preset.span;
      const aspect = DRR_W / DRR_H;
      drrCam.left = -span * aspect;
      drrCam.right = span * aspect;
      drrCam.top = span;
      drrCam.bottom = -span;
      drrCam.updateProjectionMatrix();
      drrCam.position.set(tx + dir.x * dist, ty + dir.y * dist, tz + dir.z * dist);
      drrCam.lookAt(tx, ty, tz);

      // Posicionar rig 3D (tubo + haz + detector) adaptando holgura a la contextura corporal
      const bodyFactor = Math.max(0.72, Math.min(1.4, Number(simState && simState.bodyFactor) || 1.0));
      const sidCm = Math.max(80, Number(simState.sid) || 100);
      const detDist = (preset.detDist || 0.36) * (0.72 + 0.28 * bodyFactor);
      const detW = preset.detW || 0.7;
      const detH = preset.detH || 0.85;
      const tubeDir = preset.pa ? dir.clone().negate() : dir.clone();
      const tubeDist = Math.max(0.75, (sidCm / 100) * 1.15 - detDist + 0.14);

      rigGroup.position.set(tx, ty, tz);
      rigGroup.lookAt(tx + tubeDir.x, ty + tubeDir.y, tz + tubeDir.z);

      tubeGroup.position.set(0, 0, tubeDist);
      detGroup.position.set(0, 0, -detDist);
      detGroup.scale.set(detW, detH, 1);

      const beamStartZ = tubeDist - 0.14;
      const beamEndZ = -detDist + 0.015;
      const totalBeamLen = Math.max(0.2, beamStartZ - beamEndZ);
      beamMesh.scale.set(detW, detH, totalBeamLen);
      beamMesh.position.set(0, 0, (beamStartZ + beamEndZ) / 2);

      // Actualizar línea del rayo central entre colimador y detector
      const rayPos = rayLine.geometry.attributes.position;
      rayPos.setXYZ(0, 0, 0, beamStartZ);
      rayPos.setXYZ(1, 0, 0, beamEndZ);
      rayPos.needsUpdate = true;

      // Encuadrar cámara orbital solo al cambiar de proyección
      const presetKey = (proj.id || "") + "|" + preset.label;
      if (resetOrbit || presetKey !== lastPresetKey) {
        lastPresetKey = presetKey;
        controls.target.set(tx, ty, tz);
        const orbitDist = Math.max(1.15, span * 3.35);
        setupCam.position.set(
          tx + tubeDir.x * orbitDist * 0.62 + 0.58 * orbitDist,
          ty + 0.28 * orbitDist,
          tz + tubeDir.z * orbitDist * 0.72 + 0.22 * orbitDist
        );
        controls.update();
      }
    }

    function renderDrrFrame(proj, optTech, simState) {
      const optKvp = Math.max(35, Number(optTech.kvp) || 70);
      const optMas = Math.max(0.5, Number(optTech.mas) || 10);
      const optSid = Math.max(60, Number(proj.sid) || 100);

      const kvp = Math.max(35, Number(simState.kvp) || optKvp);
      const mas = Math.max(0.2, Number(simState.mas) || optMas);
      const sid = Math.max(60, Number(simState.sid) || optSid);
      const bodyFactor = Math.max(0.72, Math.min(1.4, Number(simState.bodyFactor) || 1.0));
      const bodyRef = Math.max(0.72, Math.min(1.4, Number(simState.bodyRef) || 1.0));

      const kvpRatio = kvp / optKvp;
      const masRatio = mas / optMas;
      const sidRatio = optSid / sid;
      // Atenuación adicional de tejido blando según diferencia gradual de contextura corporal
      const softAtten = Math.exp(-1.65 * (bodyFactor - bodyRef) * (optKvp / kvp));
      const relExposure = Math.pow(kvpRatio, 4) * masRatio * Math.pow(sidRatio, 2) * softAtten;
      const ei = Math.round(350 * relExposure);

      if (!modelLoaded) {
        // Estado de carga limpio mientras llega skeleton.glb
        drrOutCtx.fillStyle = "#050811";
        drrOutCtx.fillRect(0, 0, DRR_W, DRR_H);
        drrOutCtx.fillStyle = "#94a3b8";
        drrOutCtx.font = "600 13px system-ui, sans-serif";
        drrOutCtx.textAlign = "center";
        drrOutCtx.fillText("Cargando fantoma 3D anatómico...", DRR_W / 2, DRR_H / 2);
        drrOutCtx.textAlign = "left";
        return { relExposure, ei };
      }

      // Render WebGL de densidad ósea acumulada
      xrayMaterial.uniforms.uBoneWeight.value = 0.26;
      drrRenderer.render(drrScene, drrCam);

      const gl = drrRenderer.getContext();
      gl.readPixels(0, 0, DRR_W, DRR_H, gl.RGBA, gl.UNSIGNED_BYTE, pixelBuf);

      // Post-proceso Beer-Lambert + contraste por kVp + dispersión Compton por espesor + ruido cuántico
      const muBone = 2.65 * Math.pow(optKvp / kvp, 1.35);
      const scatterVeil = Math.max(0, (bodyFactor - 0.95) * 18);
      const photonFactor = Math.max(0.12, relExposure);
      const noiseAmp = Math.min(44, 7.2 / Math.sqrt(photonFactor));
      const dst = outImgData.data;

      let seed =
        (Math.round(kvp * 10) * 73856093) ^
        (Math.round(mas * 10) * 19349663) ^
        (Math.round(sid) * 83492791);

      // readPixels viene invertido verticalmente (y=0 abajo)
      for (let y = 0; y < DRR_H; y += 1) {
        const srcRow = (DRR_H - 1 - y) * DRR_W * 4;
        const dstRow = y * DRR_W * 4;
        for (let x = 0; x < DRR_W; x += 1) {
          const si = srcRow + x * 4;
          const di = dstRow + x * 4;

          const dBone = pixelBuf[si] / 255;
          const dSoft = dBone > 0.01 ? 0.22 * bodyFactor : 0.0;

          const atten = Math.exp(-(muBone * dBone + 0.55 * dSoft));
          const transmitted = relExposure * atten;

          // Negativo radiográfico digital con curva S suave + velo Compton en pacientes robustos
          const norm = 1 - transmitted / (transmitted + 0.36);

          seed = (seed * 1664525 + 1013904223) | 0;
          const rand = (seed >>> 16) / 32768 - 1;
          const localNoise = rand * noiseAmp * (0.35 + 0.65 * (1 - atten));

          let gray = Math.round(norm * (246 - scatterVeil) + scatterVeil * 0.55 + localNoise);
          if (gray < 4) gray = 4;
          if (gray > 250) gray = 250;

          dst[di] = Math.max(0, gray - 3);
          dst[di + 1] = gray;
          dst[di + 2] = Math.min(255, gray + 6);
          dst[di + 3] = 255;
        }
      }

      drrOutCtx.putImageData(outImgData, 0, 0);

      // Viñeta de colimación
      const vig = drrOutCtx.createRadialGradient(DRR_W / 2, DRR_H / 2, DRR_H * 0.36, DRR_W / 2, DRR_H / 2, DRR_W * 0.62);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.44)");
      drrOutCtx.fillStyle = vig;
      drrOutCtx.fillRect(0, 0, DRR_W, DRR_H);

      // Marca de plomo "D"
      drrOutCtx.fillStyle = "#facc15";
      drrOutCtx.font = "bold 16px system-ui, sans-serif";
      drrOutCtx.fillText("D", 14, 24);

      // Datos técnicos estilo PACS + atribución discreta
      drrOutCtx.fillStyle = "rgba(148, 163, 184, 0.72)";
      drrOutCtx.font = "500 9.5px system-ui, sans-serif";
      drrOutCtx.fillText("DRR 3D · BodyParts3D (CC BY-SA)", 12, DRR_H - 10);

      drrOutCtx.fillStyle = "rgba(226, 232, 240, 0.88)";
      drrOutCtx.font = "600 11px monospace";
      drrOutCtx.textAlign = "right";
      drrOutCtx.fillText(
        `${kvp} kVp · ${mas} mAs · ${sid} cm · ${Math.round(bodyFactor * 100)}%`,
        DRR_W - 12,
        DRR_H - 10
      );
      drrOutCtx.textAlign = "left";

      return { relExposure, ei };
    }

    function animate() {
      if (destroyed) return;
      rafId = global.requestAnimationFrame(animate);
      controls.update();
      setupRenderer.render(setupScene, setupCam);
    }
    animate();

    // Cargar esqueleto 3D + contorno corporal CC0
    loadSkeletonOnce()
      .then((origScene) => {
        if (destroyed) return;

        setupRig = buildArticulatedRig(THREE, origScene, bone3DMat);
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

    loadBodyContourOnce()
      .then((bodyData) => {
        if (destroyed) return;
        bodyHolder.add(bodyData.scene);
        if (currentProj && currentSim) {
          applyBodyHabitusAndPose(THREE, bodyHolder, bodyData, currentProj, currentSim);
        }
      })
      .catch(() => {
        // Silencioso: el esqueleto 3D sigue funcionando si fallara el contorno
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
