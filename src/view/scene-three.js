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
  const MAT = {
    steelBase: new THREE.MeshStandardMaterial({ color: '#3a444a', roughness: 0.55, metalness: 0.72 }),
    cylinderPaint: new THREE.MeshPhysicalMaterial({ color: '#eab026', roughness: 0.24, metalness: 0.20, clearcoat: 0.75, clearcoatRoughness: 0.16 }),
    weldBand: new THREE.MeshStandardMaterial({ color: '#b48016', roughness: 0.44, metalness: 0.45 }),
    brass: new THREE.MeshStandardMaterial({ color: '#d4a644', roughness: 0.26, metalness: 0.88 }),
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

  // Geometrías compartidas del cilindro GLP de 45 kg (reutilizadas)
  const CYL_H = 1.35;
  const CYL_R = 0.19;
  const cylSharedGeos = (() => {
    const basePts = [
      [0, 0.004], [CYL_R * 0.82, 0.004], [CYL_R * 0.90, 0.022], [CYL_R * 0.90, 0.090], [CYL_R * 0.78, 0.112], [0, 0.112]
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const bodyPts = [
      [0, 0.072], [CYL_R * 0.50, 0.072], [CYL_R * 0.74, 0.102], [CYL_R * 0.90, 0.152],
      [CYL_R * 0.97, 0.218], [CYL_R * 0.995, 0.292], [CYL_R * 0.995, CYL_H * 0.725],
      [CYL_R * 0.985, CYL_H * 0.770], [CYL_R * 0.91, CYL_H * 0.812], [CYL_R * 0.78, CYL_H * 0.848],
      [CYL_R * 0.60, CYL_H * 0.875], [CYL_R * 0.40, CYL_H * 0.892], [CYL_R * 0.22, CYL_H * 0.896], [0, CYL_H * 0.896]
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return {
      base: new THREE.LatheGeometry(basePts, 36),
      body: new THREE.LatheGeometry(bodyPts, 42),
      weld: new THREE.TorusGeometry(CYL_R * 0.996, 0.006, 8, 42),
      collar: new THREE.TorusGeometry(CYL_R * 0.44, 0.017, 12, 36),
      post: new THREE.BoxGeometry(0.036, CYL_H * 0.108, 0.018),
      valveNeck: new THREE.CylinderGeometry(0.022, 0.027, 0.074, 14),
      valveHex: new THREE.CylinderGeometry(0.030, 0.030, 0.038, 6),
      wheelStem: new THREE.CylinderGeometry(0.009, 0.009, 0.030, 10),
      wheel: new THREE.TorusGeometry(0.036, 0.009, 8, 22),
      wheelHub: new THREE.CylinderGeometry(0.015, 0.015, 0.014, 10)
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

  function registerHitSegment(parent, aArr, bArr, hitRadius, pickId, subsegmentId = null) {
    const a = new THREE.Vector3(...aArr);
    const b = new THREE.Vector3(...bArr);
    const delta = b.clone().sub(a);
    const len = delta.length();
    if (len < 1e-5) return;
    const hit = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(hitRadius, hitRadius, len, 8)), MAT.hitInvisible);
    hit.position.copy(a).lerp(b, 0.5);
    alignToDirection(hit, delta);
    hit.userData = { id: pickId, subsegmentId };
    parent.add(hit);
    pickables.push(hit);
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
    const diaM = Number(s?.diameter || data.segments.find(item => item.from === 'ROOT')?.diameter || 12.7) / 1000;
    const bodyR = Math.max(diaM * 1.9, 0.036);
    const len = Math.max(bodyR * 3.1, 0.13);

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

  function addTestTee(s, sample, interactive = true) {
    if (!sample) return;
    const g = new THREE.Group();
    const r = Math.max(0.028, (Number(s?.diameter || 12.7) / 1000) * 1.6);
    const dirVec = new THREE.Vector3(
      sample.end[0] - sample.start[0],
      sample.end[1] - sample.start[1],
      sample.end[2] - sample.start[2]
    );
    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r, r, r * 3.4, 14)), MAT.brass);
    sleeve.castShadow = true;
    g.add(sleeve);

    const branch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r * 0.82, r * 0.82, r * 3.0, 12)), MAT.brass);
    branch.position.set(0, 0, r * 1.5);
    branch.rotation.x = Math.PI / 2;
    branch.castShadow = true;
    g.add(branch);

    const hexCap = addHexNut(g, r * 1.12, r * 1.2, MAT.purpleCap);
    hexCap.position.set(0, 0, r * 3.15);
    hexCap.rotation.x = Math.PI / 2;

    g.position.set(...sample.point);
    alignToDirection(g, dirVec);
    worldGroup.add(g);

    const tipWorld = new THREE.Vector3(0, 0, r * 3.4).applyQuaternion(g.quaternion).add(g.position);
    addTag('TEE PRUEBA', [tipWorld.x, tipWorld.y, tipWorld.z], { variant: 'purple', dy: -12 });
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

  function addRegulatorVisual(regulator) {
    const point = regulator.point;
    const dirName = regulator.subsegments.at(-1)?.dir || '+Y';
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
    addTag(regulator.id, [point[0], point[1] + REGULATOR_HEIGHT_M + 0.08, point[2]], { variant: 'subtle', dy: -6 });
  }

  function addCylinder45Kg(cylinder, regulatorPoint) {
    const g = new THREE.Group();
    const baseY = cylinder.center[1] - cylinder.height / 2;
    g.position.set(cylinder.center[0], baseY, cylinder.center[2]);

    const addPart = (geo, mat, pos = null, rot = null) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(...pos);
      if (rot) m.rotation.set(...rot);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    addPart(cylSharedGeos.base, MAT.steelBase);
    addPart(cylSharedGeos.body, MAT.cylinderPaint);
    addPart(cylSharedGeos.weld, MAT.weldBand, [0, CYL_H * 0.455, 0], [Math.PI / 2, 0, 0]);
    addPart(cylSharedGeos.collar, MAT.cylinderPaint, [0, CYL_H * 0.985, 0], [Math.PI / 2, 0, 0]);

    for (let i = 0; i < 3; i++) {
      const ang = (i * 2 * Math.PI) / 3 + 0.35;
      addPart(cylSharedGeos.post, MAT.cylinderPaint, [Math.cos(ang) * CYL_R * 0.43, CYL_H * 0.93, Math.sin(ang) * CYL_R * 0.43], [0, -ang, 0]);
    }

    addPart(cylSharedGeos.valveNeck, MAT.brass, [0, CYL_H * 0.925, 0]);
    addPart(cylSharedGeos.valveHex, MAT.brass, [0, CYL_H * 0.955, 0]);
    addPart(cylSharedGeos.wheelStem, MAT.brass, [0, CYL_H * 0.982, 0]);
    addPart(cylSharedGeos.wheel, MAT.darkRubber, [0, CYL_H * 0.996, 0], [Math.PI / 2, 0, 0]);
    addPart(cylSharedGeos.wheelHub, MAT.brass, [0, CYL_H * 0.996, 0]);

    const valveLocal = new THREE.Vector3(0, CYL_H * 0.956, 0);
    const valveWorld = valveLocal.clone().add(g.position);
    const toRegHoriz = new THREE.Vector3(regulatorPoint[0] - valveWorld.x, 0, regulatorPoint[2] - valveWorld.z);
    if (toRegHoriz.lengthSq() < 1e-6) toRegHoriz.set(0, 0, 1);
    else toRegHoriz.normalize();

    const nozzle = addHexNut(g, 0.018, 0.040, MAT.brass);
    nozzle.position.set(toRegHoriz.x * 0.038, CYL_H * 0.956, toRegHoriz.z * 0.038);
    alignToDirection(nozzle, toRegHoriz);
    worldGroup.add(g);

    // Flexible curvo hasta el regulador
    const startW = valveWorld.clone().addScaledVector(toRegHoriz, 0.056);
    const sideBack = toRegHoriz.clone().negate();
    const endW = new THREE.Vector3(...regulatorPoint).addScaledVector(sideBack, 0.052).add(new THREE.Vector3(0, 0.025, 0));
    const midA = startW.clone().lerp(endW, 0.38).add(new THREE.Vector3(0, 0.16, 0));
    const midB = startW.clone().lerp(endW, 0.72).add(new THREE.Vector3(0, 0.09, 0));
    const curve = new THREE.CatmullRomCurve3([startW, midA, midB, endW]);
    const hose = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 18, 0.011, 8, false)), MAT.braidedHose);
    hose.castShadow = true;
    worldGroup.add(hose);

    const endNut = addHexNut(worldGroup, 0.017, 0.030, MAT.brass);
    endNut.position.copy(endW);
    alignToDirection(endNut, endW.clone().sub(midB));
  }

  function addSourceAssembly(layout, floor) {
    if (!layout) return;
    const pipeLegs = [...layout.outlet.legs, ...layout.collector, ...layout.regulators.flatMap(item => item.route)];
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

    for (const regulator of layout.regulators) addRegulatorVisual(regulator);

    if (layout.outlet.shutoff) addBallValve({ id: 'SOURCE', diameter: 12.7 }, layout.outlet.shutoffPoint, false);
    if (layout.outlet.testTee && layout.outlet.testTeePoint) addTestTee({ id: 'SOURCE', diameter: 12.7 }, layout.outlet.testTeePoint, false);

    if (layout.assembly.cylinderCount > 0 || layout.regulators.length > 0) {
      const c = layout.collectorCenter || [0, 0, 0];
      addTag(layout.assembly.cylinderCount + ' CIL. · ' + layout.regulators.length + ' REG.', [c[0], c[1] + 0.42, c[2]], { variant: 'subtle', dy: -22 });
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

  function addAppliance3D(s) {
    const at = s.end;
    const dir = directions[s.dir] || [1, 0, 0];
    const offset = Math.abs(dir[0]) > 0.01 ? [0, 0, 1] : [1, 0, 0];
    const center = [at[0] + offset[0] * 0.9, at[1], at[2] + offset[2] * 0.9];
    const type = s.deviceType || 'otro';
    const isCocina = type === 'cocina';
    const isCalefon = type === 'calefon' || type === 'caldera';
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
    const dims = isCocina ? [1.05, 0.78, 0.70] : isCalefon ? [0.68, 1.12, 0.36] : isBanoMaria ? [0.96, 0.86, 0.68] : isAnafre ? [0.76, 0.42, 0.76] : [0.86, 0.90, 0.64];
    const [w, h, d] = dims;

    const addBox = (bw, bh, bd, mat, pos) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw, bh, bd)), mat);
      m.position.set(...pos);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    const bodyMat = isCalefon ? MAT.whiteEnamel : isCocina ? MAT.whiteEnamel : isAnafre ? MAT.applianceWarm : MAT.applianceSteel;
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
    } else if (isCalefon) {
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

    g.position.set(...center);
    worldGroup.add(g);

    const title = s.device || applianceName(type);
    const labelText = cw < 580 ? title : title + ' · ' + format(s.powerKw || 0, 1) + ' kW';
    addTag(labelText, [center[0], center[1] + h / 2 + 0.25, center[2]], { variant: 'device', dy: -8 });
    registerHitSegment(worldGroup, at, center, 0.28, s.id);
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

    const supplyLayout = sourceAssemblyApi.layout(data.sourceAssembly);
    const floor = sourceAssemblyApi.floorLevel(supplyLayout);
    const floorAnchor = supplyLayout.regulators[0]?.point || [0, 0, 0];
    const assemblyPoints = sourceCylindersVisible ? supplyLayout.points : supplyLayout.pointsWithoutCylinders;

    const pts = [
      [0, 0, 0],
      [floorAnchor[0], floor, floorAnchor[2]],
      ...assemblyPoints,
      ...Object.values(cache.points || {}),
      ...Object.values(cache.byId || {}).flatMap(s => s.path || [])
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
    addSphereJoint(worldGroup, [0, 0, 0], 0.055, MAT.rootBlue);
    addTag('A · SUMINISTRO', [0, -0.05, 0], { variant: 'root', dy: 24 });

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

    // Calcular encuadre ortográfico automático de todos los puntos en el plano de cámara
    const inv = cam.matrixWorldInverse;
    let extX = 1.6;
    let extY = 1.6;
    const v = new THREE.Vector3();
    for (const p of currentPoints) {
      v.set(p[0], p[1], p[2]).applyMatrix4(inv);
      if (Math.abs(v.x) > extX) extX = Math.abs(v.x);
      if (Math.abs(v.y) > extY) extY = Math.abs(v.y);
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
  function setOrbitCenter(x, y) {
    updateCameraTransform();
    const ndc = new THREE.Vector2((x / Math.max(1, cw)) * 2 - 1, -(y / Math.max(1, ch)) * 2 + 1);
    raycaster.setFromCamera(ndc, cam);
    const hits = raycaster.intersectObjects(pickables, false);
    if (hits.length) {
      const p = hits[0].point;
      cameraState.target = [p.x, p.y, p.z];
    } else {
      const focus = new THREE.Vector3(...(cameraState.target || [sceneCen.x, sceneCen.y, sceneCen.z]));
      const { right, up } = worldBasis();
      const viewH = fitSpanY / cameraState.zoom;
      const worldPerPx = viewH / Math.max(1, ch);
      focus.addScaledVector(right, (x - cw / 2) * worldPerPx).addScaledVector(up, (ch / 2 - y) * worldPerPx);
      cameraState.target = [focus.x, focus.y, focus.z];
    }
    drawScene();
  }

  function pickAtScreen(x, y) {
    updateCameraTransform();
    const ndc = new THREE.Vector2((x / Math.max(1, cw)) * 2 - 1, -(y / Math.max(1, ch)) * 2 + 1);
    raycaster.setFromCamera(ndc, cam);
    const hits = raycaster.intersectObjects(pickables, false);
    return hits.length ? hits[0].object.userData : null;
  }

  // Eventos táctiles y de ratón idénticos a scene.cjs (con bloqueo estático en móvil sin ampliar)
  const pointers = new Map();
  let downPoint = null;
  let dragged = false;
  let pinchDist = 0;
  let lastPinchCenter = null;
  let multiTouchGesture = false;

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
    }
    if (pointers.size === 2) {
      const p = [...pointers.values()];
      pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      lastPinchCenter = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
      multiTouchGesture = true;
      dragged = true;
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
      drawScene();
    }
  });

  canvas.addEventListener('pointerup', e => {
    const rect = canvas.getBoundingClientRect();
    if (pointers.size === 1 && !dragged && !multiTouchGesture) {
      const hit = pickAtScreen(e.clientX - rect.left, e.clientY - rect.top);
      if (hit?.id) onSelect(hit.id, hit.subsegmentId || null);
    }
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      pinchDist = 0;
      lastPinchCenter = null;
    }
    if (!pointers.size) {
      multiTouchGesture = false;
      downPoint = null;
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
