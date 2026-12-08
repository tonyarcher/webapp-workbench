import { svgIcon } from '../interaction/article-list-dom';

/** Inline glyphs, built in the SVG namespace from the same literals the other views use. */
export function icon(
    name: 'facebook' | 'x' | 'mastodon' | 'instagram' | 'more' | 'copy' | 'markdown' | 'quote' | 'mail',
): SVGElement {
    switch (name) {
        case 'facebook':
            return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
                [
                    'path',
                    {
                        fill: 'currentColor',
                        d: 'M13.5 21.5v-7.2h2.5l.4-2.8h-2.9V9.7c0-.8.3-1.4 1.5-1.4h1.5V5.8c-.3 0-1.2-.1-2.2-.1-2.1 0-3.6 1.3-3.6 3.7v2.1H8.2v2.8h2.5v7.2h2.8z',
                    },
                ],
            ]);
        case 'x':
            return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
                [
                    'path',
                    {
                        fill: 'currentColor',
                        d: 'M17.8 3h3.1l-6.8 7.8L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.3-8.3L2 3h6.4l4.4 5.9L17.8 3zm-1.1 16.1h1.7L7.4 4.8H5.6l11.1 14.3z',
                    },
                ],
            ]);
        case 'mastodon':
            return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
                [
                    'path',
                    {
                        fill: 'currentColor',
                        d: 'M12 2.5c-3.9 0-6.8 2.4-6.8 5.8v4.3c0 2.9 1.9 5.2 4.6 5.2.5 0 1-.1 1.4-.2l.8 2.4.8-2.4c.4.1.9.2 1.4.2 2.7 0 4.6-2.3 4.6-5.2V8.3c0-3.4-2.9-5.8-6.8-5.8zM9.3 15.6c-.4-.9-.6-1.9-.6-2.9h1.5c0 .8.2 1.6.5 2.3l-1.4.6zm5.4 0l-1.4-.6c.3-.7.5-1.5.5-2.3h1.5c0 1-.2 2-.6 2.9z',
                    },
                ],
            ]);
        case 'instagram':
            return svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                },
                [
                    ['rect', { x: '3.5', y: '3.5', width: '17', height: '17', rx: '5' }],
                    ['circle', { cx: '12', cy: '12', r: '3.8' }],
                    ['circle', { cx: '17', cy: '7', r: '1.2', fill: 'currentColor', stroke: 'none' }],
                ],
            );
        case 'more':
            return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
                ['circle', { cx: '6', cy: '12', r: '1.8', fill: 'currentColor' }],
                ['circle', { cx: '12', cy: '12', r: '1.8', fill: 'currentColor' }],
                ['circle', { cx: '18', cy: '12', r: '1.8', fill: 'currentColor' }],
            ]);
        case 'copy':
            return svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                },
                [
                    ['rect', { x: '9', y: '9', width: '10', height: '11', rx: '2' }],
                    ['path', { d: 'M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1' }],
                ],
            );
        case 'markdown':
            return svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                },
                [
                    ['rect', { x: '3.5', y: '5', width: '17', height: '14', rx: '2' }],
                    ['path', { d: 'M7 15V9l2.5 3L12 9v6' }],
                    ['path', { d: 'M16 9v6m0 0l-2-2m2 2l2-2' }],
                ],
            );
        case 'quote':
            return svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                },
                [
                    ['rect', { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2' }],
                    ['path', { d: 'M7.5 14h3l-1 2M13.5 14h3l-1 2' }],
                ],
            );
        case 'mail':
            return svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                },
                [
                    ['rect', { x: '3.5', y: '5.5', width: '17', height: '13', rx: '2' }],
                    ['path', { d: 'M4 7l8 6 8-6' }],
                ],
            );
    }
}
