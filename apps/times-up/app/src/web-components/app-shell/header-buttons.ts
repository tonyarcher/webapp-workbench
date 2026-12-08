import { navigate } from '../../packages/core/router';
import { requestAddFeed } from '../../services/feeds/add-feed-intent';
import { saveCurrentSessionWithPrompt } from './sessions-capture';

/** Header icon buttons for the app shell. */
export function buildSaveSessionButton(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'gear search-nav save-session';
    button.type = 'button';
    button.title = 'Save research session';
    button.setAttribute('aria-label', 'Save research session');
    button.textContent = '🔖';
    button.addEventListener('click', () => saveCurrentSessionWithPrompt());
    return button;
}

export function buildSearchButton(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'gear search-nav';
    button.type = 'button';
    button.title = 'Search';
    button.setAttribute('aria-label', 'Search');
    button.textContent = '🔎';
    button.addEventListener('click', () => navigate({ kind: 'search' }));
    return button;
}

export function buildCommandsButton(onOpen: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'gear search-nav commands-btn';
    button.type = 'button';
    button.title = 'Search commands (Ctrl+K)';
    button.setAttribute('aria-label', 'Search commands');
    button.textContent = 'Commands';
    button.addEventListener('click', onOpen);
    return button;
}

export function buildAddFeedButton(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'add-feed';
    button.type = 'button';
    button.title = 'Add feed';
    button.setAttribute('aria-label', 'Add feed');
    const plus = document.createElement('span');
    plus.className = 'add-feed-plus';
    plus.textContent = '+';
    const text = document.createElement('span');
    text.className = 'add-feed-text';
    text.textContent = 'Add feed';
    button.append(plus, text);
    button.addEventListener('click', () => requestAddFeed());
    return button;
}
