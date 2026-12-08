import { svgIcon } from '../../interaction/article-list-dom';

export function externalIcon(): SVGElement {
    return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [
        [
            'path',
            {
                d: 'M14 4h6v6M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': '2',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
            },
        ],
    ]);
}

export function origLink(link: string): HTMLAnchorElement {
    const anchor = document.createElement('a');
    anchor.className = 'orig-link';
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.title = 'Open original';
    anchor.setAttribute('aria-label', 'Open original');
    anchor.appendChild(externalIcon());
    return anchor;
}
