// Module view: tables folded into one node per module, foreign keys between modules folded into one edge per
// direction. It shows schema (FK) coupling only, nothing about calls or events. Pure; no DOM.
import { UNASSIGNED } from "../model/page-data.js";

// Modules each module may depend on: the transitive closure of dependsOn (config validation keeps it acyclic),
// or only the direct entries for a module with transitive: false. The closure of a module still includes the
// further reach of its dependencies, even when one of them is non-transitive itself: transitive is about what
// THAT module may reference, not about what others may reach through it.
function allowedDependencies(modules) {
  const memo = new Map();
  const closure = key => {
    if (memo.has(key)) return memo.get(key);
    const result = new Set();
    memo.set(key, result);
    for (const dep of modules[key].dependsOn || []) {
      if (!modules[dep]) continue;
      result.add(dep);
      if (modules[key].transitive === false) continue;
      for (const further of closure(dep)) result.add(further);
    }
    return result;
  };
  return Object.fromEntries(Object.keys(modules).map(key => [key, closure(key)]));
}

function reachable(start, adjacency) {
  const seen = new Set(), stack = [start];
  while (stack.length) for (const next of adjacency.get(stack.pop()) || []) if (!seen.has(next)) { seen.add(next); stack.push(next); }
  return seen;
}

/** True once any module declares dependsOn (an empty list counts): turns on the layer rules and the layered arrangement. */
export function declaresLayers(modules) {
  return Object.values(modules).some(spec => spec.dependsOn !== undefined);
}

/**
 * Layer rule, only when at least one module declares dependsOn (otherwise nothing is judged):
 * - "cycle": the edge lies on a cycle between modules (the target module reaches the source again);
 * - "not-allowed": the source declares dependsOn and the target is not in its closure (transitive: false: not a direct entry);
 * - null otherwise. Tables without a module have no rule; their edges are never judged.
 * Only foreign-key edges are judged and take part in cycles; opaque edges never do.
 */
function markLayerViolations(edges, modules) {
  if (!declaresLayers(modules)) return false;
  const allowed = allowedDependencies(modules);
  const judged = edges.filter(e => e.kind === "fk" && e.from !== UNASSIGNED && e.to !== UNASSIGNED);
  const adjacency = new Map();
  for (const e of judged) adjacency.set(e.from, [...(adjacency.get(e.from) || []), e.to]);
  for (const e of judged) {
    if (reachable(e.to, adjacency).has(e.from)) e.violation = "cycle";
    else if (modules[e.from].dependsOn !== undefined && !allowed[e.from].has(e.to)) e.violation = "not-allowed";
  }
  return true;
}

/**
 * Database-per-service rule, independent of the layer rules (runs whenever services are declared): a foreign key
 * between modules of different services is a "service-boundary" violation. It overrides "cycle"/"not-allowed":
 * the boundary separates two databases, whatever the layers say. Opaque edges and unassigned tables are never judged.
 */
function markServiceViolations(edges, modules) {
  for (const e of edges) {
    if (e.kind === "fk" && e.from !== UNASSIGNED && e.to !== UNASSIGNED && modules[e.from].service !== modules[e.to].service) e.violation = "service-boundary";
  }
}

/** The balance per service boundary; counts relations (not module edges). Tables without a module cannot be judged: counted, not hidden. */
function serviceBalance(model, services, modules, keyOf) {
  const list = Object.entries(services).map(([key, spec]) => ({
    key, label: spec.label, moduleKeys: Object.keys(modules).filter(m => modules[m].service === key), fkInside: 0,
  }));
  const byKey = new Map(list.map(s => [s.key, s]));
  const pairs = [];
  list.forEach((a, i) => list.slice(i + 1).forEach(b => pairs.push({ a: a.key, b: b.key, fkAcross: 0, opaqueAcross: 0 })));
  const pairOf = (x, y) => pairs.find(p => (p.a === x && p.b === y) || (p.a === y && p.b === x));
  let unjudgedFkCount = 0;
  for (const r of model.relations) {
    const from = keyOf.get(r.from), to = keyOf.get(r.to);
    if (from === UNASSIGNED || to === UNASSIGNED) { if (!r.opaque) unjudgedFkCount += 1; continue; }
    const fromService = modules[from].service, toService = modules[to].service;
    if (fromService === toService) { if (!r.opaque) byKey.get(fromService).fkInside += 1; continue; }
    pairOf(fromService, toService)[r.opaque ? "opaqueAcross" : "fkAcross"] += 1;
  }
  return { services: list, pairs, unjudgedFkCount };
}

