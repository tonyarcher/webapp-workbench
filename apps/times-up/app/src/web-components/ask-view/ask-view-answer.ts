import type { AskAnswer } from '../../services/local-ask/ask-answer';
import { safeHttpUrl } from '../../services/url';

function citationList(answer: AskAnswer): HTMLElement | null {
    const list = document.createElement('ul');
    list.className = 'citations';
    for (const source of answer.cited) {
        const href = safeHttpUrl(source.link);
        if (!href) continue;
        const item = document.createElement('li');
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = `[${source.index}] ${source.title}`;
        item.appendChild(anchor);
        list.appendChild(item);
    }
    return list.childElementCount > 0 ? list : null;
}

/** The generated answer plus links to the sources it cited. */
export function renderAskAnswer(answer: AskAnswer): HTMLElement {
    const section = document.createElement('section');
    section.className = 'answer';
    const text = document.createElement('p');
    text.className = 'answer-text';
    text.textContent = answer.text;
    section.appendChild(text);
    const citations = citationList(answer);
    if (citations) section.appendChild(citations);
    return section;
}
