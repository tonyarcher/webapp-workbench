import {
    setCommunitySort,
    setCommunityType,
    setFeedType,
    setNsfwFilter,
    setPostSort,
    setViewMode,
} from '../../mutations';
import type { FeedType, NsfwFilter, PostFeedType, PostSort, Settings, Software, View, ViewMode } from '../../types';
import { communitySortsFor, postSortsFor } from '../../types';
import { append, element as make } from '../vanilla-element';

export interface ControlsHost {
    controls: HTMLDivElement;
    settings: Settings | undefined;
    view: View;
    loggedIn: boolean;
    software: Software;
}

function select(
    title: string,
    label: string,
    value: string,
    options: readonly string[],
    onchange: (e: Event) => void,
): HTMLSelectElement {
    const node = make('select', 'sort-select');
    node.title = title;
    node.setAttribute('aria-label', label);
    node.addEventListener('change', onchange);
    for (const option of options) {
        const opt = make('option', null, option);
        opt.value = option;
        opt.selected = option === value;
        node.appendChild(opt);
    }
    return node;
}

export function postFeedTypes(host: ControlsHost): PostFeedType[] {
    const types: PostFeedType[] = ['All', 'Local'];
    if (host.loggedIn) {
        types.push('Subscribed');
        if (host.software === 'lemmy') types.push('Suggested');
    }
    return types;
}

export function communityFeedTypes(host: ControlsHost): FeedType[] {
    const types: FeedType[] = ['All', 'Local'];
    if (host.loggedIn) {
        types.push('Subscribed');
        if (host.software === 'lemmy') types.push('ModeratorView');
    }
    return types;
}

export function clampFeedType(host: ControlsHost, type: PostFeedType): PostFeedType {
    return postFeedTypes(host).includes(type) ? type : 'All';
}
export function clampCommunityType(host: ControlsHost, type: FeedType): FeedType {
    return communityFeedTypes(host).includes(type) ? type : 'All';
}
export function clampSort(sort: PostSort, sorts: readonly PostSort[]): PostSort {
    return sorts.includes(sort) ? sort : 'Hot';
}

const onFeedTypeChange = (event: Event): void => {
    setFeedType((event.target as HTMLSelectElement).value as PostFeedType);
};
const onPostSortChange = (event: Event): void => {
    setPostSort((event.target as HTMLSelectElement).value as PostSort);
};
const onCommunitySortChange = (event: Event): void => {
    setCommunitySort((event.target as HTMLSelectElement).value as PostSort);
};
const onNsfwFilterChange = (event: Event): void => {
    setNsfwFilter((event.target as HTMLSelectElement).value as NsfwFilter);
};
const onCommunityTypeChange = (event: Event): void => {
    setCommunityType((event.target as HTMLSelectElement).value as FeedType);
};
const onViewModeChange = (event: Event): void => {
    setViewMode((event.target as HTMLSelectElement).value as ViewMode);
};

export function syncControls(host: ControlsHost): void {
    host.controls.replaceChildren();
    const settings = host.settings;
    if (!settings || host.view.kind === 'settings' || host.view.kind === 'sloup' || host.view.kind === 'topics') return;
    append(
        host.controls,
        select('Feed view', 'Feed view', settings.viewMode, ['list', 'scroll'], onViewModeChange),
        select(
            'NSFW content filter',
            'NSFW content filter',
            settings.nsfwFilter,
            ['Include', 'Exclude', 'Only'],
            onNsfwFilterChange,
        ),
    );
    if (host.view.kind === 'feed') {
        append(
            host.controls,
            select(
                'Feed listing',
                'Feed listing',
                clampFeedType(host, settings.feedType),
                postFeedTypes(host),
                onFeedTypeChange,
            ),
            select('Sort', 'Sort', settings.postSort, postSortsFor(host.software), onPostSortChange),
        );
    } else if (host.view.kind === 'community') {
        append(host.controls, select('Sort', 'Sort', settings.postSort, postSortsFor(host.software), onPostSortChange));
    } else {
        append(
            host.controls,
            select(
                'Community listing',
                'Community listing',
                clampCommunityType(host, settings.communityType),
                communityFeedTypes(host),
                onCommunityTypeChange,
            ),
            select('Sort', 'Sort', settings.communitySort, communitySortsFor(host.software), onCommunitySortChange),
        );
    }
}
