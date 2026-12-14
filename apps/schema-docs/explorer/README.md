# Schema-docs graph explorer

Kotlin/JS Compose app that draws the relations graph for one database page.
It reads the graph JSON the renderer embeds in the page (`script#graph-data`)
and renders tables as boxes in BFS layers around the focused table, with
click/keyboard centring, depth and zoom controls, drag pan, and ctrl+wheel
zoom — the behaviour of the old vanilla-JS explorer it replaced.

Build (from the repo root, via the root build's task):

    ./gradlew buildSchemaExplorer

That runs this module's `jsBrowserProductionWebpack` and leaves the bundle in
`build/kotlin-webpack/js/productionExecutable/`. The `schemaDocs` Gradle task
publishes those files under `explorer/` next to the generated pages; each
database graph page loads the schema-explorer.js bundle from that directory.
