import { expect } from '@esm-bundle/chai';
import '../src/widgets/scoreboard/baseball-scoreboard.ts';
import { BaseballScoreboard } from '../src/widgets/scoreboard/baseball-scoreboard.ts';

const EXPECTED_ZONE_4 = 4;
const CLICK_Y_18 = 18;
const CLICK_X_6 = 6;
const CLICK_Y_9 = 9;
const CLICK_X_12 = 12;
const ZONE_4 = 4;
const ZONE_7 = 7;
const ARMED_ZONE_4 = 4;
const CELL_INDEX_5 = 5;
const CELL_INDEX_6 = 6;
const CELL_INDEX_9 = 9;
const ZONE_INDEX_5 = 5;
const ZONE_CELL_COUNT = 9;
const PITCHER_ARM_COUNT = 4;
const BALLS = 3;
const INNING = 7;
const HOME_SCORE = 3;
const AWAY_SCORE = 5;

function clickZonePadding(zoneEl: HTMLElement, padX: number, padY: number) {
    const rect = zoneEl.getBoundingClientRect();
    const style = getComputedStyle(zoneEl);
    zoneEl.dispatchEvent(
        new MouseEvent('click', {
            bubbles: true,
            clientX: rect.left + parseFloat(style.borderLeftWidth) + padX,
            clientY: rect.top + parseFloat(style.borderTopWidth) + padY,
        }),
    );
}

/** Dispatch a key and wait for the re-render that moves focus. */
async function keydown(element: BaseballScoreboard, el: HTMLElement, key: string): Promise<void> {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await element.updateComplete;
}

