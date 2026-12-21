/**
 * Shared label wrappers for the mute-filters panel: the manual rule list and
 * the bundle editor build the same field shapes, so both import these instead
 * of carrying a private copy of each.
 */

export function field(label: string): HTMLLabelElement {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    wrap.appendChild(span);
    return wrap;
}

export function selectField(
    label: string,
    options: readonly { value: string; label: string }[],
    selected: string,
    onChange: (value: string) => void,
    disabled = false,
): HTMLLabelElement {
    const wrap = field(label);
    wrap.classList.add('inline');
    const select = document.createElement('select');
    select.setAttribute('aria-label', label);
    select.disabled = disabled;
    for (const opt of options) {
        const option = document.createElement('option');
        option.value = opt.value;
        option.textContent = opt.label;
        option.selected = opt.value === selected;
        select.appendChild(option);
    }
    select.addEventListener('change', () => onChange(select.value));
    wrap.appendChild(select);
    return wrap;
}
