import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig } from "../src/model/page-data.js";
import { normalizeModel } from "../src/model/normalize.js";
import { classificationAxes, classify } from "../src/viewer/classify.js";
import { buildModuleGraph, declaresLayers } from "../src/viewer/module-graph.js";
import { tileOf } from "../src/viewer/tiles.js";

const table = (name, module) => ({ name, ...(module ? { module } : {}), fields: [{ name: "id", type: "Int", pk: true }, { name: "refId", type: "Int", fk: true }] });
const ref = (from, to) => ({ from, to, fromFields: ["refId"], toFields: ["id"] });
const model = normalizeModel({
  version: 1,
  entities: [table("Book", "catalog"), table("Author", "catalog"), table("Order", "ordering"), table("OrderLine", "ordering"), table("Invoice", "billing"), table("Account"), table("Note")],
  relations: [
    ref("Book", "Author"), ref("Order", "Account"), ref("OrderLine", "Order"), ref("OrderLine", "Book"), ref("Book", "Author"),
    ref("Invoice", "Order"), ref("Invoice", "Book"), ref("Order", "Invoice"), ref("Note", "Book"), ref("Invoice", "Account"),
  ].map((r, i) => ({ ...r, id: "r" + i })),
});
const LAYERS = { catalog: { label: "Catalog", color: "#0060a3" }, ordering: { label: "Ordering", dependsOn: ["catalog"] }, billing: { label: "Billing", dependsOn: ["ordering"] }, shipping: { label: "Shipping" } };

function graph(modules, tileTables = []) {
  const config = normalizeConfig({ modules, entityModules: { Account: "none" } });
  const axis = classificationAxes(config).module;
  const displays = new Map(tileTables.map(name => [name, "badge"]));
  return buildModuleGraph(model, { modules: config.modules, moduleOf: e => classify(e, axis), tileOf: r => tileOf(model, r, displays) });
}
const edge = (g, from, to) => g.edges.find(e => e.from === from && e.to === to);

test("one node per configured module in config order, unassigned tables last, with table counts", () => {
  const g = graph(LAYERS);
  assert.deepEqual(g.nodes.map(n => [n.key, n.tableCount]), [["catalog", 2], ["ordering", 2], ["billing", 1], ["shipping", 0], ["none", 2]]);
  assert.equal(g.nodes[0].label, "Catalog");
  assert.equal(g.nodes[0].color, "#0060a3");
  assert.equal(g.nodes.at(-1).unassigned, true);
  assert.deepEqual(g.nodes.find(n => n.key === "ordering").entityIds, ["Order", "OrderLine"]);
});

test("nodes carry their declared dependsOn (copied) for the layered arrangement; undeclared modules carry none", () => {
  const g = graph(LAYERS);
  assert.deepEqual(g.nodes.map(n => [n.key, n.dependsOn]), [["catalog", undefined], ["ordering", ["catalog"]], ["billing", ["ordering"]], ["shipping", undefined], ["none", undefined]]);
  assert.ok(!Object.hasOwn(g.nodes[0], "dependsOn"), "no key at all when undeclared");
  assert.equal(declaresLayers(LAYERS), true);
  assert.equal(declaresLayers({ catalog: { label: "Catalog" } }), false);
  assert.equal(declaresLayers({ catalog: { label: "Catalog", dependsOn: [] } }), true, "an empty list declares a foundation");
});

test("edges between modules carry every relation; relations inside a module only count on the node", () => {
  const g = graph(LAYERS);
  assert.deepEqual(edge(g, "ordering", "catalog").relations, ["r3"]);
  assert.deepEqual(edge(g, "billing", "ordering").relations, ["r5"]);
  assert.deepEqual(edge(g, "ordering", "none").relations, ["r1"]);
  assert.equal(edge(g, "catalog", "catalog"), undefined);
  assert.equal(g.nodes.find(n => n.key === "catalog").internalRelationCount, 2);
  assert.equal(g.nodes.find(n => n.key === "ordering").internalRelationCount, 1);
  assert.deepEqual(g.edges.map(e => e.from + ">" + e.to), ["ordering>catalog", "ordering>billing", "ordering>none", "billing>catalog", "billing>ordering", "billing>none", "none>catalog"]);
});

