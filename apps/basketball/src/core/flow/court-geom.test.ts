import { describe, expect, it } from 'vitest';
import {
    inBounds,
    isThreePoint,
    laneRect,
    leftHoop,
    offensiveHoop,
    restrictedArcPath,
    rightHoop,
    shotPoints,
    threePointJoin,
    threePointPath,
} from './court-geom';
import { NBA, NCAA, NFHS, WNBA } from '../rulebook';

const MARGIN_FT = 0.2;
const ARC_MARGIN_FT = 0.3;
const Y_MID_FT = 25;
const X_50_FT = 50;
const X_90_FT = 90;
const JOIN_ACROSS_FT = 22;
const JOIN_ALONG_MIN_FT = 8;
const LANE_WIDTH_FT = 19;
const LANE_HEIGHT_FT = 16;
const THREE_ARC_22_FT = 22;
const THREE_ARC_21_FT = 21;
const THREE_ARC_20_FT = 20;
const SHOT_30_FT = 30;
const EXPECTED_3_POINTS = 3;
const RIGHT_HOOP_OFFSET_FT = 5.25;

describe('isThreePoint', () => {
    it('NBA paint is two and above-the-break is three', () => {
        const hoop = leftHoop(NBA.court);
        expect(isThreePoint(hoop.x + 10, hoop.y, hoop, NBA.court)).toBe(false);
        expect(isThreePoint(hoop.x + NBA.court.threeArcRadius, hoop.y, hoop, NBA.court)).toBe(true);
        expect(isThreePoint(hoop.x + NBA.court.threeArcRadius - MARGIN_FT, hoop.y, hoop, NBA.court)).toBe(false);
    });

    it('NBA corner 22-foot line is three, inside is two', () => {
        const hoop = leftHoop(NBA.court);
        expect(isThreePoint(hoop.x, hoop.y - THREE_ARC_22_FT, hoop, NBA.court)).toBe(true);
        expect(isThreePoint(hoop.x, hoop.y - THREE_ARC_21_FT, hoop, NBA.court)).toBe(false);
    });

    it('HS 19-9 arc is shorter than NBA', () => {
        const hoop = leftHoop(NFHS.court);
        expect(isThreePoint(hoop.x + THREE_ARC_20_FT, hoop.y, hoop, NFHS.court)).toBe(true);
        expect(isThreePoint(hoop.x + THREE_ARC_20_FT, hoop.y, hoop, NBA.court)).toBe(false);
    });

    it('NCAA / WNBA use the FIBA arc at the top', () => {
        const ncaaHoop = leftHoop(NCAA.court);
        const wnbaHoop = leftHoop(WNBA.court);
        const top = NCAA.court.threeArcRadius;
        expect(isThreePoint(ncaaHoop.x + top, ncaaHoop.y, ncaaHoop, NCAA.court)).toBe(true);
        expect(isThreePoint(wnbaHoop.x + top, wnbaHoop.y, wnbaHoop, WNBA.court)).toBe(true);
        expect(isThreePoint(ncaaHoop.x + top - ARC_MARGIN_FT, ncaaHoop.y, ncaaHoop, NCAA.court)).toBe(false);
    });
});

describe('shotPoints', () => {
    it('misses are zero', () => {
        const hoop = leftHoop(NBA.court);
        expect(shotPoints(false, hoop.x + SHOT_30_FT, hoop.y, hoop, NBA.court)).toBe(0);
        expect(shotPoints(true, hoop.x + 10, hoop.y, hoop, NBA.court)).toBe(2);
        expect(shotPoints(true, hoop.x + SHOT_30_FT, hoop.y, hoop, NBA.court)).toBe(EXPECTED_3_POINTS);
    });
});

describe('court layout', () => {
    it('places hoops on both baselines', () => {
        expect(leftHoop(NBA.court)).toEqual({ x: 5.25, y: 25 });
        expect(rightHoop(NBA.court).x).toBe(NBA.court.length - RIGHT_HOOP_OFFSET_FT);
        expect(inBounds(0, 0, NBA.court)).toBe(true);
        expect(inBounds(-1, Y_MID_FT, NBA.court)).toBe(false);
        expect(inBounds(X_50_FT, Y_MID_FT, NFHS.court)).toBe(true);
        expect(inBounds(X_90_FT, Y_MID_FT, NFHS.court)).toBe(false);
    });

    it('home attacks the right hoop to start', () => {
        expect(offensiveHoop(false, 'home', NBA.court)).toEqual(rightHoop(NBA.court));
        expect(offensiveHoop(false, 'away', NBA.court)).toEqual(leftHoop(NBA.court));
        expect(offensiveHoop(true, 'home', NBA.court)).toEqual(leftHoop(NBA.court));
    });

    it('builds a 3-point path that includes the arc radius', () => {
        const join = threePointJoin(NBA.court);
        expect(join.across).toBe(JOIN_ACROSS_FT);
        expect(join.along).toBeGreaterThan(JOIN_ALONG_MIN_FT);
        const path = threePointPath(leftHoop(NBA.court), NBA.court, 'left');
        expect(path.startsWith('M 0 ')).toBe(true);
        expect(path.includes(`A ${NBA.court.threeArcRadius}`)).toBe(true);
        const right = threePointPath(rightHoop(NBA.court), NBA.court, 'right');
        expect(right.startsWith(`M ${NBA.court.length} `)).toBe(true);
        const lane = laneRect(NBA.court, 'left');
        expect(lane.width).toBe(LANE_WIDTH_FT);
        expect(lane.height).toBe(LANE_HEIGHT_FT);
        expect(restrictedArcPath(leftHoop(NBA.court), NBA.court, 'left')).toContain('A 4 4');
    });
});
