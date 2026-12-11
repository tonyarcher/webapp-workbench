import './test-setup';
import { expect } from '@esm-bundle/chai';
import { installAvailable, isInstalled, resetInstallState } from '../src/services/platform/pwa-install';

describe('pwa-install standalone detection', () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

    beforeEach(() => {
        resetInstallState();
    });

    afterEach(() => {
        resetInstallState();
        delete (navigator as { standalone?: boolean }).standalone;
        if (originalMatchMedia) {
            Object.defineProperty(window, 'matchMedia', originalMatchMedia);
        } else {
            delete (window as { matchMedia?: unknown }).matchMedia;
        }
    });

    function stubStandaloneMedia(matches: boolean): void {
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: (query: string) => ({
                matches: query.includes('standalone') ? matches : false,
                media: query,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }),
        });
    }

    it('reports not installed in a browser tab', () => {
        stubStandaloneMedia(false);
        expect(isInstalled()).to.equal(false);
        expect(installAvailable()).to.equal(false);
    });

    it('reports installed from display-mode standalone after relaunch', () => {
        stubStandaloneMedia(true);
        expect(isInstalled()).to.equal(true);
    });

    it('reports installed from the iOS navigator.standalone flag', () => {
        stubStandaloneMedia(false);
        (navigator as { standalone?: boolean }).standalone = true;
        expect(isInstalled()).to.equal(true);
    });
});
