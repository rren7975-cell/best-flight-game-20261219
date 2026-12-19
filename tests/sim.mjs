// Headless checks of Neon Mach's pure logic (game/src/logic.js):
// projection, swept ring/obstacle/orb collision, combo scoring,
// difficulty curve, spawn reachability — plus a bot flight simulation
// proving a decent pilot survives minutes while a random one dies fast.
import {
  WORLD, SHIPS, MISSIONS, rng, clamp, project, ringResult, obstacleHit,
  orbCollected, difficulty, speedAt, ringGapAt, ringRadiusAt,
  obstacleChanceAt, comboMult, scoreFor, timeScale, nextRingCenter,
} from '../game/src/logic.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log('FAIL:', name); } };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- projection ---
const c = project(0, 0, 10, 1280, 720);
ok(near(c.sx, 640), 'center projects to screen center x');
ok(project(5, 0, 10, 1280, 720).sx > 640, 'right is right');
ok(project(0, 5, 10, 1280, 720).sy < c.sy, 'up is up');
ok(project(0, 0, 5, 1280, 720).scale > project(0, 0, 50, 1280, 720).scale, 'nearer is bigger');
ok(project(3, 0, 100, 1280, 720).sx < project(3, 0, 10, 1280, 720).sx, 'perspective converges');

// --- ring collision (swept plane crossing) ---
const ring = { x: 1, y: 1, r: 2.7 };
ok(ringResult(5, 3, 1, 1, ring, 0.5) === null, 'no crossing, no result');
ok(ringResult(0.4, -0.6, 1, 1, ring, 0.5) === 'perfect', 'dead center is perfect');
ok(ringResult(0.4, -0.6, 2.6, 1, ring, 0.5) === 'pass', 'inside rim passes');
ok(ringResult(0.4, -0.6, 3.55, 1, ring, 0.5) === 'hit', 'clipping rim hits');
ok(ringResult(0.4, -0.6, 4.6, 1, ring, 0.5) === 'graze', 'just outside grazes');
ok(ringResult(0.4, -0.6, 8, 1, ring, 0.5) === 'miss', 'far outside misses');
// fast frame cannot tunnel: huge z step still resolves exactly once
ok(ringResult(30, -30, 1, 1, ring, 0.5) === 'perfect', 'swept test survives huge dt');

// --- obstacle / orb ---
ok(obstacleHit(1, -1, 0.3, 0, { x: 0, y: 0, r: 1 }, 0.5), 'obstacle head-on hits');
ok(!obstacleHit(1, -1, 3, 0, { x: 0, y: 0, r: 1 }, 0.5), 'obstacle dodged');
ok(!obstacleHit(5, 3, 0, 0, { x: 0, y: 0, r: 1 }, 0.5), 'obstacle not yet crossed');
ok(orbCollected(1, -1, 0.9, 0, { x: 0, y: 0, r: 0.62 }, 0.5), 'orb magnet collects');
ok(!orbCollected(1, -1, 3, 0, { x: 0, y: 0, r: 0.62 }, 0.5), 'orb missed when far');

// --- scoring / combo ---
ok(comboMult(0) === 1 && comboMult(3) === 1, 'combo starts at 1x');
ok(comboMult(4) === 1.5 && comboMult(8) === 2, 'combo tiers step +0.5x / 4');
ok(comboMult(999) === 5, 'combo caps at 5x');
ok(scoreFor('perfect', 0) === 300 && scoreFor('pass', 0) === 150, 'base ring points');
ok(scoreFor('perfect', 8) === 600, 'combo multiplies ring points');
ok(scoreFor('pass', 0, true) === 225, 'boost pays 1.5x');
ok(scoreFor('graze', 0) === 60 && scoreFor('orb', 0) === 50, 'graze/orb points');
ok(timeScale(true, 0.5) === 0.32 && timeScale(true, 0) === 1 && timeScale(false, 1) === 1, 'slow-mo scale gated by charge');

// --- difficulty curve ---
ok(difficulty(0) === 0 && difficulty(600) > 0.99, 'difficulty saturates');
ok(speedAt(0) === 26 && speedAt(600) > 57 && speedAt(600) < 59, 'speed ramps 26 -> ~58');
ok(speedAt(60, true) > speedAt(60) * 1.4, 'boost is faster');
ok(ringGapAt(0) > ringGapAt(300), 'rings get denser');
ok(ringRadiusAt(0) > ringRadiusAt(300) && ringRadiusAt(300) >= 2.3, 'rings shrink but stay fair');
ok(obstacleChanceAt(300) > obstacleChanceAt(0), 'more hazards late');
// reaction window: time between rings stays >= 0.45s even at max speed
ok(ringGapAt(600) / speedAt(600) >= 0.45, 'late-game reaction window is human');

