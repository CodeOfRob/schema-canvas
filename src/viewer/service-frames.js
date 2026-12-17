// Service frames of the module view: one padded rectangle around the module boxes of each service. Drawing only:
// computed from the drawn boxes, never fed back into layout, arrangement or counts (same principle as module-areas.js).
// Frames of different services stay apart after the automatic arrangement because SERVICE_BLOCK_GAP in layout-layered.js
// is wider than twice SERVICE_FRAME_PAD; boxes dragged by hand may make frames overlap, which only the drawing shows.

/** Distance of the frame from the boxes it surrounds, in px. */
export const SERVICE_FRAME_PAD = 36;
/** Extra room above the top padding for the frame's label. */
const SERVICE_FRAME_HEADER = 26;

/**
 * @param boxes [{x, y, w, h, service}] drawn module boxes, top-left; service is a key or null/undefined
 * @param serviceOrder service keys in config order; frames follow it
 * @returns [{ service, x, y, w, h }] one per service that has boxes
 */
export function serviceFrames(boxes, serviceOrder) {
  return serviceOrder.flatMap(service => {
    const own = boxes.filter(b => b.service === service);
    if (!own.length) return [];
    const x0 = Math.min(...own.map(b => b.x)) - SERVICE_FRAME_PAD, y0 = Math.min(...own.map(b => b.y)) - SERVICE_FRAME_PAD - SERVICE_FRAME_HEADER;
    const x1 = Math.max(...own.map(b => b.x + b.w)) + SERVICE_FRAME_PAD, y1 = Math.max(...own.map(b => b.y + b.h)) + SERVICE_FRAME_PAD;
    return [{ service, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
  });
}

/** { serviceKey: [moduleKey, ...] } in config order; modules without a service are left out. */
export function moduleKeysByService(config) {
  const byService = {};
  for (const [key, spec] of Object.entries(config.modules)) if (spec.service !== undefined) (byService[spec.service] = byService[spec.service] || []).push(key);
  return byService;
}

/** True when the module filter shows exactly this service's modules (all of them) and none of the other services'. */
export function isServiceFocused(hidden, moduleKeysByService, service) {
  return Object.entries(moduleKeysByService).every(([key, modules]) => modules.every(m => hidden.has(m) === (key !== service)));
}

/**
 * The module filter's hidden set after a click on a service's frame label: show only that service (the other services'
 * modules hidden), or, when it is already the only one shown, show every service again. Hidden keys that belong to no
 * service (the "no module" entry) are kept as they are.
 */
export function toggledServiceFocus(hidden, moduleKeysByService, service) {
  const next = new Set(hidden);
  const focused = isServiceFocused(hidden, moduleKeysByService, service);
  for (const [key, modules] of Object.entries(moduleKeysByService)) {
    for (const m of modules) if (!focused && key !== service) next.add(m); else next.delete(m);
  }
  return next;
}
