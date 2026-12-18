# Band Together: milestone 1, movement test room

Source: the Band Together predevelopment plan (working draft 0.1, 18 Dec 2026), page 2
(movement and the stage table) and page 4 (milestone 1).

## Engine decision

**Web: Vite + TypeScript + three.js 0.186.1**, the versions this toolkit pins, with the ball
physics written by hand in `src/game/rules.ts` and no physics library (no Rapier).

- The plan targets a 3D desktop browser game, so a web stack ships it as-is (itch.io, one HTML
  file) with no export step.
- The plan's numbers are exact (rise 1.2 / 2.1 / 3.4, a 0.6 s full charge). Scripted
  ball-vs-box physics hits them to within 0.01 and repeats exactly every time. A general
  physics engine adds solver drift and makes the jump harder to pin.
- The toolkit's web checks (Vitest, Playwright, headless screenshots) work out of the box.
- Revisit if later levels need moving or stacked physics props (the Workshop's "moving tools").
  Rapier can be added then without touching the ball rules.

## How to play it

```
npm ci            # once
npm run dev       # play at the address Vite prints
npm test          # unit tests, then the browser tests on the single-file build
```

Controls: WASD or arrows roll; hold Space to squash and let go to jump (tap = hop, 0.6 s =
full); T switches tap-to-charge; 1 / 2 / 3 swap between the three sizes (a stand-in until
pickups exist in milestone 2); R goes back to the start; P pauses; M mutes.

On a phone or tablet (shown on the first touch): drag anywhere on the left side for a
floating joystick, and hold the yellow JUMP button to charge (same tap/hold timing). The round
buttons along the top are 1 / 2 / 3, R and pause. Sideways works best: upright, the camera
widens its view, but the room's sides get cut off.

## What is in it

- A plain 16 x 12 room with walls, and two ledges against the back wall: the **1.6 lip** and
  the **2.7 rim**, the plan's divider and drawer-rim heights, each labelled on its face.
- The ball, with seeded "rubber band" stripes so you can see it roll. The camera stays at a
  fixed elevated angle and follows the ball. The front wall is not drawn so it can't hide the
  ball, but it still blocks.
- The charged jump, with squash while charging, a charge ring that fills and turns green at
  full, coyote time and a short buffer for a release just before landing.
- Midair steering, a contact shadow that shrinks and fades with height, a landing squash, and
  bounces that die fast (impacts under 2.5 u/s stop dead).
- A readout of the last jump's measured rise and charge, for the milestone gate.
- Placeholder sound blips (jump and land).

## Tuning

Every value is in `data/config.json`. Each one says `source: plan` (from the PDF) or
`source: guess` (my starting value, to tune by feel). The **guesses** are gravity 30, hop =
35% of max rise, top speed 5, accel 28, brake 14, air control 0.55, 40% speed while charging,
floor bounce 0.35, walls 0.3, the no-bounce cutoff 2.5, coyote 0.1 s, buffer 0.15 s, the room
size and ledge footprints, and the camera.

## Milestone 1 gate ("ten repeated full jumps land at consistent heights and the ball settles")

Checked by `tests/unit/rules.test.ts` and `tests/integration/boot.spec.ts`:

- Full charge rises 1.20 / 2.10 / 3.40 for the three stages (within 0.01).
- Ten full jumps in a row vary by less than 0.005, and the ball settles between each.
- Springer's full jump settles within 1 s of landing.
- Scrapper can't climb the 1.6 lip; Hopper and Springer can. Only Springer clears the 2.7 rim.

The feel of it (whether the hop is too small, the air too floaty or the bounce too dead) still
needs a person to play it.

Screenshots: `production/qa/evidence/movement-prototype/`.