test("relations to tile tables (tile or badge) are no edge; they count as hidden on the referencing table's module", () => {
  const g = graph(LAYERS, ["Account"]);
  assert.equal(edge(g, "ordering", "none"), undefined);
  assert.equal(edge(g, "billing", "none"), undefined);
  assert.equal(g.nodes.find(n => n.key === "ordering").hiddenRelationCount, 1);
  assert.equal(g.nodes.find(n => n.key === "billing").hiddenRelationCount, 1);
  assert.equal(g.nodes.find(n => n.key === "catalog").hiddenRelationCount, 0);
  assert.equal(g.nodes.find(n => n.key === "none").tableCount, 2, "the tile table still belongs to its module");
});

test("violations follow the transitive closure of dependsOn; edges in a module cycle are always marked", () => {
  const g = graph(LAYERS);
  assert.equal(g.layered, true);
  assert.equal(edge(g, "ordering", "catalog").violation, null, "declared");
  assert.equal(edge(g, "billing", "catalog").violation, null, "allowed through ordering (transitive)");
  assert.equal(edge(g, "billing", "ordering").violation, "cycle");
  assert.equal(edge(g, "ordering", "billing").violation, "cycle");
  assert.equal(edge(g, "ordering", "none").violation, null, "tables without module have no rule");
  assert.equal(edge(g, "none", "catalog").violation, null);
});

