import { Vector3 } from 'three';
import { clampToVillage } from '../../public/village-navigation.js';

const speed = 3.2;
const wrapped = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createGameplay({ theme, camera, canvas, ground, onMove, constrainCamera }) {
  const input = { x: 0, z: 0 };
  const position = new Vector3();
  const target = new Vector3();
  const pan = new Vector3();
  const desiredCamera = new Vector3();
  const pointers = new Map();
  let active = false, enabled = true, mode = 'both', destination;
  let yaw = 0, cameraYaw = 0, cameraTargetYaw = 0, distance = 6.4, height = 1;
  let lastTime, lastSend = -Infinity, moving = false, initialized = false;
  let suppressedClickUntil = 0, dragX, pinch, panDrag;
  const heights = [3.4, 5.2, 7.8];

  function emit(now, force = false) {
    if (!active || (!force && now - lastSend < 200)) return;
    lastSend = now;
    onMove?.({ x: position.x, z: position.z, yaw, moving });
  }
  function stop() {
    input.x = 0; input.z = 0; destination = undefined;
    if (moving) { moving = false; emit(performance.now(), true); }
  }
  function sync(row, force = false) {
    if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.z)) return;
    const drift = Math.hypot(position.x - row.x, position.z - row.z);
    if (!active || force || drift > 2 || (!moving && drift > 0.45)) {
      position.set(row.x, ground(row.x, row.z), row.z);
      yaw = Number.isFinite(row.yaw) ? row.yaw : 0;
    }
    active = true;
  }
  function tick(now, paused = false) {
    const delta = Math.min(0.05, Math.max(0, (now - (lastTime ?? now)) / 1000));
    lastTime = now;
    if (!active) return;
    const previous = moving;
    moving = false;
    if (enabled && !paused) {
      let dx = input.x, dz = input.z;
      const length = Math.hypot(dx, dz);
      if (length > 0) {
        destination = undefined;
        dx /= Math.max(1, length); dz /= Math.max(1, length);
        const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
        [dx, dz] = [dx * cos + dz * sin, -dx * sin + dz * cos];
      } else if (destination) {
        dx = destination.x - position.x; dz = destination.z - position.z;
        const length = Math.hypot(dx, dz);
        if (length < 0.12) { destination = undefined; dx = 0; dz = 0; }
        else { dx /= length; dz /= length; }
      }
      if (dx || dz) {
        const next = clampToVillage(theme, position.x + dx * speed * delta, position.z + dz * speed * delta);
        moving = Math.hypot(next.x - position.x, next.z - position.z) > 0.0001;
        position.set(next.x, ground(next.x, next.z), next.z);
        if (moving) yaw = Math.atan2(dx, dz);
      }
    }
    if (moving || previous !== moving) emit(now, previous !== moving);
    if (moving) pan.multiplyScalar(Math.exp(-delta * 5));
    cameraYaw += wrapped(cameraTargetYaw - cameraYaw) * Math.min(1, delta * 9);
    target.copy(position).add(pan); target.y += 0.85;
    desiredCamera.set(target.x + Math.sin(cameraYaw) * distance, position.y + heights[height], target.z + Math.cos(cameraYaw) * distance);
    constrainCamera?.(target, desiredCamera);
    if (!initialized) { camera.position.copy(desiredCamera); initialized = true; }
    else camera.position.lerp(desiredCamera, 1 - Math.exp(-delta * 9));
    camera.lookAt(target);
    if (camera.fov !== 51) { camera.fov = 51; camera.updateProjectionMatrix(); }
  }
  function down(event) {
    if (event.button === 2) { dragX = event.clientX; stop(); canvas.setPointerCapture?.(event.pointerId); }
    if (event.button === 0 || event.button === 1) {
      panDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, beganX: event.clientX, beganY: event.clientY, moved: false };
      canvas.setPointerCapture?.(event.pointerId);
    }
    if (event.pointerType === 'touch') {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) { stop(); panDrag = undefined; pinch = undefined; suppressedClickUntil = performance.now() + 500; }
    }
  }
  function pointermove(event) {
    if (dragX !== undefined && (event.buttons & 2)) {
      cameraTargetYaw -= (event.clientX - dragX) * 0.008;
      dragX = event.clientX; suppressedClickUntil = performance.now() + 500;
    }
    if (panDrag?.id === event.pointerId && pointers.size < 2) {
      const drag = panDrag;
      if (Math.hypot(event.clientX - drag.beganX, event.clientY - drag.beganY) > 6) drag.moved = true;
      if (drag.moved) {
        stop(); suppressedClickUntil = performance.now() + 500;
        const dx = -(event.clientX - drag.x) * distance * 0.002;
        const dz = -(event.clientY - drag.y) * distance * 0.002;
        pan.x += dx * Math.cos(cameraYaw) + dz * Math.sin(cameraYaw);
        pan.z += -dx * Math.sin(cameraYaw) + dz * Math.cos(cameraYaw);
        pan.clampLength(0, 6);
      }
      drag.x = event.clientX; drag.y = event.clientY;
    }
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size !== 2) return;
    const [a, b] = [...pointers.values()];
    const next = { x: (a.x + b.x) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
    if (pinch) {
      cameraTargetYaw -= (next.x - pinch.x) * 0.008;
      distance = Math.max(4.2, Math.min(10, distance - (next.distance - pinch.distance) * 0.025));
    }
    pinch = next; suppressedClickUntil = performance.now() + 500;
  }
  function up(event) { dragX = undefined; if (panDrag?.id === event.pointerId) panDrag = undefined; pointers.delete(event.pointerId); if (pointers.size < 2) pinch = undefined; }
  function wheel(event) { event.preventDefault(); distance = Math.max(4.2, Math.min(10, distance + event.deltaY * 0.005)); }
  function context(event) { event.preventDefault(); }
  function blur() { stop(); dragX = undefined; panDrag = undefined; pointers.clear(); pinch = undefined; }
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', pointermove);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', context);
  window.addEventListener('blur', blur);
  return {
    sync, tick, stop,
    get position() { return active ? { x: position.x, y: position.y, z: position.z, yaw, moving } : null; },
    setInput(value) { input.x = Number(value?.x) || 0; input.z = Number(value?.z) || 0; destination = undefined; },
    setControlMode(value) { mode = value; stop(); },
    rotateCamera(direction) { cameraTargetYaw += Math.sign(direction) * Math.PI / 4; },
    cycleCameraHeight() { height = (height + 1) % heights.length; },
    zoomCamera(direction) { distance = Math.max(4.2, Math.min(10, distance - Math.sign(direction) * 0.85)); },
    resetCamera() { cameraTargetYaw = 0; distance = 6.4; height = 1; pan.set(0, 0, 0); },
    setMovementEnabled(value) { enabled = Boolean(value); if (!enabled) stop(); },
    tap(point) { if (!enabled || mode === 'key' || performance.now() < suppressedClickUntil) return; destination = clampToVillage(theme, point.x, point.z); },
    canSelect() { return performance.now() >= suppressedClickUntil; },
    destroy() {
      window.removeEventListener('blur', blur);
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', pointermove);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel); canvas.removeEventListener('contextmenu', context);
      pointers.clear();
    },
  };
}
