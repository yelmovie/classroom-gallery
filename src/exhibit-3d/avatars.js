import { AnimationMixer, Group, LoopOnce, Mesh, MeshStandardMaterial, Raycaster, RingGeometry, Vector3 } from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { villageCharacter } from '../../public/village-characters.js';
import { createSweet, releaseGiftModel } from './artwork.js';

const limit = 30;
const bubbleDuration = 8500;
const giftReleaseTime = 17 / 24;

export function readCharacters(library, animations = []) {
  return Array.from({ length: limit }, (_, index) => {
    const name = 'character_' + String(index).padStart(2, '0');
    const template = library.getObjectByName(name);
    if (!template) throw new Error('마을 캐릭터를 불러오지 못했어요.');
    template.animations = animations.filter((clip) => clip.name.startsWith(name + '_'));
    return template;
  });
}

export function createVillageAvatars(templates, route, trail, terrain, container, { theme, gameplay = false, onPlayerPick } = {}) {
  const group = new Group();
  const bubbleLayer = document.createElement('div');
  bubbleLayer.className = 'village-bubbles';
  container.append(bubbleLayer);
  const last = trail.length - 1;
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0);
  const origin = new Vector3();
  const position = new Vector3();
  const direction = new Vector3();
  const head = new Vector3();
  const groundCache = new Map();
  function ground(x, z) {
    const key = Math.round(x * 5) + ':' + Math.round(z * 5);
    if (groundCache.has(key)) return groundCache.get(key);
    origin.set(x, 1.2, z); ray.set(origin, down); ray.far = 8;
    const y = ray.intersectObjects(terrain, false)[0]?.point.y ?? 0;
    groundCache.set(key, y); return y;
  }
  const ringGeometry = new RingGeometry(0.46, 0.52, 32);
  const ringMaterial = new MeshStandardMaterial({ color: 0xa4e4d0, roughness: 1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const players = new Map();
  const extras = new Map();
  const available = templates.map((_, index) => index).sort(() => Math.random() - 0.5);
  let self, selected, lastFrame;

  function makeAvatar(variant) {
    const template = templates[variant];
    const model = cloneSkeleton(template);
    model.position.set(0, 0, 0);
    const actor = new Group(); actor.add(model); group.add(actor);
    const mixer = new AnimationMixer(model);
    const actions = new Map(template.animations.map((clip) => [clip.name.split('_').at(-1), mixer.clipAction(clip)]));
    for (const name of ['sit', 'jump', 'place']) {
      const once = actions.get(name);
      if (once) {
        once.setLoop(LoopOnce, 1);
        once.clampWhenFinished = true;
      }
    }
    const freeSide = template.userData.carry_side === 'l' ? 'r' : 'l';
    const freeHand = model.getObjectByName('hand_' + freeSide + '_' + template.name.slice(-2));
    const ring = new Mesh(ringGeometry, ringMaterial); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.025; ring.visible = false; actor.add(ring);
    actor.userData.rig = { model, mixer, actions, freeHand, ring, action: null };
    return actor;
  }
  function disposeActor(actor) {
    const rig = actor.userData.rig;
    rig.mixer.stopAllAction(); rig.mixer.uncacheRoot(rig.model);
    if (rig.sweet) releaseGiftModel(rig.sweet);
    actor.traverse((node) => { if (node.isSkinnedMesh) node.skeleton.dispose(); });
    actor.removeFromParent();
  }

  function showHeldSweet(rig, kind) {
    if ((kind === 'chocolate' || kind === 'candy') && rig.freeHand && rig.sweetKind !== kind) {
      if (rig.sweet) releaseGiftModel(rig.sweet);
      const sweet = createSweet(kind);
      sweet.scale.setScalar(0.48);
      sweet.position.set(0, 0.08, 0.035);
      sweet.rotation.set(Math.PI / 2, 0, -0.18);
      rig.freeHand.add(sweet);
      rig.sweet = sweet;
      rig.sweetKind = kind;
    }
    if (rig.sweet) rig.sweet.visible = rig.sweetKind === kind;
  }

  function animate(actor, action, dt, now, reduced, { poseSequence, poseGift } = {}) {
    const rig = actor.userData.rig;
    const next = rig.actions.get(action) ?? rig.actions.get('idle');
    if (next && (rig.action !== next || rig.poseSequence !== poseSequence)) {
      rig.action?.fadeOut(0.16); next.reset().fadeIn(0.16).play(); rig.action = next;
      rig.poseSequence = poseSequence;
      if (reduced) rig.mixer.update(action === 'sit' ? next.getClip().duration : 0.4);
    }
    if (next) { if (!reduced) rig.mixer.update(dt); }
    else if (action === 'walk' && !reduced) actor.position.y += Math.abs(Math.sin(now * 0.018)) * 0.045;
    showHeldSweet(rig, action === 'place' && next === rig.actions.get('place') && next?.time < giftReleaseTime ? poseGift : undefined);
  }
  function pickExtras() {
    const occupied = new Set([...players.values()].map(({ variant }) => variant));
    const desired = gameplay ? [] : available.filter((variant) => !occupied.has(variant)).slice(0, 5);
    for (const [variant, actor] of extras) if (!desired.includes(variant)) { disposeActor(actor); extras.delete(variant); }
    for (const variant of desired) if (!extras.has(variant)) extras.set(variant, makeAvatar(variant));
  }
  pickExtras();
  function updateBubble(player, next, own, now) {
    if (!next?.text || !Number.isFinite(next.sentAt)) { player.bubble?.element.remove(); player.bubble = undefined; return; }
    if (player.bubble?.sentAt === next.sentAt) return;
    const element = player.bubble?.element ?? document.createElement('div');
    element.className = 'village-bubble' + (own ? ' is-mine' : '') + (next.channel === 'all' ? ' is-shout' : ' is-direct');
    const message = document.createElement('span'); message.textContent = next.text;
    element.replaceChildren(message);
    if (!element.parentElement) bubbleLayer.append(element);
    player.bubble = { element, sentAt: next.sentAt, until: now + bubbleDuration };
  }
  function makeLabel(row) {
    const label = document.createElement('button');
    label.type = 'button'; label.className = 'village-nameplate';
    label.textContent = villageCharacter(theme, row.variant)?.name ?? '마을 친구';
    label.dataset.playerId = row.id;
    label.setAttribute('aria-label', label.textContent + '에게 말하기');
    label.addEventListener('click', () => { if (row.id !== self) onPlayerPick?.(row.id); });
    bubbleLayer.append(label); return label;
  }
  function sync(rows, selfId) {
    self = selfId;
    const active = new Set(); const now = performance.now();
    for (const row of (Array.isArray(rows) ? rows.slice(0, limit) : [])) {
      if (typeof row?.id !== 'string' || !Number.isInteger(row.node) || row.node < 0 || row.node > last || !templates[row.variant]) continue;
      active.add(row.id);
      let player = players.get(row.id);
      if (!player) {
        player = { actor: makeAvatar(row.variant), variant: row.variant, node: row.node, from: row.node, since: now, label: gameplay ? makeLabel(row) : null };
        players.set(row.id, player);
        if (Number.isFinite(row.x)) player.actor.position.set(row.x, ground(row.x, row.z), row.z);
      } else if (player.node !== row.node) { player.from = player.node; player.node = row.node; player.since = now; }
      player.row = row;
      if (player.label) { player.label.classList.toggle('is-mine', row.id === self); player.label.disabled = row.id === self; }
      updateBubble(player, row.bubble, row.id === self, now);
    }
    for (const [id, player] of players) if (!active.has(id)) {
      disposeActor(player.actor); player.bubble?.element.remove(); player.label?.remove(); players.delete(id);
    }
    pickExtras();
  }
  function project(element, actor, camera, size, lift, now, until = Infinity) {
    head.copy(actor.position); head.y += lift;
    const close = head.distanceToSquared(camera.position) < 700;
    head.project(camera);
    const visible = now < until && close && head.z >= -1 && head.z <= 1 && Math.abs(head.x) < 0.95 && Math.abs(head.y) < 0.95;
    element.hidden = !visible;
    if (visible) element.style.transform = 'translate3d(' + Math.round((head.x + 1) * size.width / 2) + 'px,' + Math.round((1 - head.y) * size.height / 2) + 'px,0) translate(-50%,-100%)';
  }
  function routePose(actor, stop, lane, reverse) {
    route.place(stop, position); route.place(Math.min(last, stop + 0.05), direction);
    if (stop >= last - 0.001) { route.place(last - 0.05, direction); direction.sub(position).negate(); }
    else direction.sub(position);
    direction.y = 0; direction.normalize();
    actor.position.set(position.x + direction.z * lane, ground(position.x, position.z), position.z - direction.x * lane);
    actor.rotation.set(0, Math.atan2(direction.x * (reverse ? -1 : 1), direction.z * (reverse ? -1 : 1)), 0);
  }
  function update(now, elapsed, reduced, camera, size, prediction) {
    const dt = Math.min(0.08, Math.max(0, (now - (lastFrame ?? now)) / 1000)); lastFrame = now;
    camera.updateMatrixWorld();
    for (const [id, player] of players) {
      const row = player.row;
      let action = row.action ?? 'idle';
      const actor = player.actor;
      if (gameplay && Number.isFinite(row.x) && Number.isFinite(row.z)) {
        const own = id === self && prediction;
        const target = own ? prediction : row;
        position.set(target.x, ground(target.x, target.z), target.z);
        if (!own && !row.penaltyUntil && action === 'idle' && actor.position.distanceToSquared(position) > 0.0036) action = 'walk';
        if (own || actor.position.distanceToSquared(position) > 9) actor.position.copy(position);
        else actor.position.lerp(position, 1 - Math.exp(-dt * 11));
        const yaw = Number.isFinite(target.yaw) ? target.yaw : 0;
        const delta = Math.atan2(Math.sin(yaw - actor.rotation.y), Math.cos(yaw - actor.rotation.y));
        actor.rotation.y += delta * Math.min(1, dt * 14);
        if (own && prediction.moving && action !== 'jump' && action !== 'place') action = 'walk';
      } else {
        const t = Math.min(1, (now - player.since) / 570);
        routePose(actor, player.from + (player.node - player.from) * t, 0, player.from > player.node);
        if (t < 1 && player.from !== player.node) action = 'walk';
      }
      actor.userData.rig.ring.visible = id === self || id === selected;
      animate(actor, action, dt, now, reduced, row);
      if (player.label) { player.label.classList.toggle('is-selected', id === selected); project(player.label, actor, camera, size, 1.75, now); }
      if (player.bubble) project(player.bubble.element, actor, camera, size, 2.2, now, player.bubble.until);
    }
    let i = 0;
    for (const actor of extras.values()) {
      const phase = ((reduced ? 0 : elapsed * 0.17) + 0.5 + i * 2.47) % (last * 2);
      routePose(actor, phase > last ? last * 2 - phase : phase, i % 2 ? 0.57 : -0.56, phase > last);
      animate(actor, 'walk', dt, now, reduced); i += 1;
    }
  }
  function pick(raycaster) {
    const targets = [];
    for (const [id, player] of players) if (id !== self) {
      player.actor.traverse((node) => { if (node.isMesh && node !== player.actor.userData.rig.ring) { node.userData.playerId = id; targets.push(node); } });
    }
    return raycaster.intersectObjects(targets, false)[0]?.object.userData.playerId;
  }
  function dispose() {
    for (const player of players.values()) disposeActor(player.actor);
    for (const actor of extras.values()) disposeActor(actor);
    group.clear(); players.clear(); extras.clear(); groundCache.clear();
    ringGeometry.dispose(); ringMaterial.dispose(); bubbleLayer.remove();
  }
  return { group, sync, update, dispose, ground, pick, setSelectedPlayer(id) { selected = id; } };
}
