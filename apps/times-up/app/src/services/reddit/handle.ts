/** Pure input parsing for Reddit follows: r/name, u/name, bare names, and profile URLs. */

const SUBREDDIT = /^[A-Za-z0-9_]{3,21}$/;
const USER = /^[A-Za-z0-9_-]{3,20}$/;

/** Normalize free-form input to "r/name" or "u/name"; null when malformed. */
export function parseRedditInput(raw: string): string | null {
    const input = raw.trim();
    if (input === '') return null;
    if (input.startsWith('http://') || input.startsWith('https://')) return parseRedditUrl(input);
    if (input.startsWith('r/')) return checkedSub(input.slice('r/'.length));
    if (input.startsWith('u/')) return checkedUser(input.slice('u/'.length));
    if (input.startsWith('/r/')) return checkedSub(input.slice('/r/'.length));
    if (input.startsWith('/u/')) return checkedUser(input.slice('/u/'.length));
    return checkedSub(input);
}

function checkedSub(name: string): string | null {
    const clean = name.trim().replace(/\/$/, '');
    return SUBREDDIT.test(clean) ? `r/${clean}` : null;
}

function checkedUser(name: string): string | null {
    const clean = name.trim().replace(/\/$/, '');
    return USER.test(clean) ? `u/${clean}` : null;
}

function parseRedditUrl(url: string): string | null {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    if (!/(^|\.)reddit\.com$/.test(parsed.hostname)) return null;
    const segments = parsed.pathname.split('/').filter((part) => part !== '');
    if (segments[0] === 'r' && segments[1]) return checkedSub(segments[1]);
    if ((segments[0] === 'user' || segments[0] === 'u') && segments[1]) return checkedUser(segments[1]);
    return null;
}
