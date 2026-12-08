import type { DisplayUnit, LiftId, MainSetSpec, PlannedSet, SetSlot, TemplateId, WeekKind } from '../types';
import { LB_TO_KG, kgToLb, roundLoadKg } from './units';

const TRAINING_MAX_FRACTION = 0.9;
const EPLEY_REPS_DIVISOR = 30;
const WEEKS_PER_CYCLE = 4;
const FALLBACK_FIRST_PCT = 0.65;
const FALLBACK_SECOND_PCT = 0.75;
const KG_PLATE_25 = 25;
const KG_PLATE_20 = 20;
const KG_PLATE_15 = 15;
const KG_PLATE_10 = 10;
const KG_PLATE_5 = 5;
const KG_PLATE_2_5 = 2.5;
const KG_PLATE_1_25 = 1.25;
const LB_PLATE_45 = 45;
const LB_PLATE_35 = 35;
const LB_PLATE_25 = 25;
const LB_PLATE_10 = 10;
const LB_PLATE_5 = 5;
const LB_PLATE_2_5 = 2.5;
const OLYMPIC_BAR_KG = 20;
const OLYMPIC_BAR_LB = 45;
const PLATE_EPSILON = 1e-9;

export const LIFTS: LiftId[] = ['squat', 'bench', 'deadlift', 'press'];

export const WEEK_ORDER: WeekKind[] = ['5s', '3s', '531', 'deload'];

/** Training max is 90% of a tested 1RM (Wendler). */
export function trainingMax(oneRmKg: number): number {
    return oneRmKg * TRAINING_MAX_FRACTION;
}

/** Epley: 1RM = w * (1 + r/30). A single is the 1RM. */
export function epley1rm(weightKg: number, reps: number): number {
    if (reps <= 1) return weightKg;
    return weightKg * (1 + reps / EPLEY_REPS_DIVISOR);
}

export const WEEK_SETS: Record<WeekKind, MainSetSpec[]> = {
    '5s': [
        { pct: 0.65, reps: 5, amrap: false },
        { pct: 0.75, reps: 5, amrap: false },
        { pct: 0.85, reps: 5, amrap: true },
    ],
    '3s': [
        { pct: 0.7, reps: 3, amrap: false },
        { pct: 0.8, reps: 3, amrap: false },
        { pct: 0.9, reps: 3, amrap: true },
    ],
    '531': [
        { pct: 0.75, reps: 5, amrap: false },
        { pct: 0.85, reps: 3, amrap: false },
        { pct: 0.95, reps: 1, amrap: true },
    ],
    deload: [
        { pct: 0.4, reps: 5, amrap: false },
        { pct: 0.5, reps: 5, amrap: false },
        { pct: 0.6, reps: 5, amrap: false },
    ],
};

export const WARMUP_SETS: MainSetSpec[] = [
    { pct: 0.4, reps: 5, amrap: false },
    { pct: 0.5, reps: 5, amrap: false },
    { pct: 0.6, reps: 3, amrap: false },
];

export const TM_BUMP_LB: Record<LiftId, number> = {
    squat: 10,
    deadlift: 10,
    bench: 5,
    press: 5,
};

export function bumpTmKg(tmKg: number, lift: LiftId): number {
    return tmKg + TM_BUMP_LB[lift] * LB_TO_KG;
}

export function weekKindFromCycleWeek(week: number): WeekKind {
    const i = (((week - 1) % WEEKS_PER_CYCLE) + WEEKS_PER_CYCLE) % WEEKS_PER_CYCLE;
    return WEEK_ORDER[i] ?? '5s';
}

export interface TemplateInfo {
    id: TemplateId;
    label: string;
    assistanceNote: string;
}

export const TEMPLATES: TemplateInfo[] = [
    { id: 'bbb', label: 'Boring But Big', assistanceNote: '5×10 @ 50% TM on the same lift' },
    { id: 'fsl', label: 'First Set Last', assistanceNote: '5×5 @ first work-set percentage' },
    { id: 'ssl', label: 'Second Set Last', assistanceNote: '5×5 @ second work-set percentage' },
    { id: '5s-pro', label: '5s PRO', assistanceNote: 'Main sets of 5, no AMRAP; then FSL 5×5' },
    { id: 'widowmaker', label: 'Widowmaker', assistanceNote: '1×20 @ 50% TM after mains' },
    { id: 'triumvirate', label: 'Triumvirate', assistanceNote: 'Two assistance moves, 5×10 each' },
    { id: 'bbb-beefcake', label: 'BBB Beefcake', assistanceNote: 'BBB 5×10 @ 60% TM' },
    { id: 'bbs', label: 'Boring But Strong', assistanceNote: '5×10 @ 50–70% TM, building weekly' },
    { id: 'bodyweight', label: 'Bodyweight', assistanceNote: 'Chins / push-ups / lunges as assistance' },
];

