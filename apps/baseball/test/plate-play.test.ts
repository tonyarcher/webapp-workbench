import { expect } from '@esm-bundle/chai';
import {
    asHand,
    isBattedBall,
    parsePlatePlay,
    plateResultLabel,
    safeColor,
} from '../src/widgets/scoreboard/plate-play.ts';
import { plateSceneClass, zoneFromClick, zoneFromPoint, zoneOffsets } from '../src/widgets/scoreboard/plate-scene.ts';
import { hitEndpoint, HOME_POINT } from '../src/widgets/scorebook/baseball-defense-diagram/hit-line.ts';

const FIELD_POSITION_7 = 7;
const INVALID_FIELD_POSITION_99 = 99;
const FIELD_POSITION_8 = 8;
const ZONE_INDEX_99 = 99;
const ZONE_INDEX_13 = 13;
const ZONE_INDEX_12 = 12;
const ZONE_INDEX_11 = 11;
const ZONE_INDEX_9 = 9;
const ZONE_INDEX_5 = 5;
const WIDE_BOX_HEIGHT = 56;
const WIDE_BOX_WIDTH = 38;
const CLICK_Y_OFFSET_9 = 9;
const CLICK_Y_BASE_20 = 20;
const CLICK_X_OFFSET_12 = 12;
const EXPECTED_ZONE_4 = 4;
const BOX_HEIGHT = 52;
const BOX_WIDTH = 34;
const CLICK_Y_OFFSET_18 = 18;
const CLICK_X_OFFSET_6 = 6;
const STRIKE_ZONE_HEIGHT = 52;
const STRIKE_ZONE_WIDTH = 34;
const EXPECTED_ZONE_8 = 8;
const POINT_Y_36 = 36;
const POINT_X_17 = 17;
const POINT_Y_18 = 18;
const POINT_X_6 = 6;
const EXPECTED_ZONE_3 = 3;
const POINT_Y_9 = 9;
const POINT_X_23 = 23;
const POINT_X_12 = 12;
const NEGATIVE_Y_MAGNITUDE_5 = 5;
const POINT_X_40 = 40;
const EXPECTED_ZONE_9 = 9;
const POINT_Y_51 = 51;
const POINT_X_33 = 33;
const EXPECTED_ZONE_5 = 5;
const POINT_Y_26 = 26;

