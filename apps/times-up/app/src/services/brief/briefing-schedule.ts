// K4 scheduled-briefing preference. Opt-in only: the server scheduler reads
// this synced setting and builds/delivers the morning and evening editions.
// Times are wall-clock minutes in the reader's zone (synced for the server).

import { safeLocalStorage } from '../storage/local-storage';
import { scheduleSettingsPush } from '../alerts/settings-push';
import { localTimeZone } from '../alerts/quiet-hours';

const DEFAULT_MORNING_HOUR = 7;
const DEFAULT_EVENING_HOUR = 19;
const MINUTES_PER_DAY = 24 * 60;

export interface BriefingSchedule {
    enabled: boolean;
    morningMinute: number;
    eveningMinute: number;
    /** IANA zone the wall-clock minutes belong to; synced for server delivery. */
    zone: string;
}

export const BRIEFING_SCHEDULE_KEY = 'times-up:briefing-schedule';

export const DEFAULT_BRIEFING_SCHEDULE: BriefingSchedule = {
    enabled: false,
    morningMinute: DEFAULT_MORNING_HOUR * 60,
    eveningMinute: DEFAULT_EVENING_HOUR * 60,
    zone: localTimeZone(),
};

function validMinute(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MINUTES_PER_DAY
        ? value
        : fallback;
}

export function parseBriefingSchedule(raw: string | null, fallbackZone?: string): BriefingSchedule {
    const zoneFallback = fallbackZone || localTimeZone();
    if (!raw) return { ...DEFAULT_BRIEFING_SCHEDULE, zone: zoneFallback };
    try {
        const parsed = JSON.parse(raw) as Partial<BriefingSchedule> | null;
        if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_BRIEFING_SCHEDULE, zone: zoneFallback };
        return {
            enabled: parsed.enabled === true,
            morningMinute: validMinute(parsed.morningMinute, DEFAULT_MORNING_HOUR * 60),
            eveningMinute: validMinute(parsed.eveningMinute, DEFAULT_EVENING_HOUR * 60),
            zone: typeof parsed.zone === 'string' && parsed.zone ? parsed.zone : zoneFallback,
        };
    } catch {
        return { ...DEFAULT_BRIEFING_SCHEDULE, zone: zoneFallback };
    }
}

export function loadBriefingSchedule(storage?: Storage | null): BriefingSchedule {
    const store = storage === undefined ? safeLocalStorage() : storage;
    if (!store) return { ...DEFAULT_BRIEFING_SCHEDULE };
    try {
        return parseBriefingSchedule(store.getItem(BRIEFING_SCHEDULE_KEY));
    } catch {
        return { ...DEFAULT_BRIEFING_SCHEDULE };
    }
}

export function saveBriefingSchedule(prefs: BriefingSchedule, storage?: Storage | null): void {
    const store = storage === undefined ? safeLocalStorage() : storage;
    if (!store) return;
    try {
        store.setItem(
            BRIEFING_SCHEDULE_KEY,
            JSON.stringify({
                enabled: prefs.enabled === true,
                morningMinute: validMinute(prefs.morningMinute, DEFAULT_MORNING_HOUR * 60),
                eveningMinute: validMinute(prefs.eveningMinute, DEFAULT_EVENING_HOUR * 60),
                zone: prefs.zone || localTimeZone(),
            }),
        );
    } catch {
        // A full or blocked store keeps the in-memory value for this page.
    }
    scheduleSettingsPush();
}
