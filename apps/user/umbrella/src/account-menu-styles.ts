/** Styles for wb-account-menu, kept as a string so Node/tsx smoke tests can import the module without a CSS loader. */
export const ACCOUNT_MENU_STYLES = `.account {
    position: relative;
    display: inline-flex;
}

.chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--panel-bg, var(--surface, transparent));
    color: var(--text);
    font: inherit;
    font-size: 13px;
    padding: 3px 12px 3px 4px;
    cursor: pointer;
}

.chip:hover,
.chip:focus-visible {
    border-color: var(--accent);
}

.avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    flex: none;
}

.chip.signed-out {
    padding: 6px 14px;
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

.menu {
    min-width: 210px;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--panel-bg, var(--surface, #fff));
    color: var(--text);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
    font: inherit;
    font-size: 13px;
}

.menu-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 10px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 6px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.menu-label {
    padding: 8px 8px 4px;
    color: var(--text);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    opacity: 0.65;
    text-transform: uppercase;
}

.action {
    display: block;
    width: 100%;
    text-align: left;
    padding: 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}

.action:hover,
.action:focus-visible {
    background: var(--hover, var(--surface-hover, rgba(128, 128, 128, 0.12)));
}

.action[aria-pressed='true'] {
    background: var(--hover, var(--surface-hover, rgba(128, 128, 128, 0.12)));
    font-weight: 600;
}

.action[aria-pressed='true']::after {
    content: '✓';
    float: right;
}

.action.danger {
    color: var(--danger, var(--error, #dc2626));
}

.menu-footer {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--border);
}
`;
