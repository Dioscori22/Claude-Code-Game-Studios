// Playwright: the touch controls on an emulated iPhone, driven by real touch-type pointer events.
import { expect, test, devices } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const { defaultBrowserType: _unused, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, viewport: { width: 844, height: 390 } });

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;
type BallState = { pos: number[]; jumps: number; lastRise: number };

test('on a phone, a tap starts, the stick rolls and holding JUMP charges a full jump', async ({ page }) => {
  await page.goto(build('manual=1&level=test'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await expect(page.getByText('JUMP', { exact: true })).toBeVisible();
  const result = await page.evaluate(() => {
    const g = window.game!;
    const fire = (el: Element, type: string, x: number, y: number, id: number) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
    const jump = [...document.querySelectorAll('div')].find(d => d.textContent === 'JUMP')!;
    const pad = jump.parentElement!.firstElementChild!;
    fire(pad, 'pointerdown', 150, 250, 1); g.step(1, false); fire(pad, 'pointerup', 150, 250, 1);
    const scene = g.scene;
    const p0 = (g.state as BallState).pos.slice();
    fire(pad, 'pointerdown', 150, 250, 2); fire(pad, 'pointermove', 90, 250, 2); // full push left
    g.step(30, false);
    fire(pad, 'pointerup', 90, 250, 2);
    const p1 = (g.state as BallState).pos.slice();
    g.step(60, false);
    fire(jump, 'pointerdown', 780, 330, 3); g.step(40, false); fire(jump, 'pointerup', 780, 330, 3);
    g.step(60, false);
    const s = g.state as BallState;
    return { scene, dx: p1[0] - p0[0], jumps: s.jumps, rise: s.lastRise };
  });
  expect(result.scene).toBe('play');
  expect(result.dx).toBeLessThan(-1);
  expect(result.jumps).toBe(1);
  expect(result.rise).toBeCloseTo(1.2, 2);
});
