import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeConfig } from "../src/model/page-data.js";
import { legendKeysHtml } from "../src/viewer/ui/module-marks.js";
import { axisClass, canChooseTableColour, serviceOf, state, tableColourAxis, tableColourChoices } from "../src/viewer/ui/state.js";

// "Colour tables by": data kind (default, today's behaviour), module or service; only a page with two axes offers the choice.
const read = name => JSON.parse(readFileSync(new URL("../examples/bookshop/" + name, import.meta.url), "utf8"));
function useConfig(change = raw => raw) { state.page = { config: normalizeConfig(change(read("config.json"))) }; }
const withoutServices = raw => { delete raw.services; for (const spec of Object.values(raw.modules)) delete spec.service; return raw; };
const withoutModules = raw => { delete raw.modules; delete raw.services; delete raw.entityModules; return raw; };
const withoutKinds = raw => { delete raw.dataKinds; delete raw.entityKinds; return raw; };

test("the default colours tables by data kind", () => {
  useConfig();
  state.tableColour = "kind";
  assert.equal(canChooseTableColour(), true);
  assert.equal(tableColourAxis(), "kind");
});

test("a page with data kinds and modules can colour tables by module", () => {
  useConfig();
  state.tableColour = "module";
  assert.equal(tableColourAxis(), "module");
});

test("a page with only one axis offers no choice and keeps today's colouring, whatever was saved", () => {
  state.tableColour = "module";
  useConfig(withoutModules);
  assert.equal(canChooseTableColour(), false);
  assert.equal(tableColourAxis(), "kind");
  useConfig(raw => withoutServices(withoutKinds(raw)));
  assert.equal(canChooseTableColour(), false);
  assert.equal(tableColourAxis(), "kind", "no kinds: no colour class at all, as today");
});

test("legend keys for either axis: colour class and label in config order", () => {
  useConfig();
  const keys = axis => [...legendKeysHtml(axis).matchAll(/<span class="lkey ([km]-\d+)">([^<]*)<\/span>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(keys("kind"), Object.values(read("config.json").dataKinds).map((spec, i) => ["k-" + i, spec.label]));
  assert.deepEqual(keys("module").map(k => k[1]), ["Catalog", "Accounts", "Stock", "Ordering", "Community"]);
});

test("the service axis is offered only when services are declared; a saved \"service\" falls back otherwise", () => {
  useConfig();
  assert.deepEqual(tableColourChoices(), ["kind", "module", "service"]);
  state.tableColour = "service";
  assert.equal(tableColourAxis(), "service");
  useConfig(withoutServices);
  assert.deepEqual(tableColourChoices(), ["kind", "module"]);
  assert.equal(tableColourAxis(), "kind");
  useConfig(withoutModules);
  assert.equal(tableColourAxis(), "kind");
});

test("a table's service is the service of its module; a table without module has none", () => {
  useConfig();
  assert.equal(serviceOf({ name: "Review" }), "media");
  assert.equal(serviceOf({ name: "Book" }), "store");
  assert.equal(serviceOf({ name: "Nowhere" }), null);
  assert.equal(axisClass("service", "media"), "s-1");
  assert.equal(axisClass("service", null), "");
  assert.equal(axisClass("service", "unknown"), "");
});

test("legend keys for the service axis: colour class and label in config order", () => {
  useConfig();
  const keys = [...legendKeysHtml("service").matchAll(/<span class="lkey (s-\d+)">([^<]*)<\/span>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(keys, [["s-0", "Store"], ["s-1", "Media"]]);
});