test("a module without dependsOn is not judged, an empty dependsOn forbids every outgoing edge", () => {
  const free = graph({ catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering" }, billing: { label: "Billing", dependsOn: ["catalog"] } });
  assert.equal(edge(free, "ordering", "catalog").violation, null, "ordering declares nothing");
  assert.equal(edge(free, "billing", "catalog").violation, null);
  assert.equal(edge(free, "billing", "ordering").violation, "cycle");
  const strict = graph({ catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["billing"] }, billing: { label: "Billing", dependsOn: [] } });
  assert.equal(edge(strict, "ordering", "catalog").violation, "not-allowed");
  assert.equal(edge(strict, "ordering", "billing").violation, "cycle");
});

test("longer cycles are marked too, not only pairs", () => {
  const cyclic = normalizeModel({
    version: 1,
    entities: [table("A1", "a"), table("B1", "b"), table("C1", "c")],
    relations: [ref("A1", "B1"), ref("B1", "C1"), ref("C1", "A1")],
  });
  const modules = normalizeConfig({ modules: { a: { label: "A", dependsOn: ["b"] }, b: { label: "B", dependsOn: ["c"] }, c: { label: "C" } } }).modules;
  const axis = classificationAxes({ dataKinds: {}, entityKinds: {}, modules, entityModules: {} }).module;
  const g = buildModuleGraph(cyclic, { modules, moduleOf: e => classify(e, axis), tileOf: () => null });
  assert.deepEqual(g.edges.map(e => e.violation), ["cycle", "cycle", "cycle"]);
});

test("without any dependsOn nothing is marked, not even cycles (no guessing)", () => {
  const g = graph({ catalog: { label: "Catalog" }, ordering: { label: "Ordering" }, billing: { label: "Billing" } });
  assert.equal(g.layered, false);
  assert.ok(g.edges.length > 0);
  assert.deepEqual(g.edges.filter(e => e.violation), []);
});

test("without modules every table lands in the unassigned node", () => {
  const g = buildModuleGraph(model, { modules: {}, moduleOf: () => null, tileOf: () => null });
  assert.deepEqual(g.nodes.map(n => [n.key, n.tableCount, n.internalRelationCount]), [["none", 7, 10]]);
  assert.deepEqual(g.edges, []);
});

test("foreign keys OF a badge table stay edges (with their violations); only references TO it are hidden", () => {
  const badgeModel = normalizeModel({
    version: 1,
    entities: [table("Member", "accounts"), table("Asset", "media"), table("Order", "ordering")],
    relations: [ref("Member", "Asset"), ref("Order", "Member")],
  });
  const modules = normalizeConfig({ modules: { media: { label: "Media", dependsOn: [] }, accounts: { label: "Accounts", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["accounts"] } } }).modules;
  const axis = classificationAxes({ dataKinds: {}, entityKinds: {}, modules, entityModules: {} }).module;
  const displays = new Map([["Member", "badge"]]);
  const g = buildModuleGraph(badgeModel, { modules, moduleOf: e => classify(e, axis), tileOf: r => tileOf(badgeModel, r, displays) });
  assert.deepEqual(g.edges.map(e => [label(e), e.relations.length, e.violation]), [["accounts->media", 1, "not-allowed"]]);
  assert.equal(g.nodes.find(n => n.key === "ordering").hiddenRelationCount, 1);
  assert.equal(g.nodes.find(n => n.key === "accounts").hiddenRelationCount, 0);
});

// ---------- badge references are checked; opaque references; transitive: false ----------
// Readable edge id for assertions; the real edge key is opaque (see the collision test).
const label = e => e.from + "->" + e.to + (e.kind === "opaque" ? ":opaque" : "");

function build(entities, relations, modulesRaw, badges = []) {
  const m = normalizeModel({ version: 1, entities, relations });
  const modules = normalizeConfig({ modules: modulesRaw }).modules;
  const axis = classificationAxes({ dataKinds: {}, entityKinds: {}, modules, entityModules: {} }).module;
  const displays = new Map(badges.map(name => [name, "badge"]));
  return buildModuleGraph(m, { modules, moduleOf: e => classify(e, axis), tileOf: r => tileOf(m, r, displays) });
}
const badgeEntities = [table("Member", "accounts"), table("Review", "community"), table("Order", "ordering"), table("Book", "catalog")];

test("a reference to a badge table that breaks the layer rules becomes a visible violating edge", () => {
  const g = build(badgeEntities, [ref("Review", "Member"), ref("Review", "Book")], {
    accounts: { label: "Accounts", dependsOn: [] }, catalog: { label: "Catalog", dependsOn: [] }, community: { label: "Community", dependsOn: ["catalog"] },
  }, ["Member"]);
  assert.deepEqual(g.edges.map(e => [label(e), e.kind, e.relations.length, e.violation]), [["community->accounts", "fk", 1, "not-allowed"], ["community->catalog", "fk", 1, null]]);
  assert.equal(g.nodes.find(n => n.key === "community").hiddenRelationCount, 0, "a shown relation is not hidden any more");
});

test("an allowed reference to a badge table stays hidden and counted as hidden", () => {
  const g = build(badgeEntities, [ref("Order", "Member")], {
    accounts: { label: "Accounts", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["accounts"] }, catalog: { label: "Catalog", dependsOn: [] }, community: { label: "Community", dependsOn: [] },
  }, ["Member"]);
  assert.deepEqual(g.edges, []);
  assert.equal(g.nodes.find(n => n.key === "ordering").hiddenRelationCount, 1);
});

test("a hidden allowed reference still closes a cycle; the edge becomes visible with its hidden relation", () => {
  const g = build([table("Member", "accounts"), table("Order", "ordering")], [ref("Order", "Member"), ref("Member", "Order")], {
    accounts: { label: "Accounts" }, ordering: { label: "Ordering", dependsOn: ["accounts"] },
  }, ["Member"]);
  assert.deepEqual(g.edges.map(e => [label(e), e.violation]), [["accounts->ordering", "cycle"], ["ordering->accounts", "cycle"]]);
});

test("a hidden and a visible relation of one direction share one edge when it violates; only the visible one when it does not", () => {
  const mods = { accounts: { label: "Accounts", dependsOn: [] }, community: { label: "Community", dependsOn: [] }, catalog: { label: "Catalog", dependsOn: [] } };
  const entities = [table("Member", "accounts"), table("Profile", "accounts"), table("Review", "community")];
  const g = build(entities, [ref("Review", "Member"), ref("Review", "Profile")], mods, ["Member"]);
  assert.deepEqual(g.edges.map(e => [label(e), e.relations.length, e.violation]), [["community->accounts", 2, "not-allowed"]]);
  const ok = build(entities, [ref("Review", "Member"), ref("Review", "Profile")], { ...mods, community: { label: "Community", dependsOn: ["accounts"] } }, ["Member"]);
  assert.deepEqual(ok.edges.map(e => [label(e), e.relations.length, e.violation]), [["community->accounts", 1, null]]);
  assert.equal(ok.nodes.find(n => n.key === "community").hiddenRelationCount, 1);
});

test("opaque references form their own dashed edge kind and never violate, not even upward or in a cycle", () => {
  const mods = { catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["catalog"] } };
  const g = build([table("Book", "catalog"), table("Order", "ordering")], [
    { ...ref("Order", "Book"), id: "fk" }, { ...ref("Book", "Order"), id: "up", opaque: true },
  ], mods);
  assert.deepEqual(g.edges.map(e => [label(e), e.kind, e.relations, e.violation]), [
    ["catalog->ordering:opaque", "opaque", ["up"], null], ["ordering->catalog", "fk", ["fk"], null],
  ]);
  assert.equal(g.layered, true);
});

