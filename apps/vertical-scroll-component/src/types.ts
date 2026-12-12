export interface ScrollItem {
    id: string | number;
    title: string;
    body?: string | null;
    url?: string | null;
    mediaType?: 'Image' | 'Video' | 'Link' | 'Discussion' | null;
    imageUrls?: string[];
    videoUrl?: string | null;
    thumbnailUrl?: string | null;
    linkUrl?: string | null;
    nsfw?: boolean;
    originalUrl?: string | null;
    metaLine?: string;
    stats?: { up: number; down: number; comments: number } | null;
    date?: string | null;
    author?: string;
    /** Display name when it differs from `author` (the handle). */
    authorName?: string;
    /** Content-warning line; the body stays collapsed behind it until expanded. */
    warning?: string | null;
    /** Read-only poll (voting belongs to the consuming app's software theme). */
    poll?: ScrollPoll | null;
    /** Custom emoji available for :shortcode: substitution in the body. */
    emojis?: ScrollEmoji[];
    /** Mention/hashtag chips rendered after the body. */
    chips?: ScrollChip[];
}

export interface ScrollPoll {
    options: { title: string; votes: number }[];
    multiple: boolean;
    votedIndices: number[];
    expiresAt: string | null;
}

export interface ScrollEmoji {
    shortcode: string;
    url: string;
}

export interface ScrollChip {
    label: string;
    url: string | null;
}

export type ScrollMediaKind = 'image' | 'video' | 'text' | 'link';