describe('BaseballScoreboard', () => {
    let element: BaseballScoreboard;

    beforeEach(async () => {
        element = document.createElement('baseball-scoreboard') as BaseballScoreboard;
        document.body.appendChild(element);
        await element.updateComplete;
    });

    afterEach(() => {
        element.remove();
    });

    it('renders default properties correctly', () => {
        expect(element.awayName).to.equal('AWAY');
        expect(element.homeName).to.equal('HOME');
        expect(element.awayScore).to.equal(0);
        expect(element.homeScore).to.equal(0);
    });

    it('updates when properties change', async () => {
        element.awayName = 'Cubs';
        element.homeName = 'Cardinals';
        element.awayScore = AWAY_SCORE;
        element.homeScore = HOME_SCORE;
        element.inning = INNING;
        element.half = 'BOT';
        element.balls = BALLS;
        element.strikes = 2;
        element.outs = 2;
        element.runnerFirst = true;
        element.runnerFirstName = 'John Doe';

        await element.updateComplete;

        const shadow = element.shadowRoot!;
        expect(shadow.textContent).to.include('Cubs');
        expect(shadow.textContent).to.include('Cardinals');
        expect(shadow.textContent).to.include('▼ Inning 7');
        expect(shadow.textContent).to.include('Count: 3 - 2');
        expect(shadow.textContent).to.include('2 Outs');
        expect(shadow.textContent).to.include('1B: John Doe');
    });

    it('parses game-json and box-score-json attributes', async () => {
        const game = {
            awayTeam: { name: 'Red Sox' },
            homeTeam: { name: 'Yankees' },
            awayScore: 4,
            homeScore: 2,
            gameState: {
                inning: 9,
                half: 'TOP',
                balls: 1,
                strikes: 2,
                outs: 2,
                runnerFirstId: 101,
                runnerFirstName: 'Speedy Runner',
                runnerSecondId: 102,
                runnerSecondName: 'Lead Runner',
                runnerThirdId: 103,
                runnerThirdName: 'Third Runner',
            },
        };
        const boxScore = {
            lineScore: {
                awayHits: 8,
                homeHits: 5,
                awayErrors: 0,
                homeErrors: 1,
            },
        };

        element.setAttribute('game-json', JSON.stringify(game));
        element.setAttribute('box-score-json', JSON.stringify(boxScore));
        await element.updateComplete;

        const shadow = element.shadowRoot!;
        expect(shadow.textContent).to.include('Red Sox');
        expect(shadow.textContent).to.include('Yankees');
        expect(shadow.textContent).to.include('▲ Inning 9');
        expect(shadow.textContent).to.include('R-H-E: 4-8-0 vs 2-5-1');
        expect(shadow.textContent).to.include('1B: Speedy Runner');
        expect(shadow.textContent).to.include('2B: Lead Runner');
        expect(shadow.textContent).to.include('3B: Third Runner');
    });

    it('renders the last play banner from game-json', async () => {
        const game = {
            gameState: {
                lastPlay: 'SINGLE · Right Field',
            },
        };

        element.setAttribute('game-json', JSON.stringify(game));
        await element.updateComplete;

        const shadow = element.shadowRoot!;
        expect(shadow.textContent).to.include('SINGLE · Right Field');
    });

    it('renders the last play banner from the last-play attribute', async () => {
        element.lastPlay = 'GROUNDOUT · DOUBLE PLAY';
        await element.updateComplete;

        expect(element.shadowRoot!.textContent).to.include('GROUNDOUT · DOUBLE PLAY');
    });

    it('marks last play as live when sim-playing is true', async () => {
        element.setAttribute('sim-playing', 'true');
        await element.updateComplete;
        const lastPlay = element.shadowRoot!.querySelector('[data-testid="last-play"]') as HTMLElement;
        expect(lastPlay.classList.contains('sim-live')).to.equal(true);
    });

    it('renders left-handed pitcher and batter with the result in the zone', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                gameState: {
                    currentBatterName: 'Ruth',
                    currentPitcherName: 'Grove',
                    batterBats: 'L',
                    pitcherThrows: 'L',
                },
            }),
        );
        element.setAttribute('active-play-json', JSON.stringify({ eventType: 'STRIKE', bats: 'L', throws: 'L' }));
        element.setAttribute('play-seq', '1');
        await element.updateComplete;

        const scene = element.shadowRoot!.querySelector('[data-testid="plate-view"]') as HTMLElement;
        expect(scene.getAttribute('data-bats')).to.equal('L');
        expect(scene.getAttribute('data-throws')).to.equal('L');
        expect(
            element.shadowRoot!.querySelector('[data-testid="plate-pitcher"]')!.classList.contains('throws-L'),
        ).to.equal(true);
        expect(
            element.shadowRoot!.querySelector('[data-testid="plate-batter"]')!.classList.contains('bats-L'),
        ).to.equal(true);
        expect(element.shadowRoot!.querySelector('.mound')).to.not.equal(null);
        expect(element.shadowRoot!.querySelector('.box-left')).to.not.equal(null);
        expect(element.shadowRoot!.querySelector('[data-testid="pitch-ball"]')).to.not.equal(null);
        expect(element.shadowRoot!.querySelectorAll('.pitcher .arm').length).to.equal(PITCHER_ARM_COUNT);
        expect(element.shadowRoot!.querySelector('[data-testid="plate-result"]')!.textContent).to.equal('STRIKE');
        expect(scene.textContent).to.include('LHP Grove');
        expect(scene.textContent).to.include('LHB Ruth');
    });

    it('shows the glove and throwing arm for a left-handed pitcher', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                gameState: { pitcherThrows: 'L', batterBats: 'R' },
            }),
        );
        await element.updateComplete;

        const pitcher = element.shadowRoot!.querySelector('[data-testid="plate-pitcher"]') as HTMLElement;
        const glove = pitcher.querySelector('.glove-arm.side-left') as HTMLElement;
        const pitch = pitcher.querySelector('.pitch-arm.side-right') as HTMLElement;
        const otherGlove = pitcher.querySelector('.glove-arm.side-right') as HTMLElement;
        const otherPitch = pitcher.querySelector('.pitch-arm.side-left') as HTMLElement;
        expect(getComputedStyle(glove).display).to.equal('block');
        expect(getComputedStyle(pitch).display).to.equal('block');
        expect(getComputedStyle(otherGlove).display).to.equal('none');
        expect(getComputedStyle(otherPitch).display).to.equal('none');
    });

    it('shows the glove and throwing arm for a right-handed pitcher', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                gameState: { pitcherThrows: 'R', batterBats: 'L' },
            }),
        );
        await element.updateComplete;

        const pitcher = element.shadowRoot!.querySelector('[data-testid="plate-pitcher"]') as HTMLElement;
        expect(getComputedStyle(pitcher.querySelector('.glove-arm.side-right') as HTMLElement).display).to.equal(
            'block',
        );
        expect(getComputedStyle(pitcher.querySelector('.pitch-arm.side-left') as HTMLElement).display).to.equal(
            'block',
        );
        expect(getComputedStyle(pitcher.querySelector('.glove-arm.side-left') as HTMLElement).display).to.equal('none');
        expect(getComputedStyle(pitcher.querySelector('.pitch-arm.side-right') as HTMLElement).display).to.equal(
            'none',
        );
    });

    it('mirrors the left-handed batter but keeps the jersey number readable', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                gameState: { batterBats: 'L', pitcherThrows: 'R' },
            }),
        );
        await element.updateComplete;

        const batter = element.shadowRoot!.querySelector('[data-testid="plate-batter"]') as HTMLElement;
        const svg = batter.querySelector('.wire-sign') as SVGElement;
        const number = batter.querySelector('.jersey-num') as SVGElement;
        expect(getComputedStyle(svg).transform).to.equal('matrix(-1, 0, 0, 1, 0, 0)');
        expect(getComputedStyle(number).transform).to.equal('matrix(-1, 0, 0, 1, 0, 0)');
    });

    it('tints the batter and pitcher with their team colors', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                awayTeam: { name: 'Away', primaryColor: '#ff0000' },
                homeTeam: { name: 'Home', primaryColor: '#00ff00' },
                gameState: { half: 'TOP', batterBats: 'R', pitcherThrows: 'R' },
            }),
        );
        await element.updateComplete;

        const batter = element.shadowRoot!.querySelector('[data-testid="plate-batter"]') as HTMLElement;
        const pitcher = element.shadowRoot!.querySelector('[data-testid="plate-pitcher"]') as HTMLElement;
        expect(batter.getAttribute('style')).to.include('#ff0000');
        expect(pitcher.getAttribute('style')).to.include('#00ff00');
    });

    it('swaps the team colors when the home team bats', async () => {
        element.setAttribute(
            'game-json',
            JSON.stringify({
                awayTeam: { name: 'Away', primaryColor: '#ff0000' },
                homeTeam: { name: 'Home', primaryColor: '#00ff00' },
                gameState: { half: 'BOTTOM', batterBats: 'R', pitcherThrows: 'R' },
            }),
        );
        await element.updateComplete;

        const batter = element.shadowRoot!.querySelector('[data-testid="plate-batter"]') as HTMLElement;
        const pitcher = element.shadowRoot!.querySelector('[data-testid="plate-pitcher"]') as HTMLElement;
        expect(batter.getAttribute('style')).to.include('#00ff00');
        expect(pitcher.getAttribute('style')).to.include('#ff0000');
    });

    it('arms a pitch location when the zone is clicked', async () => {
        element.setAttribute('interactive', 'true');
        await element.updateComplete;
        let zone: number | null | undefined;
        element.addEventListener('pitch-location-selected', (event) => {
            zone = (event as CustomEvent).detail.zone;
        });
        const zoneEl = element.shadowRoot!.querySelector('.zone') as HTMLElement;
        clickZonePadding(zoneEl, zoneEl.clientWidth / 2, zoneEl.clientHeight / 2);
        expect(zone).to.equal(ZONE_INDEX_5);
    });

    it('exposes the nine cells as a keyboard-reachable grid', async () => {
        element.setAttribute('interactive', 'true');
        await element.updateComplete;
        const group = element.shadowRoot!.querySelector('.zone-cells');
        expect(group).to.not.equal(null);
        expect(group!.getAttribute('role')).to.equal('group');
        const cells = element.shadowRoot!.querySelectorAll('.zone-cell');
        expect(cells.length).to.equal(ZONE_CELL_COUNT);
        // Roving tabindex: the grid is one tab stop, not nine.
        const tabbable = Array.from(cells).filter((c) => c.getAttribute('tabindex') === '0');
        expect(tabbable.length).to.equal(1);
        expect(cells[0]!.getAttribute('aria-label')).to.equal('Top left');
        expect(cells[8]!.getAttribute('aria-label')).to.equal('Bottom right');
        // The cells must never intercept the mouse; the existing coordinate
        // hit-test on .zone is what a click uses.
        expect(getComputedStyle(cells[4]!).pointerEvents).to.equal('none');
    });

    it('picks a cell with Enter and moves the roving cell with arrows', async () => {
        element.setAttribute('interactive', 'true');
        await element.updateComplete;
        let zone: number | null | undefined;
        element.addEventListener('pitch-location-selected', (event) => {
            zone = (event as CustomEvent).detail.zone;
        });
        const cell = (z: number) => element.shadowRoot!.querySelector(`.zone-cell[data-zone="${z}"]`) as HTMLElement;

        // Tab lands on the roving cell, which starts in the middle, so this is
        // the only cell a keyboard user reaches without arrowing first.
        const start = element.shadowRoot!.querySelector('.zone-cell[tabindex="0"]') as HTMLElement;
        expect(start.getAttribute('data-zone')).to.equal('5');

        start.focus();
        start.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(zone).to.equal(ZONE_INDEX_5);

        // Arrows move the roving cell and focus follows, so a key repeat walks
        // the grid instead of re-picking the same cell.
        await keydown(element, start, 'ArrowRight');
        expect(element.shadowRoot!.activeElement).to.equal(cell(CELL_INDEX_6));
        await keydown(element, cell(CELL_INDEX_6), 'ArrowDown');
        expect(element.shadowRoot!.activeElement).to.equal(cell(CELL_INDEX_9));

        // Clamped at the edge rather than wrapping.
        await keydown(element, cell(CELL_INDEX_9), 'ArrowDown');
        expect(element.shadowRoot!.activeElement).to.equal(cell(CELL_INDEX_9));
        await keydown(element, cell(CELL_INDEX_6), 'ArrowLeft');
        expect(element.shadowRoot!.activeElement).to.equal(cell(CELL_INDEX_5));
        await keydown(element, cell(CELL_INDEX_5), 'ArrowUp');
        expect(element.shadowRoot!.activeElement).to.equal(cell(2));
    });

    it('toggles the armed cell off with Enter, the way the mouse does', async () => {
        element.setAttribute('interactive', 'true');
        await element.updateComplete;
        const zones: (number | null)[] = [];
        // Echo the pick back as armedLocation, the way the app does. That round
        // trip is what makes aria-pressed truthful, so the test drives it
        // rather than setting the property and asserting on the result.
        element.addEventListener('pitch-location-selected', (event) => {
            const picked = (event as CustomEvent).detail.zone as number | null;
            zones.push(picked);
            // The event carries null to clear; the app stores 0 for nothing
            // armed, which is what armedLocation is typed as.
            element.armedLocation = picked ?? 0;
        });
        const press = async (z: number) => {
            const el = element.shadowRoot!.querySelector(`.zone-cell[data-zone="${z}"]`) as HTMLElement;
            el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await element.updateComplete;
        };
        const pressed = (z: number) =>
            element.shadowRoot!.querySelector(`.zone-cell[data-zone="${z}"]`)!.getAttribute('aria-pressed');

        element.armedLocation = ARMED_ZONE_4;
        await element.updateComplete;
        expect(pressed(ZONE_4)).to.equal('true');

        // Enter on the already-armed cell clears it, and aria-pressed follows.
        await press(ZONE_4);
        expect(zones).to.deep.equal([null]);
        expect(pressed(ZONE_4)).to.equal('false');

        // A different cell arms rather than clears.
        await press(ZONE_7);
        expect(zones).to.deep.equal([null, ZONE_7]);
        expect(pressed(ZONE_7)).to.equal('true');
        expect(pressed(ZONE_4)).to.equal('false');
    });

    it('arms the visual cell for clicks near a grid line', async () => {
        element.setAttribute('interactive', 'true');
        await element.updateComplete;
        let zone: number | null | undefined;
        element.addEventListener('pitch-location-selected', (event) => {
            zone = (event as CustomEvent).detail.zone;
        });
        const zoneEl = element.shadowRoot!.querySelector('.zone') as HTMLElement;
        clickZonePadding(zoneEl, CLICK_X_12, CLICK_Y_9);
        expect(zone).to.equal(2);
        clickZonePadding(zoneEl, CLICK_X_6, CLICK_Y_18);
        expect(zone).to.equal(EXPECTED_ZONE_4);
    });

    it('sits the plate and boxes on a ground plane', async () => {
        const root = element.shadowRoot!;
        expect(root.querySelector('.ground')).to.not.equal(null);
        expect(root.querySelector('.home-plate')).to.not.equal(null);
        expect(root.querySelectorAll('.batters-box').length).to.equal(2);
    });

    it('marks the armed location', async () => {
        element.setAttribute('armed-location', '7');
        await element.updateComplete;
        expect(element.shadowRoot!.querySelector('[data-testid="zone-pick"]')).to.not.equal(null);
    });

    it('flies the ball only when a pitch location is set', async () => {
        element.setAttribute('play-seq', '1');
        element.setAttribute('play-duration-ms', '4000');
        element.setAttribute(
            'active-play-json',
            JSON.stringify({ eventType: 'STRIKE', strikeKind: 'looking', bats: 'R', throws: 'R' }),
        );
        await element.updateComplete;
        const unknown = element.shadowRoot!.querySelector('[data-testid="plate-view"]') as HTMLElement;
        expect(unknown.classList.contains('no-location')).to.equal(true);

        element.setAttribute(
            'active-play-json',
            JSON.stringify({
                eventType: 'STRIKE',
                strikeKind: 'looking',
                bats: 'R',
                throws: 'R',
                pitchLocation: { zone: 3 },
            }),
        );
        element.setAttribute('play-seq', '2');
        await element.updateComplete;
        const known = element.shadowRoot!.querySelector('[data-testid="plate-view"]') as HTMLElement;
        expect(known.classList.contains('has-location')).to.equal(true);
    });

    it('writes in play in the zone for a hit', async () => {
        element.setAttribute('active-play-json', JSON.stringify({ eventType: 'DOUBLE', bats: 'R', throws: 'R' }));
        await element.updateComplete;
        expect(element.shadowRoot!.querySelector('[data-testid="plate-result"]')!.textContent).to.equal('IN PLAY');
    });
});
