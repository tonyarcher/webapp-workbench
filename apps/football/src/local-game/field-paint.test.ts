import { describe, expect, it } from 'vitest';
import type { Play, Situation } from '../core/index.js';
import { FIELD_HEIGHT, FIELD_WIDTH, fgTarget, kickAim, playFlight } from './field-geom';
import { paintFieldSvg, playPath } from './field-paint';

const YARD_LINE_COUNT = 19;
const NUMBER_COUNT = 18;
const MAX_STROKE_WIDTH = 6;
const MAX_RADIUS = 16;
const EXPECTED_MARKUP_COUNT = 18;
const TOP_Y = 30;
const BOTTOM_Y = 503;
const MISS_X = 400;

const situation: Situation = {
    down: 1,
    distance: 10,
    yardline100: 70,
    hash: 'middle',
    possession: 'home',
};

function paint(extra: Partial<Parameters<typeof paintFieldSvg>[0]> = {}): string {
    return paintFieldSvg({
        situation,
        homeName: 'Home',
        awayName: 'Away',
        trailPath: '',
        trailKind: null,
        fgPath: '',
        fgKey: 0,
        animateFg: false,
        ...extra,
    });
}

function fgPlay(id: string, made: boolean): Play {
    const scoring = made ? 'field_goal' : undefined;
    return {
        id,
        driveId: 'd1',
        period: 1,
        clock: { snap: 700, dead: 694, playClockAtSnap: 40, stopReason: 'score' },
        situation,
        personnel: { offense: [], defense: [], grouping: '' },
        call: { family: 'field_goal', concept: 'unknown', formation: '' },
        events: [],
        result: {
            yards: 0,
            firstDown: false,
            ...(scoring === undefined ? {} : { scoring }),
            deadAtYardline100: 0,
            outOfBounds: false,
            incomplete: false,
            sack: false,
        },
        tacklers: [],
    };
}

describe('paintFieldSvg', () => {
    it('emits a real SVG with a yard line on every 5 yards', () => {
        const markup = paint();
        expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
        expect(markup.match(/class="yl"/g)).toHaveLength(YARD_LINE_COUNT);
        expect(markup.match(/class="gl"/g)).toHaveLength(2);
        expect(markup.match(/class="num"/g)).toHaveLength(NUMBER_COUNT);
        expect(markup.match(/class="posts"/g)).toHaveLength(2);
        expect(markup).toContain('>50<');
        expect(markup).toContain('>10<');
    });

    it('keeps markers, numbers, and overlays at readable sizes', () => {
        const markup = paint();
        expect(markup).toContain('font-size="30"');
        expect(markup).toContain('dominant-baseline="middle"');

        const strokes = [...markup.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]));
        expect(Math.max(...strokes)).toBeLessThanOrEqual(MAX_STROKE_WIDTH);
        const radii = [...markup.matchAll(/ r="([\d.]+)"/g)].map((m) => Number(m[1]));
        expect(Math.max(...radii)).toBeLessThanOrEqual(MAX_RADIUS);
    });

    it('lines the top and bottom numbers inside the sidelines', () => {
        const all = [...paint().matchAll(/class="num" x="\d+" y="([\d.]+)"/g)].map((m) => Number(m[1]));
        expect(all).toHaveLength(EXPECTED_MARKUP_COUNT);
        const tops = all.filter((_, i) => i % 2 === 0);
        const bottoms = all.filter((_, i) => i % 2 === 1);
        expect(tops.every((y) => y === TOP_Y)).toBe(true);
        expect(bottoms.every((y) => y === BOTTOM_Y)).toBe(true);
        expect(Math.max(...bottoms)).toBeLessThan(FIELD_HEIGHT);
    });

    it('keeps a run trail and spots the ball without a flight animation', () => {
        const markup = paint({
            trailPath: 'M 400 266 L 520 266',
            trailKind: 'run',
        });
        expect(markup).toContain('class="trail"');
        expect(markup).toContain('M 400 266 L 520 266');
        expect(markup).toContain('markerUnits="userSpaceOnUse"');
        expect(markup).toContain('class="ball idle"');
        expect(markup).not.toContain('animateMotion');
    });

    it('animates only a field-goal kick along the posts', () => {
        const markup = paint({
            fgPath: 'M 400 266 Q 800 266 1250 266',
            animateFg: true,
            fgKey: 3,
        });
        expect(markup).toContain('animateMotion');
        expect(markup).toContain('M 400 266 Q 800 266 1250 266');
        expect(markup).not.toContain('class="ball idle"');
    });

    it('paints team units and the line of scrimmage from team tokens', () => {
        const markup = paint();
        expect(markup).toContain('style="fill: var(--home); stroke: var(--home)"');
        expect(markup).toContain('style="fill: var(--away); stroke: var(--away)"');
        expect(markup).toContain('style="stroke: var(--home)"');
        expect(markup).not.toContain('#8ab4f8');
        expect(markup).not.toContain('#ffb74d');
    });

    it('escapes end-zone names', () => {
        const markup = paint({ homeName: 'A&B <C>' });
        expect(markup).toContain('A&amp;B &lt;C&gt;');
        expect(markup).not.toContain('A&B <C>');
    });
});

describe('playPath', () => {
    it('draws a run as a straight horizontal line', () => {
        expect(
            playPath({
                kind: 'run',
                fromX: 100,
                toX: 200,
                fromY: 50,
                toY: 50,
            }),
        ).toBe('M 100 50 L 200 50');
    });

    it('sends a made field goal through the posts', () => {
        const flight = playFlight(fgPlay('p-good', true));
        expect(flight).toEqual(
            expect.objectContaining({
                kind: 'fg',
                aim: 'through',
                toY: FIELD_HEIGHT / 2,
            }),
        );
        if (!flight) return;
        expect(flight.toX).toBeGreaterThan(FIELD_WIDTH);
        expect(playPath(flight)).toContain(` ${flight.toX} `);
    });
});

describe('kickAim', () => {
    it('goes through on a make and wide on a miss', () => {
        expect(kickAim(fgPlay('p-good', true))).toBe('through');
        const miss = kickAim(fgPlay('p-miss', false));
        expect(miss === 'left' || miss === 'right').toBe(true);
        const { toY } = fgTarget(MISS_X, FIELD_HEIGHT / 2, 'home', miss);
        expect(toY).not.toBe(FIELD_HEIGHT / 2);
    });
});
