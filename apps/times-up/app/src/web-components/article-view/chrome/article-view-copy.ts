import { noteShare } from '../../../packages/data/mutations';
import { toastError, toastInfo } from '../../../services/platform/toast';
import type { Article } from '../../../packages/core/types';
import {
    copyImageBlob,
    downloadBlob,
    formatMarkdownCitation,
    renderQuoteCard,
} from '../../../services/discover/citation';

const MAX_QUOTE_FILENAME_CHARS = 40;

export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const area = document.createElement('textarea');
            area.value = text;
            document.body.appendChild(area);
            area.select();
            const copied = document.execCommand('copy');
            area.remove();
            return copied;
        } catch {
            return false;
        }
    }
}

export async function copyTitleLink(a: Article, link: string): Promise<void> {
    if (await copyText(`${a.title}\n${link}`)) {
        noteShare(a.id, a.title);
        toastInfo('Link copied');
    } else {
        toastError('Could not copy the link');
    }
}

export async function copyLinkForInstagram(link: string, a: Article): Promise<void> {
    if (await copyText(link)) {
        noteShare(a.id, a.title);
        toastInfo('Link copied - paste it in Instagram');
    } else {
        toastError('Could not copy the link');
    }
}

export async function copyMarkdownCitation(a: Article, link: string): Promise<void> {
    const text = formatMarkdownCitation(a, link);
    if (await copyText(text)) {
        noteShare(a.id, a.title);
        toastInfo('Markdown citation copied');
    } else {
        toastError('Could not copy citation');
    }
}

export async function copyQuoteCard(a: Article, link: string): Promise<void> {
    try {
        const blob = await renderQuoteCard(a, link);
        const copied = await copyImageBlob(blob);
        if (copied) {
            noteShare(a.id, a.title);
            toastInfo('Quote card copied');
            return;
        }
        const name = `${
            (a.title || 'quote')
                .replace(/[^a-z0-9]+/gi, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, MAX_QUOTE_FILENAME_CHARS) || 'quote'
        }.png`;
        downloadBlob(blob, name);
        noteShare(a.id, a.title);
        toastInfo('Quote card downloaded');
    } catch {
        toastError('Could not create quote card');
    }
}
