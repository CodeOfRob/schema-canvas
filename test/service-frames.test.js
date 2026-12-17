import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeLayeredByService } from "../src/viewer/layout-layered.js";
import { placeModules } from "../src/viewer/layout.js";
import { SERVICE_FRAME_PAD, moduleKeysByService, serviceFrames, toggledServiceFocus } from "../src/viewer/service-frames.js";

const BOX = { w: 220, h: 92 };
const GAPS = { gapX: 120, gapY: 110 };
const node = (key, service, dependsOn) => ({ key, service, ...(dependsOn ? { dependsOn } : {}) });
const NODES = [node("a", "s1", []), node("b", "s1", ["a"]), node("c", "s1", ["a"]), node("d", "s2", []), node("e", "s2", ["d"]), node("f", "s3", [])];
const ORDER = ["s1", "s2", "s3"];
const boxesOf = (pos, nodes) => nodes.map(n => ({ x: pos[n.key][0], y: pos[n.key][1], ...BOX, service: n.service }));
const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

test("serviceFrames: one frame per service, containing exactly its boxes, padded; unknown services get none", () => {
  const boxes = [{ x: 0, y: 0, w: 100, h: 50, service: "s1" }, { x: 200, y: 100, w: 100, h: 50, service: "s1" }, { x: 600, y: 0, w: 100, h: 50, service: "s2" }, { x: 0, y: 0, w: 1, h: 1, service: null }];
  const frames = serviceFrames(boxes, ["s2", "s1", "s9"]);
  assert.deepEqual(frames.map(f => f.service), ["s2", "s1"], "service order, empty services dropped");
  const s1 = frames[1];
  assert.equal(s1.x, -SERVICE_FRAME_PAD);
  assert.equal(s1.x + s1.w, 300 + SERVICE_FRAME_PAD);
  assert.equal(s1.y + s1.h, 150 + SERVICE_FRAME_PAD);
  assert.ok(s1.y < -SERVICE_FRAME_PAD, "room for the label above the padding");
});

test("arrangeLayeredByService: blocks side by side in service order, each block layered inside, nothing overlaps", () => {
  const pos = arrangeLayeredByService(NODES, [], BOX, ORDER, GAPS);
  const right = service => Math.max(...NODES.filter(n => n.service === service).map(n => pos[n.key][0] + BOX.w));
  const left = service => Math.min(...NODES.filter(n => n.service === service).map(n => pos[n.key][0]));
  assert.ok(right("s1") < left("s2") && right("s2") < left("s3"), "left to right in config order");
  assert.ok(pos.a[1] > pos.b[1] && pos.a[1] > pos.c[1], "a is the foundation of s1: below its dependents");
  assert.ok(pos.d[1] > pos.e[1]);
  const all = boxesOf(pos, NODES);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i], all[j]));
});

test("service order is the config order, not the dependency order", () => {
  const reversed = ["s3", "s2", "s1"];
  const pos = arrangeLayeredByService([...NODES].reverse(), [], BOX, reversed, GAPS);
  assert.ok(pos.f[0] < pos.d[0] && pos.d[0] < pos.a[0]);
});

test("frames of different services do not overlap after the automatic arrangement; a module without service goes last", () => {
  const nodes = [...NODES, { key: "(none)", unassigned: true }];
  const pos = arrangeLayeredByService(nodes, [], BOX, ORDER, GAPS);
  const frames = serviceFrames(boxesOf(pos, NODES), ORDER);
  for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) assert.ok(!overlap(frames[i], frames[j]), frames[i].service + "/" + frames[j].service);
  assert.ok(pos["(none)"][0] > Math.max(...frames.map(f => f.x + f.w)) - SERVICE_FRAME_PAD);
});

test("placeModules with services: saved positions win unchanged, derived ones follow the per-service arrangement", () => {
  const graph = { nodes: NODES, edges: [], layered: true, services: { services: ORDER.map(key => ({ key })) } };
  assert.deepEqual(placeModules(graph, {}, BOX), Object.fromEntries(Object.entries(arrangeLayeredByService(NODES, [], BOX, ORDER, { gapX: 120, gapY: 110 })).map(([k, [x, y]]) => [k, [x + 60, y + 80]])));
  const saved = { a: [1000, 1000] };
  assert.deepEqual(placeModules(graph, saved, BOX).a, [1000, 1000]);
});

test("toggledServiceFocus: first click shows only that service, second restores", () => {
  const byService = { s1: ["a", "b"], s2: ["d"], s3: ["f"] };
  const focused = toggledServiceFocus(new Set(["x"]), byService, "s2");
  assert.deepEqual([...focused].sort(), ["a", "b", "f", "x"], "other services hidden, foreign keys kept");
  assert.deepEqual([...toggledServiceFocus(focused, byService, "s2")], ["x"], "second click restores the services' modules");
  assert.deepEqual([...toggledServiceFocus(new Set(["d"]), byService, "s2")].sort(), ["a", "b", "f"], "its own hidden modules come back");
});

test("moduleKeysByService: module keys per service in config order; modules without a service are left out", () => {
  const config = { modules: { a: { service: "s1" }, b: { service: "s2" }, c: { service: "s1" }, d: {} } };
  assert.deepEqual(moduleKeysByService(config), { s1: ["a", "c"], s2: ["b"] });
  assert.deepEqual(moduleKeysByService({ modules: {} }), {});
});
