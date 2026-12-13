// Mastodon-API wire types (the API surface also implemented by Pleroma,
// Akkoma, GoToSocial, and other Mastodon-compatible servers). Only the
// fields this library and its consumers read are modeled; unknown fields
// pass through untouched at runtime.

/** Per-instance OAuth app registration returned by POST /api/v1/apps. */
export interface MastodonAppRegistration {
    instance: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    registeredAt: number;
}

/** Mastodon account wire shape (subset readers consume). */
export interface MastodonAccountWire {
    id?: string;
    username: string;
    acct: string;
    url: string;
    display_name?: string | null;
    avatar?: string | null;
}

/** Mastodon status wire shape (subset readers consume). */
export interface MastodonStatusWire {
    id: string;
    uri?: string;
    url?: string;
    content: string;
    created_at: string;
    edited_at?: string | null;
    visibility?: string;
    sensitive?: boolean;
    spoiler_text?: string;
    language?: string | null;
    replies_count?: number;
    favourites_count?: number;
    reblogs_count?: number;
    account: MastodonAccountWire;
    media_attachments?: {
        type?: string | null;
        url?: string | null;
        description?: string | null;
    }[];
    poll?: {
        expires_at?: string | null;
        multiple?: boolean;
        own_votes?: number[] | null;
        options?: { title?: string; votes_count?: number }[];
    } | null;
    card?: { url?: string | null; title?: string | null } | null;
    /** Set when this status is a boost wrapper around another status. */
    reblog?: MastodonStatusWire | null;
}
