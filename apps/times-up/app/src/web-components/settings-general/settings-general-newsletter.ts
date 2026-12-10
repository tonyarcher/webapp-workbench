import { type NewsletterAddressResult, type NewsletterSenderResult, sourcesApi } from '../../services/api';
import { invalidateLibrary } from '../../packages/data/query';
import { button, el, statusLine } from './settings-general-dom';
import type { SettingsGeneralSectionsHost } from './settings-general-sections';

/** State and setters the newsletter handlers need from the settings panel. */
export interface NewsletterHost {
    nlBusy: boolean;
    nlStatus: string;
    nlStatusError: boolean;
    nlAddress: NewsletterAddressResult | null;
    nlSenders: NewsletterSenderResult[];
}

function nlFail(host: NewsletterHost, message: string): void {
    host.nlStatus = message;
    host.nlStatusError = true;
}

async function loadNewsletterState(host: NewsletterHost): Promise<void> {
    host.nlAddress = await sourcesApi.newsletterAddress();
    host.nlSenders = await sourcesApi.newsletterSenders();
}

/** Load the inbound address and known senders. */
export async function loadNewsletter(host: NewsletterHost): Promise<void> {
    host.nlBusy = true;
    try {
        await loadNewsletterState(host);
        host.nlStatus = 'Newsletter address ready.';
        host.nlStatusError = false;
    } catch (err) {
        nlFail(host, err instanceof Error ? err.message : 'Could not load newsletter address');
    } finally {
        host.nlBusy = false;
    }
}

/** Rotate the inbound token; the old forwarding address stops working. */
export async function regenerateNewsletter(host: NewsletterHost): Promise<void> {
    host.nlBusy = true;
    try {
        host.nlAddress = await sourcesApi.regenerateNewsletterAddress();
        await loadNewsletterState(host);
        host.nlStatus = 'New address issued. Update your forwarding rule.';
        host.nlStatusError = false;
    } catch (err) {
        nlFail(host, err instanceof Error ? err.message : 'Could not issue a new address');
    } finally {
        host.nlBusy = false;
    }
}

/** Disable the inbound address without rotating the token. */
export async function disableNewsletter(host: NewsletterHost): Promise<void> {
    host.nlBusy = true;
    try {
        await sourcesApi.disableNewsletterAddress();
        await loadNewsletterState(host);
        host.nlStatus = 'Newsletter address disabled.';
        host.nlStatusError = false;
    } catch (err) {
        nlFail(host, err instanceof Error ? err.message : 'Could not disable the address');
    } finally {
        host.nlBusy = false;
    }
}

async function decideSender(host: NewsletterHost, id: string, approve: boolean): Promise<void> {
    host.nlBusy = true;
    try {
        if (approve) await sourcesApi.approveNewsletterSender(id);
        else await sourcesApi.blockNewsletterSender(id);
        await loadNewsletterState(host);
        if (approve) await invalidateLibrary();
        host.nlStatus = approve ? 'Sender approved.' : 'Sender blocked.';
        host.nlStatusError = false;
    } catch (err) {
        nlFail(host, err instanceof Error ? err.message : 'Could not update sender');
    } finally {
        host.nlBusy = false;
    }
}

/** Approve a pending sender; already-ingested issues become visible. */
export async function approveNewsletterSender(host: NewsletterHost, id: string): Promise<void> {
    await decideSender(host, id, true);
}

/** Block a sender; future mail is dropped and the subscription removed. */
export async function blockNewsletterSender(host: NewsletterHost, id: string): Promise<void> {
    await decideSender(host, id, false);
}

function senderRow(host: SettingsGeneralSectionsHost, sender: NewsletterSenderResult): HTMLElement {
    const row = el('div', 'newsletter-sender');
    const label = el('span');
    const name = sender.displayName ? sender.displayName + ' <' + sender.email + '>' : sender.email;
    label.textContent = name + ' (' + sender.status + ')';
    row.appendChild(label);
    if (sender.status === 'pending') {
        const approve = button('btn primary', 'Approve', () => void host.approveNewsletterSender(sender.id));
        approve.disabled = host.nlBusy;
        row.appendChild(approve);
    }
    const block = button('btn', 'Block', () => void host.blockNewsletterSender(sender.id));
    block.disabled = host.nlBusy;
    row.appendChild(block);
    return row;
}

/** Forwarding-address controls plus the sender approval list. */
export function newsletterForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const wrap = el('div', 'newsletter-form');
    const label = el('p');
    label.textContent = 'Forward newsletter mail to your address. New senders need approval first.';
    wrap.appendChild(label);
    if (host.nlAddress?.inboundPath) {
        const path = el('code');
        path.textContent = host.nlAddress.inboundPath;
        wrap.appendChild(path);
    } else if (host.nlAddress?.enabled) {
        const hint = el('p');
        hint.textContent =
            'An address was already issued (shown once). Use New address to rotate it, then update your forwarding rule.';
        wrap.appendChild(hint);
    }
    const row = el('div');
    const buttons: Array<[string, () => void]> = [
        ['Show address', () => void host.loadNewsletter()],
        ['New address', () => void host.regenerateNewsletter()],
        ['Disable', () => void host.disableNewsletter()],
    ];
    for (const [text, action] of buttons) {
        const btn = button('btn', text, action);
        btn.disabled = host.nlBusy;
        row.appendChild(btn);
    }
    wrap.appendChild(row);
    for (const sender of host.nlSenders) wrap.appendChild(senderRow(host, sender));
    if (host.nlStatus) wrap.appendChild(statusLine(host.nlStatus, host.nlStatusError));
    return wrap;
}
