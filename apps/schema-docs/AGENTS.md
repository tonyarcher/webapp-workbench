# Schema docs explorer

Static vanilla-JS ER graph viewer for the gateway's /schemas/<db>/ pages.
No framework, no build step, no external packages: scripts/deploy stages
explorer.js next to the generated tbls pages, and the deploy renderer embeds
a compact <script id="graph-data" type="application/json"> block in each page.

## Rules

- Keep the script CSP-safe under the gateway's /schemas/ policy: no inline event
  handlers, no eval, no external origins.
- Escape every schema-derived string before inserting it into SVG markup.
- Smart zoom is cursor- and pinch-anchored (two pointers), with auto-fit on load
  and focus; smooth transitions unless prefers-reduced-motion is set.
- Primary-key constraints from tbls use type `PRIMARY KEY` (not `p`).
- Verify with node --check and npx biome check on apps/schema-docs/explorer.js.
