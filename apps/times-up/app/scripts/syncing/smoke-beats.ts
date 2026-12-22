// Beat workspaces: named bundles of folders with per-beat Today/Interesting
// tuning. Definitions persist per account and sync like other UI settings.
import {
    activeBeat,
    createBeat,
    deleteBeat,
    foldersForActiveBeat,
    loadActiveBeatId,
    loadBeats,
    renameBeat,
    setBeatInterestingStrictness,
    setBeatTodayPerFolder,
    switchBeat,
    switchBeatByIndex,
} from '../../src/services/beats/beats';
import { applySyncedSettings, collectSyncedSettings } from '../../src/services/syncing/settings-sync';
import { loadTodaySettings, saveTodaySettings } from '../../src/services/brief/today-settings';
import {
    loadInterestingStrictness,
    saveInterestingStrictnessMap,
} from '../../src/services/interests/interesting-settings';
import { assert } from '../smoke-assert';

const FOLDER_ONE = 'f1';
const FOLDER_TWO = 'f2';
const FOLDER_THREE = 'f3';
const BEAT_NAME = 'Hardware';
const RENAMED_BEAT = 'Hardware desk';
const TODAY_PER_FOLDER = 10;
const BEAT_TODAY_PER_FOLDER = 3;
const FOLDER_STRICTNESS = 10;
const BEAT_STRICTNESS = 42;
const NO_BEATS = 0;
const BOARD_ONE = 'b1';

const mem = new Map<string, string>();
const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
    value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
        get length() {
            return mem.size;
        },
        key: (i: number) => [...mem.keys()][i] ?? null,
    },
    configurable: true,
});

assert(loadBeats().length === NO_BEATS, 'no beats on a fresh account');
assert(loadActiveBeatId() === null, 'no active beat on a fresh account');

const beat = createBeat(BEAT_NAME, [FOLDER_ONE, FOLDER_TWO], [BOARD_ONE]);
assert(loadBeats().length === 1, 'createBeat stores the beat');
assert(loadBeats()[0]?.name === BEAT_NAME, 'the beat keeps its name');
assert(loadBeats()[0]?.folderIds.join(',') === `${FOLDER_ONE},${FOLDER_TWO}`, 'the beat keeps its folders');
assert(loadBeats()[0]?.boardIds.join(',') === BOARD_ONE, 'the beat keeps its boards');

switchBeat(beat.id);
assert(loadActiveBeatId() === beat.id && activeBeat()?.id === beat.id, 'switchBeat activates the beat');

const folders = [{ id: FOLDER_ONE }, { id: FOLDER_TWO }, { id: FOLDER_THREE }];
assert(foldersForActiveBeat(folders).length === 2, 'the active beat filters folders to its bundle');
assert(foldersForActiveBeat(folders)[0]?.id === FOLDER_ONE, 'folder filtering keeps bundle order');

renameBeat(beat.id, RENAMED_BEAT);
assert(activeBeat()?.name === RENAMED_BEAT, 'renameBeat renames the active beat');

saveTodaySettings({
    excludedFolderIds: [],
    perFolder: TODAY_PER_FOLDER,
    unreadOnly: true,
    listView: 'medium',
    interestingFirst: false,
});
assert(loadTodaySettings().perFolder === TODAY_PER_FOLDER, 'today settings read the global per-folder value');
setBeatTodayPerFolder(beat.id, BEAT_TODAY_PER_FOLDER);
assert(loadTodaySettings().perFolder === BEAT_TODAY_PER_FOLDER, 'the active beat today tuning wins');
setBeatTodayPerFolder(beat.id, undefined);
assert(loadTodaySettings().perFolder === TODAY_PER_FOLDER, 'clearing the beat today tuning restores the global value');

saveInterestingStrictnessMap({ [FOLDER_ONE]: FOLDER_STRICTNESS });
assert(loadInterestingStrictness(FOLDER_ONE) === FOLDER_STRICTNESS, 'folder strictness reads the saved map');
setBeatInterestingStrictness(beat.id, BEAT_STRICTNESS);
assert(loadInterestingStrictness(FOLDER_ONE) === BEAT_STRICTNESS, 'the active beat strictness tuning wins');
setBeatInterestingStrictness(beat.id, undefined);
assert(
    loadInterestingStrictness(FOLDER_ONE) === FOLDER_STRICTNESS,
    'clearing the beat strictness restores the folder value',
);

const collected = collectSyncedSettings()['beats'];
assert(JSON.stringify(collected).includes(RENAMED_BEAT), 'beats definitions collect for sync');
switchBeat(null);
applySyncedSettings({ beats: collected });
assert(loadActiveBeatId() === beat.id, 'sync round-trip restores the active beat');
assert(loadBeats()[0]?.name === RENAMED_BEAT, 'sync round-trip restores beat definitions');
applySyncedSettings({ beats: { beats: 'nope', activeBeatId: 9 } });
assert(loadBeats()[0]?.name === RENAMED_BEAT, 'a misshapen beats sync value is ignored');

switchBeatByIndex(1);
assert(loadActiveBeatId() === beat.id, 'index 1 switches to the first beat');
switchBeatByIndex(0);
assert(loadActiveBeatId() === null, 'index 0 switches back to all folders');
assert(foldersForActiveBeat(folders).length === folders.length, 'no active beat shows every folder');

switchBeat(beat.id);
deleteBeat(beat.id);
assert(loadBeats().length === NO_BEATS, 'deleteBeat removes the beat');
assert(loadActiveBeatId() === null, 'deleting the active beat deactivates it');

if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
else Reflect.deleteProperty(globalThis, 'localStorage');
console.log('smoke-beats: ok');
