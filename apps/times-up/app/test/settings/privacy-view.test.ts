import '../test-setup';
import { expect } from '@esm-bundle/chai';

const EXPECTED_CHECKBOX_COUNT = 8;
import '../../src/web-components/privacy-view/privacy-view';

/** The component renders into a shadow root; tests read through it like the app. */
function shadow(host: HTMLElement): ShadowRoot {
    const root = host.shadowRoot;
    if (!root) throw new Error('privacy-view has no shadow root');
    return root;
}

function mount(): HTMLElement {
    const host = document.createElement('privacy-view');
    document.body.append(host);
    return host;
}

describe('privacy dashboard (H3)', () => {
    let host: HTMLElement | undefined;

    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        host?.remove();
        host = undefined;
        localStorage.clear();
    });

    it('renders a rigged learned profile', () => {
        localStorage.setItem('times-up:word-map', JSON.stringify({ rust: 8, crypto: -6 }));
        localStorage.setItem('times-up:engagement-totals', JSON.stringify({ 'a1:share': 8 }));
        localStorage.setItem('times-up:deranked-ids', JSON.stringify(['a9']));
        host = mount();
        const root = shadow(host);
        expect(root.textContent).to.include('Privacy dashboard');
        expect(root.textContent).to.include('rust');
        expect(root.textContent).to.include('+8');
        expect(root.textContent).to.include('crypto');
        expect(root.textContent).to.include('-6');
        expect(root.textContent).to.include('a9');
        expect(root.querySelectorAll('input[type="checkbox"]').length).to.equal(EXPECTED_CHECKBOX_COUNT);
    });
});
