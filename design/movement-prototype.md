# Band Together: milestones 1 to 4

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
full); T switches tap-to-charge; R goes back to the last safe pad (bands kept); N twice in 2 s
restarts the room with all 12 loops; P pauses; M mutes.

On a phone or tablet (shown on the first touch): drag anywhere on the left side for a
floating joystick, and hold the yellow JUMP button to charge (same tap/hold timing). The round
buttons along the top are R, restart (tap twice) and pause. Sideways works best: upright, the camera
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

## Milestone 2: growth

- 12 loops lying flat and still on their surfaces (Trent asked for static, not floating), in a
  guessed layout that milestone 3 moves into the drawer: 4 on
  the floor leading to the lip, 5 on top of the lip, and 3 as a floor detour standing in for
  the bonus pocket. Each one is a separate pickup and counts once.
- The ball grows only at 4 bands (Hopper: size 1.3, rise 2.1) and 9 bands (Springer: size 1.6,
  rise 3.4). Each pickup winds a visible band onto the ball and plays a soft pluck. A threshold
  plays a chord, widens the ball with a little pop and shows the new stage name.
- The HUD shows the count out of 12 and how many more are needed for the next size.
- Safe pads at the start, on the lip and on the rim. R and a fall out of the world both return
  to the last pad stood on, with bands kept and taken loops still gone. The full restart
  restores all 12 loops.
- Checked by tests: each threshold, the count/size/loops agreeing after every pickup, a full
  jump after each threshold reaching the new rise, R keeping bands, the restart, and growing
  against a wall.

## Milestone 3: the junk drawer (the default level)

The test room is still there at `?level=test`. The drawer follows plan page 3, built from
simple shapes. The heights are the plan's. The positions and sizes are guesses fitted to its
route sketch.

- **Start**, top left, beside the open lane that runs straight to the **divider** (the shelf's
  1.6 face). A new player can roll there first and find they can't climb it.
- **Pencil tray** (yellow walls 1.4 high, so a Scrapper can't hop them): loop 1 is in the
  rolling path, loops 2 and 3 are round the bend, and loop 4 is at the return to the divider.
  Every gap is 2.0 or wider, so the biggest ball (1.6) fits.
- **Clip pocket**, the bonus: 3 loops behind a 2.0 opening, open at every size.
- **Eraser shelf** at 1.6: a safe pad above the lip, then 5 loops on a zigzag of erasers. The
  erasers are only 0.3 high and stop 1.8 short of the rim, because a Hopper on a taller or
  closer eraser could catch the rim's edge.
- **Rim** at 4.3 (2.7 above the shelf), with the ruler lying across it. A Springer's full jump
  clears it with 0.7 to spare. Rolling onto the **desktop** shows the clear screen with time,
  bands and resets, and offers to play again.
- Falls: off the shelf lands on the drawer floor, and a Hopper can jump back up. Off the rim
  lands on the shelf, and a Springer can jump back up. The plan's return ramp isn't needed
  here, because every drop lands somewhere you can climb out of.
- Checked by `tests/unit/drawer.test.ts`: the layout counts, both ledge gates, walking the
  tray route as a Scrapper and as the biggest ball, hopping onto all 5 erasers, the clip pocket
  at every size, both falls, and the leap onto the desktop clearing the level.

## Milestone 4: feedback

- **Desk objects** (`src/props.ts`, look only, over the same physics boxes): stacked pencils
  with tips, ferrules and erasers as the tray walls; pink erasers with paper sleeves; black
  binder-clip jaws with wire handles for the clip pocket; wood-grain drawer, shelf, rim and
  desk; the ruler; a coffee mug and sticky notes.
- **Sound** (`src/sfx.ts`, synthesised, no files): a plucked-string twang per band (rising
  with the count), a rubbery boing for jumps that grows with charge, a landing thud, a click
  when the charge is full, the growth chord and a clear fanfare. Mute with M or the touch
  button; it's remembered.
- **Cues for a silent run:** a hint line ("Roll over the rubber bands…" until the first band,
  then "Hold Space/JUMP to squash…" if there's no charged jump after 12 s or near a ledge). A
  marker over the nearest gate ledge turns red ("Too high: need Hopper (4 bands)") or green
  ("Charge and jump!"). The charge ring turns green at full charge.
- **Silent run checked** by `tests/integration/silent-run.spec.ts`, which never starts audio
  and checks each cue appears and the charge prompt goes away after a charged jump.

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
