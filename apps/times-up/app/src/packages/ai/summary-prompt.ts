/** Summary shapes shared by the on-device prompt and the server endpoint. */
export type SummaryLength = 'brief' | 'standard' | 'deep';

export const SUMMARY_LENGTHS: readonly SummaryLength[] = ['brief', 'standard', 'deep'];

export const SUMMARY_SYSTEM_PROMPT = 'You summarize news articles concisely and neutrally. Never invent facts.';

function bulletInstruction(length: SummaryLength): string {
    switch (length) {
        case 'brief':
            return 'Summarize the following article in 3 short bullet points.';
        case 'deep':
            return 'Summarize the following article in 8-10 short bullet points.';
        case 'standard':
        default:
            return 'Summarize the following article in 4-6 short bullet points.';
    }
}

/** The prompt the on-device model gets for a summary request. */
export function summaryPrompt(title: string, body: string, length: SummaryLength): string {
    return [
        bulletInstruction(length),
        `Write in the same language as the article itself.`,
        `Include the key facts, any notable figures, and the conclusion.`,
        ``,
        `Title: ${title}`,
        ``,
        body,
    ].join('\n');
}
