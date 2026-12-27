// Smoke suite for the Lemmy/PieFed reader: `tsx scripts/smoke.ts`
// (part of `npm test`). Phases live in sibling ./smoke-*.ts modules and run in
// the order below; any failure throws and rethrows out of the async run.
// Token-contract assertions live inline below; scripts/ is at the direct-file ceiling.
// the order below; any failure throws and rethrows out of the async run.
import { runAuthHeaderTests, runLoginTests } from './smoke-auth';
import {
    runFormatTests,
    runNsfwFilterTests,
    runRegistryTests,
    runRouterTests,
    runCapabilityMatrixTests,
    runCanonicalItemTests,
    runSortsTests,
    runUrlSafetyTests,
} from './smoke-client';
import {
    runCommunityByIdTests,
    runCommunityNsfwTests,
    runErrorMappingTests,
    runInstanceUrlTests,
    runPostsTests,
    runSiteCommunityTests,
} from './smoke-lemmy-api';
import { runEmbedProviderTests, runPostMediaTests, runYoutubeEmbedTests } from './smoke-media';
import { runPiefedTests } from './smoke-piefed-api';
import { runProbeTests } from './probe/smoke-probe';
import { runMastodonTests } from './probe/smoke-mastodon';
import { runWorkbenchAuthTests } from './probe/smoke-workbench-auth';
import { runCompanionTests } from './probe/smoke-companion';
import { runWireTests } from './probe/smoke-wire';
import { runWireProxyTests } from './probe/smoke-wire-proxy';
import './smoke-wire-verse';
import { runSwUpdateTests } from './probe/smoke-sw-updates';
import { runSwTests } from './probe/smoke-sw';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assert } from './smoke-helpers';

const STATE_TOKENS = ['--error', '--ok', '--warning', '--accent-strong', '--bg-elevated'] as const;
const EDITORIAL_ACCENTS = ['ink', 'moss', 'plum', 'clay', 'slate'] as const;

function readCss(relativePath: string): string {
    return readFileSync(join(import.meta.dirname, '..', relativePath), 'utf8');
}

/** Design-token contract: state tokens in every theme block; vote/pinned colours stay vote/pinned-only. */
function runTokenTests(): void {
    const globalCss = readCss('src/styles/global.css');
    const blockStarts = [
        globalCss.indexOf(":root,\n[data-theme='light'] {"),
        globalCss.indexOf("[data-theme='dark'] {"),
        globalCss.indexOf("[data-theme='oled'] {"),
    ];
    assert(
        blockStarts.every((start) => start >= 0),
        'global.css theme blocks not found',
    );
    const blocks = blockStarts.map((start, i) =>
        globalCss.slice(start, i + 1 < blockStarts.length ? blockStarts[i + 1] : undefined),
    );
    for (const token of STATE_TOKENS) {
        for (const [i, block] of blocks.entries()) {
            assert(block.includes(`${token}:`), `${token} missing from theme block ${i + 1}`);
        }
    }
    const settingsCss = readCss('src/web-components/settings-view/settings-view.css');
    assert(!settingsCss.includes('var(--downvote)'), 'settings view must use --error, not --downvote');
    assert(!settingsCss.includes('var(--upvote)'), 'settings view must use --ok, not --upvote');
    assert(!settingsCss.includes('var(--pinned-fg)'), 'settings view must use --warning, not --pinned-fg');
    const accountCss = readCss('src/web-components/account-button/account-button.css');
    assert(!accountCss.includes('var(--downvote)'), 'account button must use --error, not --downvote');
    const wireCss = readCss('src/web-components/wire-view/wire-view.css');
    assert(!wireCss.includes('var(--downvote)'), 'wire view must use --error, not --downvote');
    assert(!wireCss.includes('var(--bg-elevated,'), 'wire view must not rely on the --bg-elevated fallback');
    const postCss = readCss('src/web-components/post-card/post-card.css');
    assert(postCss.includes('var(--upvote)'), 'post card keeps --upvote for vote state');
    assert(postCss.includes('var(--downvote)'), 'post card keeps --downvote for vote state');
    assert(postCss.includes('var(--pinned-fg)'), 'post card keeps --pinned-fg for pinned state');
    assert(!postCss.includes('var(--accent-strong,'), 'post card must not rely on the --accent-strong fallback');
    const accentCss = readCss('src/styles/accents.css');
    for (const token of [
        '--surface-lowest',
        '--surface-low',
        '--surface-container',
        '--surface-high',
        '--surface-highest',
    ]) {
        assert(accentCss.includes(`${token}:`), `${token} missing from tonal surfaces`);
    }
    const accentSrc = readCss('src/services/theme/accent.ts');
    for (const value of EDITORIAL_ACCENTS) {
        assert(accentSrc.includes(`value: '${value}'`), `editorial accent ${value} missing`);
    }
}

runTokenTests();

runInstanceUrlTests();

void (async () => {
    await runPostsTests();

    await runSiteCommunityTests();

    await runPiefedTests();

    await runProbeTests();

    await runMastodonTests();

    await runWorkbenchAuthTests();

    await runCompanionTests();

    await runWireTests();

    await runWireProxyTests();

    await runSwUpdateTests();

    await runSwTests();

    await runCommunityByIdTests();

    await runAuthHeaderTests();

    await runLoginTests();

    await runRegistryTests();

    runNsfwFilterTests();

    runFormatTests();

    runRouterTests();

    runPostMediaTests();

    runEmbedProviderTests();

    runYoutubeEmbedTests();

    runUrlSafetyTests();

    await runErrorMappingTests();

    await runCommunityNsfwTests();

    runSortsTests();

    runCapabilityMatrixTests();

    runCanonicalItemTests();

    console.log('smoke.ts: all assertions passed');
})().catch((e) => {
    console.error(e);
    throw e;
});
