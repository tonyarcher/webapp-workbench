import type { Article } from '../../../packages/core/types';
import { actionIcon } from './article-view-icons';
import { el, appendAll, iconButton } from './article-view-dom';
import { buildDepthControl } from './toolbar/article-view-toolbar-depth';
import type { ArticleViewToolbarHost } from './toolbar/article-view-toolbar-host';
import { buildOpenOriginal, buildShareButtons } from './toolbar/article-view-toolbar-share';
import { buildStateButtons } from './toolbar/article-view-toolbar-state';

export type { ArticleViewToolbarHost };
export { buildOpenOriginal, buildShareButtons, buildStateButtons };

export function buildToolbar(host: ArticleViewToolbarHost, a: Article, link: string | undefined): Node[] {
    const toolbar = el('div', 'toolbar');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Article actions');

    const backGroup = el('div', 'toolbar-group');
    backGroup.appendChild(iconButton(actionIcon('back'), { label: 'Back', title: 'Back', onClick: host.emitClose }));
    toolbar.appendChild(backGroup);

    if (a.feedId !== 'saved') appendAll(toolbar, buildStateButtons(host, a));

    if (link) {
        const divider = el('span', 'toolbar-divider');
        divider.setAttribute('aria-hidden', 'true');
        toolbar.appendChild(divider);
        appendAll(toolbar, buildShareButtons(host, a, link));
    }

    toolbar.appendChild(el('div', 'spacer'));
    toolbar.appendChild(
        iconButton(actionIcon('summarize'), {
            ...(host.summaryOpen ? { className: 'active' } : {}),
            label: 'Summarize article',
            title: 'Summarize article',
            pressed: host.summaryOpen,
            disabled: host.summaryLoading,
            onClick: () => void host.onSummarize(),
        }),
    );
    toolbar.appendChild(buildDepthControl(host));
    toolbar.appendChild(
        iconButton(actionIcon('search'), {
            label: 'Find in article',
            title: 'Find in article (Ctrl/Cmd+F)',
            onClick: () => host.toggleFind(),
        }),
    );
    if (link) toolbar.appendChild(buildOpenOriginal(a, link));
    return [toolbar];
}