function firstWorkPct(week: WeekKind): number {
    return WEEK_SETS[week][0]?.pct ?? FALLBACK_FIRST_PCT;
}

function secondWorkPct(week: WeekKind): number {
    return WEEK_SETS[week][1]?.pct ?? FALLBACK_SECOND_PCT;
}

function pushSpecs(
    out: PlannedSet[],
    lift: LiftId,
    slot: SetSlot,
    tmKg: number,
    specs: Array<{ pct: number; reps: number; amrap: boolean }>,
    display: DisplayUnit,
): void {
    for (let i = 0; i < specs.length; i++) {
        const spec = specs[i];
        if (!spec) continue;
        out.push({
            lift,
            slot,
            setIndex: i + 1,
            pct: spec.pct,
            reps: spec.reps,
            amrap: spec.amrap,
            weightKg: roundLoadKg(tmKg * spec.pct, display),
        });
    }
}

const BBS_PCT: Record<WeekKind, number> = { '5s': 0.5, '3s': 0.6, '531': 0.7, deload: 0.4 };

const ASSIST_FIXED: Partial<Record<TemplateId, Array<{ slot: SetSlot; pct: number; reps: number; sets: number }>>> = {
    bbb: [{ slot: 'bbb', pct: 0.5, reps: 10, sets: 5 }],
    'bbb-beefcake': [{ slot: 'bbb', pct: 0.6, reps: 10, sets: 5 }],
    widowmaker: [{ slot: 'widowmaker', pct: 0.5, reps: 20, sets: 1 }],
};

function assistanceSets(
    template: TemplateId,
    week: WeekKind,
): Array<{ slot: SetSlot; pct: number; reps: number; sets: number }> {
    if (template === 'bbs') return [{ slot: 'bbb', pct: BBS_PCT[week], reps: 10, sets: 5 }];
    if (template === 'fsl' || template === '5s-pro')
        return [{ slot: 'fsl', pct: firstWorkPct(week), reps: 5, sets: 5 }];
    if (template === 'ssl') return [{ slot: 'ssl', pct: secondWorkPct(week), reps: 5, sets: 5 }];
    return ASSIST_FIXED[template] ?? [];
}

function mainSpecs(week: WeekKind, template: TemplateId): MainSetSpec[] {
    if (template !== '5s-pro' || week === 'deload') return WEEK_SETS[week];
    return WEEK_SETS[week].map((spec) => ({ pct: spec.pct, reps: 5, amrap: false }));
}

export function planLift(options: {
    lift: LiftId;
    tmKg: number;
    week: WeekKind;
    template: TemplateId;
    display: DisplayUnit;
    includeWarmup?: boolean;
}): PlannedSet[] {
    const { lift, tmKg, week, template, display } = options;
    const out: PlannedSet[] = [];
    if (options.includeWarmup !== false && week !== 'deload') {
        pushSpecs(out, lift, 'warmup', tmKg, WARMUP_SETS, display);
    }
    pushSpecs(out, lift, 'main', tmKg, mainSpecs(week, template), display);
    if (week === 'deload') return out;
    for (const block of assistanceSets(template, week)) {
        const specs = Array.from({ length: block.sets }, () => ({ pct: block.pct, reps: block.reps, amrap: false }));
        pushSpecs(out, lift, block.slot, tmKg, specs, display);
    }
    return out;
}

const KG_PLATES = [KG_PLATE_25, KG_PLATE_20, KG_PLATE_15, KG_PLATE_10, KG_PLATE_5, KG_PLATE_2_5, KG_PLATE_1_25];
const LB_PLATES = [LB_PLATE_45, LB_PLATE_35, LB_PLATE_25, LB_PLATE_10, LB_PLATE_5, LB_PLATE_2_5];

/** Plates per side to load `weight` on a bar. Leftover (unplateable) is ignored. */
export function platesPerSide(weight: number, bar: number, plates: number[]): number[] {
    let remain = (weight - bar) / 2;
    if (remain <= 0) return [];
    const out: number[] = [];
    for (const plate of plates) {
        while (remain + PLATE_EPSILON >= plate) {
            out.push(plate);
            remain -= plate;
        }
    }
    return out;
}

export function platesForLoad(
    weightKg: number,
    display: DisplayUnit,
): { bar: number; plates: number[]; unit: DisplayUnit } {
    if (display === 'lb') {
        const lb = kgToLb(weightKg);
        return { bar: OLYMPIC_BAR_LB, plates: platesPerSide(lb, OLYMPIC_BAR_LB, LB_PLATES), unit: 'lb' };
    }
    return { bar: OLYMPIC_BAR_KG, plates: platesPerSide(weightKg, OLYMPIC_BAR_KG, KG_PLATES), unit: 'kg' };
}
