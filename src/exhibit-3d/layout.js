const zones = ['tree', 'snow_path', 'window'];
const storageKey = 'classroom-gallery:exhibit-layout:v1';
const retainedRooms = 8;

export const slotOrder = Array.from({ length: 10 }, (_, index) => {
  const suffix = String(index + 1).padStart(2, '0');
  return zones.map((zone) => 'slot_' + zone + '_' + suffix);
}).flat();

export function allocateSlots(drawings, previous) {
  const published = new Map(drawings.map((drawing) => [drawing.id, drawing]));
  const placed = new Map();
  const remaining = new Set(published.keys());

  for (const slot of slotOrder) {
    const id = previous[slot];
    if (remaining.delete(id)) placed.set(slot, published.get(id));
  }

  const unplaced = remaining.values();
  for (const slot of slotOrder) {
    if (placed.has(slot)) continue;
    const id = unplaced.next();
    if (id.done) break;
    placed.set(slot, published.get(id.value));
  }
  return placed;
}

export function createLayoutStore(storage) {
  function read() {
    try {
      const encoded = JSON.parse(storage?.getItem(storageKey) || '[]');
      if (Array.isArray(encoded)) {
        return encoded.filter((layout) =>
          typeof layout?.scope === 'string' && layout.slots &&
          typeof layout.slots === 'object' && !Array.isArray(layout.slots),
        ).slice(0, retainedRooms);
      }
    } catch { /* Keep the current window's position when storage is unavailable. */ }
    return [];
  }
  let layouts = read();

  return {
    get(scope) {
      const current = layouts.find((layout) => layout.scope === scope);
      const saved = read().find((layout) => layout.scope === scope);
      return ((saved?.revision ?? -1) > (current?.revision ?? -1) ? saved : current)?.slots ?? {};
    },
    set(scope, revision, placements) {
      const slots = Object.fromEntries([...placements].map(([slot, drawing]) => [slot, drawing.id]));
      const index = layouts.findIndex((layout) => layout.scope === scope);
      const last = layouts[index];
      const changed = revision !== last?.revision || slotOrder.some((slot) => last?.slots[slot] !== slots[slot]);
      if (!changed && index <= 0) return;
      const entry = { scope, revision, slots };
      layouts = [entry, ...layouts.filter((layout) => layout.scope !== scope)].slice(0, retainedRooms);
      const saved = read();
      if (saved.some((layout) => layout.scope === scope && layout.revision > revision)) return;
      const next = [entry, ...saved.filter((layout) => layout.scope !== scope)].slice(0, retainedRooms);
      try { storage?.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep the in-memory layout. */ }
    },
  };
}
