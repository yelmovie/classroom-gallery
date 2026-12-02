import {
  ACESFilmicToneMapping, BufferGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group,
  HemisphereLight, PerspectiveCamera, Points, PointsMaterial, Quaternion, Raycaster, Scene,
  Mesh, MeshBasicMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { artworkGeometry, artworkHit, createArtwork, releaseArtwork, syncArtworkAppreciation, updateArtwork } from './artwork.js';
import { createVillageAvatars, readCharacters } from './avatars.js';
import { applyCameraTrip, createCameraTrip, createVillageRoute, EXHIBIT_FOV, WALK_FOV } from './camera-path.js';
import { allocateSlots, createLayoutStore, slotOrder } from './layout.js';
import { createGameplay } from './gameplay.js';

const assets = '/exhibit-3d/assets/';
const characters = '/exhibit-3d/characters/';
const settings = new Map([
  ['christmas', { file: 'christmas-v2.glb', sky: 0xcbdcff, key: 0xffe4c6, particle: 0xe1edf9, flakes: 85 }],
  ['halloween', { file: 'halloween-v1.glb', sky: 0xc8bbff, key: 0xffd4aa, particle: 0xffc075, flakes: 38 }],
  ['chuseok', { file: 'chuseok-v1.glb', sky: 0xc9dcff, key: 0xffdeb5, particle: 0xffe6a8, flakes: 35 }],
  ['hangeul', { file: 'hangeul-v1.glb', sky: 0xd7eaff, key: 0xffe9b8, particle: 0xe6b466, flakes: 46 }],
]);
const stationStops = { overview: undefined, snow_path: 0, tree: 4, window: 8 };
const modelError = '전시장을 불러오지 못했어요.';

function readAnchors(model) {
  model.updateMatrixWorld(true);
  function anchor(name) {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(modelError);
    return {
      position: node.getWorldPosition(new Vector3()),
      rotation: node.getWorldQuaternion(new Quaternion()),
    };
  }

  function viewpoint(name, fov, stop, index) {
    const position = anchor(name + '_eye').position;
    const target = anchor(name + '_target').position;
    if (position.distanceToSquared(target) < 0.01) throw new Error(modelError);
    return { position, target, fov, stop, index };
  }

  return {
    slots: new Map(slotOrder.map((name) => [name, anchor(name)])),
    views: new Map(Object.entries(stationStops).map(([name, stop]) =>
      [name, viewpoint('view_' + name, EXHIBIT_FOV, stop)])),
    trail: Array.from({ length: 9 }, (_, index) =>
      viewpoint('walk_' + String(index).padStart(2, '0'), WALK_FOV, index, index)),
  };
}

function disposeRoom(model) {
  if (!model || model.userData.exhibitDisposed) return;
  model.userData.exhibitDisposed = true;
  const resources = new Set();
  model.traverse((node) => {
    if (!node.isMesh) return;
    resources.add(node.geometry);
    for (const material of [node.material].flat()) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) resources.add(value);
      }
    }
  });
  for (const resource of resources) resource.dispose();
}

function addLighting(scene, { sky, key: keyColor }) {
  scene.add(new HemisphereLight(sky, 0x354b58, 2.15));
  const key = new DirectionalLight(keyColor, 2.1);
  key.position.set(-7, 12, 10);
  const fill = new DirectionalLight(0x94bfff, 0.80);
  fill.position.set(8, 6, -9);
  scene.add(key, fill);
}

