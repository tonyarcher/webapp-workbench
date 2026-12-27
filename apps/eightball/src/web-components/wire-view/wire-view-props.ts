import type { NsfwFilter, PostFeedType, PostSort, Software, WireWeights } from '../../types';
import type { WireSource } from '../../services/wire/wire-proxy';
import { VanillaElement } from '../vanilla-element';

/** Reactive input properties shared by the wire view and its seams. */
export abstract class WireViewProps extends VanillaElement {
    private _instance = '';
    private _feedType: PostFeedType = 'All';
    private _sort: PostSort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _auth = '';
    private _wireWeights: WireWeights | null = null;
    private _sources: WireSource[] = [];

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        this.setProp('instance', next, (v) => (this._instance = v));
    }
    get feedType(): PostFeedType {
        return this._feedType;
    }
    set feedType(next: PostFeedType) {
        this.setProp('feedType', next, (v) => (this._feedType = v));
    }
    get sort(): PostSort {
        return this._sort;
    }
    set sort(next: PostSort) {
        this.setProp('sort', next, (v) => (this._sort = v));
    }
    get software(): Software {
        return this._software;
    }
    set software(next: Software) {
        this.setProp('software', next, (v) => (this._software = v));
    }
    get nsfwFilter(): NsfwFilter {
        return this._nsfwFilter;
    }
    set nsfwFilter(next: NsfwFilter) {
        this.setProp('nsfwFilter', next, (v) => (this._nsfwFilter = v));
    }
    get auth(): string {
        return this._auth;
    }
    set auth(next: string) {
        this.setProp('auth', next, (v) => (this._auth = v));
    }
    get wireWeights(): WireWeights | null {
        return this._wireWeights;
    }
    set wireWeights(next: WireWeights | null) {
        if (this._wireWeights === next) return;
        const old = this._wireWeights;
        this._wireWeights = next;
        this.requestUpdate('wireWeights', old);
    }

    get sources(): WireSource[] {
        return this._sources;
    }
    set sources(next: WireSource[]) {
        this.setProp('sources', next, (v) => (this._sources = v));
    }

    private setProp<T>(name: string, next: T, assign: (value: T) => void): void {
        const current = (this as unknown as Record<string, T>)['_' + name];
        if (current === next) return;
        assign(next);
        this.requestUpdate(name, current);
    }
}
