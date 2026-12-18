// Playwright: the plan's milestone 4 check, "finish a silent run to verify that visual cues carry
// the instructions". No audio is ever started here; every instruction must show on screen.
import { expect, test } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;
const cfg = JSON.parse(readFileSync('data/config.json', 'utf8'));
type S = { pos: number[]; vel: number[]; bands: number; stage: number };

test('with no sound, the screen says what to do at each step of the drawer', async ({ page }) => {
  await page.goto(build('manual=1'));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await expect(page.getByText('Get out of the drawer.')).toBeVisible();
  await page.evaluate(() => { window.game!.press('Enter'); window.game!.step(2); });
  await expect(page.getByText('Roll over the rubber bands to wind them on')).toBeVisible();

  // At the divider as a Scrapper: the marker says it is too high and what size it needs.
  await page.evaluate(() => { const g = window.game!, s = g.state as S; s.pos = [10.5, 0.5, 5]; s.vel = [0, 0, 0]; g.step(5); });
  await expect(page.getByText('Too high: need Hopper (4 bands)')).toBeVisible();

  // Four loops later, the same spot says to jump, and the charge prompt shows.
  await page.evaluate((P: { x: number; z: number }[]) => {
    const g = window.game!, s = g.state as S;
    for (let i = 0; i < 4; i++) { s.pos = [P[i].x, 0.5, P[i].z]; s.vel = [0, 0, 0]; g.step(3, false); }
    s.pos = [10.5, 0.65, 5]; s.vel = [0, 0, 0]; g.step(30);
  }, cfg.levels.drawer.pickups);
  expect(await page.evaluate(() => (window.game!.state as S).stage)).toBe(1);
  await expect(page.getByText('Charge and jump!')).toBeVisible();
  await expect(page.getByText(/Hold Space to squash, let go to jump higher/)).toBeVisible();

  // After a charged jump, the prompt has done its job and goes away.
  await page.evaluate(() => { const g = window.game!; g.press('Space'); g.hold('Space', true); g.step(40, false); g.hold('Space', false); g.step(60); });
  await expect(page.getByText(/let go to jump higher/)).toHaveCount(0);
});
