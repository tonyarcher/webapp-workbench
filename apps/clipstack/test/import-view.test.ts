import { expect } from '@esm-bundle/chai';
import '../src/web-components/import-view/import-view';
import { settle, shadow, waitForEvent, waitMs } from './helpers';

async function mount(): Promise<any> {
    const element = document.createElement('cs-import-view') as any;
    document.body.appendChild(element);
    await settle();
    return element;
}

describe('cs-import-view', () => {
    afterEach(() => document.querySelectorAll('cs-import-view').forEach((node) => node.remove()));
    it('renders the import form with no parse results initially', async () => {
        const view = await mount();
        expect(shadow(view, 'h1.title')?.textContent).to.equal('Clipstack');
        expect(shadow(view, '.help')?.textContent).to.contain('Paste TikTok');
        expect(shadow(view, 'input.file-input')?.getAttribute('aria-label')).to.equal('List file');
        expect(shadow(view, 'textarea.paste')?.getAttribute('aria-label')).to.equal('Paste links');
        expect(shadow(view, '.load-button')?.textContent).to.equal('Load list');
        expect((shadow(view, '.start-button') as HTMLElement).hidden).to.equal(true);
        expect((shadow(view, '.summary') as HTMLElement).hidden).to.equal(true);
        expect((shadow(view, '.skipped') as HTMLElement).hidden).to.equal(true);
        view.remove();
    });

    it('parses pasted links and shows the summary, start action, and skipped list', async () => {
        const view = await mount();
        const textarea = shadow(view, 'textarea.paste') as HTMLTextAreaElement;
        textarea.value = 'https://www.tiktok.com/@user/video/1234567890\nhttps://vm.tiktok.com/ZMxxxx/';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect((shadow(view, '.start-button') as HTMLElement).hidden, 'typing clears results').to.equal(true);

        (shadow(view, '.load-button') as HTMLButtonElement).click();
        await settle();

        expect(shadow(view, '.summary')?.textContent).to.equal('1 playable, 1 skipped');
        const start = shadow(view, '.start-button') as HTMLButtonElement;
        expect(start.hidden).to.equal(false);
        expect(start.textContent).to.equal('Start watching (1)');
        expect(shadow(view, '.skipped-title')?.textContent).to.equal('1 skipped');
        expect(shadow(view, '.skipped-reason')?.textContent).to.equal('short-link');
        expect(shadow(view, '.skipped-url')?.textContent).to.equal('https://vm.tiktok.com/ZMxxxx/');
        view.remove();
    });

    it('keeps the textarea value in place while it has focus', async () => {
        const view = await mount();
        const textarea = shadow(view, 'textarea.paste') as HTMLTextAreaElement;
        textarea.value = 'typed by user';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.focus();
        await settle();

        view.text = 'replaced programmatically';
        await settle();
        expect(textarea.value, 'focused editor is not overwritten').to.equal('typed by user');
        expect(shadow(view, 'textarea.paste')).to.equal(textarea);

        textarea.blur();
        view.text = 'after blur';
        await settle();
        expect(textarea.value).to.equal('after blur');
        view.remove();
    });

    it('parses a dropped file', async () => {
        const view = await mount();
        const fileInput = shadow(view, 'input.file-input') as HTMLInputElement;
        const transfer = new DataTransfer();
        transfer.items.add(new File(['https://www.tiktok.com/@u/video/111111'], 'list.txt', { type: 'text/plain' }));
        fileInput.files = transfer.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();
        const FLUSH_MS = 20;
        await waitMs(FLUSH_MS);
        await settle();

        expect(view.text).to.contain('111111');
        expect(shadow(view, '.summary')?.textContent).to.equal('1 playable, 0 skipped');
        view.remove();
    });

    it('emits import-parsed only when the parse produced playable items', async () => {
        const view = await mount();
        let emitted = 0;
        view.addEventListener('import-parsed', () => emitted++);

        (shadow(view, '.start-button') as HTMLButtonElement).click();
        expect(emitted, 'no items means no event').to.equal(0);

        const textarea = shadow(view, 'textarea.paste') as HTMLTextAreaElement;
        textarea.value = 'https://www.instagram.com/reel/CxYz123AbCd/';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        (shadow(view, '.load-button') as HTMLButtonElement).click();
        await settle();

        const parsed = waitForEvent(view, 'import-parsed');
        (shadow(view, '.start-button') as HTMLButtonElement).click();
        const event = await parsed;
        expect((event as CustomEvent).detail.items[0].provider).to.equal('instagram');
        expect(emitted).to.equal(1);
        view.remove();
    });
});