test("an opaque reference does not turn a foreign-key edge into a cycle; an opaque reference inside a module is not counted as foreign key", () => {
  const mods = { catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: [] } };
  const g = build([table("Book", "catalog"), table("Edition", "catalog"), table("Order", "ordering")], [
    ref("Order", "Book"), { ...ref("Book", "Order"), opaque: true }, { ...ref("Book", "Edition"), opaque: true },
  ], mods);
  assert.equal(g.edges.find(e => label(e) === "ordering->catalog").violation, "not-allowed");
  assert.equal(g.nodes.find(n => n.key === "catalog").internalRelationCount, 0);
});

test("an opaque reference to a badge table is hidden like any other", () => {
  const g = build(badgeEntities, [{ ...ref("Review", "Member"), opaque: true }], { accounts: { label: "Accounts", dependsOn: [] }, community: { label: "Community", dependsOn: [] } }, ["Member"]);
  assert.deepEqual(g.edges, []);
  assert.equal(g.nodes.find(n => n.key === "community").hiddenRelationCount, 1);
});

test("transitive: false allows only direct dependsOn targets; the default keeps the closure", () => {
  const entities = [table("Book", "catalog"), table("Order", "ordering"), table("Invoice", "billing")];
  const relations = [ref("Invoice", "Order"), ref("Invoice", "Book")];
  const mods = transitive => ({ catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["catalog"] }, billing: { label: "Billing", dependsOn: ["ordering"], ...transitive } });
  const strict = build(entities, relations, mods({ transitive: false }));
  assert.deepEqual(strict.edges.map(e => [label(e), e.violation]), [["billing->catalog", "not-allowed"], ["billing->ordering", null]]);
  assert.equal(build(entities, relations, mods({ transitive: true })).edges.find(e => label(e) === "billing->catalog").violation, null);
  assert.equal(build(entities, relations, mods({})).edges.find(e => label(e) === "billing->catalog").violation, null);
});

test("transitive: false does not shrink what other modules may reach through it", () => {
  const entities = [table("Book", "catalog"), table("Order", "ordering"), table("Invoice", "billing")];
  const mods = { catalog: { label: "Catalog", dependsOn: [] }, ordering: { label: "Ordering", dependsOn: ["catalog"], transitive: false }, billing: { label: "Billing", dependsOn: ["ordering"] } };
  const g = build(entities, [ref("Invoice", "Book")], mods);
  assert.equal(g.edges[0].violation, null);
});

test("edge keys stay unique when module keys contain the old separators", () => {
  const entities = [table("A", "a->b"), table("B", "c"), table("C", "a"), table("D", "b->c")];
  const mods = { "a->b": { label: "AB" }, c: { label: "C" }, a: { label: "A" }, "b->c": { label: "BC" } };
  const g = build(entities, [ref("A", "B"), ref("C", "D")], mods);
  assert.equal(g.edges.length, 2);
  assert.equal(new Set(g.edges.map(e => e.key)).size, 2);
  assert.deepEqual(g.edges.map(e => [e.from, e.to]).sort(), [["a", "b->c"], ["a->b", "c"]]);
});

