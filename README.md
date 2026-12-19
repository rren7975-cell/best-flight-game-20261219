# Neon Mach — Paper Wings over the Neon Coast

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/rren7975-cell/best-flight-game-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/rren7975-cell/best-flight-game-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

A pseudo-3D neon flight game in the browser. Thread glowing ring gates over
a synthwave coast at sunset, graze red pylons for near-miss bonuses, steal
slow-mo orbs to **bend time to ×0.32**, and earn the folded **Paper Wing**
that refused to land.

![Cover](screenshots/01-cover.jpg)

## How to play

Open `game/index.html` in any modern browser (or serve the `game/` folder).
No downloads, no network, no account — it runs from `file://`.

- **Steer:** arrow keys / WASD, or drag with mouse / finger. Your ship banks
  into turns; on-screen BOOST and SLOW-MO buttons work for touch.
- **Rings:** fly through them. Dead-center is **PERFECT** (300 pts + extra
  slow-mo charge); a clean pass is 150. Gold **BONUS ×2** rings are smaller
  and pay double. Clipping the rim costs 1 hull; missing entirely breaks
  your combo — but grazing just outside pays a 60-pt near-miss.
- **Combo:** consecutive rings raise your multiplier +0.5× every 4, up to
  ×5. The dashed gold circle marks the perfect zone on the next ring.
- **Slow-mo:** collect green ◷ orbs to charge time dilation, then **hold
  SPACE** to slow the world to ×0.32 while you thread impossible gaps.
- **Boost:** hold **SHIFT** for +45% speed and 1.5× ring points. Risk is
  the price.
- **Hazards:** red pylons and spiky mines cost 1 hull (3 total, 4 in the
  Wedge), with brief invulnerability and screen shake after each hit.
- **Progression:** lifetime score unlocks 3 extra ships in the hangar —
  **Paper Wing** (3,000; tiny, floaty, long slow-mo), **Sunset Wedge**
  (8,000; extra hull), **Neon Phantom** (18,000; fastest hands, longest
  dilation) — each with distinct turn rate, hitbox, hull and slow-mo.
- **Missions & medals:** 8 missions (Gate Runner, Dead Center, Time Thief,
  Untouched…) tracked in the hangar and awarded on the flight log.
- **Keys:** `P`/`Esc` pause (auto-pauses on blur/tab-switch), `M` mute,
  `R`/`Enter` restart. Best score, best combo, medals, ship and mute
  persist in `localStorage`.
- **Sound:** fully synthesized WebAudio — engine hum that follows speed and
  slow-mo, ring chimes that climb with your combo, orb sweeps, impact
  noise. Zero audio files.

## What's inside

- **Pseudo-3D canvas renderer:** perspective-projected rings/obstacles/orbs
  over a parallax synthwave coast — striped sun, twinkling stars, mountain
  ridge, lit skyline, neon sea grid rushing underneath, speed lines,
  particles, floating score popups, screen shake, damage flash, slow-mo
  tint and vignette. No image assets at all; every ship is drawn in code
  (the Paper Wing flutters).
- **Difficulty curve:** speed ramps 26 → 58 u/s, rings get denser and
  smaller (3.1 → 2.35 u) and hazards multiply — but the reaction window
  between rings never drops below ~0.45 s, and consecutive ring centers are
  always within steering reach (both asserted in tests).
- **Swept collision:** ring/obstacle/orb tests resolve on plane crossing
  with the previous frame's depth, so fast frames can never tunnel through
  a gate or double-count it.
- **Logic/UI split:** `game/src/logic.js` is pure (projection, collision,
  scoring, difficulty, ships, missions — no DOM); `game/src/app.js`
  renders and steers; `game/src/audio.js` synthesizes sound.

## Balance (measured, not vibes)

`tests/sim.mjs` imports the shipped logic: 42 checks over projection,
swept collision edge cases, combo tiers, the difficulty curve, spawn
reachability over 5,000 rings, ship/mission sanity — plus bot flights
(a PD-controller pilot steering for ring centers):

```
bot skilled : survived 137s, rings 201.0, score 203190
bot weak    : survived 52s, rings 53.8, score 31350
42 passed, 0 failed
LOGIC GATE: PASS
```

The bot ignores obstacles, so its scores are a ceiling, not a target —
what it proves is that ring placement is always reachable, skill is
rewarded ~6×, and weak flying still ends the run. Run it: `node tests/sim.mjs`

## Hand-in

`node main.ts` copies `game/` + `screenshots/` to `MAKEFUN_OUTPUT_DIR`
(default `/output`), writes `dossier.json` via the vendored
`vendor/makefun-game.ts` builder, and exits. It never serves or hangs.

## License

MIT — see `LICENSE`.
