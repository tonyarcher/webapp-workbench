import { describe, expect, it } from 'vitest';
import { ManualPlayTracker } from './manual-play';

const ZONE_NINE = 9;
const ZONE_TWELVE = 12;
const ZONE_SEVEN = 7;

describe('ManualPlayTracker', () => {
    it('arms, applies, and clears a pitch location', () => {
        const tracker = new ManualPlayTracker();
        tracker.arm(ZONE_SEVEN);
        expect(tracker.zone).toBe(ZONE_SEVEN);
        expect(tracker.apply({ eventType: 'STRIKE' })).toEqual({
            eventType: 'STRIKE',
            pitchLocation: { zone: 7 },
        });
        expect(tracker.zone).toBe(0);
        expect(tracker.apply({ eventType: 'BALL' })).toEqual({ eventType: 'BALL' });
    });

    it('rejects out-of-range or malformed zones', () => {
        const tracker = new ManualPlayTracker();
        tracker.arm(ZONE_TWELVE);
        expect(tracker.zone).toBe(0);
        tracker.arm('nope');
        expect(tracker.zone).toBe(0);
        tracker.arm(ZONE_NINE);
        expect(tracker.zone).toBe(ZONE_NINE);
    });

    it('remembers events and syncs to the visible history', () => {
        const tracker = new ManualPlayTracker();
        tracker.remember('STRIKE', { pitchLocation: { zone: 3 } }, null);
        expect(tracker.playSeq).toBe(1);
        expect(JSON.parse(tracker.playJson)).toMatchObject({ eventType: 'STRIKE', seq: 1 });

        tracker.syncTo(null);
        expect(tracker.playJson).toBe('');

        tracker.reset();
        expect(tracker.playSeq).toBe(0);
    });
});
