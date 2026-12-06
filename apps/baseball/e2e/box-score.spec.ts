import { test, expect } from '@playwright/test';

const AT_BATS_FOUR = 4;
const BATTING_ORDER_THIRD = 3;
const AT_BATS_THREE = 3;

const DB_NAME = 'baseball-db';
const STORE = 'games';
const RECORD_KEY = 'current';

function row(
    slotIdx: number,
    batterName: string,
    position: string,
    atBats: number,
    runs: number,
    hits: number,
    rbi: number,
    walks: number,
) {
    return { slotIdx, batterName, position, atBats, runs, hits, rbi, walks, innings: {} };
}

const completedGame = {
    version: 4,
    savedAt: new Date().toISOString(),
    setup: { homeTeamName: 'Chicago Cubs', awayTeamName: 'St. Louis Cardinals', innings: 9 },
    engine: {
        awayLineup: {
            name: 'St. Louis Cardinals',
            rows: [
                row(1, 'Brendan Donovan', '2B', AT_BATS_FOUR, 1, 1, 0, 1),
                row(2, 'Paul Goldschmidt', '1B', AT_BATS_FOUR, 0, 2, 1, 0),
                row(BATTING_ORDER_THIRD, 'Nolan Arenado', '3B', AT_BATS_THREE, 1, 0, 0, 1),
            ],
        },
        homeLineup: {
            name: 'Chicago Cubs',
            rows: [
                row(1, 'Nico Hoerner', '2B', AT_BATS_FOUR, 1, 1, 0, 0),
                row(2, 'Dansby Swanson', 'SS', AT_BATS_FOUR, 0, 1, 1, 1),
                row(BATTING_ORDER_THIRD, 'Ian Happ', 'LF', AT_BATS_FOUR, 2, 2, 2, 0),
            ],
        },
        inning: 10,
        half: 'TOP',
        balls: 0,
        strikes: 0,
        outs: 0,
        awayScore: 2,
        homeScore: 3,
        runners: [false, false, false],
        runnerSlots: [null, null, null],
        awayBatterIdx: 0,
        homeBatterIdx: 0,
        awayRunsByInning: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0],
        homeRunsByInning: [0, 0, 0, 0, 0, 0, 0, 0, 1, 2],
        awayErrors: 1,
        homeErrors: 0,
        totalInnings: 9,
        over: true,
    },
    historyIndex: 0,
    events: [],
};

async function seedCompletedGame(page: import('@playwright/test').Page) {
    await page.evaluate(
        ([dbName, store, key, data]) => {
            return new Promise<void>((resolve, reject) => {
                const request = indexedDB.open(dbName, 1);
                request.onupgradeneeded = () => {
                    const database = request.result;
                    if (!database.objectStoreNames.contains(store)) {
                        database.createObjectStore(store);
                    }
                };
                request.onsuccess = () => {
                    const database = request.result;
                    const tx = database.transaction(store, 'readwrite');
                    tx.objectStore(store).put(data, key);
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                };
                request.onerror = () => reject(request.error);
            });
        },
        [DB_NAME, STORE, RECORD_KEY, completedGame] as const,
    );
}

async function openSeededGame(page: import('@playwright/test').Page) {
    await page.goto('/');
    await seedCompletedGame(page);
    await page.reload();
}

test('shows a final box score for a completed game', async ({ page }) => {
    await openSeededGame(page);

    await expect(page.getByTestId('local-game-state')).toBeVisible();
    await expect(page.getByTestId('engine-state-badge')).toHaveText('10 inn · FINAL · Away 2 · Home 3');
    await expect(page.getByText(/GAME COMPLETED/)).toBeVisible();
    await expect(page.getByText('Final: St. Louis Cardinals 2, Chicago Cubs 3')).toBeVisible();

    await page.getByTestId('box-score-button').click();
    const modal = page.getByTestId('box-score-modal');
    await expect(modal).toBeVisible();

    await expect(page.getByTestId('runs-St. Louis Cardinals')).toHaveText('2');
    await expect(page.getByTestId('hits-St. Louis Cardinals')).toHaveText('3');
    await expect(page.getByTestId('errors-St. Louis Cardinals')).toHaveText('1');
    await expect(page.getByTestId('runs-Chicago Cubs')).toHaveText('3');
    await expect(page.getByTestId('hits-Chicago Cubs')).toHaveText('4');
    await expect(page.getByTestId('errors-Chicago Cubs')).toHaveText('0');

    await expect(page.getByTestId('inning-St. Louis Cardinals-1')).toHaveText('1');
    await expect(page.getByTestId('inning-St. Louis Cardinals-10')).toHaveText('0');
    await expect(page.getByTestId('inning-Chicago Cubs-9')).toHaveText('1');
    await expect(page.getByTestId('inning-Chicago Cubs-10')).toHaveText('2');

    await expect(page.getByTestId('batting-table-St. Louis Cardinals')).toContainText('Brendan Donovan');
    await expect(page.getByTestId('batting-table-Chicago Cubs')).toContainText('Ian Happ');

    await page.getByTestId('close-box-score-button').click();
    await expect(modal).toBeHidden();
});

test('opens the box score from the completed controls', async ({ page }) => {
    await openSeededGame(page);

    await page.getByRole('button', { name: 'View Final Box Score' }).click();
    await expect(page.getByTestId('box-score-modal')).toBeVisible();
});

test('the box score is a labelled modal dialog that takes focus', async ({ page }) => {
    await openSeededGame(page);
    await page.getByRole('button', { name: 'View Final Box Score' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAccessibleName('Box Score');
    await expect(dialog).toBeFocused();
});

test('Escape closes the box score and returns focus to the trigger', async ({ page }) => {
    await openSeededGame(page);
    const trigger = page.getByRole('button', { name: 'View Final Box Score' });
    await trigger.click();
    await expect(page.getByTestId('box-score-modal')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('box-score-modal')).toBeHidden();
    await expect(trigger).toBeFocused();
});
