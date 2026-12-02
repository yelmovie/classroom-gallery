// Authored Blender walking paths. Shared by the authoritative server and browser.
export const NAVIGATION = {
  "christmas": {
    "points": [
      {
        "x": -9.1,
        "z": 8.8
      },
      {
        "x": -7.6,
        "z": 6.8
      },
      {
        "x": -4.9,
        "z": 6.1
      },
      {
        "x": -2,
        "z": 4.4
      },
      {
        "x": 0.6,
        "z": 2.7
      },
      {
        "x": 4.3,
        "z": 1.9
      },
      {
        "x": 6.3,
        "z": -0.75
      },
      {
        "x": 6.7,
        "z": -4.25
      },
      {
        "x": 6.85,
        "z": -7.65
      }
    ],
    "radius": 1.8
  },
  "halloween": {
    "points": [
      {
        "x": -5.98,
        "z": 8.37
      },
      {
        "x": -4.12,
        "z": 6.39
      },
      {
        "x": -3.28,
        "z": 4.77
      },
      {
        "x": -3.13,
        "z": 2.88
      },
      {
        "x": -2.1,
        "z": 0.67
      },
      {
        "x": -0.39,
        "z": -1.44
      },
      {
        "x": 1.6,
        "z": -3.3
      },
      {
        "x": 3.46,
        "z": -4.64
      },
      {
        "x": 5.67,
        "z": -5.72
      }
    ],
    "radius": 1.8
  },
  "chuseok": {
    "points": [
      {
        "x": -6.17,
        "z": 8.48
      },
      {
        "x": -4.57,
        "z": 6.25
      },
      {
        "x": -3.28,
        "z": 4.56
      },
      {
        "x": -3.13,
        "z": 2.2
      },
      {
        "x": -2.44,
        "z": 0.35
      },
      {
        "x": -0.73,
        "z": -1.72
      },
      {
        "x": 1.3,
        "z": -3.55
      },
      {
        "x": 3.47,
        "z": -4.8
      },
      {
        "x": 5.7,
        "z": -5.96
      }
    ],
    "radius": 1.8
  },
  "hangeul": {
    "points": [
      {
        "x": -5.93,
        "z": 8.39
      },
      {
        "x": -4.38,
        "z": 6.79
      },
      {
        "x": -3.47,
        "z": 4.87
      },
      {
        "x": -3.13,
        "z": 2.35
      },
      {
        "x": -2.2,
        "z": 0.4
      },
      {
        "x": -0.65,
        "z": -1.55
      },
      {
        "x": 1.56,
        "z": -3.34
      },
      {
        "x": 3.54,
        "z": -4.59
      },
      {
        "x": 5.61,
        "z": -5.89
      }
    ],
    "radius": 1.8
  }
};

export function spawnPosition(theme, node = 0) {
  const points = NAVIGATION[theme]?.points;
  const index = Math.max(0, Math.min(8, Math.round(node)));
  return points ? { ...points[index], node: index } : null;
}

export function clampToVillage(theme, x, z) {
  const nav = NAVIGATION[theme];
  if (!nav || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best, distance = Infinity;
  for (let i = 0; i < nav.points.length - 1; i += 1) {
    const a = nav.points[i], b = nav.points[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < distance) { distance = d; best = { x: px, z: pz, node: i + Math.round(t) }; }
  }
  const ratio = distance > nav.radius ? nav.radius / distance : 1;
  return { x: best.x + (x - best.x) * ratio, z: best.z + (z - best.z) * ratio, node: best.node };
}
