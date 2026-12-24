import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { shouldReloadOnControllerChange, SW_UPDATE_RELOAD_GRACE_MS } from '../../src/services/platform/sw-updates';

const BOOTED_AT = 1_000_000;
const AFTER_GRACE = BOOTED_AT + SW_UPDATE_RELOAD_GRACE_MS;

describe('service-worker update reload', () => {
    it('ignores the initial claim on a fresh install', () => {
        expect(
            shouldReloadOnControllerChange({
                hadControllerAtBoot: false,
                controllerchangeCount: 1,
                refreshing: false,
                bootedAt: BOOTED_AT,
                now: AFTER_GRACE,
            }),
        ).to.equal(false);
    });

    it('reloads on a later update even when the tab booted uncontrolled', () => {
        expect(
            shouldReloadOnControllerChange({
                hadControllerAtBoot: false,
                controllerchangeCount: 2,
                refreshing: false,
                bootedAt: BOOTED_AT,
                now: AFTER_GRACE,
            }),
        ).to.equal(true);
    });

    it('does not reload twice', () => {
        expect(
            shouldReloadOnControllerChange({
                hadControllerAtBoot: true,
                controllerchangeCount: 2,
                refreshing: true,
                bootedAt: BOOTED_AT,
                now: AFTER_GRACE,
            }),
        ).to.equal(false);
    });

    it('skips the reload during the first-load grace window', () => {
        expect(
            shouldReloadOnControllerChange({
                hadControllerAtBoot: true,
                controllerchangeCount: 1,
                refreshing: false,
                bootedAt: BOOTED_AT,
                now: AFTER_GRACE - 1,
            }),
        ).to.equal(false);
    });

    it('reloads a long-lived controlled tab when a new worker takes control', () => {
        expect(
            shouldReloadOnControllerChange({
                hadControllerAtBoot: true,
                controllerchangeCount: 1,
                refreshing: false,
                bootedAt: BOOTED_AT,
                now: AFTER_GRACE,
            }),
        ).to.equal(true);
    });
});
