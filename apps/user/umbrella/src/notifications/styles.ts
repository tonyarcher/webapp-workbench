/**
 * Styles for wb-notifications-button, kept as a string so Node/tsx smoke
 * tests can import the module without a CSS loader. Theme tokens mirror the
 * umbrella account menu and fall back to light-dark() for standalone hosts.
 */
export const NOTIFICATIONS_STYLES = `
:host {
    position: relative;
    display: inline-flex;
    flex: none;
    color-scheme: inherit;
    --wb-notif-bg: var(--panel-bg, var(--surface, var(--bg-elevated, light-dark(#ffffff, #23272f))));
    --wb-notif-fg: var(--text, var(--text-primary, light-dark(#1f1f1f, #e8eaed)));
    --wb-notif-muted: var(--text-muted, var(--text-dim, var(--text-soft, light-dark(#5f6368, #b6bcc8))));
    --wb-notif-border: var(--border, var(--border-color, color-mix(in srgb, var(--wb-notif-fg) 18%, transparent)));
    --wb-notif-hover: var(--surface-hover, var(--hover, var(--bg-hover, color-mix(in srgb, var(--wb-notif-fg) 10%, transparent))));
    --wb-notif-accent: var(--accent, light-dark(#1877f2, #8ab4f8));
    --wb-notif-badge: var(--danger, var(--error, #e41e3f));
}

button {
    font: inherit;
    color: inherit;
}

.bell {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--wb-notif-muted);
    cursor: pointer;
}

.bell:hover {
    background: var(--wb-notif-hover);
    color: var(--wb-notif-fg);
}

.bell:focus-visible,
.link-button:focus-visible,
.item:focus-visible,
.view-all:focus-visible {
    outline: 2px solid var(--wb-notif-accent);
    outline-offset: 2px;
}

.bell-icon {
    display: block;
    width: 22px;
    height: 22px;
}

.badge[hidden] {
    display: none;
}

.badge {
    position: absolute;
    top: 2px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border: 2px solid var(--wb-notif-bg);
    border-radius: 999px;
    background: var(--wb-notif-badge);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
}

[popover] {
    position: fixed;
    inset: auto;
    margin: 0;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    box-sizing: border-box;
}

.panel {
    width: min(22rem, 92vw);
    padding: 0;
    border: 1px solid var(--wb-notif-border);
    border-radius: 12px;
    background: var(--wb-notif-bg);
    color: var(--wb-notif-fg);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
    font-size: 13px;
    line-height: 1.35;
}

.menu-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--wb-notif-border);
}

.title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
}

.link-button {
    flex: none;
    padding: 4px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--wb-notif-accent);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
}

.link-button:hover {
    background: var(--wb-notif-hover);
}

.state {
    margin: 0;
    padding: 24px 16px;
    text-align: center;
    color: var(--wb-notif-muted);
    font-size: 13px;
}

.state.error {
    color: var(--wb-notif-badge);
}

.list {
    list-style: none;
    margin: 0;
    padding: 4px 0;
}

.list li {
    margin: 0;
    padding: 0;
}

.item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: 100%;
    box-sizing: border-box;
    padding: 10px 14px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--wb-notif-fg);
    text-align: left;
}

button.item {
    cursor: pointer;
}

button.item:hover {
    background: var(--wb-notif-hover);
}

.dot {
    flex: none;
    width: 8px;
    height: 8px;
    margin-top: 5px;
    border-radius: 50%;
    background: transparent;
}

.item.unread .dot {
    background: var(--wb-notif-accent);
}

.item-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.item-title {
    font-weight: 500;
    overflow-wrap: anywhere;
}

.item.unread .item-title {
    font-weight: 600;
}

.item-body {
    color: var(--wb-notif-muted);
    font-size: 12px;
    overflow-wrap: anywhere;
}

.item-time {
    color: var(--wb-notif-muted);
    font-size: 11px;
}

.truncated {
    margin: 0;
    padding: 8px 14px;
    border-top: 1px solid var(--wb-notif-border);
    color: var(--wb-notif-muted);
    font-size: 12px;
}

.menu-footer {
    padding: 8px;
    border-top: 1px solid var(--wb-notif-border);
}

.view-all {
    width: 100%;
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-notif-accent);
    font-weight: 600;
    cursor: pointer;
}

.view-all:hover {
    background: var(--wb-notif-hover);
}

.visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
}

@media (prefers-reduced-motion: reduce) {
    .panel {
        box-shadow: none;
    }
}
`;
