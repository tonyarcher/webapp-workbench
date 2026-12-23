/**
 * Prompts for the article critique and its optional for/against arguments.
 * The model argues from what it knows; nothing is fetched, so the prompts
 * forbid invented citations and ask it to separate evidence from inference.
 */

export type ArgumentSide = 'for' | 'against';

export const ARGUMENT_SIDES: readonly ArgumentSide[] = ['for', 'against'];

/** The on-device model has a small context window; the tail rarely changes a critique. */
export const MAX_CRITIQUE_BODY_CHARS = 12_000;

export interface PromptPair {
    prompt: string;
    system: string;
}

const CRITIQUE_SYSTEM = 'You are a careful editor. You critique an article fairly and never invent facts.';

const ARGUMENT_SYSTEM = 'You argue one side honestly. You never invent facts or sources.';

const SIDE_LABELS: Readonly<Record<ArgumentSide, string>> = {
    for: 'FOR',
    against: 'AGAINST',
};

function boundedBody(body: string): string {
    if (body.length <= MAX_CRITIQUE_BODY_CHARS) return body;
    return body.slice(0, MAX_CRITIQUE_BODY_CHARS) + '\n[truncated]';
}

function articleBlock(title: string, body: string): string {
    return [`Title: ${title}`, '', boundedBody(body)].join('\n');
}

/** Asks for a structured, specific critique of the article. */
export function critiqueRequest(title: string, body: string): PromptPair {
    const prompt = [
        'Critique the following article in short sections:',
        '1. Central claim - state it in one sentence.',
        '2. Evidence - what is supported, what is asserted without support.',
        '3. Reasoning - gaps, leaps, or contradictions.',
        '4. Language and framing - loaded wording or one-sided selection, with short quotes.',
        '5. Missing context - what a reader should check elsewhere.',
        'Be specific and fair. Quote at most a few words at a time. Do not invent facts.',
        '',
        articleBlock(title, body),
    ].join('\n');
    return { prompt, system: CRITIQUE_SYSTEM };
}

/** Asks for the strongest honest case on one side of the article's central claim. */
export function argumentRequest(side: ArgumentSide, title: string, body: string): PromptPair {
    const label = SIDE_LABELS[side];
    const prompt = [
        `Make the strongest honest case ${label} the article's central claim.`,
        'Give 4-6 short points.',
        'For each point, say whether it rests on established fact or on inference.',
        'Do not invent citations or statistics. Concede the weakest point on this side.',
        '',
        articleBlock(title, body),
    ].join('\n');
    return { prompt, system: ARGUMENT_SYSTEM };
}
