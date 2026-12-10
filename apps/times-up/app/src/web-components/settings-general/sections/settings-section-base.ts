import { section } from '../settings-general-dom';

/**
 * One settings section. Subclasses supply the title and body; the base owns
 * the <section> shell so every panel section composes identically.
 */
export abstract class SettingsSectionBase<Host> {
    protected abstract readonly title: string;

    protected abstract buildBody(host: Host): Node[];

    /** Optional root decoration (e.g. a data-setting marker). Default: none. */
    protected decorateRoot(_root: HTMLElement): void {}

    build(host: Host): HTMLElement {
        const root = section(this.title);
        this.decorateRoot(root);
        root.append(...this.buildBody(host));
        return root;
    }
}