/**
 * @param model normalized model
 * @param {{ modules: object, services?: object, moduleOf: (entity) => string | null, tileOf: (relation) => { other: string } | null }} options
 *   modules: config.modules; moduleOf: the module axis resolver; tileOf: the tile rule (relations that are no line)
 * @returns {{
 *   nodes: { key, label, color?, service?, dependsOn?: string[], unassigned?: true, entityIds: string[], tableCount, internalRelationCount, hiddenRelationCount }[],
 *   edges: { key, kind: "fk" | "opaque", from, to, relations: string[], violation: null | "cycle" | "not-allowed" | "service-boundary" }[],
 *   layered: boolean,
 *   services?: { services: { key, label, moduleKeys, fkInside }[], pairs: { a, b, fkAcross, opaqueAcross }[], unjudgedFkCount }
 * }} nodes in config order with the unassigned tables last (only when there are any). Relations to tile or badge
 *   tables take part in the layer check like any other; they stay hidden (counted on the module of the referencing
 *   table) unless their edge violates, then the edge shows them. Opaque references (no foreign key) get their own
 *   edge kind, are never judged and are not counted as foreign keys inside a module.
 */
export function buildModuleGraph(model, { modules, services = {}, moduleOf, tileOf }) {
  const keyOf = new Map(model.entities.map(e => {
    const key = moduleOf(e);
    return [e.id, key && modules[key] ? key : UNASSIGNED];
  }));
  const nodes = Object.entries(modules).map(([key, spec]) => ({
    key, label: spec.label, ...(spec.color ? { color: spec.color } : {}), ...(spec.service ? { service: spec.service } : {}), ...(spec.dependsOn !== undefined ? { dependsOn: [...spec.dependsOn] } : {}),
    entityIds: [], tableCount: 0, internalRelationCount: 0, hiddenRelationCount: 0,
  }));
  const unassigned = { key: UNASSIGNED, label: "", unassigned: true, entityIds: [], tableCount: 0, internalRelationCount: 0, hiddenRelationCount: 0 };
  const nodeByKey = new Map([...nodes, unassigned].map(n => [n.key, n]));
  for (const e of model.entities) {
    const node = nodeByKey.get(keyOf.get(e.id));
    node.entityIds.push(e.id);
    node.tableCount += 1;
  }
  const edgeByKey = new Map(), hiddenAt = new Map();
  for (const r of model.relations) {
    const tile = tileOf(r);
    const from = keyOf.get(r.from), to = keyOf.get(r.to);
    const kind = r.opaque ? "opaque" : "fk";
    if (from === to) {
      if (tile) nodeByKey.get(keyOf.get(tile.other)).hiddenRelationCount += 1;
      else if (kind === "fk") nodeByKey.get(from).internalRelationCount += 1;
      continue;
    }
    // JSON, not a joined string: module keys are free text and may contain any separator.
    const key = JSON.stringify([from, to, kind]);
    if (!edgeByKey.has(key)) edgeByKey.set(key, { key, kind, from, to, relations: [], violation: null });
    edgeByKey.get(key).relations.push(r.id);
    if (tile) hiddenAt.set(r.id, keyOf.get(tile.other));
  }
  const shown = unassigned.tableCount ? [...nodes, unassigned] : nodes;
  const order = new Map(shown.map((n, i) => [n.key, i]));
  const sorted = [...edgeByKey.values()].sort((a, b) => order.get(a.from) - order.get(b.from) || order.get(a.to) - order.get(b.to) || (a.kind === "fk" ? -1 : 1));
  const layered = markLayerViolations(sorted, modules);
  const hasServices = Object.keys(services).length > 0;
  if (hasServices) markServiceViolations(sorted, modules);
  // Hidden relations (tile/badge) were judged together with the rest; they only appear when their edge violates.
  const edges = [];
  for (const edge of sorted) {
    if (!edge.violation) {
      const visible = edge.relations.filter(id => !hiddenAt.has(id));
      for (const id of edge.relations) if (hiddenAt.has(id)) nodeByKey.get(hiddenAt.get(id)).hiddenRelationCount += 1;
      if (!visible.length) continue;
      edge.relations = visible;
    }
    edges.push(edge);
  }
  return { nodes: shown, edges, layered, ...(hasServices ? { services: serviceBalance(model, services, modules, keyOf) } : {}) };
}
