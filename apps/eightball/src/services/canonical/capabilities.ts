// The action capability matrix (S2): one tested answer to "can this account
// do this verb on this software" for every action surface to render from.
// Matrix v1 is per-software; B2/C2/C3 refine rows as each provider's write
// surface lands and is probed (notably PieFed's alpha API). Instance
// capabilities from B1 probing flow in through the optional parameter:
// they refine display names today and gate rows as providers learn to
// probe endpoints tomorrow. Unsupported is a first-class state with a
// human reason, never a silent absence.
import type { InstanceCapabilities, Software } from '../../types';

export type CapabilityVerb =
    | 'vote-up'
    | 'vote-down'
    | 'favourite'
    | 'boost'
    | 'bookmark'
    | 'save'
    | 'reply'
    | 'edit'
    | 'delete'
    | 'report'
    | 'block'
    | 'mute'
    | 'follow'
    | 'subscribe'
    | 'poll-vote'
    | 'media-upload';

export const CAPABILITY_VERBS: CapabilityVerb[] = [
    'vote-up',
    'vote-down',
    'favourite',
    'boost',
    'bookmark',
    'save',
    'reply',
    'edit',
    'delete',
    'report',
    'block',
    'mute',
    'follow',
    'subscribe',
    'poll-vote',
    'media-upload',
];

export interface CapabilityState {
    supported: boolean;
    /** Why not, in reader language; null exactly when supported. */
    reason: string | null;
}

export type CapabilityMatrix = Record<CapabilityVerb, CapabilityState>;

// Per-software supported verbs, matrix v1. Rows not listed are unsupported
// with a reason from UNSUPPORTED_REASONS or the generic fallback below.
const SUPPORTED_VERBS: Record<Software, readonly CapabilityVerb[]> = {
    lemmy: ['vote-up', 'vote-down', 'save', 'reply', 'edit', 'delete', 'report', 'block', 'subscribe', 'media-upload'],
    piefed: ['vote-up', 'vote-down', 'save', 'reply', 'report', 'block', 'subscribe'],
    mastodon: [
        'favourite',
        'boost',
        'bookmark',
        'reply',
        'edit',
        'delete',
        'report',
        'block',
        'mute',
        'follow',
        'poll-vote',
        'media-upload',
    ],
    unknown: [],
};

// Reason overrides for the gaps readers actually hit, keyed `${software}:${verb}`.
const UNSUPPORTED_REASONS: Record<string, string> = {
    'mastodon:vote-up': 'Mastodon has no voting; use favourite or boost instead',
    'mastodon:vote-down': 'Mastodon has no voting; use favourite or boost instead',
    'mastodon:save': 'Mastodon uses bookmarks and favourites instead of Lemmy-style saves',
    'mastodon:subscribe': 'Mastodon follows accounts and hashtags; there are no communities to subscribe to',
    'lemmy:favourite': 'Lemmy uses votes and subscriptions, not favourites',
    'lemmy:boost': 'Lemmy uses votes and subscriptions, not boosts',
    'lemmy:bookmark': 'Lemmy saves posts; there is no separate bookmark',
    'lemmy:mute': 'Lemmy blocks instead of muting',
    'lemmy:follow': 'Lemmy communities are subscribed, not followed',
    'lemmy:poll-vote': 'Lemmy has no polls',
    'piefed:edit': 'PieFed alpha API support is probed per action; edit is not in the matrix yet',
    'piefed:delete': 'PieFed alpha API support is probed per action; delete is not in the matrix yet',
    'piefed:media-upload': 'PieFed alpha API support is probed per action; upload is not in the matrix yet',
};

/** Display name for a software value, preferring the name the instance reported. */
export function softwareDisplayName(software: Software, capabilities?: InstanceCapabilities | null): string {
    if (capabilities?.softwareName) return capabilities.softwareName;
    const names: Record<Software, string> = {
        lemmy: 'Lemmy',
        piefed: 'PieFed',
        mastodon: 'Mastodon',
        unknown: 'Unknown',
    };
    return names[software];
}

function unsupportedReason(
    software: Software,
    verb: CapabilityVerb,
    capabilities?: InstanceCapabilities | null,
): string {
    if (software === 'unknown') return 'Unknown software — no actions are available';
    const specific = UNSUPPORTED_REASONS[`${software}:${verb}`];
    if (specific) return specific;
    return `${softwareDisplayName(software, capabilities)} does not support ${verb} yet`;
}

/** One matrix cell: is this verb available on this software (and instance profile)? */
export function capabilityFor(
    software: Software,
    verb: CapabilityVerb,
    capabilities?: InstanceCapabilities | null,
): CapabilityState {
    const supported = SUPPORTED_VERBS[software].includes(verb);
    const state: CapabilityState = supported
        ? { supported: true, reason: null }
        : { supported: false, reason: unsupportedReason(software, verb, capabilities) };
    return state;
}

/** The full verb matrix for one software (and instance profile). */
export function capabilityMatrix(software: Software, capabilities?: InstanceCapabilities | null): CapabilityMatrix {
    const matrix = {} as CapabilityMatrix;
    for (const verb of CAPABILITY_VERBS) {
        matrix[verb] = capabilityFor(software, verb, capabilities);
    }
    return matrix;
}