// --- spawn reachability: consecutive centers within steering reach ---
{
  const rand = rng(99);
  let prev = { x: 0, y: 0.4 }, maxStep = 0, inBounds = true;
  for (let i = 0; i < 5000; i++) {
    const t = i * 0.12;
    const nxt = nextRingCenter(rand, prev, t);
    maxStep = Math.max(maxStep, Math.hypot(nxt.x - prev.x, nxt.y - prev.y));
    if (Math.abs(nxt.x) > WORLD.x || nxt.y < WORLD.yMin || nxt.y > WORLD.yMax) inBounds = false;
    prev = nxt;
  }
  ok(inBounds, 'ring centers stay in world bounds');
  // slowest ship turn 13.5 u/s; tightest gap time ~0.52s -> reach ~7u
  ok(maxStep < 7.2, `ring steps reachable (max ${maxStep.toFixed(2)}u)`);
}

// --- ships & missions sanity ---
ok(SHIPS.length === 4 && SHIPS[0].unlock === 0, 'four ships, starter unlocked');
ok(SHIPS.some(s => s.id === 'paper' && s.unlock > 0), 'Paper Wing is an unlock');
ok(SHIPS.every((s, i) => i === 0 || s.unlock > SHIPS[i - 1].unlock), 'unlocks ascend');
ok(MISSIONS.length === 8, 'eight missions');
ok(MISSIONS.every(m => m.test({ rings: 99, bestCombo: 99, perfects: 99, orbs: 99, distance: 99999, score: 99999, hits: 0, nearMisses: 99 })), 'missions all achievable');

// --- bot flight: steer toward next ring, dodge nothing else ---
function botFlight(seed, skill, seconds = 180) {
  const rand = rng(seed);
  const shipDef = SHIPS[0];
  let px = 0, py = 0.4, vx = 0, vy = 0, hull = shipDef.hull, combo = 0, rings = 0, score = 0;
  let center = { x: 0, y: 0.4 }, ringZ = 55, t = 0;
  const dt = 1 / 60;
  while (t < seconds && hull > 0) {
    t += dt;
    const speed = speedAt(t);
    // aim at ring center with skill-scaled noise + reaction lag
    const tx = center.x + Math.sin(t * 2.1 + seed) * (1 - skill) * 2.4;
    const ty = center.y + Math.cos(t * 1.7 + seed) * (1 - skill) * 1.8;
    // PD controller: desired velocity proportional to offset, capped by skill
    const dvx = clamp((tx - px) * 2.4, -shipDef.turn, shipDef.turn) * (0.45 + skill * 0.55);
    const dvy = clamp((ty - py) * 2.4, -shipDef.turn, shipDef.turn) * (0.45 + skill * 0.55);
    vx += clamp(dvx - vx, -shipDef.turn * 3.4 * dt, shipDef.turn * 3.4 * dt);
    vy += clamp(dvy - vy, -shipDef.turn * 3.0 * dt, shipDef.turn * 3.0 * dt);
    px = clamp(px + vx * dt, -WORLD.x, WORLD.x);
    py = clamp(py + vy * dt, WORLD.yMin, WORLD.yMax);
    const prev = ringZ; ringZ -= speed * dt;
    const res = ringResult(prev, ringZ, px, py, { x: center.x, y: center.y, r: ringRadiusAt(t) }, shipDef.radius);
    if (res) {
      if (res === 'perfect' || res === 'pass') { combo++; rings++; score += scoreFor(res, combo); }
      else if (res === 'hit') { hull--; combo = 0; }
      else combo = 0;
      center = nextRingCenter(rand, center, t);
      ringZ += ringGapAt(t);
    }
  }
  return { t, rings, score, hull };
}
const good = [1, 2, 3, 4, 5].map(s => botFlight(s, 0.92));
const weak = [1, 2, 3, 4, 5].map(s => botFlight(s, 0.35));
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`bot skilled : survived ${avg(good.map(g => g.t)).toFixed(0)}s, rings ${avg(good.map(g => g.rings)).toFixed(1)}, score ${avg(good.map(g => g.score)).toFixed(0)}`);
console.log(`bot weak    : survived ${avg(weak.map(g => g.t)).toFixed(0)}s, rings ${avg(weak.map(g => g.rings)).toFixed(1)}, score ${avg(weak.map(g => g.score)).toFixed(0)}`);
ok(avg(good.map(g => g.rings)) > 25, 'skilled pilot threads many rings');
ok(avg(good.map(g => g.score)) > avg(weak.map(g => g.score)) * 2, 'skill is rewarded');
ok(avg(weak.map(g => g.t)) < 180, 'weak pilot eventually crashes (game ends)');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('LOGIC GATE: PASS');
