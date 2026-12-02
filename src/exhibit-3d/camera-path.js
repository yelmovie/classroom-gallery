import { CatmullRomCurve3, Matrix4, Quaternion, Vector3 } from 'three';

export const WALK_FOV = 52;
export const EXHIBIT_FOV = 34;

const up = new Vector3(0, 1, 0);
const lookMatrix = new Matrix4();

export function createVillageRoute(points) {
  const curve = new CatmullRomCurve3(points.map(({ position }) => position));

  function between(from, to) {
    if (from === to) return [];
    const direction = Math.sign(to - from);
    const stops = [];
    for (let next = direction > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1;
      direction * (to - next) >= 0; next += direction) {
      stops.push(points[next]);
    }
    return stops;
  }

  return {
    between,
    place(index, position) {
      curve.getPoint(index / (points.length - 1), position);
    },
  };
}

function pose(preset, fit) {
  const position = fit(preset);
  const rotation = new Quaternion().setFromRotationMatrix(lookMatrix.lookAt(position, preset.target, up));
  return { position, rotation, fov: preset.fov, index: preset.index };
}

export function createCameraTrip(camera, fromIndex, stops, fit, duration) {
  let from = { position: camera.position.clone(), rotation: camera.quaternion.clone(), fov: camera.fov, index: fromIndex };
  let length = 0;
  const segments = stops.map((stop) => {
    const to = pose(stop, fit);
    // A stationary turn or zoom also receives time within the trip.
    const weight = Math.max(0.42, from.position.distanceTo(to.position), from.rotation.angleTo(to.rotation) * 0.7);
    const segment = { from, to, start: length, weight };
    from = to;
    length += weight;
    return segment;
  });
  return { segments, length, duration, end: stops.at(-1) };
}

export function applyCameraTrip(camera, route, trip, progress) {
  const ease = progress * progress * (3 - 2 * progress);
  const distance = ease * trip.length;
  const { from, to, start, weight } = trip.segments.find((segment) =>
    distance <= segment.start + segment.weight) ?? trip.segments.at(-1);
  const fraction = Math.min(1, Math.max(0, (distance - start) / weight));
  let index;
  if (from.index !== undefined && to.index !== undefined) {
    index = from.index + (to.index - from.index) * fraction;
    route.place(index, camera.position);
  } else {
    camera.position.lerpVectors(from.position, to.position, fraction);
    if (fraction === 1) index = to.index;
  }
  camera.quaternion.slerpQuaternions(from.rotation, to.rotation, fraction);
  camera.fov = from.fov + (to.fov - from.fov) * fraction;
  camera.updateProjectionMatrix();
  return index;
}