describe('plate-play', () => {
    it('maps events to ball/strike/foul/in play/out', () => {
        expect(plateResultLabel('BALL')).to.equal('BALL');
        expect(plateResultLabel('WALK')).to.equal('BALL');
        expect(plateResultLabel('STRIKE')).to.equal('STRIKE');
        expect(plateResultLabel('FOUL')).to.equal('FOUL');
        expect(plateResultLabel('SINGLE')).to.equal('IN PLAY');
        expect(plateResultLabel('HOME_RUN')).to.equal('IN PLAY');
        expect(plateResultLabel('ERROR')).to.equal('IN PLAY');
        expect(plateResultLabel('GROUNDOUT')).to.equal('OUT');
        expect(plateResultLabel('STRIKEOUT')).to.equal('OUT');
        expect(plateResultLabel('STOLEN_BASE')).to.equal('');
    });

    it('identifies batted balls for the field line', () => {
        expect(isBattedBall('DOUBLE')).to.equal(true);
        expect(isBattedBall('FLYOUT')).to.equal(true);
        expect(isBattedBall('STRIKE')).to.equal(false);
        expect(isBattedBall('STRIKEOUT')).to.equal(false);
    });

    it('parses handedness, swing, zone, and field position', () => {
        const play = parsePlatePlay(
            JSON.stringify({
                eventType: 'FOUL',
                bats: 'L',
                throws: 'L',
                strikeKind: 'swinging',
                fieldPos: 8,
                pitchLocation: { zone: 5 },
            }),
        );
        expect(play?.bats).to.equal('L');
        expect(play?.throws).to.equal('L');
        expect(play?.result).to.equal('FOUL');
        expect(play?.swinging).to.equal(true);
        expect(play?.fieldPos).to.equal(FIELD_POSITION_8);
        expect(play?.zone).to.equal(ZONE_INDEX_5);
    });

    it('accepts outside pitch locations up to zone 17', () => {
        const play = parsePlatePlay(JSON.stringify({ eventType: 'BALL', pitchLocation: { zone: 13 } }));
        expect(play?.zone).to.equal(ZONE_INDEX_13);
    });

    it('rejects pitch locations outside 1-17', () => {
        expect(parsePlatePlay(JSON.stringify({ eventType: 'BALL', pitchLocation: { zone: 0 } }))?.zone).to.equal(null);
        expect(parsePlatePlay(JSON.stringify({ eventType: 'BALL', pitchLocation: { zone: 18 } }))?.zone).to.equal(null);
    });

    it('uses looking to suppress the swing and falls back on handedness', () => {
        const play = parsePlatePlay(
            JSON.stringify({ eventType: 'STRIKE', strikeKind: 'looking', bats: 'X' }),
            'L',
            'L',
        );
        expect(play?.swinging).to.equal(false);
        expect(play?.bats).to.equal('L');
        expect(play?.throws).to.equal('L');
    });

    it('builds plate scene classes for result and swing', () => {
        expect(plateSceneClass('IN PLAY', true, true)).to.equal(
            'plate-scene result-IN-PLAY has-pitch swinging has-location animated',
        );
        expect(plateSceneClass('', false, false)).to.equal('plate-scene has-location instant');
        expect(plateSceneClass('STRIKE', false, false, false)).to.equal(
            'plate-scene result-STRIKE has-pitch no-location instant',
        );
        expect(plateSceneClass('BALL', false, false, true, true)).to.equal(
            'plate-scene result-BALL has-pitch has-location zone-interactive instant',
        );
    });

    it('maps a click point to a zone cell', () => {
        expect(zoneFromPoint(0, 0, BOX_WIDTH, BOX_HEIGHT)).to.equal(1);
        expect(zoneFromPoint(POINT_X_17, POINT_Y_26, BOX_WIDTH, BOX_HEIGHT)).to.equal(EXPECTED_ZONE_5);
        expect(zoneFromPoint(POINT_X_33, POINT_Y_51, BOX_WIDTH, BOX_HEIGHT)).to.equal(EXPECTED_ZONE_9);
        expect(zoneFromPoint(POINT_X_40, -NEGATIVE_Y_MAGNITUDE_5, STRIKE_ZONE_WIDTH, STRIKE_ZONE_HEIGHT)).to.equal(
            EXPECTED_ZONE_3,
        );
    });

    it('maps padding-box points near cell boundaries to the visual cell', () => {
        expect(zoneFromPoint(POINT_X_12, POINT_Y_9, STRIKE_ZONE_WIDTH, STRIKE_ZONE_HEIGHT)).to.equal(2);
        expect(zoneFromPoint(POINT_X_23, POINT_Y_9, STRIKE_ZONE_WIDTH, STRIKE_ZONE_HEIGHT)).to.equal(EXPECTED_ZONE_3);
        expect(zoneFromPoint(POINT_X_6, POINT_Y_18, STRIKE_ZONE_WIDTH, STRIKE_ZONE_HEIGHT)).to.equal(EXPECTED_ZONE_4);
        expect(zoneFromPoint(POINT_X_17, POINT_Y_36, STRIKE_ZONE_WIDTH, STRIKE_ZONE_HEIGHT)).to.equal(EXPECTED_ZONE_8);
    });

    it('ignores the zone border when mapping a click', () => {
        const box = { left: 10, top: 20 };
        expect(
            zoneFromClick(
                10 + 2 + CLICK_X_OFFSET_12,
                CLICK_Y_BASE_20 + 2 + CLICK_Y_OFFSET_9,
                box,
                2,
                2,
                STRIKE_ZONE_WIDTH,
                STRIKE_ZONE_HEIGHT,
            ),
        ).to.equal(2);
        expect(
            zoneFromClick(
                10 + 2 + CLICK_X_OFFSET_6,
                CLICK_Y_BASE_20 + 2 + CLICK_Y_OFFSET_18,
                box,
                2,
                2,
                BOX_WIDTH,
                BOX_HEIGHT,
            ),
        ).to.equal(EXPECTED_ZONE_4);
        expect(
            zoneFromClick(
                10 + 2 + CLICK_X_OFFSET_12,
                CLICK_Y_BASE_20 + 2 + CLICK_Y_OFFSET_9,
                box,
                2,
                2,
                WIDE_BOX_WIDTH,
                WIDE_BOX_HEIGHT,
            ),
        ).to.equal(1);
    });

    it('maps pitch zones to ball-flight offsets', () => {
        expect(zoneOffsets(null)).to.deep.equal({ dx: 0, dy: 129 });
        expect(zoneOffsets(1)).to.deep.equal({ dx: -11, dy: 112 });
        expect(zoneOffsets(ZONE_INDEX_5)).to.deep.equal({ dx: 0, dy: 129 });
        expect(zoneOffsets(ZONE_INDEX_9)).to.deep.equal({ dx: 11, dy: 146 });
    });

    it('maps outside zones past the strike zone edges', () => {
        expect(zoneOffsets(10)).to.deep.equal({ dx: 0, dy: 89 });
        expect(zoneOffsets(ZONE_INDEX_11)).to.deep.equal({ dx: 0, dy: 163 });
        expect(zoneOffsets(ZONE_INDEX_12)).to.deep.equal({ dx: -31, dy: 129 });
        expect(zoneOffsets(ZONE_INDEX_13)).to.deep.equal({ dx: 31, dy: 129 });
        expect(zoneOffsets(ZONE_INDEX_99)).to.deep.equal({ dx: 24, dy: 163 });
    });

    it('accepts safe team colors and rejects anything else', () => {
        expect(safeColor('#12ab34')).to.equal('#12ab34');
        expect(safeColor('#abc')).to.equal('#abc');
        expect(safeColor('rgb(10, 20, 30)')).to.equal('rgb(10, 20, 30)');
        expect(safeColor('rgba(1,2,3,0.5)')).to.equal('rgba(1,2,3,0.5)');
        expect(safeColor('hsl(200 50% 40%)')).to.equal('hsl(200 50% 40%)');
        expect(safeColor('hsl(200 50% 40% / 0.5)')).to.equal('hsl(200 50% 40% / 0.5)');
    });

    it('rejects malformed colors so a figure cannot lose its stroke', () => {
        expect(safeColor('#12345')).to.equal('#ffd95a');
        expect(safeColor('#1234567')).to.equal('#ffd95a');
        expect(safeColor('rgba(1,2,3,4,5)')).to.equal('#ffd95a');
        expect(safeColor('rgb()')).to.equal('#ffd95a');
        expect(safeColor('red; background: url(x)')).to.equal('#ffd95a');
        expect(safeColor('javascript:alert(1)')).to.equal('#ffd95a');
        expect(safeColor(undefined)).to.equal('#ffd95a');
    });

    it('returns null for empty or invalid json', () => {
        expect(parsePlatePlay('')).to.equal(null);
        expect(parsePlatePlay('{')).to.equal(null);
        expect(asHand('L')).to.equal('L');
        expect(asHand('nope')).to.equal('R');
    });
});

describe('hit-line', () => {
    it('starts at home and ends at the fielder', () => {
        expect(HOME_POINT).to.deep.equal({ x: 50, y: 88 });
        expect(hitEndpoint(FIELD_POSITION_8, 'FLYOUT')).to.deep.equal({ x: 50, y: 15 });
        expect(hitEndpoint(INVALID_FIELD_POSITION_99, 'SINGLE')).to.equal(null);
    });

    it('extends a home run beyond the outfielder', () => {
        const fly = hitEndpoint(FIELD_POSITION_7, 'FLYOUT');
        const homer = hitEndpoint(FIELD_POSITION_7, 'HOME_RUN');
        expect(fly).to.not.equal(null);
        expect(homer).to.not.equal(null);
        expect(homer!.y).to.be.lessThan(fly!.y);
    });
});
