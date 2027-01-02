// Deploy driver: render gateway config, publish static assets to S3, then compose up.
// Usage: bun scripts/deploy.mjs [--down | --status]
import { createContext } from './deploy/context.mjs';
import { createShell } from './deploy/shell.mjs';
import { checkGateway } from './deploy/gateway.mjs';
import { createAssets } from './deploy/assets.mjs';
import { createSchemaDocs } from './deploy/schema-docs.mjs';
import { createStore } from './deploy/store.mjs';

const ctx = createContext();
const shell = createShell(ctx);
const assets = createAssets(ctx);
const schemaDocs = createSchemaDocs(ctx, shell);
const store = createStore(ctx, shell, assets.distDirOf);

if (import.meta.main) {
    const engineIsRemote = process.platform === 'win32' && !ctx.env.DOCKER_HOST && !shell.dockerAvailable();
    const composeAction = ctx.down ? 'down' : ctx.status ? 'ps' : 'up -d --build';
    if (!ctx.down && !ctx.status) {
        checkGateway(ctx);
        schemaDocs.generateSchemaDocs(engineIsRemote);
        assets.stageLocalAssets(schemaDocs.writeSchemaDocsIndex);
    }
    if (engineIsRemote) {
        if (!ctx.down && !ctx.status) {
            console.log('Docker Engine not on Windows npipe; starting the engine compose stack...');
            shell.composeInEngine('up -d --build');
            store.seedAndWaitForStoreInEngine(true);
            store.publishAssets(true);
        } else {
            shell.composeInEngine(composeAction);
        }
    } else if (!ctx.down && !ctx.status) {
        shell.run('docker', ['compose', '-f', 'deploy/docker-compose.yml', 'up', '-d', '--build']);
        store.seedAndWaitForStoreInEngine(false);
        store.publishAssets(false);
    } else {
        shell.run('docker', ['compose', '-f', 'deploy/docker-compose.yml', ...composeAction.split(' ')]);
    }
}