// ---------- services: database per service ----------
const serviceModel = normalizeModel({
  version: 1,
  entities: [table("Book", "catalog"), table("Order", "ordering"), table("Cover", "assets"), table("Review", "assets"), table("Orphan")],
  relations: [
    ref("Order", "Book"), ref("Book", "Cover"), ref("Review", "Cover"), ref("Review", "Orphan"), ref("Orphan", "Book"), { ...ref("Order", "Cover"), opaque: true }, { ...ref("Book", "Orphan"), opaque: true },
  ].map((r, i) => ({ ...r, id: "s" + i })),
});
const SERVICES = { store: { label: "Store" }, media: { label: "Media" } };
function serviceGraph(modules, services = SERVICES, model = serviceModel) {
  const config = normalizeConfig({ services, modules });
  const axis = classificationAxes(config).module;
  return buildModuleGraph(model, { modules: config.modules, services: config.services, moduleOf: e => classify(e, axis), tileOf: () => null });
}
const SERVICE_MODULES = { catalog: { label: "Catalog", service: "store" }, ordering: { label: "Ordering", service: "store" }, assets: { label: "Assets", service: "media" } };

test("a foreign key across services is a service-boundary violation even when no module declares dependsOn", () => {
  const g = serviceGraph(SERVICE_MODULES);
  assert.equal(g.layered, false);
  assert.equal(edge(g, "catalog", "assets").violation, "service-boundary");
  assert.equal(edge(g, "ordering", "catalog").violation, null, "same service");
  assert.equal(edge(g, "none", "catalog").violation, null, "unassigned tables are never judged");
});

test("the service boundary takes precedence over cycle and not-allowed; opaque across is never judged", () => {
  const g = serviceGraph({
    catalog: { label: "Catalog", service: "store", dependsOn: [] }, ordering: { label: "Ordering", service: "store", dependsOn: ["catalog"] },
    assets: { label: "Assets", service: "media", dependsOn: ["catalog"] },
  });
  assert.equal(g.layered, true);
  assert.equal(edge(g, "catalog", "assets").violation, "service-boundary", "would be not-allowed for catalog");
  assert.equal(g.edges.find(e => e.kind === "opaque" && e.from === "ordering").violation, null);
  assert.equal(g.edges.find(e => e.kind === "opaque" && e.from === "ordering").to, "assets");

  // Foreign keys both ways across the boundary: without the service rule these two form a cycle.
  const both = normalizeModel({ version: 1, entities: [table("Book", "catalog"), table("Cover", "assets")], relations: [{ ...ref("Book", "Cover"), id: "r0" }, { ...ref("Cover", "Book"), id: "r1" }] });
  const modules = { catalog: { label: "Catalog", service: "store", dependsOn: [] }, assets: { label: "Assets", service: "media", dependsOn: ["catalog"] } };
  const cyclic = serviceGraph(modules, SERVICES, both);
  assert.equal(edge(cyclic, "catalog", "assets").violation, "service-boundary", "cycle and not-allowed would apply");
  assert.equal(edge(cyclic, "assets", "catalog").violation, "service-boundary", "allowed by dependsOn and on the cycle, still the boundary");
  const sameService = serviceGraph({ ...modules, assets: { ...modules.assets, service: "store" } }, { store: SERVICES.store }, both);
  assert.equal(edge(sameService, "catalog", "assets").violation, "cycle", "control: inside one service the same keys are a cycle");
});

test("balance: foreign keys inside, per pair across and opaque across, unjudged foreign keys", () => {
  const g = serviceGraph(SERVICE_MODULES);
  assert.deepEqual(g.services, {
    services: [{ key: "store", label: "Store", moduleKeys: ["catalog", "ordering"], fkInside: 1 }, { key: "media", label: "Media", moduleKeys: ["assets"], fkInside: 1 }],
    pairs: [{ a: "store", b: "media", fkAcross: 1, opaqueAcross: 1 }],
    unjudgedFkCount: 2,
  });
});

test("without services there is no summary and no service rule", () => {
  const g = graph(LAYERS);
  assert.equal("services" in g, false);
  assert.equal(g.edges.some(e => e.violation === "service-boundary"), false);
});
