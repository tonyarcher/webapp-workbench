/** Styles for wb-apps-button, kept as a string: consumers bundle this
 *  package through Vite, tsx smoke scripts, and wtr alike, and none of
 *  those may need to resolve a .css import from inside node_modules-style
 *  source. */
export const APPS_BUTTON_STYLES = `
:host {
    position: relative;
    display: inline-flex;
    flex: none;
    /* Follow the host app theme, not the OS: inherit its color-scheme so
       light-dark() picks the host scheme, and read host tokens first so a
       host that themes its chrome (times-up panels, eightball surfaces,
       baseball cards) themes the launcher to match. The light-dark()
       values are the fallback for token-less standalone hosts. */
    color-scheme: inherit;
    --wb-apps-bg: var(--panel-bg, var(--bg-elevated, var(--surface, var(--bg-card, light-dark(#ffffff, #23272f)))));
    --wb-apps-fg: var(--text, var(--text-primary, light-dark(#1f1f1f, #e8eaed)));
    --wb-apps-muted: var(--text-muted, var(--text-soft, var(--text-secondary, light-dark(#5f6368, #b6bcc8))));
    --wb-apps-border: var(--border, var(--border-color, color-mix(in srgb, var(--wb-apps-fg) 18%, transparent)));
    --wb-apps-hover: var(--surface-hover, var(--bg-hover, var(--hover, color-mix(in srgb, var(--wb-apps-fg) 12%, transparent))));
    --wb-apps-focus: var(--accent, light-dark(#1a73e8, #8ab4f8));
}
button {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 0;
    cursor: pointer;
}
button:focus-visible,
a:focus-visible,
input:focus-visible {
    outline: 2px solid var(--wb-apps-focus);
    outline-offset: 2px;
}
.launcher-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 0.75rem;
}
.launcher-button:hover {
    background: var(--wb-apps-hover);
}
.panel {
    box-sizing: border-box;
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    width: min(20rem, 92vw);
    max-height: min(32rem, 75vh);
    overflow-y: auto;
    padding: 0.6rem;
    background: var(--wb-apps-bg);
    border: 1px solid var(--wb-apps-border);
    border-radius: 1rem;
    box-shadow: 0 0.25rem 0.5rem rgba(0, 0, 0, 0.3);
    z-index: 1000;
    text-align: left;
}
.panel[hidden] {
    display: none;
}
.search {
    width: 100%;
    box-sizing: border-box;
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--wb-apps-border);
    border-radius: 999px;
    background: var(--wb-apps-bg);
    color: var(--wb-apps-fg);
    font: inherit;
    font-size: 0.9rem;
}
.section-title {
    margin: 0.7rem 0.3rem 0.3rem;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--wb-apps-muted);
}
.grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.2rem;
    align-items: start;
}
.tile-wrap {
    position: relative;
    min-width: 0;
}
.tile {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
    height: 4.9rem;
    gap: 0.3rem;
    padding: 0.55rem 0.25rem 0.4rem;
    border-radius: 0.75rem;
    color: var(--wb-apps-fg);
    text-decoration: none;
    font-size: 0.78rem;
    line-height: 1.15;
    text-align: center;
}
.tile:hover {
    background: var(--wb-apps-hover);
}
.tile:hover .tile-current {
    color: var(--wb-apps-fg);
}
.tile-icon {
    flex: none;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.5rem;
}
.tile-letter {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 50%;
    background: var(--wb-apps-hover);
    color: var(--wb-apps-fg);
    font-size: 0.95rem;
    font-weight: 600;
}
.tile-label {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.tile-current {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.62rem;
    line-height: 1;
    white-space: nowrap;
    color: var(--wb-apps-muted);
}
.pin {
    position: absolute;
    top: 0.15rem;
    right: 0.15rem;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border-radius: 50%;
    color: var(--wb-apps-muted);
    font-size: 0.85rem;
    line-height: 1;
}
.pin:hover {
    background: var(--wb-apps-hover);
    color: var(--wb-apps-fg);
}
.pin[aria-pressed="true"] {
    color: var(--wb-apps-focus);
}
.empty {
    margin: 0.8rem 0.3rem;
    font-size: 0.9rem;
    color: var(--wb-apps-muted);
}
.save-note {
    margin: 0.5rem 0.3rem 0;
    font-size: 0.75rem;
    color: var(--wb-apps-muted);
}
@media (prefers-reduced-motion: reduce) {
    .panel {
        box-shadow: none;
    }
}
`;
