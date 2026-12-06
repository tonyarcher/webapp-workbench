import { html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { safeColor } from './plate-play';
import type { Handedness, ParsedPlatePlay, PlateResult } from './plate-play';
import { batterFigure, pitcherFigure } from './plate-figures';

const ZONE_GRID_COLUMNS = 3;
const ZONE_COUNT = 9;
const PITCH_ZONE_COUNT = 17;
const DEFAULT_PITCH_ZONE = 5;
const PERCENT = 100;
const CELL_CENTER_OFFSET = 0.5;
const PITCH_DOT_Y_NUDGE = 9;
const MIN_ANIMATION_DURATION_MS = 40;
const RELEASE_OFFSET_X = 16;

export interface PlateSceneInput {
    play: ParsedPlatePlay | null;
    bats: Handedness;
    throws: Handedness;
    batterName: string;
    pitcherName: string;
    batterColor: string;
    pitcherColor: string;
    playSeq: number;
    playDurationMs: number;
    animations: boolean;
    interactive: boolean;
    armedZone: number;
    onZonePick: (zone: number | null) => void;
    /** Which cell carries tabindex 0, 1..9. Roving, so the grid is one tab stop. */
    zoneRoving: number;
    /** Arrow keys move the roving cell; Enter and Space pick it. */
    onZoneKey: (zone: number, event: KeyboardEvent) => void;
}

export function plateSceneClass(
    result: PlateResult | '',
    swinging: boolean,
    animated: boolean,
    locationKnown = true,
    interactive = false,
): string {
    const parts = ['plate-scene'];
    if (result) parts.push(`result-${result.replace(' ', '-')}`, 'has-pitch');
    if (swinging) parts.push('swinging');
    parts.push(locationKnown ? 'has-location' : 'no-location');
    if (interactive) parts.push('zone-interactive');
    parts.push(animated ? 'animated' : 'instant');
    return parts.join(' ');
}

/** Chest-to-knees strike zone: 34 x 52 px at top 112. Zones 1-9 are cells; 10-17 are outside. */
const ZONE_TOP = 112;
const ZONE_W = 34;
const ZONE_H = 52;
const OUTSIDE_OFFSETS: Record<number, { dx: number; dy: number }> = {
    10: { dx: 0, dy: 89 },
    11: { dx: 0, dy: 163 },
    12: { dx: -31, dy: 129 },
    13: { dx: 31, dy: 129 },
    14: { dx: -24, dy: 89 },
    15: { dx: 24, dy: 89 },
    16: { dx: -24, dy: 163 },
    17: { dx: 24, dy: 163 },
};

/**
 * Row and column names for the nine cells, in zone order 1..9. Plain position
 * rather than baseball jargon: a screen reader has to convey where the cell is,
 * and "top center" is unambiguous where "inside" is not without the count.
 */
const ZONE_ROWS = ['Top', 'Middle', 'Bottom'] as const;
const ZONE_COLS = ['left', 'center', 'right'] as const;

/** The nine cells, 1..9, read left to right and top to bottom. */
export const ZONE_CELLS: readonly number[] = Array.from({ length: ZONE_COUNT }, (_, i) => i + 1);

/** Accessible name for one cell. */
export function zoneLabel(zone: number): string {
    const z = Math.min(ZONE_COUNT, Math.max(1, Math.round(zone)));
    const row = ZONE_ROWS[Math.floor((z - 1) / ZONE_GRID_COLUMNS)] ?? 'Middle';
    const col = ZONE_COLS[(z - 1) % ZONE_GRID_COLUMNS] ?? 'center';
    return `${row} ${col}`;
}

/**
 * Move a roving tabindex within the 3x3 grid, clamping at the edges rather than
 * wrapping. Clamping is the predictable behaviour for a small fixed grid, and it
 * keeps a key repeat from silently jumping to the opposite edge.
 */
export function moveZone(zone: number, dr: number, dc: number): number {
    const z = Math.min(ZONE_COUNT, Math.max(1, Math.round(zone)));
    const col = Math.min(2, Math.max(0, ((z - 1) % ZONE_GRID_COLUMNS) + dc));
    const row = Math.min(2, Math.max(0, Math.floor((z - 1) / ZONE_GRID_COLUMNS) + dr));
    return row * ZONE_GRID_COLUMNS + col + 1;
}

/** Ball flight offset from the release point to the target zone cell. */
export function zoneOffsets(zone: number | null): { dx: number; dy: number } {
    const z = Math.min(PITCH_ZONE_COUNT, Math.max(1, Math.round(zone ?? DEFAULT_PITCH_ZONE)));
    const outside = OUTSIDE_OFFSETS[z];
    if (outside) return outside;
    const col = (z - 1) % ZONE_GRID_COLUMNS;
    const row = Math.floor((z - 1) / ZONE_GRID_COLUMNS);
    return {
        dx: Math.round(((col - 1) * ZONE_W) / ZONE_GRID_COLUMNS),
        dy: Math.round(ZONE_TOP + ((row + CELL_CENTER_OFFSET) * ZONE_H) / ZONE_GRID_COLUMNS - PITCH_DOT_Y_NUDGE),
    };
}

/** Zone cell (1-9) under a point inside the zone box. */
export function zoneFromPoint(x: number, y: number, width: number, height: number): number {
    const col = Math.min(2, Math.max(0, Math.floor((x / width) * ZONE_GRID_COLUMNS)));
    const row = Math.min(2, Math.max(0, Math.floor((y / height) * ZONE_GRID_COLUMNS)));
    return row * ZONE_GRID_COLUMNS + col + 1;
}

/** Map a click onto the zone padding box, ignoring the 2px border. */
export function zoneFromClick(
    clientX: number,
    clientY: number,
    box: { left: number; top: number },
    borderLeft: number,
    borderTop: number,
    width: number,
    height: number,
): number {
    return zoneFromPoint(clientX - box.left - borderLeft, clientY - box.top - borderTop, width, height);
}

export function renderPlateScene(input: PlateSceneInput) {
    const result = input.play?.result ?? '';
    const swinging = Boolean(input.play?.swinging);
    const animated = input.animations && input.playDurationMs > MIN_ANIMATION_DURATION_MS && Boolean(result);
    const locationKnown = input.play !== null && input.play.zone !== null;
    return html`${repeat(
        [input.playSeq],
        (seq) => seq,
        () => plateSceneMarkup(input, result, swinging, animated, locationKnown),
    )}`;
}

function plateSceneMarkup(
    input: PlateSceneInput,
    result: PlateResult | '',
    swinging: boolean,
    animated: boolean,
    locationKnown: boolean,
) {
    const { dx, dy } = zoneOffsets(input.play?.zone ?? null);
    const releaseX = input.throws === 'L' ? RELEASE_OFFSET_X : -RELEASE_OFFSET_X;
    return html`
      <div
          class=${plateSceneClass(result, swinging, animated, locationKnown, input.interactive)}
          data-testid="plate-view"
          data-bats=${input.bats}
          data-throws=${input.throws}
          style=${plateStyle(input, dx, dy, releaseX)}
      >
        ${plateMain(input, result)}
        ${plateTags(input)}
      </div>
    `;
}

function plateStyle(input: PlateSceneInput, dx: number, dy: number, releaseX: number): string {
    return `--pitch-duration: ${input.playDurationMs}ms; --pitch-release: ${releaseX}px; --pitch-dx: ${dx - releaseX}px; --pitch-dy: ${dy}px`;
}

function plateMain(input: PlateSceneInput, result: PlateResult | '') {
    return html`
        <div class="mound"></div>
        ${platePitcher(input.throws, input.pitcherColor)}
        ${plateGround()}
        ${plateZone(result, input)}
        <div class="pitch-ball" data-testid="pitch-ball"></div>
        ${plateBatter(input.bats, input.batterColor)}
    `;
}

function plateTags(input: PlateSceneInput) {
    return html`
        <div class="hand-tag pitcher-tag">${input.throws}HP${input.pitcherName ? ` ${input.pitcherName}` : ''}</div>
        <div class="hand-tag batter-tag">${input.bats}HB${input.batterName ? ` ${input.batterName}` : ''}</div>
    `;
}

function plateGround() {
    return html`
      <div class="ground">
        <div class="plate-dirt"></div>
        <div class="batters-box box-left"></div>
        <div class="batters-box box-right"></div>
        <div class="home-plate"></div>
      </div>
    `;
}

function plateZone(result: PlateResult | '', input: PlateSceneInput) {
    const armed = input.armedZone;
    const col = armed >= 1 && armed <= ZONE_COUNT ? (armed - 1) % ZONE_GRID_COLUMNS : -1;
    const row = armed >= 1 && armed <= ZONE_COUNT ? Math.floor((armed - 1) / ZONE_GRID_COLUMNS) : -1;
    return html`
      <!-- pointer-only: this container hit-tests a click onto one of the nine
           cells, and only those nine. zoneFromPoint clamps both indices to 0-2,
           so every pick it can produce is a cell, including one from a click
           outside the padding box, and each of those cells has a
           keyboard-operable counterpart below. The zones numbered 10-17 are
           ball-flight offsets in zoneOffsets and cannot be picked by clicking. -->
      <div class="zone" @click=${(event: MouseEvent) => onZoneClick(event, input)}>
        <div class="zone-grid"></div>
        ${input.interactive ? zoneCells(input, armed) : ''}
        <div class="zone-result" data-testid="plate-result" aria-live="polite">${result}</div>
        ${col >= 0 ? zonePick(col, row) : ''}
      </div>
    `;
}

/** The nine keyboard-operable cells, mirroring what the click hit-test picks. */
function zoneCells(input: PlateSceneInput, armed: number) {
    return html`<div class="zone-cells" role="group" aria-label="Strike zone">
        ${ZONE_CELLS.map(
            (zone) => html`<div
                class="zone-cell"
                role="button"
                data-zone=${zone}
                aria-label=${zoneLabel(zone)}
                aria-pressed=${armed === zone ? 'true' : 'false'}
                tabindex=${input.zoneRoving === zone ? 0 : -1}
                @keydown=${(event: KeyboardEvent) => input.onZoneKey(zone, event)}
            ></div>`,
        )}
    </div>`;
}

/** The marker showing which cell is armed, positioned from its grid column and row. */
function zonePick(col: number, row: number) {
    return html`<div
        class="zone-pick"
        data-testid="zone-pick"
        style="left: ${((col + CELL_CENTER_OFFSET) * PERCENT) / ZONE_GRID_COLUMNS}%; top: ${((row + CELL_CENTER_OFFSET) * PERCENT) / ZONE_GRID_COLUMNS}%"
    ></div>`;
}

function onZoneClick(event: MouseEvent, input: PlateSceneInput): void {
    if (!input.interactive) return;
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    const rect = target.getBoundingClientRect();
    const style = getComputedStyle(target);
    const zone = zoneFromClick(
        event.clientX,
        event.clientY,
        rect,
        parseFloat(style.borderLeftWidth),
        parseFloat(style.borderTopWidth),
        target.clientWidth,
        target.clientHeight,
    );
    input.onZonePick(zone === input.armedZone ? null : zone);
}

function platePitcher(throws: Handedness, color: string) {
    return html`
      <div class="sign pitcher throws-${throws}" data-testid="plate-pitcher" style="--team: ${safeColor(color)}">${pitcherSvg()}</div>
    `;
}

function plateBatter(bats: Handedness, color: string) {
    return html`
      <div class="sign batter bats-${bats}" data-testid="plate-batter" style="--team: ${safeColor(color)}">${batterSvg()}</div>
    `;
}

function pitcherSvg() {
    return html`<svg class="wire-sign" viewBox="0 0 60 84" aria-hidden="true">${pitcherFigure()}</svg>`;
}

function batterSvg() {
    return html`<svg class="wire-sign" viewBox="14 0 72 132" aria-hidden="true">${batterFigure()}</svg>`;
}
