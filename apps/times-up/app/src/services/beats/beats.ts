import { getScopedItem, setScopedItem } from '../account-scope';
import { scheduleSettingsPush } from '../alerts/settings-push';
import { clampInterestingStrictness } from '../interests/interesting-words';

/** A named workspace: a bundle of folders plus optional Today/Interesting tuning. */
export interface Beat {
    id: string;
    name: string;
    folderIds: string[];
    boardIds: string[];
    todayPerFolder?: number;
    interestingStrictness?: number;
}

export interface BeatSettings {
    beats: Beat[];
    activeBeatId: string | null;
}

export const BEATS_KEY = 'times-up:beats';
const BEAT_CHANGED_EVENT = 'beat-changed';
let beatCounter = 0;
const BASE36_RADIX = 36;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const entry of value) {
        if (typeof entry !== 'string' || !entry || seen.has(entry)) continue;
        seen.add(entry);
        out.push(entry);
    }
    return out;
}

function parseBeat(value: unknown): Beat | null {
    if (!isRecord(value)) return null;
    if (typeof value['id'] !== 'string' || !value['id']) return null;
    if (typeof value['name'] !== 'string' || !value['name'].trim()) return null;
    const beat: Beat = {
        id: value['id'],
        name: value['name'],
        folderIds: stringList(value['folderIds']),
        boardIds: stringList(value['boardIds']),
    };
    if (typeof value['todayPerFolder'] === 'number' && Number.isFinite(value['todayPerFolder'])) {
        beat.todayPerFolder = value['todayPerFolder'];
    }
    if (typeof value['interestingStrictness'] === 'number' && Number.isFinite(value['interestingStrictness'])) {
        beat.interestingStrictness = clampInterestingStrictness(value['interestingStrictness']);
    }
    return beat;
}

/** Validated beat definitions for account sync; garbage becomes defaults. */
export function parseBeatSettings(value: unknown): BeatSettings {
    if (!isRecord(value) || !Array.isArray(value['beats'])) return { beats: [], activeBeatId: null };
    const beats: Beat[] = [];
    const seen = new Set<string>();
    for (const entry of value['beats']) {
        const beat = parseBeat(entry);
        if (beat && !seen.has(beat.id)) {
            seen.add(beat.id);
            beats.push(beat);
        }
    }
    const activeBeatId =
        typeof value['activeBeatId'] === 'string' && seen.has(value['activeBeatId']) ? value['activeBeatId'] : null;
    return { beats, activeBeatId };
}

export function loadBeatSettings(): BeatSettings {
    try {
        const raw = getScopedItem(BEATS_KEY);
        if (!raw) return { beats: [], activeBeatId: null };
        return parseBeatSettings(JSON.parse(raw) as unknown);
    } catch {
        return { beats: [], activeBeatId: null };
    }
}

export function saveBeatSettings(settings: BeatSettings): void {
    try {
        setScopedItem(BEATS_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable; beats just won't persist
    }
    scheduleSettingsPush();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(BEAT_CHANGED_EVENT));
}

export function loadBeats(): Beat[] {
    return loadBeatSettings().beats;
}

export function loadActiveBeatId(): string | null {
    return loadBeatSettings().activeBeatId;
}

export function activeBeat(): Beat | null {
    const settings = loadBeatSettings();
    return settings.beats.find((beat) => beat.id === settings.activeBeatId) ?? null;
}

function newBeatId(): string {
    beatCounter++;
    const uuid = globalThis.crypto?.randomUUID?.();
    return uuid ?? `beat-${Date.now().toString(BASE36_RADIX)}-${beatCounter}`;
}

export function createBeat(name: string, folderIds: string[], boardIds: string[] = []): Beat {
    const beat: Beat = {
        id: newBeatId(),
        name: name.trim(),
        folderIds: [...new Set(folderIds)],
        boardIds: [...new Set(boardIds)],
    };
    const settings = loadBeatSettings();
    saveBeatSettings({ beats: [...settings.beats, beat], activeBeatId: settings.activeBeatId });
    return beat;
}

function updateBeat(id: string, update: (beat: Beat) => Beat): void {
    const settings = loadBeatSettings();
    const beats = settings.beats.map((beat) => (beat.id === id ? update(beat) : beat));
    saveBeatSettings({ beats, activeBeatId: settings.activeBeatId });
}

export function renameBeat(id: string, name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    updateBeat(id, (beat) => ({ ...beat, name: trimmed }));
}

export function deleteBeat(id: string): void {
    const settings = loadBeatSettings();
    saveBeatSettings({
        beats: settings.beats.filter((beat) => beat.id !== id),
        activeBeatId: settings.activeBeatId === id ? null : settings.activeBeatId,
    });
}

export function setBeatBoards(id: string, boardIds: string[]): void {
    updateBeat(id, (beat) => ({ ...beat, boardIds: [...new Set(boardIds)] }));
}

export function setBeatFolders(id: string, folderIds: string[]): void {
    updateBeat(id, (beat) => ({ ...beat, folderIds: [...new Set(folderIds)] }));
}

export function setBeatTodayPerFolder(id: string, perFolder: number | undefined): void {
    updateBeat(id, (beat) => {
        const next: Beat = { ...beat };
        if (perFolder === undefined) delete next.todayPerFolder;
        else next.todayPerFolder = perFolder;
        return next;
    });
}

export function setBeatInterestingStrictness(id: string, strictness: number | undefined): void {
    updateBeat(id, (beat) => {
        const next: Beat = { ...beat };
        if (strictness === undefined) delete next.interestingStrictness;
        else next.interestingStrictness = clampInterestingStrictness(strictness);
        return next;
    });
}

export function switchBeat(id: string | null): void {
    const settings = loadBeatSettings();
    const next = id !== null && settings.beats.some((beat) => beat.id === id) ? id : null;
    if (next === settings.activeBeatId) return;
    saveBeatSettings({ ...settings, activeBeatId: next });
}

/** Index 0 clears the beat; index n (1-based) activates the n-th beat. */
export function switchBeatByIndex(index: number): void {
    if (index === 0) {
        switchBeat(null);
        return;
    }
    const beat = loadBeatSettings().beats[index - 1];
    if (beat) switchBeat(beat.id);
}

export function todayPerFolderForActiveBeat(): number | undefined {
    return activeBeat()?.todayPerFolder;
}

export function interestingStrictnessForActiveBeat(): number | undefined {
    return activeBeat()?.interestingStrictness;
}

/** Folders visible in a beat: every folder with no beat, the bundle otherwise. */
export function foldersForActiveBeat<T extends { id: string }>(folders: T[]): T[] {
    const beat = activeBeat();
    if (!beat) return folders;
    const wanted = new Set(beat.folderIds);
    return folders.filter((folder) => wanted.has(folder.id));
}
