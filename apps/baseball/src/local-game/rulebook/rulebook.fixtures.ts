// Event-type fixture for rulebook.test.ts, split out to keep the test under
// the 500-line ceiling.
import type { ScoringEventType } from '../rules/rule-engine';
export { mulberry32 } from 'sim-rng';

export const AT_BAT_EVENT_TYPES: ScoringEventType[] = [
    'STRIKEOUT',
    'WALK',
    'HIT_BY_PITCH',
    'SINGLE',
    'DOUBLE',
    'TRIPLE',
    'HOME_RUN',
    'GROUNDOUT',
    'FLYOUT',
    'LINE_OUT',
    'POP_OUT',
    'SACRIFICE_FLY',
    'ERROR',
    'FIELDER_CHOICE',
];
