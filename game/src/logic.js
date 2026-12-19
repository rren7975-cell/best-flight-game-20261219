// Neon Mach — pure game logic. No DOM, no canvas, no Math.random:
// every function is deterministic in its inputs so tests/sim.mjs can
// exercise projection, collision, scoring and difficulty headlessly.

export const WORLD = { x: 9, yMin: -4.6, yMax: 5.2, near: 2.2, far: 120 };

export const SHIPS = [
  { id: 'dart', name: 'Coast Dart', unlock: 0, turn: 15.5, radius: 0.52, hull: 3,
    slowmo: 1.0, color: '#22d3ee', accent: '#f0abfc',
    blurb: 'Balanced trainer. Forgiving hull, honest steering.' },
  { id: 'paper', name: 'Paper Wing', unlock: 3000, turn: 18.5, radius: 0.42, hull: 3,
    slowmo: 1.35, color: '#fef9c3', accent: '#38bdf8',
    blurb: 'A folded letter that refused to land. Tiny, floaty, long slow-mo.' },
  { id: 'wedge', name: 'Sunset Wedge', unlock: 8000, turn: 13.5, radius: 0.6, hull: 4,
    slowmo: 0.9, color: '#fb7185', accent: '#fbbf24',
    blurb: 'Heavy interceptor. Extra hull plate, wider shoulders.' },
  { id: 'phantom', name: 'Neon Phantom', unlock: 18000, turn: 20, radius: 0.46, hull: 3,
    slowmo: 1.6, color: '#a78bfa', accent: '#34d399',
    blurb: 'Prototype ghost. Fastest hands on the coast, longest time-dilation.' },
];

export const MISSIONS = [
  { id: 'rings10', name: 'Gate Runner', desc: 'Thread 10 rings in one flight', test: s => s.rings >= 10 },
  { id: 'combo8', name: 'Centered', desc: 'Reach an 8-ring combo', test: s => s.bestCombo >= 8 },
  { id: 'perfect5', name: 'Dead Center', desc: '5 perfect (centered) rings', test: s => s.perfects >= 5 },
  { id: 'orbs3', name: 'Time Thief', desc: 'Collect 3 slow-mo orbs', test: s => s.orbs >= 3 },
  { id: 'dist1500', name: 'Coastline', desc: 'Fly 1,500 m in one flight', test: s => s.distance >= 1500 },
  { id: 'score6000', name: 'Mach Six', desc: 'Score 6,000 in one flight', test: s => s.score >= 6000 },
  { id: 'untouched', name: 'Untouched', desc: 'Score 2,500 without hull damage', test: s => s.score >= 2500 && s.hits === 0 },
  { id: 'nearmiss5', name: 'Threadbare', desc: '5 near-miss grazes', test: s => s.nearMisses >= 5 },
];

/** Deterministic RNG (mulberry32) so spawns and tests are reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Perspective projection. Camera looks down +Z; world x right, y up.
 * Returns screen px + scale (px per world unit at that depth).
 */
export function project(x, y, z, w, h, camX = 0, camY = 0) {
  const f = h * 0.92;
  const zz = Math.max(z, 0.001);
  const s = f / zz;
  return { sx: w / 2 + (x - camX) * s, sy: h * 0.54 - (y - camY) * s, scale: s };
}

/**
 * Swept ring test: the ring plane crossed the player between prevZ and z
 * (both are ring distances, shrinking as it approaches; crossing = <= 0).
 * Returns 'perfect' | 'pass' | 'graze' | 'hit' | 'miss' | null (no crossing).
 */
export function ringResult(prevZ, z, px, py, ring, playerR) {
  if (!(prevZ > 0 && z <= 0)) return null;
  const d = Math.hypot(px - ring.x, py - ring.y);
  if (d <= ring.r * 0.34) return 'perfect';
  if (d + playerR <= ring.r) return 'pass';
  if (d <= ring.r + playerR * 0.55) return 'hit';      // clipped the rim
  if (d <= ring.r + playerR * 2.4) return 'graze';     // near-miss outside
  return 'miss';
}

/** Swept obstacle (sphere/pylon head) test at plane crossing. */
export function obstacleHit(prevZ, z, px, py, o, playerR) {
  if (!(prevZ > 0 && z <= 0)) return false;
  return Math.hypot(px - o.x, py - o.y) <= o.r + playerR * 0.8;
}

export function orbCollected(prevZ, z, px, py, o, playerR) {
  if (!(prevZ > 0 && z <= 0)) return false;
  return Math.hypot(px - o.x, py - o.y) <= o.r + playerR + 0.35;
}

/** Difficulty 0..1, saturating; speed in world-units/sec. */
export function difficulty(t) { return 1 - Math.exp(-t / 42); }
export function speedAt(t, boost = false) {
  const base = lerp(26, 58, Math.pow(difficulty(t), 0.75));
  return boost ? base * 1.45 : base;
}
export function ringGapAt(t) { return lerp(46, 30, difficulty(t)); }       // z-units between rings
export function ringRadiusAt(t) { return lerp(3.1, 2.35, difficulty(t)); }
export function obstacleChanceAt(t) { return lerp(0.35, 0.95, difficulty(t)); } // expected per gap

/** Combo multiplier tiers: 1x, then +0.5x every 4 combo, capped at 5x. */
export function comboMult(combo) {
  return Math.min(5, 1 + Math.floor(combo / 4) * 0.5);
}

const BASE = { perfect: 300, pass: 150, graze: 60, orb: 50 };
export function scoreFor(kind, combo, boosting = false) {
  const base = BASE[kind] ?? 0;
  return Math.round(base * comboMult(combo) * (boosting ? 1.5 : 1));
}

/** Slow-mo time scale: eases toward 0.32 while held with charge. */
export function timeScale(active, charge) {
  return active && charge > 0 ? 0.32 : 1;
}

/** Next ring center: reachable from the previous one (bounded step). */
export function nextRingCenter(rand, prev, t) {
  const step = lerp(4.2, 5.6, difficulty(t));
  const x = clamp(prev.x + (rand() * 2 - 1) * step, -WORLD.x + 1.6, WORLD.x - 1.6);
  const y = clamp(prev.y + (rand() * 2 - 1) * step * 0.62, WORLD.yMin + 1.2, WORLD.yMax - 1.2);
  return { x, y };
}
