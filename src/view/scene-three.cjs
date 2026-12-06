(function (root, factory) {
  const network = typeof module === 'object' && module.exports
    ? require('../model/network.cjs')
    : root.GasPlan3D.network;
  const sourceAssembly = typeof module === 'object' && module.exports
    ? require('../model/source-assembly.cjs')
    : root.GasPlan3D.sourceAssembly;
  const fittingCatalog = typeof module === 'object' && module.exports
    ? require('../model/fitting-catalog.cjs')
    : root.GasPlan3D.fittingCatalog;
  const regulatorModel = typeof module === 'object' && module.exports ? null : root.GasPlan3D?.regulatorModel;
  const createThreeScene = options => factory(
    root.THREE,
    network,
    sourceAssembly,
    options.regulatorModel || regulatorModel,
    options,
    fittingCatalog
  );
  if (typeof module === 'object' && module.exports) module.exports = createThreeScene;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.view ??= {};
    root.GasPlan3D.view.createThreeScene = createThreeScene;
  }
})(globalThis, function (THREE, network, sourceAssemblyApi, regulatorModel, options, fittingCatalog) {
  'use strict';
  if (!THREE || typeof THREE.WebGLRenderer !== 'function') {
    throw Error('Three.js no está disponible en este entorno');
  }

  const {
    getProject,
    getSimulation,
    getSelected,
    getSelectedSubsegment = () => null,
    getPage,
    onSelect,
    onBackgroundClick = () => {},
    pressureStatus = () => 'yellow',
    applianceName,
    diaLabel,
    isNavigationLocked = () => false
  } = options;
  const { directions, teeCount } = network;
  const $ = id => document.getElementById(id);
  const format = (n, k = 1) => Number(n).toLocaleString('es-CL', { minimumFractionDigits: k, maximumFractionDigits: k });

  const REGULATOR_HEIGHT_M = 0.16;
  const MAX_CAMERA_ZOOM = 16;
  const DEFAULT_CAMERA = { yaw: -0.64, pitch: 0.68, zoom: 1, target: null };

  const canvas = $('scene');
  const labelsHost = $('sceneLabels');

  let cameraState = { ...DEFAULT_CAMERA };
  let sourceCylindersVisible = true;
  let modelLabelsVisible = true;

  let data = null;
  let cache = null;
  let selected = null;
  let selectedSubsegment = null;
  let page = 'modelo';

  let cw = 320;
  let ch = 240;
  let sceneCen = new THREE.Vector3(0, 0, 0);
  let currentFloor = 0;
  let fitSpanY = 4;
  let currentPoints = [[0, 0, 0]];
  let lastBuildKey = '';
  let pickables = [];
  let labelAnchors = [];

  let regulatorData = null;
  let regulatorBufferGeo = null;
  let regulatorLoading = false;
  let regulatorFailed = false;

  // Renderizador WebGL PBR (activar ColorManagement para colores sRGB reales igual que Three moderno)
  if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#142527');

  // Entorno PBR procedural de estudio (sin archivos HDR externos)
  (function setupStudioEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#192c2e');
    const panels = [
      { pos: [0, 8, 0], rot: [Math.PI / 2, 0, 0], size: [14, 14], color: '#fff8ee', intensity: 1.6 },
      { pos: [-8, 3, 6], rot: [0, Math.PI / 3, 0], size: [10, 8], color: '#e8f6ff', intensity: 1.1 },
      { pos: [8, 2, -6], rot: [0, -Math.PI * 0.75, 0], size: [10, 8], color: '#ffe8c7', intensity: 0.75 },
      { pos: [0, -6, 0], rot: [-Math.PI / 2, 0, 0], size: [16, 16], color: '#22383a', intensity: 0.45 }
    ];
    const tmpGeos = [];
    const tmpMats = [];
    for (const p of panels) {
      const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.intensity), side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...p.pos);
      mesh.rotation.set(...p.rot);
      envScene.add(mesh);
      tmpGeos.push(geo);
      tmpMats.push(mat);
    }
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    for (const geo of tmpGeos) geo.dispose();
    for (const mat of tmpMats) mat.dispose();
    pmrem.dispose();
  })();

  const hemiLight = new THREE.HemisphereLight('#d6eff4', '#1a2b2d', 0.55);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff6e8', 1.85);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1536, 1536);
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const fillLight = new THREE.DirectionalLight('#86d1e0', 0.55);
  fillLight.position.set(10, 5, -9);
  scene.add(fillLight);

  const cam = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.05, 180);

  // Materiales compartidos reutilizables
  function createValveBrassTexture() {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g2 = c.getContext('2d');
    if (!g2) return null;
    const grad = g2.createLinearGradient(0, 0, 128, 0);
    grad.addColorStop(0, '#c29234');
    grad.addColorStop(0.35, '#e8bf62');
    grad.addColorStop(0.68, '#d4a23d');
    grad.addColorStop(1, '#b58429');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 128, 128);
    // Patrón de micro-orificios escalonados característico del vástago de válvula
    g2.fillStyle = '#2c1e07';
    const rows = [22, 42, 62, 82, 102];
    rows.forEach((y, rIdx) => {
      const offset = (rIdx % 2) * 16;
      for (let x = 10 + offset; x < 126; x += 32) {
        g2.beginPath();
        g2.arc(x, y, 4.2, 0, Math.PI * 2);
        g2.fill();
      }
    });
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(2, 1);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }
  const valvePerforatedTex = createValveBrassTexture();

  const MAT = {
    steelBase: new THREE.MeshStandardMaterial({ color: '#3a444a', roughness: 0.55, metalness: 0.72 }),
    baseShadow: new THREE.MeshStandardMaterial({ color: '#0c1113', roughness: 0.96, metalness: 0.04 }),
    cylinderPaint: new THREE.MeshPhysicalMaterial({ color: '#f2b71d', roughness: 0.17, metalness: 0.14, clearcoat: 0.88, clearcoatRoughness: 0.11 }),
    weldBand: new THREE.MeshStandardMaterial({ color: '#c48d16', roughness: 0.34, metalness: 0.25 }),
    brass: new THREE.MeshStandardMaterial({ color: '#d8a944', roughness: 0.22, metalness: 0.90 }),
    valveStemBrass: new THREE.MeshStandardMaterial({ color: '#ffffff', map: valvePerforatedTex, roughness: 0.32, metalness: 0.82 }),
    copper: new THREE.MeshStandardMaterial({ color: '#c87e4b', roughness: 0.25, metalness: 0.86 }),
    supplyPipe: new THREE.MeshStandardMaterial({ color: '#d0ad58', roughness: 0.28, metalness: 0.84 }),
    braidedHose: new THREE.MeshStandardMaterial({ color: '#b8a278', roughness: 0.36, metalness: 0.76 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#dbe4e8', roughness: 0.18, metalness: 0.92 }),
    yellowLever: new THREE.MeshPhysicalMaterial({ color: '#f3be1a', roughness: 0.28, metalness: 0.12, clearcoat: 0.55 }),
    darkRubber: new THREE.MeshStandardMaterial({ color: '#273036', roughness: 0.72, metalness: 0.15 }),
    purpleCap: new THREE.MeshPhysicalMaterial({ color: '#8f62c7', roughness: 0.34, metalness: 0.18, clearcoat: 0.4 }),
    pipeYellow: new THREE.MeshStandardMaterial({ color: '#eec130', roughness: 0.32, metalness: 0.52 }),
    pipeOrange: new THREE.MeshStandardMaterial({ color: '#f28c28', roughness: 0.32, metalness: 0.48 }),
    pipeRed: new THREE.MeshStandardMaterial({ color: '#e24646', roughness: 0.32, metalness: 0.46 }),
    rootBlue: new THREE.MeshStandardMaterial({ color: '#58d6ec', roughness: 0.30, metalness: 0.45, emissive: '#0c3b47' }),
    nodeSteel: new THREE.MeshStandardMaterial({ color: '#cbe0e8', roughness: 0.32, metalness: 0.65 }),
    teePurple: new THREE.MeshStandardMaterial({ color: '#9c92df', roughness: 0.35, metalness: 0.45 }),
    whiteEnamel: new THREE.MeshPhysicalMaterial({ color: '#e6eff2', roughness: 0.25, metalness: 0.08, clearcoat: 0.6 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: '#2b3942', roughness: 0.42, metalness: 0.70 }),
    applianceSteel: new THREE.MeshStandardMaterial({ color: '#9db3bb', roughness: 0.36, metalness: 0.42 }),
    applianceWarm: new THREE.MeshStandardMaterial({ color: '#798e98', roughness: 0.42, metalness: 0.48 }),
    glassDoor: new THREE.MeshPhysicalMaterial({ color: '#1b2c36', roughness: 0.10, metalness: 0.20, clearcoat: 0.95 }),
    regulatorMesh: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.38, metalness: 0.65 }),
    regulatorPlain: new THREE.MeshStandardMaterial({ color: '#95a4ab', roughness: 0.38, metalness: 0.68 }),
    hitInvisible: new THREE.MeshBasicMaterial({ visible: false })
  };

  // Geometrías de alta resolución del cilindro GLP de 45 kg (estilo referencia, amarillo brillante)
  const CYL_H = sourceAssemblyApi.CYLINDER_HEIGHT_M;
  const CYL_R = sourceAssemblyApi.CYLINDER_DIAMETER_M / 2;
  const smoothstep = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const angDist = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  function buildScallopedSkirtGeometry(rOut, rIn, yBottom, yMinTop, yMaxTop, lobes = 6, segs = 96) {
    const positions = [];
    const normals = [];
    const pushQuad = (a, b, c, d, na, nb, nc, nd) => {
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
      normals.push(...na, ...nb, ...nc, ...na, ...nc, ...nd);
    };
    const topAt = ang => {
      const notch = Math.pow(Math.max(0, Math.cos((lobes * ang) / 2)), 2.2);
      return yMaxTop - (yMaxTop - yMinTop) * notch;
    };
    const pt = (r, y, ang) => [Math.cos(ang) * r, y, Math.sin(ang) * r];
    for (let i = 0; i < segs; i++) {
      const t0 = (2 * Math.PI * i) / segs;
      const t1 = (2 * Math.PI * (i + 1)) / segs;
      const yt0 = topAt(t0), yt1 = topAt(t1);
      const oB0 = pt(rOut, yBottom, t0), oB1 = pt(rOut, yBottom, t1);
      const oT0 = pt(rOut, yt0, t0), oT1 = pt(rOut, yt1, t1);
      const iB0 = pt(rIn, yBottom, t0), iB1 = pt(rIn, yBottom, t1);
      const iT0 = pt(rIn, yt0, t0), iT1 = pt(rIn, yt1, t1);

      const nO0 = [Math.cos(t0), 0, Math.sin(t0)], nO1 = [Math.cos(t1), 0, Math.sin(t1)];
      const nI0 = [-Math.cos(t0), 0, -Math.sin(t0)], nI1 = [-Math.cos(t1), 0, -Math.sin(t1)];
      const nUp = [0, 1, 0], nDn = [0, -1, 0];

      pushQuad(oB1, oB0, oT0, oT1, nO1, nO0, nO0, nO1);
      pushQuad(iB0, iB1, iT1, iT0, nI0, nI1, nI1, nI0);
      pushQuad(oT1, oT0, iT0, iT1, nUp, nUp, nUp, nUp);
      pushQuad(oB0, oB1, iB1, iB0, nDn, nDn, nDn, nDn);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return geo;
  }

  function buildContinuousCollarGeometry(rOut, rIn, yBot, segs = 120) {
    const positions = [];
    const normals = [];
    const pushTri = (a, b, c, na, nb, nc) => {
      positions.push(...a, ...b, ...c);
      normals.push(...na, ...nb, ...nc);
    };
    const pushQuad = (a, b, c, d, na, nb, nc, nd) => {
      pushTri(a, b, c, na, nb, nc);
      pushTri(a, c, d, na, nc, nd);
    };
    const pushFlatQuad = (a, b, c, d) => {
      const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a))
        .cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a))).normalize();
      const na = [n.x, n.y, n.z];
      pushQuad(a, b, c, d, na, na, na, na);
    };
    const pt = (r, y, ang) => [Math.cos(ang) * r, y, Math.sin(ang) * r];

    // Frente abierto en U centrado en +Z (PI/2), orejas altas a los costados, espalda curva atrás
    const topAt = ang => {
      const dFront = angDist(ang, Math.PI / 2);
      const frontRise = smoothstep(0.38, 0.80, dFront);
      const backDrop = smoothstep(2.02, 2.52, dFront);
      return CYL_H * (0.868 + 0.132 * frontRise - 0.048 * backDrop);
    };

    const holeCenterY = CYL_H * 0.934;
    const holeHalfW = 0.25;
    const holeHalfH = CYL_H * 0.024;
    const holeAt = ang => {
      const dEar = Math.min(angDist(ang, 0), angDist(ang, Math.PI));
      if (dEar >= holeHalfW) return null;
      const u = dEar / holeHalfW;
      const h = holeHalfH * Math.sqrt(Math.max(0, 1 - u * u));
      return { yB: holeCenterY - h, yT: holeCenterY + h };
    };

    const addCurvedBand = (t0, t1, yB0, yB1, yT0, yT1, capTop, capBot) => {
      const oB0 = pt(rOut, yB0, t0), oB1 = pt(rOut, yB1, t1);
      const oT0 = pt(rOut, yT0, t0), oT1 = pt(rOut, yT1, t1);
      const iB0 = pt(rIn, yB0, t0), iB1 = pt(rIn, yB1, t1);
      const iT0 = pt(rIn, yT0, t0), iT1 = pt(rIn, yT1, t1);
      const nO0 = [Math.cos(t0), 0, Math.sin(t0)], nO1 = [Math.cos(t1), 0, Math.sin(t1)];
      const nI0 = [-Math.cos(t0), 0, -Math.sin(t0)], nI1 = [-Math.cos(t1), 0, -Math.sin(t1)];
      pushQuad(oB1, oB0, oT0, oT1, nO1, nO0, nO0, nO1);
      pushQuad(iB0, iB1, iT1, iT0, nI0, nI1, nI1, nI0);
      if (capTop) pushFlatQuad(oT1, oT0, iT0, iT1);
      if (capBot) pushFlatQuad(oB0, oB1, iB1, iB0);
    };

    for (let i = 0; i < segs; i++) {
      const t0 = (2 * Math.PI * i) / segs;
      const t1 = (2 * Math.PI * (i + 1)) / segs;
      const top0 = topAt(t0), top1 = topAt(t1);
      const h0 = holeAt((t0 + (2 * Math.PI)) % (2 * Math.PI));
      const h1 = holeAt((t1 + (2 * Math.PI)) % (2 * Math.PI));
      const tMid = (t0 + t1) * 0.5;
      const hMid = holeAt(tMid);

      if (hMid || h0 || h1) {
        const yHB0 = h0 ? h0.yB : holeCenterY;
        const yHT0 = h0 ? h0.yT : holeCenterY;
        const yHB1 = h1 ? h1.yB : holeCenterY;
        const yHT1 = h1 ? h1.yT : holeCenterY;
        // Tira inferior bajo el asa (tapa arriba forma el borde curvo inferior del agujero)
        addCurvedBand(t0, t1, yBot, yBot, yHB0, yHB1, Boolean(h0 || h1), true);
        // Tira superior sobre el asa (tapa abajo forma el borde curvo superior del agujero)
        addCurvedBand(t0, t1, yHT0, yHT1, top0, top1, true, Boolean(h0 || h1));
      } else {
        addCurvedBand(t0, t1, yBot, yBot, top0, top1, true, true);
      }
    }

    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));

    // Labio superior enrollado siguiendo el contorno continuo topAt(θ)
    const rimRadius = (rOut + rIn) * 0.5;
    const rimPts = Array.from({ length: 72 }, (_, i) => {
      const ang = (2 * Math.PI * i) / 72;
      return new THREE.Vector3(Math.cos(ang) * rimRadius, topAt(ang), Math.sin(ang) * rimRadius);
    });
    const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
    const lipGeo = new THREE.TubeGeometry(rimCurve, 108, (rOut - rIn) * 0.62, 10, true);

    return { wallGeo, lipGeo };
  }

  const cylSharedGeos = (() => {
    const footOut = CYL_R * 0.942;
    const footIn = footOut - 0.010;
    const baseSkirt = buildScallopedSkirtGeometry(footOut, footIn, 0.003, CYL_H * 0.092, CYL_H * 0.144, 6, 96);

    // Perfil orgánico con fondo elíptico, cordón inferior/superior integrados y hombro torisférico
    const profilePts = [];
    for (let s = 0; s <= 12; s++) {
      const a = (Math.PI / 2) * (s / 12);
      profilePts.push([CYL_R * 0.994 * Math.sin(a), CYL_H * (0.172 - 0.100 * Math.cos(a))]);
    }
    // Cordón de soldadura inferior continuo (+3.8 mm redondeado)
    profilePts.push([CYL_R * 1.008, CYL_H * 0.176]);
    profilePts.push([CYL_R * 1.018, CYL_H * 0.182]);
    profilePts.push([CYL_R * 1.008, CYL_H * 0.188]);
    profilePts.push([CYL_R * 0.995, CYL_H * 0.193]);
    // Tramo cilíndrico recto liso
    profilePts.push([CYL_R * 0.995, CYL_H * 0.715]);
    // Cordón de soldadura superior continuo
    profilePts.push([CYL_R * 1.008, CYL_H * 0.720]);
    profilePts.push([CYL_R * 1.018, CYL_H * 0.726]);
    profilePts.push([CYL_R * 1.008, CYL_H * 0.732]);
    profilePts.push([CYL_R * 0.994, CYL_H * 0.736]);
    // Domo superior curvo suave hasta el jefe de válvula
    for (let s = 1; s <= 14; s++) {
      const a = (Math.PI / 2) * (s / 14);
      const r = CYL_R * 0.994 * Math.cos(a);
      const y = CYL_H * (0.736 + 0.146 * Math.sin(a));
      if (r >= 0.032) profilePts.push([r, y]);
    }
    profilePts.push([0.032, CYL_H * 0.884]);
    profilePts.push([0.032, CYL_H * 0.893]);
    profilePts.push([0, CYL_H * 0.893]);
    const body = new THREE.LatheGeometry(profilePts.map(([x, y]) => new THREE.Vector2(x, y)), 64);

    // Válvula de bronce: cuello vertical perforado + corona acampanada superior
    const stemBodyPts = [
      [0, CYL_H * 0.908], [0.0155, CYL_H * 0.908], [0.0155, CYL_H * 0.950], [0, CYL_H * 0.950]
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const valveCrownPts = [
      [0, CYL_H * 0.948], [0.015, CYL_H * 0.948], [0.020, CYL_H * 0.956],
      [0.032, CYL_H * 0.969], [0.032, CYL_H * 0.977], [0.022, CYL_H * 0.979], [0, CYL_H * 0.979]
    ].map(([x, y]) => new THREE.Vector2(x, y));

    const rColOut = CYL_R * 0.56;
    const rColIn = rColOut - 0.010;
    const { wallGeo: collarWall, lipGeo: collarLip } = buildContinuousCollarGeometry(rColOut, rColIn, CYL_H * 0.838, 120);

    return {
      baseSkirt,
      baseShadowDisc: new THREE.CylinderGeometry(CYL_R * 0.91, CYL_R * 0.92, CYL_H * 0.040, 32),
      body,
      collarWall,
      collarLip,
      valveHexBase: new THREE.CylinderGeometry(0.025, 0.025, 0.024, 6),
      valveStem: new THREE.LatheGeometry(stemBodyPts, 28),
      valveCrown: new THREE.LatheGeometry(valveCrownPts, 28)
    };
  })();

  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const upAxis = new THREE.Vector3(0, 1, 0);
  const ownedGeos = [];
  const ownedMats = [];

  function trackGeo(geo) {
    ownedGeos.push(geo);
    return geo;
  }

  function trackMat(mat) {
    ownedMats.push(mat);
    return mat;
  }

  function clearWorldGroup() {
    while (worldGroup.children.length) {
      worldGroup.remove(worldGroup.children[0]);
    }
    while (ownedGeos.length) ownedGeos.pop().dispose();
    while (ownedMats.length) ownedMats.pop().dispose();
    pickables = [];
    labelAnchors = [];
    if (labelsHost) labelsHost.innerHTML = '';
  }

  function alignToDirection(obj, dirVec) {
    const n = dirVec.clone();
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0);
    else n.normalize();
    obj.quaternion.setFromUnitVectors(upAxis, n);
  }

  function addCylinderBetween(parent, aArr, bArr, radius, material, radialSegs = 14) {
    const a = new THREE.Vector3(...aArr);
    const b = new THREE.Vector3(...bArr);
    const delta = b.clone().sub(a);
    const len = delta.length();
    if (len < 1e-5) return null;
    const mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(radius, radius, len, radialSegs)), material);
    mesh.position.copy(a).lerp(b, 0.5);
    alignToDirection(mesh, delta);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addSphereJoint(parent, posArr, radius, material) {
    const mesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(radius, 14, 12)), material);
    mesh.position.set(...posArr);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addHexNut(parent, radius, height, material) {
    const mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(radius, radius, height, 6)), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addTag(text, worldPosArr, opts = {}) {
    if (!labelsHost) return;
    const el = document.createElement('div');
    el.className = 'scene-tag' + (opts.variant ? ' is-' + opts.variant : '');
    el.textContent = text;
    labelsHost.appendChild(el);
    labelAnchors.push({ el, pos: new THREE.Vector3(...worldPosArr), dx: opts.dx || 0, dy: opts.dy || 0 });
  }

  function registerHitSegment(parent, aArr, bArr, hitRadius, pickId, subsegmentId = null, kind = null) {
    const a = new THREE.Vector3(...aArr);
    const b = new THREE.Vector3(...bArr);
    const delta = b.clone().sub(a);
    const len = delta.length();
    if (len < 1e-5) return;
    const hit = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(hitRadius, hitRadius, len, 8)), MAT.hitInvisible);
    hit.position.copy(a).lerp(b, 0.5);
    alignToDirection(hit, delta);
    hit.userData = { id: pickId, subsegmentId, kind };
    parent.add(hit);
    pickables.push(hit);
  }

  function registerHitBox(parent, sizeArr, posArr, pickId, kind = 'appliance') {
    const hit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(...sizeArr)), MAT.hitInvisible);
    hit.position.set(...posArr);
    hit.userData = { id: pickId, subsegmentId: null, kind };
    parent.add(hit);
    pickables.push(hit);
    return hit;
  }

  function registerHitSphere(parent, posArr, radius, pickId, subsegmentId = null) {
    const hit = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(radius, 8, 8)), MAT.hitInvisible);
    hit.position.set(...posArr);
    hit.userData = { id: pickId, subsegmentId };
    parent.add(hit);
    pickables.push(hit);
  }

  function addBallValve(s, sample, interactive = true) {
    if (!sample) return;
    const g = new THREE.Group();
    const compact = Boolean(s?.compact);
    const diaM = Number(s?.diameter || data.segments.find(item => item.from === 'ROOT')?.diameter || 12.7) / 1000;
    const bodyR = compact ? Math.min(Math.max(diaM * 1.4, 0.017), 0.020) : Math.max(diaM * 1.9, 0.036);
    const len = compact ? Math.min(bodyR * 2.9, 0.058) : Math.max(bodyR * 3.1, 0.13);

    const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(bodyR, bodyR, len * 0.56, 16)), MAT.brass);
    body.castShadow = true;
    g.add(body);

    const n1 = addHexNut(g, bodyR * 1.28, len * 0.22, MAT.brass);
    n1.position.y = -len * 0.38;
    const n2 = addHexNut(g, bodyR * 1.28, len * 0.22, MAT.brass);
    n2.position.y = len * 0.38;

    const dirVec = new THREE.Vector3(
      sample.end[0] - sample.start[0],
      sample.end[1] - sample.start[1],
      sample.end[2] - sample.start[2]
    );
    const isVertical = Math.abs(dirVec.y) > 0.85 * Math.max(0.001, dirVec.length());
    const stemOffsetAxis = isVertical ? 'z' : 'y';

    const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(bodyR * 0.42, bodyR * 0.46, bodyR * 1.9, 12)), MAT.brass);
    if (stemOffsetAxis === 'z') {
      stem.position.set(0, 0, bodyR * 1.15);
      stem.rotation.x = Math.PI / 2;
    } else {
      stem.position.set(0, bodyR * 1.15, 0);
    }
    stem.castShadow = true;
    g.add(stem);

    const gland = addHexNut(g, bodyR * 0.55, bodyR * 0.45, MAT.chrome);
    if (stemOffsetAxis === 'z') {
      gland.position.set(0, 0, bodyR * 2.0);
      gland.rotation.x = Math.PI / 2;
    } else {
      gland.position.set(0, bodyR * 2.0, 0);
    }

    const lever = new THREE.Mesh(
      trackGeo(
        stemOffsetAxis === 'z'
          ? new THREE.BoxGeometry(bodyR * 0.55, len * 1.22, bodyR * 0.28)
          : new THREE.BoxGeometry(bodyR * 0.55, bodyR * 0.28, len * 1.22)
      ),
      MAT.yellowLever
    );
    if (stemOffsetAxis === 'z') lever.position.set(0, len * 0.42, bodyR * 2.38);
    else lever.position.set(0, bodyR * 2.38, len * 0.42);
    lever.castShadow = true;
    g.add(lever);

    g.position.set(...sample.point);
    alignToDirection(g, dirVec);
    worldGroup.add(g);

    if (interactive && s?.id) registerHitSphere(worldGroup, sample.point, Math.max(bodyR * 3.5, 0.24), s.id);
  }

  function addTestTee(s, sample, interactive = true, compact = false) {
    if (!sample) return;
    const g = new THREE.Group();
    const compactMode = compact || Boolean(s?.compact);
    const diaM = Number(s?.diameter || 12.7) / 1000;
    const r = compactMode ? Math.min(Math.max(diaM * 1.5, 0.018), 0.021) : Math.max(0.028, diaM * 1.6);
    const sleeveLen = compactMode ? r * 2.1 : r * 3.4;
    const branchLen = compactMode ? r * 2.5 : r * 3.0;
    const dirVec = new THREE.Vector3(
      sample.end[0] - sample.start[0],
      sample.end[1] - sample.start[1],
      sample.end[2] - sample.start[2]
    );
    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r, r, sleeveLen, 14)), MAT.brass);
    sleeve.castShadow = true;
    g.add(sleeve);

    const branch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r * 0.82, r * 0.82, branchLen, 12)), MAT.brass);
    branch.position.set(0, 0, branchLen * 0.5);
    branch.rotation.x = Math.PI / 2;
    branch.castShadow = true;
    g.add(branch);

    const hexCap = addHexNut(g, r * 1.12, r * (compactMode ? 0.95 : 1.2), MAT.purpleCap);
    hexCap.position.set(0, 0, branchLen + r * 0.15);
    hexCap.rotation.x = Math.PI / 2;

    g.position.set(...sample.point);
    alignToDirection(g, dirVec);
    worldGroup.add(g);

    const tipWorld = new THREE.Vector3(0, 0, branchLen + r * 0.4).applyQuaternion(g.quaternion).add(g.position);
    addTag('TEE PRUEBA', [tipWorld.x, tipWorld.y, tipWorld.z], compactMode ? { variant: 'purple', dx: 48, dy: 14 } : { variant: 'purple', dy: -12 });
    if (interactive && s?.id) registerHitSphere(worldGroup, sample.point, 0.24, s.id);
  }

  function ensureRegulatorGeometry() {
    if (!regulatorModel?.load || regulatorBufferGeo || regulatorLoading || regulatorFailed) return;
    regulatorLoading = true;
    regulatorModel.load().then(model => {
      regulatorData = model;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(model.colors, 3));
      geo.computeVertexNormals();
      regulatorBufferGeo = geo;
      regulatorLoading = false;
      lastBuildKey = '';
      drawScene();
    }).catch(err => {
      regulatorLoading = false;
      regulatorFailed = true;
      console.error('No se pudo cargar el modelo GLB del regulador:', err);
      lastBuildKey = '';
      drawScene();
    });
  }

  function addRegulatorVisual(regulator, fallbackDir = '+Y', compactMode = false) {
    const point = regulator.point;
    const dirName = regulator.subsegments.at(-1)?.dir || fallbackDir || '+Y';
    const routeDir = directions[dirName] || [1, 0, 0];
    const horiz = new THREE.Vector3(routeDir[0], 0, routeDir[2]);
    if (horiz.lengthSq() < 1e-4) horiz.set(1, 0, 0);
    else horiz.normalize();

    const g = new THREE.Group();
    if (regulatorBufferGeo && regulatorData) {
      const spanY = Math.max(1e-4, regulatorData.bounds.max[1] - regulatorData.bounds.min[1]);
      const sc = REGULATOR_HEIGHT_M / spanY;
      const mesh = new THREE.Mesh(regulatorBufferGeo, MAT.regulatorMesh);
      mesh.scale.setScalar(sc);
      mesh.position.y = -regulatorData.bounds.min[1] * sc - 0.03;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      const yawAngle = Math.atan2(-horiz.z, horiz.x);
      g.rotation.y = yawAngle;
    } else {
      ensureRegulatorGeometry();
      const dome = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.085, 0.095, 20)), MAT.regulatorPlain);
      dome.rotation.x = Math.PI / 2;
      dome.position.y = 0.07;
      dome.castShadow = true;
      g.add(dome);
      const cap = addHexNut(g, 0.025, 0.035, MAT.brass);
      cap.position.y = 0.135;
      const bar = addHexNut(g, 0.022, 0.18, MAT.brass);
      bar.rotation.z = Math.PI / 2;
      bar.position.y = 0.07;
    }
    g.position.set(...point);
    worldGroup.add(g);
    addTag(regulator.id, [point[0], point[1] + REGULATOR_HEIGHT_M + 0.08, point[2]], { variant: 'subtle', dy: compactMode ? -12 : -6 });
  }

  function addCylinder45Kg(cylinder, regulatorPoint) {
    const g = new THREE.Group();
    const baseY = cylinder.center[1] - cylinder.height / 2;
    g.position.set(cylinder.center[0], baseY, cylinder.center[2]);

    const addPart = (geo, mat, pos = null, rot = null, parent = g) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(...pos);
      if (rot) m.rotation.set(...rot);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Faldón inferior continuo con escotes curvos + cuerpo con cordones de soldadura integrados
    addPart(cylSharedGeos.baseSkirt, MAT.cylinderPaint);
    addPart(cylSharedGeos.baseShadowDisc, MAT.baseShadow, [0, CYL_H * 0.108, 0]);
    addPart(cylSharedGeos.body, MAT.cylinderPaint);

    // Válvula de bronce detallada (base hexagonal, cuello con perforaciones, corona acampanada)
    addPart(cylSharedGeos.valveHexBase, MAT.brass, [0, CYL_H * 0.898, 0]);
    addPart(cylSharedGeos.valveStem, MAT.valveStemBrass);
    addPart(cylSharedGeos.valveCrown, MAT.brass);

    const valveLocal = new THREE.Vector3(0, CYL_H * 0.930, 0);
    const valveWorld = valveLocal.clone().add(g.position);
    const toRegHoriz = new THREE.Vector3(regulatorPoint[0] - valveWorld.x, 0, regulatorPoint[2] - valveWorld.z);
    if (toRegHoriz.lengthSq() < 1e-6) toRegHoriz.set(0, 0, 1);
    else toRegHoriz.normalize();

    // Collarín protector estampado continuo con rebaje en U frontal y labio enrollado
    const collarGroup = new THREE.Group();
    collarGroup.rotation.y = Math.atan2(toRegHoriz.x, toRegHoriz.z);
    addPart(cylSharedGeos.collarWall, MAT.cylinderPaint, null, null, collarGroup);
    addPart(cylSharedGeos.collarLip, MAT.cylinderPaint, null, null, collarGroup);
    g.add(collarGroup);

    const nozzle = addHexNut(g, 0.016, 0.038, MAT.brass);
    nozzle.position.set(toRegHoriz.x * 0.030, CYL_H * 0.930, toRegHoriz.z * 0.030);
    alignToDirection(nozzle, toRegHoriz);
    worldGroup.add(g);

    // Flexible curvo hasta el regulador con casquillos de prensa en ambos extremos
    const startW = valveWorld.clone().addScaledVector(toRegHoriz, 0.048);
    const sideBack = toRegHoriz.clone().negate();
    const endW = new THREE.Vector3(...regulatorPoint).addScaledVector(sideBack, 0.052).add(new THREE.Vector3(0, 0.025, 0));
    const midA = startW.clone().lerp(endW, 0.38).add(new THREE.Vector3(0, 0.14, 0));
    const midB = startW.clone().lerp(endW, 0.72).add(new THREE.Vector3(0, 0.08, 0));
    const curve = new THREE.CatmullRomCurve3([startW, midA, midB, endW]);
    const hose = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 22, 0.011, 10, false)), MAT.braidedHose);
    hose.castShadow = true;
    worldGroup.add(hose);

    const ferruleStart = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.024, 12)), MAT.chrome);
    ferruleStart.position.copy(startW);
    alignToDirection(ferruleStart, midA.clone().sub(startW));
    worldGroup.add(ferruleStart);

    const endNut = addHexNut(worldGroup, 0.017, 0.030, MAT.brass);
    endNut.position.copy(endW);
    alignToDirection(endNut, endW.clone().sub(midB));
  }

  function addSourceAssembly(layout, floor) {
    if (!layout) return;
    const pipeLegs = [...layout.outlet.legs, ...layout.collector, ...layout.regulators.flatMap(item => item.route)];
    if (layout.isSimplePair && layout.outlet.testTee && layout.outlet.testTeePoint && !layout.outlet.testTeePoint.onRootSegment) {
      pipeLegs.push({ id: 'TP-STUB', start: [0, 0, 0], end: layout.outlet.testTeePoint.point, dir: '-Y', length: sourceAssemblyApi.SIMPLE_BASTON_STEP_M });
    }
    for (const leg of pipeLegs) {
      addPipeWithFloorSplit(leg.start, leg.end, floor, 0.020, MAT.supplyPipe, MAT.supplyPipe, false);
      addSphereJoint(worldGroup, leg.end, 0.024, MAT.supplyPipe);
    }

    if (sourceCylindersVisible) {
      for (const regulator of layout.regulators) {
        for (const cylinder of regulator.cylinders) {
          addCylinder45Kg(cylinder, regulator.point);
        }
      }
    }

    const fallbackDir = layout.outlet.subsegments?.at(-1)?.dir || '+Y';
    for (const regulator of layout.regulators) addRegulatorVisual(regulator, fallbackDir, Boolean(layout.isSimplePair));

    const isSimple = Boolean(layout.isSimplePair);
    const rootDiameter = data.segments.find(item => item.from === 'ROOT')?.diameter || 12.7;
    if (layout.outlet.shutoff) addBallValve({ id: 'SOURCE', diameter: rootDiameter, compact: isSimple }, layout.outlet.shutoffPoint, false);
    if (layout.outlet.testTee && layout.outlet.testTeePoint) addTestTee({ id: 'SOURCE', diameter: rootDiameter, compact: isSimple }, layout.outlet.testTeePoint, false, isSimple);

    if (layout.assembly.cylinderCount > 0 || layout.regulators.length > 0) {
      const c = layout.collectorCenter || [0, 0, 0];
      addTag(layout.assembly.cylinderCount + ' CIL. · ' + layout.regulators.length + ' REG.', [c[0], c[1] + 0.42, c[2]], { variant: 'subtle', dy: isSimple ? -28 : -22 });
    }
  }

  function addPipeWithFloorSplit(startArr, endArr, floor, radius, aboveMat, belowMat, isSelected = false) {
    const startBelow = startArr[1] < floor - 1e-6;
    const endBelow = endArr[1] < floor - 1e-6;
    const drawPart = (a, b, below) => {
      if (!below) {
        addCylinderBetween(worldGroup, a, b, radius, aboveMat, 14);
        return;
      }
      // Tramo bajo piso: translúcido discontinuo
      const p0 = new THREE.Vector3(...a), p1 = new THREE.Vector3(...b);
      const len = p0.distanceTo(p1);
      const dashes = Math.max(1, Math.floor(len / 0.35));
      for (let i = 0; i < dashes; i++) {
        const t0 = i / dashes;
        const t1 = Math.min(1, (i + 0.58) / dashes);
        const da = p0.clone().lerp(p1, t0);
        const db = p0.clone().lerp(p1, t1);
        addCylinderBetween(worldGroup, [da.x, da.y, da.z], [db.x, db.y, db.z], radius * 0.92, belowMat, 10);
      }
    };
    if (startBelow === endBelow) {
      drawPart(startArr, endArr, startBelow);
    } else {
      const t = (floor - startArr[1]) / (endArr[1] - startArr[1]);
      const cross = [
        startArr[0] + (endArr[0] - startArr[0]) * t,
        floor,
        startArr[2] + (endArr[2] - startArr[2]) * t
      ];
      if (t > 1e-5) drawPart(startArr, cross, startBelow);
      if (t < 1 - 1e-5) drawPart(cross, endArr, endBelow);
    }
    if (isSelected) addSphereJoint(worldGroup, endArr, radius * 1.25, aboveMat);
  }

  const CALEFON_SCALE = 0.195;
  const calefonShared = (() => {
    const hasDoc = typeof document !== 'undefined' && typeof document.createElement === 'function';
    const makeCanvas = (w, h) => {
      if (!hasDoc) return null;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };

    let galvTex = null;
    if (hasDoc) {
      const c = makeCanvas(512, 512);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#b8c2cc';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 420; i++) {
          const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
          const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
          const rw = 8 + (i % 7) * 5;
          const rh = 6 + (i % 5) * 4;
          const shade = 165 + (i % 55);
          ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.25)`;
          ctx.fillRect(rx * 512, ry * 512, rw, rh);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        for (let y = 0; y < 512; y += 3) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(512, y);
          ctx.stroke();
        }
        galvTex = new THREE.CanvasTexture(c);
        galvTex.wrapS = THREE.RepeatWrapping;
        galvTex.wrapT = THREE.RepeatWrapping;
        galvTex.repeat.set(2, 2);
        galvTex.encoding = THREE.sRGBEncoding;
      }
    }

    let hoseTex = null;
    if (hasDoc) {
      const c = makeCanvas(128, 128);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(0, 0, 128, 128);
        ctx.lineWidth = 4;
        for (let i = -128; i < 256; i += 12) {
          ctx.strokeStyle = '#e2e8f0';
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + 128, 128);
          ctx.stroke();
          ctx.strokeStyle = '#475569';
          ctx.beginPath();
          ctx.moveTo(i + 6, 0);
          ctx.lineTo(i + 6 - 128, 128);
          ctx.stroke();
        }
        hoseTex = new THREE.CanvasTexture(c);
        hoseTex.wrapS = THREE.RepeatWrapping;
        hoseTex.wrapT = THREE.RepeatWrapping;
        hoseTex.repeat.set(2, 10);
        hoseTex.encoding = THREE.sRGBEncoding;
      }
    }

    let frontGraphicTex = null;
    if (hasDoc) {
      const c = makeCanvas(512, 1024);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 512, 1024);
        const drawDialArc = (cx, cy, colorA, colorB, label) => {
          ctx.save();
          ctx.translate(cx, cy);
          for (let i = 0; i <= 10; i++) {
            const ang = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
            const r1 = 62, r2 = i % 5 === 0 ? 74 : 69;
            ctx.strokeStyle = i < 5 ? colorA : colorB;
            ctx.lineWidth = i % 5 === 0 ? 3.5 : 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
            ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
            ctx.stroke();
          }
          ctx.fillStyle = '#475569';
          ctx.font = '600 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label, 0, 96);
          ctx.restore();
        };
        drawDialArc(150, 770, '#38bdf8', '#0284c7', 'CAUDAL AGUA');
        drawDialArc(362, 770, '#fb923c', '#dc2626', 'POTENCIA LLAMA');
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.fillRect(36, 898, 92, 78);
        ctx.strokeRect(36, 898, 92, 78);
        ['#16a34a', '#22c55e', '#84cc16', '#eab308', '#f97316'].forEach((col, i) => {
          ctx.fillStyle = col;
          ctx.fillRect(44, 908 + i * 12, 34 + i * 9, 8);
        });
        ctx.fillStyle = '#16a34a';
        ctx.font = '700 20px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('A', 120, 928);
        frontGraphicTex = new THREE.CanvasTexture(c);
        frontGraphicTex.encoding = THREE.sRGBEncoding;
      }
    }

    let ledTexture = null;
    if (hasDoc) {
      const c = makeCanvas(256, 128);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#070a12';
        ctx.fillRect(0, 0, 256, 128);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 6;
        ctx.strokeRect(4, 4, 248, 120);
        ctx.fillStyle = '#ff3b30';
        ctx.font = '700 72px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('42°C', 132, 68);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(28, 34, 7, 0, Math.PI * 2);
        ctx.fill();
        ledTexture = new THREE.CanvasTexture(c);
        ledTexture.encoding = THREE.sRGBEncoding;
      }
    }

    const mats = {
      whiteEnamel: new THREE.MeshPhysicalMaterial({ color: 0xf7f9fc, roughness: 0.16, metalness: 0.12, clearcoat: 0.65, envMapIntensity: 1.15 }),
      whiteTrim: new THREE.MeshStandardMaterial({ color: 0xe8edf5, roughness: 0.28, metalness: 0.14 }),
      darkChassis: new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.55, metalness: 0.45 }),
      galvanized: new THREE.MeshStandardMaterial({ color: 0xd0d8e0, map: galvTex, roughness: 0.32, metalness: 0.86, envMapIntensity: 1.35 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.12, metalness: 0.94, envMapIntensity: 1.5 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xd4a442, roughness: 0.28, metalness: 0.85, envMapIntensity: 1.3 }),
      braided: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, map: hoseTex, roughness: 0.42, metalness: 0.72 }),
      gasYellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.30, metalness: 0.18 }),
      bluePlastic: new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.32, metalness: 0.1 }),
      redPlastic: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.1 }),
      knob: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.22, metalness: 0.15 }),
      visorGlass: new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: 0x0284c7, emissiveIntensity: 1.25, roughness: 0.12, metalness: 0.3 }),
      ledScreen: new THREE.MeshBasicMaterial(ledTexture ? { map: ledTexture } : { color: 0x101826 }),
      decal: frontGraphicTex ? new THREE.MeshBasicMaterial({ map: frontGraphicTex, transparent: true, opacity: 0.96, depthWrite: false }) : null,
      accentBlue: new THREE.MeshBasicMaterial({ color: 0x0284c7 }),
      accentRed: new THREE.MeshBasicMaterial({ color: 0xdc2626 }),
      boreDark: new THREE.MeshBasicMaterial({ color: 0x090d16 })
    };

    const roundedRectShape = (w, h, r) => {
      const s = new THREE.Shape();
      const x = -w / 2, y = -h / 2;
      s.moveTo(x + r, y);
      s.lineTo(x + w - r, y);
      s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r);
      s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h);
      s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r);
      s.quadraticCurveTo(x, y, x + r, y);
      return s;
    };

    // Carcasa ~0.40 m ancho × 0.65 m alto × 0.19 m fondo al escalar por CALEFON_SCALE (0.195)
    const shellGeom = new THREE.ExtrudeGeometry(roundedRectShape(1.88, 3.20, 0.16), {
      depth: 0.80,
      bevelEnabled: true,
      bevelThickness: 0.085,
      bevelSize: 0.07,
      bevelSegments: 4
    });
    shellGeom.translate(0, 0.45, -0.54);

    const makePipeCurve = (xTop, xWall, yDrop) => new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(xTop, -0.10, 0),
        new THREE.Vector3(xTop, -yDrop * 0.65, -0.06),
        new THREE.Vector3(xWall, -yDrop, -0.24),
        new THREE.Vector3(xWall, -yDrop, -0.50)
      ]),
      24,
      0.044,
      10,
      false
    );

    const geos = {
      backPlate: new THREE.BoxGeometry(1.76, 3.05, 0.10),
      shell: shellGeom,
      decalPlane: new THREE.PlaneGeometry(1.74, 3.06),
      visorBezel: new THREE.TorusGeometry(0.14, 0.022, 10, 24),
      visorGlass: new THREE.CircleGeometry(0.13, 24),
      ledBezel: new THREE.BoxGeometry(0.64, 0.34, 0.04),
      ledPlane: new THREE.PlaneGeometry(0.56, 0.27),
      knobBaseRing: new THREE.CylinderGeometry(0.165, 0.175, 0.04, 24),
      knobDial: new THREE.CylinderGeometry(0.145, 0.155, 0.12, 24),
      knobGrip: new THREE.BoxGeometry(0.055, 0.26, 0.09),
      knobPointer: new THREE.BoxGeometry(0.03, 0.09, 0.02),
      collarRing: new THREE.CylinderGeometry(0.35, 0.39, 0.16, 28),
      clamp: new THREE.TorusGeometry(0.34, 0.022, 8, 28),
      verticalDuct: new THREE.CylinderGeometry(0.32, 0.325, 1.35, 28),
      seam: new THREE.TorusGeometry(0.326, 0.014, 8, 28),
      upperPipe: new THREE.CylinderGeometry(0.32, 0.32, 1.35, 28),
      topRim: new THREE.TorusGeometry(0.32, 0.016, 8, 28),
      boreDisc: new THREE.CircleGeometry(0.305, 24),
      battBox: new THREE.BoxGeometry(0.38, 0.24, 0.26),
      waterNipple: new THREE.CylinderGeometry(0.065, 0.065, 0.18, 12),
      waterNut: new THREE.CylinderGeometry(0.095, 0.095, 0.07, 6),
      waterIdRing: new THREE.TorusGeometry(0.072, 0.018, 8, 16),
      hotHose: makePipeCurve(-0.46, -0.52, 0.48),
      coldHose: makePipeCurve(0.46, 0.52, 0.48),
      wallNut: new THREE.CylinderGeometry(0.085, 0.085, 0.14, 12),
      wallEsc: new THREE.CylinderGeometry(0.14, 0.15, 0.03, 18),
      waterHandle: new THREE.BoxGeometry(0.16, 0.045, 0.04),
      gasTopNut: new THREE.CylinderGeometry(0.135, 0.135, 0.08, 6),
      gasRing: new THREE.TorusGeometry(0.106, 0.022, 8, 18),
      gasStem: new THREE.CylinderGeometry(0.092, 0.092, 0.50, 18),
      gasThread: new THREE.TorusGeometry(0.096, 0.010, 6, 16),
      gasCouplingNut: new THREE.CylinderGeometry(0.125, 0.125, 0.075, 6),
      gasBore: new THREE.CircleGeometry(0.056, 14)
    };

    const buildInner = () => {
      const root = new THREE.Group();

      const backPlate = new THREE.Mesh(geos.backPlate, mats.darkChassis);
      backPlate.position.set(0, 0.45, -0.59);
      backPlate.castShadow = true;
      backPlate.receiveShadow = true;
      root.add(backPlate);

      const casing = new THREE.Mesh(geos.shell, mats.whiteEnamel);
      casing.castShadow = true;
      casing.receiveShadow = true;
      root.add(casing);

      if (mats.decal) {
        const decalMesh = new THREE.Mesh(geos.decalPlane, mats.decal);
        decalMesh.position.set(0, 0.45, 0.350);
        root.add(decalMesh);
      }

      const visorBezel = new THREE.Mesh(geos.visorBezel, mats.chrome);
      visorBezel.scale.set(1.35, 0.72, 1.0);
      visorBezel.position.set(0, 0.12, 0.347);
      root.add(visorBezel);

      const visorGlass = new THREE.Mesh(geos.visorGlass, mats.visorGlass);
      visorGlass.scale.set(1.32, 0.68, 1.0);
      visorGlass.position.set(0, 0.12, 0.348);
      root.add(visorGlass);

      const ledBezel = new THREE.Mesh(geos.ledBezel, mats.darkChassis);
      ledBezel.position.set(0, -0.34, 0.345);
      root.add(ledBezel);

      const ledScreen = new THREE.Mesh(geos.ledPlane, mats.ledScreen);
      ledScreen.position.set(0, -0.34, 0.368);
      root.add(ledScreen);

      const addKnob = (xPos, accentMat, rotZ) => {
        const kGrp = new THREE.Group();
        kGrp.position.set(xPos, -0.82, 0.350);
        kGrp.rotation.z = rotZ;

        const baseRing = new THREE.Mesh(geos.knobBaseRing, mats.chrome);
        baseRing.rotation.x = Math.PI / 2;
        kGrp.add(baseRing);

        const dial = new THREE.Mesh(geos.knobDial, mats.knob);
        dial.rotation.x = Math.PI / 2;
        dial.position.z = 0.06;
        dial.castShadow = true;
        kGrp.add(dial);

        const grip = new THREE.Mesh(geos.knobGrip, mats.whiteTrim);
        grip.position.z = 0.12;
        kGrp.add(grip);

        const pointer = new THREE.Mesh(geos.knobPointer, accentMat);
        pointer.position.set(0, 0.08, 0.168);
        kGrp.add(pointer);

        root.add(kGrp);
      };
      addKnob(-0.37, mats.accentBlue, -0.21);
      addKnob(0.37, mats.accentRed, -0.63);

      // Cañón de evacuación recto superior
      const flueRoot = new THREE.Group();
      flueRoot.position.set(0, 2.12, -0.14);
      root.add(flueRoot);

      const collarRing = new THREE.Mesh(geos.collarRing, mats.galvanized);
      collarRing.position.y = 0.08;
      collarRing.castShadow = true;
      flueRoot.add(collarRing);

      const clamp1 = new THREE.Mesh(geos.clamp, mats.chrome);
      clamp1.rotation.x = Math.PI / 2;
      clamp1.position.y = 0.18;
      flueRoot.add(clamp1);

      const verticalDuct = new THREE.Mesh(geos.verticalDuct, mats.galvanized);
      verticalDuct.position.y = 0.82;
      verticalDuct.castShadow = true;
      verticalDuct.receiveShadow = true;
      flueRoot.add(verticalDuct);

      const seam1 = new THREE.Mesh(geos.seam, mats.galvanized);
      seam1.rotation.x = Math.PI / 2;
      seam1.position.y = 1.46;
      flueRoot.add(seam1);

      const upperPipe = new THREE.Mesh(geos.upperPipe, mats.galvanized);
      upperPipe.position.y = 2.15;
      upperPipe.castShadow = true;
      upperPipe.receiveShadow = true;
      flueRoot.add(upperPipe);

      const topRim = new THREE.Mesh(geos.topRim, mats.galvanized);
      topRim.rotation.x = Math.PI / 2;
      topRim.position.y = 2.82;
      flueRoot.add(topRim);

      const boreDisc = new THREE.Mesh(geos.boreDisc, mats.boreDark);
      boreDisc.rotation.x = -Math.PI / 2;
      boreDisc.position.y = 2.815;
      flueRoot.add(boreDisc);

      // Conexiones inferiores (agua caliente, vástago central de gas, agua fría)
      const pipesGroup = new THREE.Group();
      pipesGroup.position.set(0, -1.24, -0.14);
      root.add(pipesGroup);

      const battBox = new THREE.Mesh(geos.battBox, mats.darkChassis);
      battBox.position.set(-0.62, 0.04, 0.10);
      pipesGroup.add(battBox);

      const addWaterConnection = (xTop, xWall, hoseGeo, colorMat) => {
        const yDrop = 0.48;
        const nipple = new THREE.Mesh(geos.waterNipple, mats.brass);
        nipple.position.set(xTop, 0, 0);
        pipesGroup.add(nipple);

        const nut = new THREE.Mesh(geos.waterNut, mats.brass);
        nut.position.set(xTop, -0.09, 0);
        pipesGroup.add(nut);

        const idRing = new THREE.Mesh(geos.waterIdRing, colorMat);
        idRing.rotation.x = Math.PI / 2;
        idRing.position.set(xTop, -0.03, 0);
        pipesGroup.add(idRing);

        const hose = new THREE.Mesh(hoseGeo, mats.braided);
        hose.castShadow = true;
        pipesGroup.add(hose);

        const wallNut = new THREE.Mesh(geos.wallNut, mats.chrome);
        wallNut.rotation.x = Math.PI / 2;
        wallNut.position.set(xWall, -yDrop, -0.44);
        pipesGroup.add(wallNut);

        const esc = new THREE.Mesh(geos.wallEsc, mats.chrome);
        esc.rotation.x = Math.PI / 2;
        esc.position.set(xWall, -yDrop, -0.51);
        pipesGroup.add(esc);

        const handle = new THREE.Mesh(geos.waterHandle, colorMat);
        handle.position.set(xWall + 0.05, -yDrop + 0.09, -0.42);
        pipesGroup.add(handle);
      };

      addWaterConnection(-0.46, -0.52, geos.hotHose, mats.redPlastic);
      addWaterConnection(0.46, 0.52, geos.coldHose, mats.bluePlastic);

      // Vástago central amarillo/bronce de entrada de gas (su punta inferior coincide con y=-1.74, z=-0.14)
      const gasGroup = new THREE.Group();
      pipesGroup.add(gasGroup);

      const topNut = new THREE.Mesh(geos.gasTopNut, mats.brass);
      topNut.position.y = -0.02;
      gasGroup.add(topNut);

      const gasRing = new THREE.Mesh(geos.gasRing, mats.gasYellow);
      gasRing.rotation.x = Math.PI / 2;
      gasRing.position.y = -0.07;
      gasGroup.add(gasRing);

      const gasStem = new THREE.Mesh(geos.gasStem, mats.gasYellow);
      gasStem.position.y = -0.25;
      gasStem.castShadow = true;
      gasGroup.add(gasStem);

      for (let i = 0; i < 4; i++) {
        const thr = new THREE.Mesh(geos.gasThread, mats.brass);
        thr.rotation.x = Math.PI / 2;
        thr.position.y = -0.47 + i * 0.026;
        gasGroup.add(thr);
      }

      const couplingNut = new THREE.Mesh(geos.gasCouplingNut, mats.brass);
      couplingNut.position.y = -0.465;
      gasGroup.add(couplingNut);

      const gasBore = new THREE.Mesh(geos.gasBore, mats.boreDark);
      gasBore.rotation.x = Math.PI / 2;
      gasBore.position.y = -0.502;
      gasGroup.add(gasBore);

      return root;
    };

    return { buildInner };
  })();

  function addAppliance3D(s) {
    const at = s.end;
    const type = s.deviceType || 'otro';
    const isCalefon = type === 'calefon';
    const isCaldera = type === 'caldera';
    const rotRad = ((Number(s.deviceRotation) || 0) * Math.PI) / 180;
    const title = s.device || applianceName(type);
    const labelText = cw < 580 ? title : title + ' · ' + format(s.powerKw || 0, 1) + ' kW';

    if (isCalefon) {
      const g = new THREE.Group();
      const inner = calefonShared.buildInner();
      inner.scale.setScalar(CALEFON_SCALE);
      inner.position.set(0, 1.74 * CALEFON_SCALE, 0.14 * CALEFON_SCALE);
      g.add(inner);

      registerHitBox(g, [0.46, 0.80, 0.28], [0, 0.39, 0], s.id, 'appliance');
      registerHitBox(g, [0.18, 0.58, 0.18], [0, 1.04, 0], s.id, 'appliance');

      g.position.set(...at);
      g.rotation.y = rotRad;
      worldGroup.add(g);

      addSphereJoint(worldGroup, at, Math.max(0.020, (Number(s.diameter) / 1000) * 1.45), MAT.brass);
      addTag(labelText, [at[0], at[1] + 0.90, at[2]], { variant: 'device', dy: -8 });
      return;
    }

    const dir = directions[s.dir] || [1, 0, 0];
    const offset = Math.abs(dir[0]) > 0.01 ? [0, 0, 1] : [1, 0, 0];
    const center = [at[0] + offset[0] * 0.9, at[1], at[2] + offset[2] * 0.9];
    const isCocina = type === 'cocina';
    const isDryer = type === 'secadora';
    const isHeater = type === 'calefactor';
    const isBanoMaria = type === 'banomaria';
    const isAnafre = type === 'anafre';

    // Conector flexible hasta el artefacto
    const cStart = new THREE.Vector3(...at);
    const cEnd = new THREE.Vector3(center[0], center[1] + 0.12, center[2]);
    const cMid = cStart.clone().lerp(cEnd, 0.5).add(new THREE.Vector3(0, 0.14, 0));
    const curve = new THREE.CatmullRomCurve3([cStart, cMid, cEnd]);
    const flex = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 14, 0.011, 8, false)), MAT.chrome);
    flex.castShadow = true;
    worldGroup.add(flex);
    addSphereJoint(worldGroup, at, 0.022, MAT.chrome);

    const g = new THREE.Group();
    const dims = isCocina ? [1.05, 0.78, 0.70] : isCaldera ? [0.68, 1.12, 0.36] : isBanoMaria ? [0.96, 0.86, 0.68] : isAnafre ? [0.76, 0.42, 0.76] : [0.86, 0.90, 0.64];
    const [w, h, d] = dims;

    const addBox = (bw, bh, bd, mat, pos) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw, bh, bd)), mat);
      m.position.set(...pos);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    const bodyMat = isCaldera ? MAT.whiteEnamel : isCocina ? MAT.whiteEnamel : isAnafre ? MAT.applianceWarm : MAT.applianceSteel;
    addBox(w, h, d, bodyMat, [0, 0, 0]);

    if (isCocina) {
      addBox(w + 0.02, 0.04, d + 0.02, MAT.darkSteel, [0, h / 2 + 0.02, 0]);
      for (const bx of [-0.26, 0.26]) {
        for (const bz of [-0.16, 0.16]) {
          const burner = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.028, 16)), MAT.steelBase);
          burner.position.set(bx * w, h / 2 + 0.05, bz * d);
          g.add(burner);
        }
      }
      addBox(w * 0.72, h * 0.46, 0.02, MAT.glassDoor, [0, -h * 0.08, d / 2 + 0.01]);
      for (let i = -2; i <= 2; i++) {
        const knob = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.024, 10)), MAT.darkRubber);
        knob.rotation.x = Math.PI / 2;
        knob.position.set(i * 0.15, h * 0.34, d / 2 + 0.014);
        g.add(knob);
      }
    } else if (isCaldera) {
      const flue = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 16)), MAT.chrome);
      flue.position.set(0, h / 2 + 0.21, 0);
      flue.castShadow = true;
      g.add(flue);
      addBox(w * 0.30, 0.10, 0.02, MAT.glassDoor, [0, -h * 0.06, d / 2 + 0.01]);
      for (let k = 0; k < 4; k++) addBox(w * 0.60, 0.018, 0.015, MAT.darkSteel, [0, h * 0.28 - k * 0.045, d / 2 + 0.008]);
    } else if (isDryer) {
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(w * 0.28, 0.032, 10, 24)), MAT.chrome);
      rim.position.set(0, -h * 0.04, d / 2 + 0.012);
      g.add(rim);
      const door = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(w * 0.25, w * 0.25, 0.022, 20)), MAT.glassDoor);
      door.rotation.x = Math.PI / 2;
      door.position.set(0, -h * 0.04, d / 2 + 0.012);
      g.add(door);
    } else if (isHeater) {
      for (let k = -3; k <= 3; k++) addBox(0.022, h * 0.62, 0.018, MAT.darkSteel, [k * w * 0.10, 0, d / 2 + 0.01]);
    } else if (isBanoMaria) {
      addBox(w + 0.02, 0.05, d + 0.02, MAT.chrome, [0, h / 2 + 0.025, 0]);
      for (const bx of [-0.22, 0.22]) {
        const pan = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.12, 0.06, 16)), MAT.darkSteel);
        pan.position.set(bx * w, h / 2 + 0.05, 0);
        g.add(pan);
      }
    } else if (isAnafre) {
      const burner = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.20, 0.04, 18)), MAT.darkSteel);
      burner.position.set(0, h / 2 + 0.02, 0);
      g.add(burner);
    }

    registerHitBox(g, [w + 0.16, h + 0.16, d + 0.16], [0, 0, 0], s.id, 'appliance');
    g.position.set(...center);
    g.rotation.y = rotRad;
    worldGroup.add(g);

    addTag(labelText, [center[0], center[1] + h / 2 + 0.25, center[2]], { variant: 'device', dy: -8 });
    registerHitSegment(worldGroup, at, center, 0.28, s.id, null, 'appliance');
  }

  function addEndAccessories(s, route) {
    const accessories = s.endAccessories;
    if (!accessories || !route?.length) return;
    if (accessories.shutoff) {
      addBallValve(s, network.routeEndSample(route, accessories.diameterTransition ? 0.42 : 0.18), true);
    }
    const transition = accessories.diameterTransition;
    if (transition) {
      const sample = network.routeEndSample(route, accessories.shutoff ? 0.10 : 0.18);
      if (sample) {
        const narrowFirst = transition.type === 'expansion';
        const rSmall = Math.max((Math.min(transition.fromDiameter, transition.toDiameter) || 9.5) / 2000 * 1.7, 0.022);
        const rLarge = Math.max(rSmall * 1.55, 0.036);
        const r0 = narrowFirst ? rSmall : rLarge;
        const r1 = narrowFirst ? rLarge : rSmall;
        const dirVec = new THREE.Vector3(sample.end[0] - sample.start[0], sample.end[1] - sample.start[1], sample.end[2] - sample.start[2]);
        const cone = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r1, r0, 0.16, 14)), MAT.copper);
        cone.position.set(...sample.point);
        alignToDirection(cone, dirVec);
        cone.castShadow = true;
        worldGroup.add(cone);

        const abbr = transition.type === 'reduction' ? 'RED.' : 'AMP.';
        addTag(abbr + ' Ø ' + diaLabel(transition.fromDiameter) + ' → ' + diaLabel(transition.toDiameter), sample.point, { variant: 'brass', dy: -20 });
        registerHitSphere(worldGroup, sample.point, 0.22, s.id);
      }
    }
    const tee = fittingCatalog.teeType(accessories.teeType);
    const last = route.at(-1);
    if (tee && last) {
      addSphereJoint(worldGroup, last.end, Math.max(0.035, (Number(s.diameter) || 12.7) / 1000 * 1.8), MAT.brass);
      const labelText = tee.label.replace('Tee So/So/So · ', 'TEE · ');
      addTag(labelText, last.end, { variant: 'brass', dy: -22 });
      registerHitSphere(worldGroup, last.end, 0.24, s.id);
    }
  }

  function buildKeyForState() {
    return JSON.stringify({
      selected,
      selectedSubsegment,
      sourceCylindersVisible,
      hasGlb: Boolean(regulatorBufferGeo),
      limitPa: data?.limitPa,
      gas: data?.gas,
      sourceAssembly: data?.sourceAssembly,
      segments: data?.segments
    });
  }

  function rebuildSceneGeometry() {
    clearWorldGroup();

    const rootSeg = data.segments.find(s => s.startNode === 'A' && s.from === 'ROOT');
    const supplyLayout = sourceAssemblyApi.layout(data.sourceAssembly, cache.byId[rootSeg?.id]?.route);
    const floor = sourceAssemblyApi.floorLevel(supplyLayout);
    currentFloor = floor;
    const floorAnchor = supplyLayout.regulators[0]?.point || [0, 0, 0];
    const assemblyPoints = sourceCylindersVisible ? supplyLayout.points : supplyLayout.pointsWithoutCylinders;

    const pts = [
      [0, 0, 0],
      [floorAnchor[0], floor, floorAnchor[2]],
      ...assemblyPoints,
      ...Object.values(cache.points || {}),
      ...Object.values(cache.byId || {}).flatMap(s => s.path || []),
      ...(data.segments || [])
        .filter(s => s.applianceConnected && s.deviceType === 'calefon' && cache.byId[s.id]?.end)
        .map(s => {
          const p = cache.byId[s.id].end;
          return [p[0], p[1] + 1.32, p[2]];
        })
    ];
    currentPoints = pts;

    let minX = 0, maxX = 0, minY = 0, maxY = 0, minZ = 0, maxZ = 0;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
    }
    sceneCen.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);

    // Piso en cota floor con recepción real de sombras
    const hasBelowFloor = minY < floor - 0.02;
    const fxMin = Math.min(minX - 1.5, sceneCen.x - 3);
    const fxMax = Math.max(maxX + 1.5, sceneCen.x + 3);
    const fzMin = Math.min(minZ - 1.5, sceneCen.z - 3);
    const fzMax = Math.max(maxZ + 1.5, sceneCen.z + 3);
    const fWidth = Math.max(6, fxMax - fxMin);
    const fDepth = Math.max(6, fzMax - fzMin);
    const fCenterX = (fxMin + fxMax) / 2;
    const fCenterZ = (fzMin + fzMax) / 2;

    const floorGeo = trackGeo(new THREE.PlaneGeometry(fWidth, fDepth));
    const floorMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#20383a',
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.22,
      transparent: hasBelowFloor,
      opacity: hasBelowFloor ? 0.62 : 1,
      side: THREE.DoubleSide
    }));
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(fCenterX, floor, fCenterZ);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    const gridSize = Math.ceil(Math.max(fWidth, fDepth));
    const gridHelper = new THREE.GridHelper(gridSize, Math.min(48, gridSize), '#44686a', '#2e484a');
    gridHelper.position.set(fCenterX, floor + 0.002, fCenterZ);
    worldGroup.add(gridHelper);

    // Ajustar foco de luz principal al área de la red
    const shadowHalf = Math.max(8, Math.max(fWidth, fDepth) * 0.65);
    keyLight.position.set(sceneCen.x - 8, floor + 14, sceneCen.z + 9);
    keyLight.target.position.copy(sceneCen);
    keyLight.shadow.camera.left = -shadowHalf;
    keyLight.shadow.camera.right = shadowHalf;
    keyLight.shadow.camera.top = shadowHalf;
    keyLight.shadow.camera.bottom = -shadowHalf;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.updateProjectionMatrix();

    // Ejes de referencia en una esquina
    const axisLen = 0.75;
    const axOrigin = [fxMin + 0.6, floor + 0.03, fzMin + 0.6];
    addCylinderBetween(worldGroup, axOrigin, [axOrigin[0] + axisLen, axOrigin[1], axOrigin[2]], 0.015, trackMat(new THREE.MeshBasicMaterial({ color: '#fa8489' })), 6);
    addCylinderBetween(worldGroup, axOrigin, [axOrigin[0], axOrigin[1] + axisLen, axOrigin[2]], 0.015, trackMat(new THREE.MeshBasicMaterial({ color: '#7ce7b8' })), 6);
    addCylinderBetween(worldGroup, axOrigin, [axOrigin[0], axOrigin[1], axOrigin[2] + axisLen], 0.015, trackMat(new THREE.MeshBasicMaterial({ color: '#8ea4fe' })), 6);

    // Abastecimiento
    addSourceAssembly(supplyLayout, floor);

    // Nodo A · SUMINISTRO
    const compactRoot = Boolean(supplyLayout?.isSimplePair);
    addSphereJoint(worldGroup, [0, 0, 0], compactRoot && supplyLayout?.outlet?.shutoff ? 0.018 : 0.055, MAT.rootBlue);
    addTag('A · SUMINISTRO', [0, compactRoot ? 0 : -0.05, 0], compactRoot ? { variant: 'root', dx: -64, dy: -2 } : { variant: 'root', dy: 24 });

    // Tramos de red
    const statusPalette = { yellow: MAT.pipeYellow, orange: MAT.pipeOrange, red: MAT.pipeRed };
    const statusHex = { yellow: '#f0c419', orange: '#f28c28', red: '#e24646' };
    const segs = data.segments.map(s => cache.byId[s.id]).filter(Boolean);

    for (const s of segs) {
      const route = s.route || [{ start: s.start, end: s.end }];
      const isSelectedSegment = s.id === selected && !selectedSubsegment;
      const status = pressureStatus(s.loss, data.limitPa);
      const baseMat = statusPalette[status] || MAT.pipeYellow;
      const radius = Math.max(0.018, (Number(s.diameter) / 1000) * 1.45);

      for (const leg of route) {
        const legSelected = isSelectedSegment || (s.id === selected && leg.subsegmentId === selectedSubsegment);
        const legMat = legSelected
          ? trackMat(new THREE.MeshStandardMaterial({
              color: statusHex[status] || '#f0c419',
              roughness: 0.25,
              metalness: 0.45,
              emissive: statusHex[status] || '#f0c419',
              emissiveIntensity: 0.45
            }))
          : baseMat;
        const belowMat = trackMat(new THREE.MeshStandardMaterial({
          color: statusHex[status] || '#f0c419',
          roughness: 0.45,
          metalness: 0.25,
          transparent: true,
          opacity: 0.55
        }));
        addPipeWithFloorSplit(leg.start, leg.end, floor, radius, legMat, belowMat, legSelected);
        if (route.length > 1) addSphereJoint(worldGroup, leg.end, radius * 1.18, legMat);
        registerHitSegment(worldGroup, leg.start, leg.end, Math.max(radius * 5.5, 0.24), s.id, leg.subsegmentId);
      }

      // Accesorios genéricos / en línea / extremos
      const genericCount = Math.max(0, Math.round(data.segments.find(item => item.id === s.id)?.valves || 0));
      const vCount = Math.min(5, genericCount);
      for (let i = 0; i < vCount; i++) {
        addBallValve(s, network.sampleRoute(s.route, (i + 1) / (vCount + 1)), true);
      }
      for (const accessory of s.accessories || []) {
        if (accessory.type === 'regulator') continue;
        const sample = network.routeAccessorySample(s, s.route, accessory.afterSubsegmentId);
        if (accessory.type === 'shutoff') addBallValve(s, sample, true);
        else if (accessory.type === 'testTee') addTestTee(s, sample, true);
      }
      addEndAccessories(s, s.route);

      // Nodo final / Tee automática
      const hasManualTee = Boolean(fittingCatalog.teeType(s.endAccessories?.teeType));
      const isTee = teeCount(data.segments, s.endNode) > 0 && !hasManualTee;
      if (isTee) {
        addSphereJoint(worldGroup, s.end, Math.max(0.052, radius * 1.9), MAT.teePurple);
        addTag(cw < 580 ? s.endNode : 'TEE · ' + s.endNode, s.end, { variant: 'tee', dy: 24 });
      } else {
        addSphereJoint(worldGroup, s.end, Math.max(0.036, radius * 1.45), MAT.nodeSteel);
        addTag(s.endNode, s.end, { variant: 'node', dx: 12, dy: 20 });
      }

      if (s.applianceConnected) addAppliance3D(s);

      // Etiqueta de identificación del tramo en el punto medio
      const midSample = network.sampleRoute(route, 0.5);
      if (midSample) {
        const isSegSel = s.id === selected;
        const compactPipe = cw < 520 ? s.id + ' · ' + diaLabel(s.diameter) : s.id + ' · Ø ' + diaLabel(s.diameter);
        addTag(compactPipe, midSample.point, { variant: isSegSel ? 'selected' : 'pipe', dy: -14 });
      }
    }
  }

  function updateCameraTransform() {
    const focus = cameraState.target ? new THREE.Vector3(...cameraState.target) : sceneCen.clone();
    const cy = Math.cos(cameraState.yaw);
    const sy = Math.sin(cameraState.yaw);
    const cp = Math.cos(cameraState.pitch);
    const sp = Math.sin(cameraState.pitch);

    const eyeDir = new THREE.Vector3(sy * cp, sp, cy * cp).normalize();
    cam.position.copy(focus).addScaledVector(eyeDir, 60);
    cam.up.set(0, 1, 0);
    cam.lookAt(focus);
    cam.updateMatrixWorld();

    // Calcular encuadre ortográfico automático alrededor del centro de la red (independiente de focus al orbitar/panear)
    const rightAxis = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const upAxisCam = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    let extX = 1.6;
    let extY = 1.6;
    const v = new THREE.Vector3();
    for (const p of currentPoints) {
      v.set(p[0] - sceneCen.x, p[1] - sceneCen.y, p[2] - sceneCen.z);
      const px = Math.abs(v.dot(rightAxis));
      const py = Math.abs(v.dot(upAxisCam));
      if (px > extX) extX = px;
      if (py > extY) extY = py;
    }

    const aspect = Math.max(0.3, cw / Math.max(1, ch));
    const marginScale = cw < 520 ? 2.75 : 2.55;
    const padSpanX = extX * marginScale;
    const padSpanY = extY * marginScale;
    fitSpanY = Math.max(padSpanY, padSpanX / aspect);

    const viewH = fitSpanY / cameraState.zoom;
    const viewW = viewH * aspect;
    cam.left = -viewW / 2;
    cam.right = viewW / 2;
    cam.top = viewH / 2;
    cam.bottom = -viewH / 2;
    cam.near = 0.05;
    cam.far = 220;
    cam.updateProjectionMatrix();
  }

  function updateLabels() {
    if (!labelsHost) return;
    labelsHost.style.display = modelLabelsVisible ? '' : 'none';
    if (!modelLabelsVisible) return;

    const proj = new THREE.Vector3();
    for (const item of labelAnchors) {
      proj.copy(item.pos).project(cam);
      const visible = proj.z >= -1 && proj.z <= 1;
      if (!visible) {
        item.el.style.opacity = '0';
        continue;
      }
      const halfW = (item.el.offsetWidth || 44) / 2 + 4;
      const halfH = (item.el.offsetHeight || 18) / 2 + 4;
      const rawX = (proj.x * 0.5 + 0.5) * cw + item.dx;
      const rawY = (-proj.y * 0.5 + 0.5) * ch + item.dy;
      const x = Math.max(halfW, Math.min(Math.max(halfW, cw - halfW), rawX));
      const y = Math.max(halfH, Math.min(Math.max(halfH, ch - halfH), rawY));
      item.el.style.left = x.toFixed(1) + 'px';
      item.el.style.top = y.toFixed(1) + 'px';
      item.el.style.opacity = '1';
    }
  }

  function drawScene() {
    data = getProject();
    cache = getSimulation();
    selected = getSelected();
    selectedSubsegment = getSelectedSubsegment();
    page = getPage();
    if (page !== 'modelo') return;

    if (isNavigationLocked()) {
      cameraState = { ...DEFAULT_CAMERA };
    }

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (cw !== Math.round(rect.width) || ch !== Math.round(rect.height)) {
      cw = Math.round(rect.width);
      ch = Math.round(rect.height);
      renderer.setSize(cw, ch, false);
    }

    const key = buildKeyForState();
    if (key !== lastBuildKey) {
      lastBuildKey = key;
      rebuildSceneGeometry();
    }

    updateCameraTransform();
    renderer.render(scene, cam);
    updateLabels();
  }

  function resetCamera(render = true) {
    cameraState = { ...DEFAULT_CAMERA };
    orbitPivot = null;
    orbitScreenPos = null;
    if (render) drawScene();
  }

  function worldBasis() {
    cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    return { right, up };
  }

  function zoomAt(x, y, factor) {
    const nextZoom = Math.max(0.35, Math.min(MAX_CAMERA_ZOOM, cameraState.zoom * factor));
    if (nextZoom === cameraState.zoom) return;
    updateCameraTransform();
    const focus = new THREE.Vector3(...(cameraState.target || [sceneCen.x, sceneCen.y, sceneCen.z]));
    const { right, up } = worldBasis();
    const viewH = fitSpanY / cameraState.zoom;
    const worldPerPx = viewH / Math.max(1, ch);
    const dx = (x - cw / 2) * worldPerPx;
    const dy = (ch / 2 - y) * worldPerPx;
    const ratio = 1 - cameraState.zoom / nextZoom;
    focus.addScaledVector(right, dx * ratio).addScaledVector(up, dy * ratio);
    cameraState.target = [focus.x, focus.y, focus.z];
    cameraState.zoom = nextZoom;
    drawScene();
  }

  function panScreen(dx, dy) {
    const focus = new THREE.Vector3(...(cameraState.target || [sceneCen.x, sceneCen.y, sceneCen.z]));
    const { right, up } = worldBasis();
    const viewH = fitSpanY / cameraState.zoom;
    const worldPerPx = viewH / Math.max(1, ch);
    focus.addScaledVector(right, -dx * worldPerPx).addScaledVector(up, dy * worldPerPx);
    cameraState.target = [focus.x, focus.y, focus.z];
  }

  const raycaster = new THREE.Raycaster();
  function pickOrbitPoint(x, y) {
    updateCameraTransform();
    const ndc = new THREE.Vector2((x / Math.max(1, cw)) * 2 - 1, -(y / Math.max(1, ch)) * 2 + 1);
    raycaster.setFromCamera(ndc, cam);
    const hits = raycaster.intersectObjects(worldGroup.children, true)
      .filter(h => h.object.isMesh && h.object.material !== MAT.hitInvisible);
    if (hits.length) return hits[0].point.clone();

    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -currentFloor);
    const planeHit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(floorPlane, planeHit)) {
      const maxReach = Math.max(18, fitSpanY * 1.5);
      const offset = planeHit.clone().sub(sceneCen);
      if (offset.length() > maxReach) offset.setLength(maxReach);
      return sceneCen.clone().add(offset);
    }

    const focus = new THREE.Vector3(...(cameraState.target || [sceneCen.x, sceneCen.y, sceneCen.z]));
    const { right, up } = worldBasis();
    const worldPerPx = (fitSpanY / cameraState.zoom) / Math.max(1, ch);
    return focus.addScaledVector(right, (x - cw / 2) * worldPerPx).addScaledVector(up, (ch / 2 - y) * worldPerPx);
  }

  function setOrbitCenter(x, y) {
    const p = pickOrbitPoint(x, y);
    cameraState.target = [p.x, p.y, p.z];
    drawScene();
  }

  function pickAtScreen(x, y) {
    updateCameraTransform();
    const ndc = new THREE.Vector2((x / Math.max(1, cw)) * 2 - 1, -(y / Math.max(1, ch)) * 2 + 1);
    raycaster.setFromCamera(ndc, cam);
    const hits = raycaster.intersectObjects(pickables, false);
    return hits.length ? hits[0].object.userData : null;
  }

  // Eventos táctiles y de ratón: girar toma como pivote el punto clicado/tocado
  const pointers = new Map();
  let downPoint = null;
  let dragged = false;
  let pinchDist = 0;
  let lastPinchCenter = null;
  let multiTouchGesture = false;
  let orbitPivot = null;
  let orbitScreenPos = null;

  canvas.addEventListener('pointerdown', e => {
    if (isNavigationLocked()) {
      downPoint = { x: e.clientX, y: e.clientY };
      dragged = false;
      multiTouchGesture = false;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downPoint = { x: e.clientX, y: e.clientY };
    if (pointers.size === 1) {
      dragged = false;
      multiTouchGesture = false;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      orbitPivot = pickOrbitPoint(sx, sy);
      orbitScreenPos = { x: sx, y: sy };
    }
    if (pointers.size === 2) {
      const p = [...pointers.values()];
      pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      lastPinchCenter = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
      multiTouchGesture = true;
      dragged = true;
      orbitPivot = null;
      orbitScreenPos = null;
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    if (isNavigationLocked()) {
      if (downPoint && Math.abs(e.clientX - downPoint.x) + Math.abs(e.clientY - downPoint.y) > 7) dragged = true;
      return;
    }
    const p = pointers.get(e.pointerId);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (downPoint && Math.abs(e.clientX - downPoint.x) + Math.abs(e.clientY - downPoint.y) > 7) dragged = true;
    if (pointers.size === 2) {
      const arr = [...pointers.values()];
      const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      const rect = canvas.getBoundingClientRect();
      const center = { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 };
      multiTouchGesture = true;
      if (lastPinchCenter) panScreen(center.x - lastPinchCenter.x, center.y - lastPinchCenter.y);
      if (pinchDist > 0 && d > 0) zoomAt(center.x - rect.left, center.y - rect.top, d / pinchDist);
      else drawScene();
      pinchDist = d;
      lastPinchCenter = center;
    } else if (pointers.size === 1 && !multiTouchGesture) {
      cameraState.yaw -= dx * 0.007;
      cameraState.pitch = Math.min(1.35, Math.max(0.12, cameraState.pitch + dy * 0.005));
      if (orbitPivot && orbitScreenPos) {
        updateCameraTransform();
        const { right, up } = worldBasis();
        const worldPerPx = (fitSpanY / cameraState.zoom) / Math.max(1, ch);
        const offX = (orbitScreenPos.x - cw / 2) * worldPerPx;
        const offY = (ch / 2 - orbitScreenPos.y) * worldPerPx;
        const nextFocus = orbitPivot.clone().addScaledVector(right, -offX).addScaledVector(up, -offY);
        cameraState.target = [nextFocus.x, nextFocus.y, nextFocus.z];
      }
      drawScene();
    }
  });

  canvas.addEventListener('pointerup', e => {
    const rect = canvas.getBoundingClientRect();
    if (pointers.size === 1 && !dragged && !multiTouchGesture) {
      const hit = pickAtScreen(e.clientX - rect.left, e.clientY - rect.top);
      if (hit?.id) onSelect(hit.id, hit.subsegmentId || null, hit.kind || null);
      else onBackgroundClick();
    }
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      pinchDist = 0;
      lastPinchCenter = null;
    }
    if (!pointers.size) {
      multiTouchGesture = false;
      downPoint = null;
      orbitPivot = null;
      orbitScreenPos = null;
    }
  });

  canvas.addEventListener('pointercancel', e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      pinchDist = 0;
      lastPinchCenter = null;
    }
    if (!pointers.size) {
      multiTouchGesture = false;
      downPoint = null;
      orbitPivot = null;
      orbitScreenPos = null;
    }
  });

  canvas.addEventListener('wheel', e => {
    if (isNavigationLocked()) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY > 0 ? 0.9 : 1.1);
  }, { passive: false });

  canvas.addEventListener('dblclick', e => {
    if (isNavigationLocked()) return;
    const rect = canvas.getBoundingClientRect();
    setOrbitCenter(e.clientX - rect.left, e.clientY - rect.top);
  });

  if (typeof window !== 'undefined' && typeof window.ResizeObserver === 'function') {
    new window.ResizeObserver(() => drawScene()).observe(canvas);
  }

  $('resetCamera').onclick = () => { if (!isNavigationLocked()) resetCamera(); };
  $('zoomIn').onclick = () => { if (!isNavigationLocked()) zoomAt(cw / 2, ch / 2, 1.2); };
  $('zoomOut').onclick = () => { if (!isNavigationLocked()) zoomAt(cw / 2, ch / 2, 1 / 1.2); };

  const labelsButton = $('toggleModelLabels');
  labelsButton.onclick = () => {
    modelLabelsVisible = !modelLabelsVisible;
    labelsButton.textContent = modelLabelsVisible ? 'Ocultar etiquetas' : 'Mostrar etiquetas';
    labelsButton.setAttribute?.('aria-pressed', String(modelLabelsVisible));
    updateLabels();
  };

  return {
    drawScene,
    resetCamera,
    setSourceCylindersVisible(visible) {
      sourceCylindersVisible = !!visible;
      lastBuildKey = '';
      drawScene();
      return sourceCylindersVisible;
    },
    areSourceCylindersVisible: () => sourceCylindersVisible,
    getCameraState: () => ({
      ...cameraState,
      target: cameraState.target && [...cameraState.target]
    })
  };
});
