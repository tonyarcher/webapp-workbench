const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Outline bell icon that inherits the trigger's currentColor. */
export function createBellIcon(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
    svg.setAttribute('class', 'bell-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '22');
    svg.setAttribute('height', '22');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const body = document.createElementNS(SVG_NAMESPACE, 'path');
    body.setAttribute('d', 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9');
    const clapper = document.createElementNS(SVG_NAMESPACE, 'path');
    clapper.setAttribute('d', 'M10 21a2 2 0 0 0 4 0');
    svg.append(body, clapper);
    return svg;
}
