// Playwright: the single-file build opened from disk, driven through the
// game-state hook (src/hook.ts). npm run smoke runs only the @boot test.
import { expect, test, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;

type BallState = { pos: number[]; grounded: boolean; lastRise: number; jumps: number; vel: number[] };

/** Opens the build and collects every page error and console error. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

test('boots to the title screen with no errors @boot', async ({ page }) => {
  const errors = await open(page, 'manual=1');
  expect(await page.evaluate(() => window.game!.scene)).toBe('title');
  const size = await page.locator('#game').boundingBox();
  expect(size && size.width > 0 && size.height > 0).toBe(true);
  expect(errors).toEqual([]);
});

test('ten full jumps in the page land at the same height, and the ball settles', async ({ page }) => {
  const errors = await open(page, 'manual=1');
  const rises = await page.evaluate(() => {
    const g = window.game!;
    const s = () => g.state as BallState;
    g.press('Enter'); g.step(1, false);
    const out: number[] = [];
    for (let i = 0; i < 10; i++) {
      g.press('Space'); g.hold('Space', true); g.step(40, false); g.hold('Space', false);
      g.step(90, false); // up, down and settle
      out.push(s().lastRise);
    }
    return out;
  });
  const state = await page.evaluate(() => window.game!.state as BallState);
  expect(rises).toHaveLength(10);
  expect(Math.max(...rises) - Math.min(...rises)).toBeLessThan(0.005);
  expect(rises[0]).toBeCloseTo(1.2, 2);
  expect(state.grounded).toBe(true);
  expect(state.vel[1]).toBe(0);
  expect(errors).toEqual([]);
});

test('arrow keys and WASD both roll the ball', async ({ page }) => {
  await open(page, 'manual=1&level=test');
  const moved = await page.evaluate(() => {
    const g = window.game!;
    const p = () => (g.state as BallState).pos.slice();
    g.press('Enter'); g.step(1, false);
    const a = p(); g.hold('ArrowLeft', true); g.step(30, false); g.hold('ArrowLeft', false);
    const b = p(); g.hold('KeyW', true); g.step(30, false); g.hold('KeyW', false);
    const c = p();
    return { left: b[0] - a[0], up: c[2] - b[2] };
  });
  expect(moved.left).toBeLessThan(-1);
  expect(moved.up).toBeLessThan(-1);
});

test('rolling into the first loop winds it on and the HUD counts it', async ({ page }) => {
  const errors = await open(page, 'manual=1&level=test');
  const bands = await page.evaluate(() => {
    const g = window.game!;
    g.press('Enter'); g.step(1, false);
    g.hold('ArrowLeft', true); g.hold('ArrowUp', true);
    for (let i = 0; i < 90 && (g.state as { bands: number }).bands === 0; i++) g.step(1, false);
    g.hold('ArrowLeft', false); g.hold('ArrowUp', false);
    g.step(1);
    return (g.state as { bands: number }).bands;
  });
  expect(bands).toBe(1);
  await expect(page.getByText('3 more for Hopper')).toBeVisible();
  expect(errors).toEqual([]);
});

test('in the drawer, a Springer leaping the rim onto the desktop gets the clear screen', async ({ page }) => {
  const errors = await open(page, 'manual=1');
  const cfg = JSON.parse(readFileSync('data/config.json', 'utf8'));
  const ninth = cfg.levels.drawer.pickups[8];
  const scene = await page.evaluate((ninth: { x: number; z: number; height: number }) => {
    const g = window.game!;
    g.press('Enter'); g.step(1, false);
    const s = g.state as { pos: number[]; vel: number[]; bands: number; taken: boolean[] };
    // Wind on the 9 main-route loops by hand, then stand on the shelf facing the rim.
    for (let i = 0; i < 9; i++) { s.taken[i] = true; }
    s.bands = 8; s.taken[8] = false;
    s.pos = [ninth.x, ninth.height + 0.65, ninth.z]; s.vel = [0, 0, 0]; g.step(5, false); // the 9th loop, on the last eraser
    s.pos = [19.5, 1.6 + 0.8, 7]; s.vel = [0, 0, 0]; g.step(30, false);
    g.hold('ArrowRight', true); g.press('Space'); g.hold('Space', true); g.step(38, false); g.hold('Space', false);
    for (let i = 0; i < 400 && g.scene === 'play'; i++) g.step(1, false);
    g.hold('ArrowRight', false); g.step(1);
    return g.scene;
  }, ninth);
  expect(scene).toBe('clear');
  await expect(page.getByText('Out of the drawer!')).toBeVisible();
  expect(errors).toEqual([]);
});
