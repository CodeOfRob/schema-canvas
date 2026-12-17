# Changelog

## Unreleased

- Services: optional `services` and `module.service` in `config.json` (all-or-nothing). A foreign key between
  modules of different services is red in the module view (database per service); opaque references across are
  never judged. The summary shows foreign keys inside, across and opaque across per boundary, plus unjudged ones.
- Modules: optional `module` per table, `modules` (with `dependsOn` layer rules) and `entityModules` in
  `config.json`, a module selector in the inspector and module filter buttons. A **Modules** view folds the
  tables into one box per module with the foreign-key count per direction; arrows that break `dependsOn` or lie
  on a cycle between modules are red. Data kind and module resolve the same way (own value, by name, origin).
- Tile tables: `tileTables` entries may be `{ "name", "display": "badge" }`; the relations are then shown as a
  badge "-> Table" on the foreign-key field instead of a tile. The inspector offers lines / tile / badge per
  viewer. Preferences saved by earlier versions keep working.
- Module view: once a module declares `dependsOn`, the boxes are arranged in layers (foundation at the bottom,
  a module above everything it depends on, modules nothing depends on at the top); modules without `dependsOn`
  fall back to their foreign keys.
- **Line switches in the legend**: click a legend entry (new, changed, removed, unchanged, reference without
  foreign key) to hide or show those relation lines, with their tiles and badges. Drawing only (nothing moves, counts,
  inspector and exports stay), per browser; the legend counts the hidden relations. The opaque entry also hides the
  dashed arrows of the module view; the diff entries act in the table view. A viewer who had opaque references
  hidden keeps them hidden.
- **View -> Arrange by forces**: a force-directed table layout (relations as springs, all tables repelling each
  other, no overlaps), where the tables of one module gather in an island and tables without relations stay near
  the middle. Animated for two seconds; a click or key press skips to the same result; respects "reduce motion";
  one undo step. A **Spacing** slider (0.5x-2.5x) next to it widens or tightens the result live, always from the
  same start, so moving it back restores the earlier layout; letting go is one undo step.
- **Arrange as a star** puts a hub in the middle: it tries the 10 % of tables with the most relations (at least 3)
  as the centre and keeps the best layout (fewest crossings and lines under tables, then shorter lines and smaller
  area); the same model always gives the same star, and the selected table no longer becomes the centre. The rings
  are only as large as their tables need (shorter lines, smaller drawing), and separate groups and unrelated tables
  go in rows below the star instead of columns beside it. Big models try fewer centres (by size, so still
  deterministic): 500 tables take about 0.5 s.
- **Module tags**: in the table view each table shows its module as a small coloured tag on its top edge, and a
  **Modules** legend lists the module colours (same colours as the module view and the filter). Pages without
  `modules` look as before. **Areas** in that legend (off by default, per browser) adds a soft area in the module
  colour behind each module's tables; drawing only.
- **Colour tables by** data kind or module: a legend setting on pages with both (per browser, default data kind); the
  coloured left edge of each table then shows its module. Pages with only one of the two look as before.
- `dataKinds` entries reject unknown keys (a typo such as `colour` was silently dropped before).

- Fix: a state from another viewer that arrived while you were dragging no longer replaces your newer saved state
  afterwards (it showed an older state than the shared store held). It is dropped when your later save already replaced
  it, and the conflict dialog asks when it arrived while your save was being written.
- Fix: a state saved against an older built-in target model (in this browser or in the shared store) no longer
  silently replaces the newer target of a rebuilt page. Snapshots record the fingerprint of the built-in target
  they were based on (`base`); on a mismatch the page asks whether to use the page's version or keep the saved
  state. Snapshots without `base` count as based on an older version.
- Diff: the `fk` flag is compared too; a field whose only difference is the foreign-key flag counts as changed.
- File export inside a claude.ai artifact: when the host offers the `downloads` capability, exports are saved
  through it; otherwise the usual browser download is used. A host that declines shows a short message.

- Review marker: `reviewed` on target tables, a checkbox in each table header and a toolbar button that dims
  the reviewed tables and counts them.
- `changed: true` on a target field counts it as changed when type, keys and default stay equal (new values,
  new meaning); checkbox in the field inspector.
- Indexes: optional `note` (why the index exists) and expression entries such as `lower(email)`.
- config.json: `description` under the title, text `sections` below the canvas (small markdown subset),
  `description` per data kind, `strings` to replace or translate every interface text, `language`.
- Third automatic layout: a star around one table.
- Fix: relations of merged tables that share a key all get a diff status; before, all but one silently
  counted as unchanged.

## 0.1.0

Initial public release.

- CLI: `model` and `build` commands.
- Adapters for Prisma (via `@prisma/internals`) and PostgreSQL and other databases (via tbls JSON).
- Self-contained interactive ER-diagram page: pan, zoom, drag, inspector, lasso selection, light and dark theme.
- Optional target model with a diff based on structured `origin` references (new, removed, renamed, merged, moved, changed).
- In-browser editing of the target model with undo.
- Data kinds with colours, zones and filters; two automatic layouts; tile mode for hub tables.
- Storage in localStorage, as JSON files, or in a claude.ai artifact shared database, with a keep-mine / take-theirs conflict dialog.
- `npm run lint:arch` boundary rules (dependency-cruiser).
