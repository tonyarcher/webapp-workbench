# Schema docs explorer

Serves the interactive ER diagram on /schemas/<db>/ pages alongside the tbls
markdown and SVG output. scripts/deploy/schema-docs.mjs generates one HTML page
per database from schema.json and embeds a compact graph payload; this folder's
explorer.js renders BFS layers around the focused table with cursor-anchored
zoom, auto-fit, drag pan, depth control, and keyboard shortcuts.

No build step: scripts/deploy/assets.mjs copies explorer.js into the staged
schema-docs directory for the gateway image.
