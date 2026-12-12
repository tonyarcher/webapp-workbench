import { fromLemmyPost } from '../src/services/canonical/canonical-item';
import type { CanonicalItem, LemmyCommunity, LemmyPost } from '../src/types';

export async function settle(): Promise<void> {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export function shadow<T extends Element = Element>(host: Element, selector: string): T | null {
    return (host as HTMLElement).shadowRoot?.querySelector(selector) as T | null;
}

export function shadowAll<T extends Element = Element>(host: Element, selector: string): T[] {
    return Array.from((host as HTMLElement).shadowRoot?.querySelectorAll(selector) ?? []) as T[];
}

export function post(id: number, overrides: Partial<LemmyPost> = {}): CanonicalItem {
    const wire: LemmyPost = {
        id,
        name: `Post ${id}`,
        url: 'https://example.com/article',
        body: null,
        thumbnailUrl: null,
        nsfw: false,
        pinnedLocal: false,
        pinnedCommunity: false,
        published: '2026-11-29T10:00:00Z',
        communityId: 1,
        communityName: 'test',
        communityActorId: 'https://example.com/c/test',
        communityTitle: 'test community',
        communityIcon: null,
        creatorActorId: 'https://example.com/u/alice',
        creatorName: 'alice',
        creatorDisplayName: null,
        creatorAvatar: null,
        score: 1200,
        upvotes: 1300,
        downvotes: 100,
        comments: 5,
        myVote: null,
        postUrl: `https://example.com/post/${id}`,
        postType: null,
        imageUrls: [],
        videoUrl: null,
        linkUrl: null,
        ...overrides,
    };
    return fromLemmyPost(wire, 'lemmy', 'example.com');
}

export function community(id: number, overrides: Partial<LemmyCommunity> = {}): LemmyCommunity {
    return {
        id,
        name: `community${id}`,
        title: `Community ${id}`,
        actorId: `https://example.com/c/community${id}`,
        local: false,
        icon: null,
        banner: null,
        description: null,
        published: '2026-11-29T10:00:00Z',
        subscribers: 1000,
        posts: 20,
        comments: 50,
        subscribed: false,
        blocked: false,
        ...overrides,
    };
}

export function mount(tag: string, height = 400): Promise<HTMLElement> {
    const wrapper = document.createElement('div');
    wrapper.className = 'test-host';
    wrapper.style.height = `${height}px`;
    document.body.appendChild(wrapper);
    const element = document.createElement(tag) as HTMLElement;
    wrapper.appendChild(element);
    return settle().then(() => element);
}

export function cleanup(): void {
    document.querySelectorAll('.test-host').forEach((node) => node.remove());
}