function makeAtmosphere({ particle, flakes: count }, snowy) {
  const points = new Float32Array(count * 3);
  const flakes = Array.from({ length: count }, (_, index) => {
    const variation = (seed) => ((index * seed + seed) % 137) / 137;
    return {
      x: variation(89) * 32 - 16,
      y: variation(67) * 11,
      z: variation(53) * 27 - 13.5,
      speed: 0.19 + variation(31) * 0.30,
      phase: index * 0.83,
    };
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  const material = new PointsMaterial({
    color: particle, size: snowy ? 0.062 : 0.043, transparent: true,
    opacity: snowy ? 0.66 : 0.49, depthWrite: false, toneMapped: false,
  });
  const object = new Points(geometry, material);
  object.frustumCulled = false;
  function update(elapsed) {
    const position = geometry.getAttribute('position');
    for (let index = 0; index < count; index += 1) {
      const snow = flakes[index];
      const y = ((snow.y - elapsed * snow.speed) % 11 + 11) % 11;
      position.setXYZ(index, snow.x + Math.sin(snow.phase + elapsed * 0.40) * 0.25, y, snow.z);
    }
    position.needsUpdate = true;
  }
  update(0);
  return { object, update };
}

function createRoom(world, cast, templates, anchors, { theme, container, paintDrawing, signal, onPick, onFailure, samples = [], showExhibition = true, gameplay = false, onPlayerPick, onMove }) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'default' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'exhibit-3d-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  const scene = new Scene();
  const themeSettings = settings.get(theme);
  addLighting(scene, themeSettings);
  const layer = new Group();
  const atmosphere = makeAtmosphere(themeSettings, theme === 'christmas');
  scene.add(world, layer, atmosphere.object);
  const blockers = [];
  world.traverse((node) => {
    if (!node.isMesh) return;
    if (!showExhibition && node.name.startsWith('display_')) node.visible = false;
    if (node.visible) blockers.push(node);
  });

  const camera = new PerspectiveCamera(EXHIBIT_FOV, 1, 0.075, 120);
  const route = createVillageRoute(anchors.trail);
  const villagers = createVillageAvatars(templates, route, anchors.trail, blockers, container, { theme, gameplay, onPlayerPick });
  const cameraRay = new Raycaster();
  const cameraDirection = new Vector3();
  const cameraOrigin = new Vector3();
  const collisionMaterial = gameplay ? new MeshBasicMaterial({ side: DoubleSide }) : null;
  const cameraBlockers = gameplay ? blockers.map((mesh) => {
    const proxy = new Mesh(mesh.geometry, collisionMaterial);
    proxy.matrixWorld.copy(mesh.matrixWorld);
    return proxy;
  }) : [];
  function constrainCamera(target, desired) {
    cameraOrigin.copy(target); cameraOrigin.y += 0.45;
    cameraDirection.copy(desired).sub(cameraOrigin);
    cameraRay.far = cameraDirection.length();
    cameraRay.near = 0.3;
    cameraDirection.normalize();
    cameraRay.set(cameraOrigin, cameraDirection);
    const hit = cameraRay.intersectObjects(cameraBlockers, false)[0];
    if (hit) desired.copy(cameraOrigin).addScaledVector(cameraDirection, Math.max(0.55, hit.distance - 0.28));
  }
  const playerControls = gameplay ? createGameplay({ theme, camera, canvas, ground: villagers.ground, onMove, constrainCamera }) : null;
  scene.add(villagers.group);
  const atmosphereStart = performance.now();
  const geometry = artworkGeometry();
  const tiles = new Map();
  const tileById = new Map();
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let storage;
  try { storage = window.localStorage; } catch { /* The exhibit also supports restricted browsers. */ }
  const store = createLayoutStore(storage);

  let lastScope = '';
  let lastRevision;
  let hoveredId;
  let pending = [];
  let transition;
  let view = anchors.views.get('overview');
  let settledView = view;
  let cameraRouteIndex;
  let currentFocus;
  let frameId = null;
  let paused = false;
  let destroyed = false;
  let size = { width: 0, height: 0, pixelRatio: 0 };

  function fit(preset) {
    if (preset.index !== undefined) return preset.position.clone();
    return preset.position.clone().sub(preset.target)
      .multiplyScalar(Math.max(1, 1.29 / camera.aspect)).add(preset.target);
  }

  function snap(preset) {
    camera.position.copy(fit(preset));
    camera.lookAt(preset.target);
    camera.fov = preset.fov;
    camera.updateProjectionMatrix();
    cameraRouteIndex = preset.index;
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    const bounds = rect.width > 0 && rect.height > 0 ? rect : container.parentElement.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
    if (width === size.width && height === size.height && pixelRatio === size.pixelRatio) return;
    size = { width, height, pixelRatio };
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!transition && !gameplay) snap(currentFocus ?? view);
    if (paused) drawFrame(performance.now());
    else schedule();
  }

  function cancelTransition() {
    if (!transition) return;
    const previous = transition;
    transition = undefined;
    previous.resolve(false);
  }

  function moveTo(preset, followRoute = false) {
    cancelTransition();
    if (destroyed) return Promise.resolve(false);
    if (motion.matches || paused || document.hidden) {
      snap(preset);
      if (preset === view) settledView = view;
      schedule();
      return Promise.resolve(true);
    }
    const stops = [];
    const from = cameraRouteIndex ?? settledView.stop;
    const to = preset.stop;
    if (followRoute && from !== undefined && to !== undefined && from !== to) {
      if (cameraRouteIndex === undefined) stops.push(anchors.trail[from]);
      stops.push(...route.between(from, to));
    }
    if (stops.at(-1) !== preset) stops.push(preset);
    const duration = followRoute ? Math.min(2600, 620 + 230 * (stops.length - 1)) : 380;
    const trip = createCameraTrip(camera, cameraRouteIndex, stops, fit, duration);
    return new Promise((resolve) => {
      transition = { ...trip, began: performance.now(), resolve };
      schedule();
    });
  }

  function updateCamera(time) {
    if (!transition) return;
    const trip = transition;
    const progress = motion.matches ? 1 : Math.min(1, Math.max(0, (time - trip.began) / trip.duration));
    cameraRouteIndex = applyCameraTrip(camera, route, trip, progress);
    if (progress === 1) {
      snap(trip.end);
      if (trip.end === view) settledView = view;
      transition = undefined;
      trip.resolve(true);
    }
  }

  function setView({ type, zoneId, node }) {
    if (gameplay) return Promise.resolve(true);
    const preset = type === 'walk' ? anchors.trail[node] : anchors.views.get(type === 'zone' ? zoneId : 'overview');
    if (!preset) return Promise.resolve(false);
    if (!currentFocus && view === preset && settledView === preset && !transition) return Promise.resolve(true);
    const followRoute = !currentFocus && view !== preset;
    currentFocus = undefined;
    view = preset;
    return moveTo(preset, followRoute);
  }

  function focusDrawing(id) {
    if (gameplay) return Promise.resolve(true);
    const tile = tileById.get(id);
    if (!tile || tile.drawing.status !== 'published') return Promise.resolve(false);
    const point = tile.group.position.clone();
    const front = new Vector3(0, 0, 1).applyQuaternion(tile.group.quaternion).normalize();
    const from = camera.position.clone().sub(point);
    const distance = Math.min(3.2, from.length() * 0.8);
    const position = point.clone().addScaledVector(from.normalize(), distance);
    position.y = Math.max(1.1, position.y);
    currentFocus = { position, target: point.clone().addScaledVector(front, 0.045), fov: camera.fov };
    return moveTo(currentFocus);
  }

  function forget(slot) {
    const tile = tiles.get(slot);
    if (!tile) return;
    tiles.delete(slot);
    tileById.delete(tile.drawing.id);
    if (tile.drawing.id === hoveredId) {
      hoveredId = undefined;
      canvas.style.cursor = '';
    }
    releaseArtwork(tile);
  }

  function sync({ room, theme: incomingTheme, revision, drawings, showSamples }) {
    if (destroyed || incomingTheme !== theme) return;
    const scope = room + ':' + theme;
    if (scope === lastScope && revision < lastRevision) return;
    const sameRoom = scope === lastScope;
    lastScope = scope;
    lastRevision = revision;
    const published = drawings.filter((drawing) => drawing.status === 'published' && drawing.theme === theme);
    const placements = allocateSlots(published, store.get(scope));
    store.set(scope, revision, placements);

    const visible = !placements.size && showSamples ? allocateSlots(samples, {}) : placements;
    for (const [slot, tile] of tiles) {
      if (visible.get(slot)?.id !== tile.drawing.id) forget(slot);
      else syncArtworkAppreciation(tile, visible.get(slot));
    }
    pending = [...visible].filter(([slot]) => !tiles.has(slot))
      .map(([slot, drawing]) => ({ slot, drawing, reveal: sameRoom && drawing.status === 'published' }));
    schedule();
  }

  function addTiles(time) {
    for (const { slot, drawing, reveal } of pending.splice(0, 5)) {
      const anchor = anchors.slots.get(slot);
      const tile = createArtwork(geometry, paintDrawing, drawing, anchor.position, anchor.rotation, reveal ? time : null);
      tiles.set(slot, tile);
      tileById.set(drawing.id, tile);
      layer.add(tile.group);
    }
  }

  function syncPlayers(players, selfId) {
    if (destroyed) return;
    const own = players.find((player) => player.id === selfId);
    playerControls?.sync(own, Boolean(own?.penaltyUntil));
    villagers.sync(players, selfId);
    schedule();
  }

  function pick(event) {
    if (destroyed || paused || transition || document.hidden) return undefined;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return undefined;
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    raycaster.setFromCamera(pointer, camera);
    const clickable = [...tiles.values()].filter((tile) => tile.drawing.status === 'published');
    const targets = clickable.flatMap((tile) => tile.gift.group.visible ? [tile.face, tile.gift.gift, tile.gift.badge] : [tile.face]);
    for (const hit of raycaster.intersectObjects(targets, false)) {
      const tile = tileById.get(hit.object.userData.artworkId);
      if (!tile || (hit.object === tile.face && !artworkHit(tile, hit.uv))) continue;
      // Only cast against the environment once a real artwork surface was hit.
      raycaster.far = Math.max(0, hit.distance - 0.035);
      const blocked = raycaster.intersectObjects(blockers, false).length > 0;
      raycaster.far = Infinity;
      return blocked ? undefined : tile.drawing.id;
    }
    return undefined;
  }

  function hover(event) {
    const id = event.pointerType === 'touch' ? undefined : pick(event);
    if (hoveredId === id) return;
    hoveredId = id;
    canvas.style.cursor = id ? 'pointer' : '';
    schedule();
  }

  function clearHover() {
    hoveredId = undefined;
    canvas.style.cursor = '';
    schedule();
  }

  function select(event) {
    if (playerControls && !playerControls.canSelect()) return;
    const id = pick(event);
    if (id) { playerControls?.stop(); onPick(id); return; }
    if (playerControls && !paused) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
      raycaster.setFromCamera(pointer, camera);
      const playerId = villagers.pick(raycaster);
      if (playerId) { playerControls.stop(); onPlayerPick?.(playerId); return; }
      const hit = raycaster.intersectObjects(blockers, false)[0];
      if (hit && hit.point.y < 1.2) playerControls.tap(hit.point);
    }
  }

  function drawFrame(time) {
    if (destroyed) return;
    addTiles(time);
    if (!paused) updateCamera(time);
    playerControls?.tick(time, paused);
    const elapsed = (time - atmosphereStart) / 1000;
    if (!motion.matches && !paused) atmosphere.update(elapsed);
    atmosphere.object.visible = !motion.matches;
    villagers.update(time, elapsed, motion.matches || paused, camera, size, playerControls?.position);
    for (const tile of tiles.values()) {
      updateArtwork(tile, time, motion.matches, tile.drawing.id === hoveredId);
    }
    renderer.render(scene, camera);
  }

  function tick(time) {
    frameId = null;
    if (destroyed || document.hidden) return;
    try { drawFrame(time); } catch (error) {
      fail(error);
      return;
    }
    if ((!paused && (!motion.matches || gameplay)) || pending.length || transition) schedule();
  }

  function schedule() {
    if (!destroyed && !document.hidden && frameId === null) frameId = requestAnimationFrame(tick);
  }

  function setPaused(value) {
    paused = value;
    if (paused) playerControls?.stop();
    if (paused) cancelTransition();
    schedule();
  }

  function visibility() {
    if (document.hidden) cancelTransition();
    else schedule();
  }

  function fail(error) {
    if (destroyed) return;
    destroy();
    onFailure(error);
  }

  function contextLost(event) {
    event.preventDefault();
    fail(new Error(modelError));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelTransition();
    if (frameId !== null) cancelAnimationFrame(frameId);
    observer.disconnect();
    motion.removeEventListener('change', schedule);
    document.removeEventListener('visibilitychange', visibility);
    signal?.removeEventListener('abort', destroy);
    canvas.removeEventListener('pointermove', hover);
    canvas.removeEventListener('pointerleave', clearHover);
    canvas.removeEventListener('click', select);
    canvas.removeEventListener('webglcontextlost', contextLost);
    for (const slot of tiles.keys()) forget(slot);
    pending = [];
    geometry.dispose();
    villagers.dispose();
    playerControls?.destroy();
    collisionMaterial?.dispose();
    cameraBlockers.length = 0;
    disposeRoom(cast);
    atmosphere.object.geometry.dispose();
    atmosphere.object.material.dispose();
    disposeRoom(world);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  const observer = new ResizeObserver(() => {
    if (destroyed) return;
    try { resize(); } catch (error) { fail(error); }
  });
  try {
    container.append(canvas);
    snap(view);
    resize();
    observer.observe(container);
    canvas.addEventListener('pointermove', hover);
    canvas.addEventListener('pointerleave', clearHover);
    canvas.addEventListener('click', select);
    canvas.addEventListener('webglcontextlost', contextLost);
    motion.addEventListener('change', schedule);
    document.addEventListener('visibilitychange', visibility);
    signal?.addEventListener('abort', destroy, { once: true });
    drawFrame(performance.now());
  } catch (error) {
    destroy();
    throw error;
  }

  return { sync, syncPlayers, setView, focusDrawing, setPaused, destroy,
    setInput: (input) => playerControls?.setInput(input),
    setControlMode: (mode) => playerControls?.setControlMode(mode),
    rotateCamera: (direction) => playerControls?.rotateCamera(direction),
    cycleCameraHeight: () => playerControls?.cycleCameraHeight(),
    zoomCamera: (direction) => playerControls?.zoomCamera(direction),
    resetCamera: () => playerControls?.resetCamera(),
    setMovementEnabled: (enabled) => playerControls?.setMovementEnabled(enabled),
    setSelectedPlayer: (id) => villagers.setSelectedPlayer(id),
    getPlayerPosition: () => playerControls?.position,
  };
}

export async function mountExhibit(options) {
  const { signal, theme = 'christmas' } = options;
  const filename = settings.get(theme)?.file;
  if (!filename) throw new Error(modelError);
  async function modelData(url) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(modelError);
    return response.arrayBuffer();
  }

  const [buildingData, characterData] = await Promise.all([
    modelData(assets + filename),
    modelData(characters + theme + '-v1.glb'),
  ]);
  const loader = new GLTFLoader();
  let model;
  let cast;
  let animations;
  try {
    signal?.throwIfAborted();
    ({ scene: model } = await loader.parseAsync(buildingData, assets));
    ({ scene: cast, animations } = await loader.parseAsync(characterData, characters));
    signal?.throwIfAborted();
    const anchors = readAnchors(model);
    return createRoom(model, cast, readCharacters(cast, animations), anchors, { ...options, theme });
  } catch (error) {
    disposeRoom(model);
    disposeRoom(cast);
    throw error;
  }
}
