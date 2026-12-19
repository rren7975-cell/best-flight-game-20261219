// Neon Mach — Paper Wings over the Neon Coast.
// Pseudo-3D canvas flight: thread neon rings over a synthwave coast,
// graze pylons, steal slow-mo orbs, keep the combo centered.
import {
  WORLD, SHIPS, MISSIONS, rng, clamp, lerp, project, ringResult, obstacleHit,
  orbCollected, difficulty, speedAt, ringGapAt, ringRadiusAt, obstacleChanceAt,
  comboMult, scoreFor, timeScale, nextRingCenter,
} from './logic.js';
import { Sound } from './audio.js';

const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const sound = new Sound();
const SAVE_KEY = 'neonMach.v1';

function loadSave() {
  const dflt = { best: 0, bestCombo: 0, total: 0, ship: 'dart', muted: false, medals: [], flights: 0 };
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return dflt;
    const s = { ...dflt, ...JSON.parse(raw) };
    for (const k of ['best', 'bestCombo', 'total', 'flights']) s[k] = Math.max(0, Math.floor(+s[k]) || 0);
    if (!SHIPS.some(sh => sh.id === s.ship)) s.ship = 'dart';
    if (!Array.isArray(s.medals)) s.medals = [];
    return s;
  } catch { return dflt; }
}
const save = loadSave();
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } }
sound.setMuted(save.muted);

let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
}
window.addEventListener('resize', resize); resize();

const ship = () => SHIPS.find(s => s.id === save.ship) || SHIPS[0];
const unlocked = s => save.total >= s.unlock;

// ---------- scenery (pre-generated, parallax) ----------
const sceneRand = rng(20261219);
const stars = Array.from({ length: 170 }, () => ({ x: sceneRand(), y: sceneRand() * 0.52, r: 0.6 + sceneRand() * 1.7, tw: sceneRand() * 6.28 }));
const skyline = Array.from({ length: 46 }, (_, i) => ({
  x: i / 46, w: 0.012 + sceneRand() * 0.02, h: 0.05 + sceneRand() * 0.17,
  win: Array.from({ length: 14 }, () => [sceneRand(), sceneRand(), sceneRand() > 0.35]),
}));
const ridge = Array.from({ length: 25 }, (_, i) => ({ x: i / 24, y: 0.1 + Math.abs(Math.sin(i * 1.7)) * 0.13 + sceneRand() * 0.05 }));

// ---------- game state ----------
const G = {
  mode: 'title', t: 0, runT: 0, dist: 0, score: 0, combo: 0, bestCombo: 0,
  rings: 0, perfects: 0, orbs: 0, nearMisses: 0, hits: 0, hull: 3,
  px: 0, py: 0.4, vx: 0, vy: 0, bank: 0, charge: 0.55, slowmo: false, boost: false,
  invuln: 0, shake: 0, flash: 0, slowmoFx: 0, overAt: 0, newBest: false, newMedals: [],
  ringsArr: [], obstacles: [], orbsArr: [], particles: [], popups: [], trail: [],
  nextRingZ: 60, lastCenter: { x: 0, y: 0.4 }, rand: rng(7), seed: 7,
};
const keys = new Set();
let pointer = null; // {x,y} in world coords while steering

function resetRun(seed = (Math.random() * 1e9) | 0) {
  G.seed = seed; G.rand = rng(seed);
  Object.assign(G, {
    runT: 0, dist: 0, score: 0, combo: 0, bestCombo: 0, rings: 0, perfects: 0,
    orbs: 0, nearMisses: 0, hits: 0, hull: ship().hull, px: 0, py: 0.4, vx: 0, vy: 0,
    charge: 0.55, slowmo: false, boost: false, invuln: 0, shake: 0, flash: 0,
    ringsArr: [], obstacles: [], orbsArr: [], particles: [], popups: [], trail: [],
    nextRingZ: 55, lastCenter: { x: 0, y: 0.4 }, newBest: false, newMedals: [],
  });
  spawnAhead();
}
function spawnAhead() {
  while (G.nextRingZ < WORLD.far + ringGapAt(G.runT)) {
    const c = nextRingCenter(G.rand, G.lastCenter, G.runT);
    G.lastCenter = c;
    const bonus = G.rand() < 0.14;
    G.ringsArr.push({ x: c.x, y: c.y, z: G.nextRingZ, r: ringRadiusAt(G.runT) * (bonus ? 0.82 : 1), bonus, passed: false, hue: bonus ? 48 : 187 + G.rand() * 130 });
    // Obstacles between rings, never inside the ring's safe disc.
    const nObs = Math.floor(obstacleChanceAt(G.runT) + (G.rand() < (obstacleChanceAt(G.runT) % 1) ? 1 : 0));
    for (let i = 0; i < nObs; i++) {
      let ox = 0, oy = 0, tries = 0;
      do {
        ox = (G.rand() * 2 - 1) * (WORLD.x - 0.8);
        oy = lerp(WORLD.yMin + 0.7, WORLD.yMax - 0.7, G.rand());
        tries++;
      } while (Math.hypot(ox - c.x, oy - c.y) < 4.4 && tries < 8);
      G.obstacles.push({ x: ox, y: oy, z: G.nextRingZ - ringGapAt(G.runT) * (0.35 + G.rand() * 0.3), r: 0.85 + G.rand() * 0.75, kind: G.rand() < 0.5 ? 'pylon' : 'mine', spin: G.rand() * 6.28 });
    }
    if (G.rand() < 0.3) {
      G.orbsArr.push({ x: clamp(c.x + (G.rand() * 2 - 1) * 3.4, -WORLD.x + 1, WORLD.x - 1), y: clamp(c.y + (G.rand() * 2 - 1) * 2.2, WORLD.yMin + 1, WORLD.yMax - 1), z: G.nextRingZ - ringGapAt(G.runT) * 0.55, r: 0.62 });
    }
    G.nextRingZ += ringGapAt(G.runT) * (0.92 + G.rand() * 0.2);
  }
}

// ---------- fx helpers ----------
function burst(x, y, color, n = 26, power = 1) {
  for (let i = 0; i < n && G.particles.length < 340; i++) {
    const a = Math.random() * 6.283, sp = (60 + Math.random() * 260) * power;
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.55 + Math.random() * 0.5, max: 1, color, r: 1.5 + Math.random() * 2.6 });
  }
}
function popup(text, color = '#fff', big = false) {
  G.popups.push({ text, color, big, life: 1.15, yOff: 0 });
  if (G.popups.length > 5) G.popups.shift();
}
function addScore(kind) {
  const pts = scoreFor(kind, G.combo, G.boost);
  G.score += pts;
  return pts;
}

// ---------- run flow ----------
function startRun() {
  sound.unlock(); sound.ui();
  resetRun();
  G.mode = 'playing';
  showOverlay(null);
  $('hud').classList.remove('hidden');
}
function endRun() {
  G.mode = 'over'; G.overAt = performance.now();
  sound.engineOff(); sound.gameOver();
  save.flights++;
  save.total += G.score;
  save.bestCombo = Math.max(save.bestCombo, G.bestCombo);
  G.newBest = G.score > save.best;
  if (G.newBest) save.best = G.score;
  const stats = { rings: G.rings, bestCombo: G.bestCombo, perfects: G.perfects, orbs: G.orbs, distance: G.dist, score: G.score, hits: G.hits, nearMisses: G.nearMisses };
  G.newMedals = MISSIONS.filter(m => !save.medals.includes(m.id) && m.test(stats));
  for (const m of G.newMedals) save.medals.push(m.id);
  const newly = SHIPS.filter(s => s.unlock > 0 && save.total - G.score < s.unlock && save.total >= s.unlock);
  if (newly.length) { sound.unlockShip(); G.newMedals.push(...newly.map(s => ({ name: 'Ship unlocked: ' + s.name, desc: s.blurb }))); }
  persist();
  $('over-stats').innerHTML =
    `<div class="stat"><b>${G.score.toLocaleString()}</b><span>score${G.newBest ? ' · NEW BEST!' : ''}</span></div>` +
    `<div class="stat"><b>${G.rings}</b><span>rings (${G.perfects} perfect)</span></div>` +
    `<div class="stat"><b>×${comboMult(G.bestCombo).toFixed(1)}</b><span>best combo ${G.bestCombo}</span></div>` +
    `<div class="stat"><b>${Math.round(G.dist)} m</b><span>distance · ${G.orbs} orbs · ${G.nearMisses} grazes</span></div>`;
  $('over-medals').innerHTML = G.newMedals.length
    ? G.newMedals.map(m => `<div class="medal">🏅 <b>${m.name}</b> — ${m.desc}</div>`).join('') : '';
  $('over-title').textContent = G.hull <= 0 ? 'HULL BREACH' : 'FLIGHT LOGGED';
  showOverlay('over');
  $('hud').classList.add('hidden');
}
function damage(why) {
  if (G.invuln > 0 || G.mode !== 'playing') return;
  G.hits++; G.hull--; G.combo = 0; G.invuln = 1.4; G.shake = 14; G.flash = 0.55;
  sound.hit();
  const p = project(G.px, G.py, 6, W, H, G.px * 0.35, G.py * 0.3);
  burst(p.sx, p.sy, '#fb7185', 34, 1.3);
  popup(why === 'rim' ? 'RIM CLIP! HULL -1' : 'IMPACT! HULL -1', '#fda4af', true);
  if (G.hull <= 0) { G.shake = 22; setTimeout(endRun, 650); G.mode = 'dying'; }
}
function setPaused(on) {
  if (on && G.mode === 'playing') { G.mode = 'paused'; sound.engineOff(); showOverlay('pause'); }
  else if (!on && G.mode === 'paused') { G.mode = 'playing'; showOverlay(null); }
}
function showOverlay(name) {
  for (const id of ['title', 'hangar', 'help', 'pause', 'over']) $(id).classList.toggle('hidden', id !== name);
  if (name === 'title') refreshTitle();
  if (name === 'hangar') refreshHangar();
}
function refreshTitle() {
  $('title-best').textContent = save.best
    ? `Best ${save.best.toLocaleString()} · best combo ${save.bestCombo} · ${save.flights} flights · ${save.medals.length}/${MISSIONS.length} medals`
    : 'First flight? Thread the rings. Stay centered. Steal time.';
  $('btn-mute').textContent = save.muted ? '🔇 Sound off (M)' : '🔊 Sound on (M)';
  $('title-ship').textContent = `Flying: ${ship().name}`;
}
function refreshHangar() {
  $('hangar-total').textContent = `Lifetime score ${save.total.toLocaleString()} — ships unlock as it grows.`;
  $('ship-grid').innerHTML = SHIPS.map(s => {
    const un = unlocked(s), sel = save.ship === s.id;
    return `<button class="ship-card${sel ? ' sel' : ''}${un ? '' : ' locked'}" data-ship="${s.id}" ${un ? '' : 'disabled'}>
      <canvas width="150" height="86" data-ship-art="${s.id}"></canvas>
      <b style="color:${s.color}">${s.name}</b>
      <span>${un ? s.blurb : `🔒 Unlock at ${s.unlock.toLocaleString()} lifetime`}</span>
      <span class="ship-stats">turn ${s.turn} · hull ${s.hull} · slow-mo ×${s.slowmo}</span>
      ${sel ? '<span class="sel-tag">SELECTED</span>' : ''}</button>`;
  }).join('');
  document.querySelectorAll('[data-ship-art]').forEach(cv => {
    const s = SHIPS.find(x => x.id === cv.dataset.shipArt);
    drawShip(cv.getContext('2d'), 75, 45, 0.88, s, 0, 1.2, true);
  });
  document.querySelectorAll('.ship-card:not(.locked)').forEach(el =>
    el.addEventListener('click', () => { save.ship = el.dataset.ship; persist(); sound.unlock(); sound.ui(); refreshHangar(); }));
  $('medal-list').innerHTML = MISSIONS.map(m =>
    `<div class="medal ${save.medals.includes(m.id) ? 'got' : 'todo'}">${save.medals.includes(m.id) ? '🏅' : '○'} <b>${m.name}</b> — ${m.desc}</div>`).join('');
}

// ---------- update ----------
function update(dt) {
  G.t += dt;
  // particles/popups always animate (screen space)
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; p.life -= dt; }
  G.particles = G.particles.filter(p => p.life > 0);
  for (const p of G.popups) { p.life -= dt; p.yOff += 44 * dt; }
  G.popups = G.popups.filter(p => p.life > 0);
  G.shake = Math.max(0, G.shake - dt * 42);
  G.flash = Math.max(0, G.flash - dt * 1.6);
  if (G.mode !== 'playing' && G.mode !== 'dying') return;

  const wantSlow = (keys.has(' ') || keys.has('slowmo')) && G.charge > 0.01 && G.mode === 'playing';
  if (wantSlow !== G.slowmo) { G.slowmo = wantSlow; sound.slowmo(wantSlow); }
  G.boost = (keys.has('shift') || keys.has('boost')) && !G.slowmo && G.mode === 'playing';
  const ts = timeScale(G.slowmo, G.charge);
  G.slowmoFx = clamp(G.slowmoFx + ((G.slowmo ? 1 : 0) - G.slowmoFx) * dt * 7, 0, 1);
  if (G.slowmo) G.charge = Math.max(0, G.charge - dt / (3.2 * ship().slowmo));
  else G.charge = Math.min(1, G.charge + dt * 0.045);

  const sdt = dt * ts;
  G.runT += sdt;
  const speed = speedAt(G.runT, G.boost);
  G.dist += speed * sdt * 2.2;
  G.score += Math.round(speed * sdt * (G.boost ? 2.2 : 1.1)); // distance points
  G.invuln = Math.max(0, G.invuln - dt);

  // steering: keys accelerate, pointer pulls toward target
  const turn = ship().turn;
  let ax = 0, ay = 0;
  if (keys.has('arrowleft') || keys.has('a')) ax -= 1;
  if (keys.has('arrowright') || keys.has('d')) ax += 1;
  if (keys.has('arrowup') || keys.has('w')) ay += 1;
  if (keys.has('arrowdown') || keys.has('s')) ay -= 1;
  if (pointer) {
    ax += clamp((pointer.x - G.px) * 0.9, -1.6, 1.6);
    ay += clamp((pointer.y - G.py) * 0.9, -1.6, 1.6);
  }
  G.vx = clamp(G.vx + ax * turn * 3.4 * dt, -turn, turn);
  G.vy = clamp(G.vy + ay * turn * 3.0 * dt, -turn * 0.82, turn * 0.82);
  if (!ax) G.vx *= Math.pow(0.0018, dt);
  if (!ay) G.vy *= Math.pow(0.0018, dt);
  G.px = clamp(G.px + G.vx * dt, -WORLD.x, WORLD.x);
  G.py = clamp(G.py + G.vy * dt, WORLD.yMin, WORLD.yMax);
  G.bank = lerp(G.bank, clamp(-G.vx * 0.045, -0.85, 0.85), Math.min(1, dt * 9));

  const dz = speed * sdt;
  G.nextRingZ -= dz;
  const pr = ship().radius;
  for (const r of G.ringsArr) {
    const prev = r.z; r.z -= dz;
    const res = ringResult(prev, r.z, G.px, G.py, r, pr);
    if (!res || r.passed) continue;
    r.passed = true;
    const p = project(r.x, r.y, 6, W, H, G.px * 0.35, G.py * 0.3);
    if (res === 'perfect' || res === 'pass') {
      G.combo++; G.bestCombo = Math.max(G.bestCombo, G.combo); G.rings++;
      if (res === 'perfect') G.perfects++;
      let pts = addScore(res);
      if (r.bonus) pts += addScore('pass');
      G.charge = Math.min(1, G.charge + (res === 'perfect' ? 0.16 : 0.07));
      popup(`${res === 'perfect' ? 'PERFECT ' : ''}+${pts}${G.combo > 1 ? `  ×${comboMult(G.combo).toFixed(1)} COMBO ${G.combo}` : ''}`,
        res === 'perfect' ? '#fde68a' : '#a5f3fc', res === 'perfect');
      burst(p.sx, p.sy, res === 'perfect' ? '#fbbf24' : `hsl(${r.hue} 95% 70%)`, res === 'perfect' ? 42 : 26, 1.15);
      sound.ring(G.combo, res === 'perfect');
      if (G.combo > 0 && G.combo % 8 === 0) popup(`${G.combo} COMBO — COAST LEGEND PACE`, '#f0abfc', true);
    } else if (res === 'graze') {
      G.nearMisses++; const pts = addScore('graze');
      popup(`GRAZE +${pts}`, '#c4b5fd'); sound.graze();
      burst(p.sx, p.sy, '#c4b5fd', 12, 0.7);
    } else if (res === 'hit') {
      damage('rim');
    } else { // miss
      if (G.combo >= 4) popup('COMBO LOST', '#94a3b8');
      G.combo = 0;
    }
  }
  for (const o of G.obstacles) {
    const prev = o.z; o.z -= dz; o.spin += sdt * 2.2;
    if (obstacleHit(prev, o.z, G.px, G.py, o, pr)) damage('obstacle');
  }
  for (const o of G.orbsArr) {
    const prev = o.z; o.z -= dz;
    if (!o.got && orbCollected(prev, o.z, G.px, G.py, o, pr)) {
      o.got = true; G.orbs++;
      G.charge = Math.min(1, G.charge + 0.55);
      const pts = addScore('orb');
      popup(`⏳ SLOW-MO +${pts} — HOLD SPACE`, '#6ee7b7', true);
      const p = project(o.x, o.y, 6, W, H, G.px * 0.35, G.py * 0.3);
      burst(p.sx, p.sy, '#34d399', 36, 1.1);
      sound.orb();
    }
  }
  G.ringsArr = G.ringsArr.filter(r => r.z > -8);
  G.obstacles = G.obstacles.filter(o => o.z > -8);
  G.orbsArr = G.orbsArr.filter(o => o.z > -8 && !o.got);
  spawnAhead();

  // engine trail
  const sp = project(G.px, G.py, 6, W, H, G.px * 0.35, G.py * 0.3);
  G.trail.push({ x: sp.sx, y: sp.sy + 16, life: 0.4 });
  if (G.trail.length > 42) G.trail.shift();
  for (const t of G.trail) t.life -= dt;
  G.trail = G.trail.filter(t => t.life > 0);

  sound.engine(clamp(speed / 84, 0, 1), G.slowmo);
  updateHud(speed);
}
function updateHud(speed) {
  $('hud-score').textContent = G.score.toLocaleString();
  $('hud-combo').textContent = G.combo > 1 ? `COMBO ${G.combo} ×${comboMult(G.combo).toFixed(1)}` : '';
  $('hud-combo').style.color = G.combo >= 8 ? '#f0abfc' : '#a5f3fc';
  $('hud-speed').textContent = `${Math.round(speed * 9)} km/h${G.boost ? ' BOOST' : ''}${G.slowmo ? ' · TIME DILATED' : ''}`;
  $('hud-rings').textContent = `◎ ${G.rings} rings · ${Math.round(G.dist)} m`;
  $('hud-hull').textContent = '♥'.repeat(Math.max(0, G.hull)) + '♡'.repeat(Math.max(0, ship().hull - G.hull));
  $('hud-charge-fill').style.width = `${Math.round(G.charge * 100)}%`;
  $('hud-charge').classList.toggle('ready', G.charge > 0.25);
}

// ---------- drawing ----------
function drawShip(c, x, y, scale, s, bank, t, hangar = false) {
  c.save(); c.translate(x, y); c.rotate(bank); c.scale(scale, scale);
  const bob = hangar ? Math.sin(t * 2) * 3 : Math.sin(t * 7) * 1.1;
  c.translate(0, bob);
  c.shadowColor = s.color; c.shadowBlur = 18;
  if (s.id === 'paper') {
    const flutter = Math.sin(t * 9) * 2.2;
    c.fillStyle = '#f8fafc';
    c.beginPath(); c.moveTo(0, -34); c.lineTo(38, 26 + flutter); c.lineTo(6, 14); c.closePath(); c.fill();
    c.fillStyle = '#cbd5e1';
    c.beginPath(); c.moveTo(0, -34); c.lineTo(-38, 26 - flutter); c.lineTo(-6, 14); c.closePath(); c.fill();
    c.fillStyle = '#e2e8f0';
    c.beginPath(); c.moveTo(0, -34); c.lineTo(6, 14); c.lineTo(0, 30); c.lineTo(-6, 14); c.closePath(); c.fill();
    c.strokeStyle = s.accent; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -34); c.lineTo(38, 26 + flutter); c.moveTo(0, -34); c.lineTo(-38, 26 - flutter); c.stroke();
    c.fillStyle = '#38bdf8'; c.beginPath(); c.arc(0, -6, 3.4, 0, 6.29); c.fill();
  } else {
    const wide = s.id === 'wedge' ? 1.3 : s.id === 'phantom' ? 0.85 : 1;
    // wings
    const wg = c.createLinearGradient(-44 * wide, 0, 44 * wide, 0);
    wg.addColorStop(0, s.accent); wg.addColorStop(0.5, s.color); wg.addColorStop(1, s.accent);
    c.fillStyle = wg;
    c.beginPath();
    c.moveTo(0, -38); c.lineTo(16 * wide, 2); c.lineTo(46 * wide, 30); c.lineTo(18 * wide, 24);
    c.lineTo(8, 34); c.lineTo(-8, 34); c.lineTo(-18 * wide, 24); c.lineTo(-46 * wide, 30);
    c.lineTo(-16 * wide, 2); c.closePath(); c.fill();
    // fuselage
    const fg = c.createLinearGradient(0, -40, 0, 36);
    fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.35, s.color); fg.addColorStop(1, '#1e1b4b');
    c.fillStyle = fg;
    c.beginPath(); c.moveTo(0, -42); c.quadraticCurveTo(11, -8, 9, 30); c.lineTo(-9, 30);
    c.quadraticCurveTo(-11, -8, 0, -42); c.fill();
    // canopy + engine glow
    c.fillStyle = '#0f172a'; c.beginPath(); c.ellipse(0, -14, 5.5, 11, 0, 0, 6.29); c.fill();
    c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.ellipse(-1.8, -18, 1.8, 4.5, 0.3, 0, 6.29); c.fill();
    c.shadowColor = '#fbbf24'; c.shadowBlur = 22;
    c.fillStyle = '#fde68a'; c.beginPath(); c.ellipse(0, 33, 6, 4 + Math.sin(t * 31) * 1.6, 0, 0, 6.29); c.fill();
  }
  c.restore();
}

function drawBackground(camX, camY) {
  const horizon = H * 0.62 + camY * 9;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#0b0620'); sky.addColorStop(0.45, '#2b1055');
  sky.addColorStop(0.78, '#7c2d5e'); sky.addColorStop(1, '#f59e6c');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 2);
  // stars
  for (const st of stars) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin(G.t * 1.4 + st.tw));
    ctx.fillStyle = `rgba(255,255,255,${(a * (1 - st.y * 1.5)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(((st.x - camX * 0.004) % 1 + 1) % 1 * W, st.y * H, st.r, 0, 6.29); ctx.fill();
  }
  // striped synthwave sun
  const sunX = W * 0.5 - camX * 14, sunY = horizon - H * 0.16, sunR = Math.min(W, H) * 0.21;
  const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sg.addColorStop(0, '#fde68a'); sg.addColorStop(0.55, '#fb923c'); sg.addColorStop(1, '#ec4899');
  ctx.save();
  ctx.shadowColor = '#fb7185'; ctx.shadowBlur = 60;
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, 6.29); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(43,16,85,.9)';
  for (let i = 0; i < 5; i++) ctx.fillRect(sunX - sunR, sunY + sunR * (0.18 + i * 0.17), sunR * 2, 2.5 + i * 2.2);
  // mountain ridge
  ctx.fillStyle = '#1e1040';
  ctx.beginPath(); ctx.moveTo(0, horizon);
  for (const p of ridge) ctx.lineTo(p.x * W - camX * 22, horizon - p.y * H);
  ctx.lineTo(W, horizon); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(34,211,238,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  // skyline silhouette with lit windows
  for (const b of skyline) {
    const bx = ((b.x - camX * 0.006) % 1 + 1) % 1 * (W + 80) - 40;
    const bw = b.w * W, bh = b.h * H;
    ctx.fillStyle = '#120826'; ctx.fillRect(bx, horizon - bh, bw, bh);
    ctx.fillStyle = 'rgba(251,191,36,.8)';
    for (const [wx, wy, lit] of b.win) if (lit) ctx.fillRect(bx + wx * bw, horizon - bh + wy * bh, 2.2, 3);
  }
  // neon sea / ground grid rushing toward viewer
  const sea = ctx.createLinearGradient(0, horizon, 0, H);
  sea.addColorStop(0, '#3b1155'); sea.addColorStop(0.25, '#1b0b38'); sea.addColorStop(1, '#070314');
  ctx.fillStyle = sea; ctx.fillRect(0, horizon, W, H - horizon);
  const scroll = (G.dist * 0.055) % 1;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 15; i++) {
    const p = (i + scroll) / 15, y = horizon + Math.pow(p, 2.1) * (H - horizon);
    ctx.strokeStyle = `rgba(236,72,153,${(0.12 + p * 0.5).toFixed(3)})`;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  const vx = W / 2 - camX * 26;
  for (let i = -12; i <= 12; i++) {
    ctx.strokeStyle = 'rgba(34,211,238,.34)';
    ctx.beginPath(); ctx.moveTo(vx + i * W * 0.016, horizon); ctx.lineTo(vx + i * W * 0.14, H); ctx.stroke();
  }
  // sun reflection shimmer
  ctx.fillStyle = 'rgba(251,146,60,.16)';
  for (let i = 0; i < 22; i++) {
    const y = horizon + 6 + i * (H - horizon) / 22;
    const wob = Math.sin(G.t * 3 + i * 1.7) * (6 + i * 2.4);
    ctx.fillRect(sunX - 26 - i * 3 + wob, y, 52 + i * 6, 2.4);
  }
}

function drawWorld() {
  const camX = G.px * 0.35, camY = G.py * 0.3;
  drawBackground(camX, camY);
  const items = [];
  for (const r of G.ringsArr) items.push({ z: r.z, kind: 'ring', o: r });
  for (const o of G.obstacles) items.push({ z: o.z, kind: 'obs', o });
  for (const o of G.orbsArr) items.push({ z: o.z, kind: 'orb', o });
  items.sort((a, b) => b.z - a.z);
  const nextRing = G.ringsArr.filter(r => r.z > 0).sort((a, b) => a.z - b.z)[0];
  for (const it of items) {
    if (it.z < 1.2 || it.z > WORLD.far) continue;
    const p = project(it.o.x, it.o.y, it.z, W, H, camX, camY);
    const fade = clamp(1 - it.z / WORLD.far, 0.12, 1);
    if (it.kind === 'ring') {
      const r = it.o, rad = Math.max(2, r.r * p.scale);
      const isNext = r === nextRing;
      ctx.save(); ctx.globalAlpha = fade;
      ctx.shadowColor = `hsl(${r.hue} 95% 65%)`; ctx.shadowBlur = isNext ? 30 : 16;
      ctx.strokeStyle = `hsl(${r.hue} 95% ${isNext ? 72 : 62}%)`;
      ctx.lineWidth = clamp(rad * 0.075, 2, 15);
      ctx.beginPath(); ctx.arc(p.sx, p.sy, rad, 0, 6.29); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1, rad * 0.02);
      ctx.beginPath(); ctx.arc(p.sx, p.sy, rad * 0.94, 0, 6.29); ctx.stroke();
      // rotating chevrons + center marker on the next ring
      const rot = G.t * 1.6;
      ctx.fillStyle = `hsl(${r.hue} 95% 75%)`;
      for (let i = 0; i < 4; i++) {
        const a = rot + i * Math.PI / 2;
        ctx.save(); ctx.translate(p.sx + Math.cos(a) * rad, p.sy + Math.sin(a) * rad); ctx.rotate(a + Math.PI / 2);
        const cs = clamp(rad * 0.09, 3, 15);
        ctx.beginPath(); ctx.moveTo(0, -cs); ctx.lineTo(cs * 0.7, cs); ctx.lineTo(-cs * 0.7, cs); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (isNext) {
        ctx.strokeStyle = 'rgba(253,230,138,.85)'; ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 7]); ctx.lineDashOffset = -G.t * 26;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, rad * 0.34, 0, 6.29); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(p.sx, p.sy, 3, 0, 6.29); ctx.fill();
        if (r.bonus) {
          ctx.font = `700 ${clamp(rad * 0.22, 11, 26)}px system-ui`; ctx.textAlign = 'center';
          ctx.fillStyle = '#fbbf24'; ctx.fillText('BONUS ×2', p.sx, p.sy - rad - 12);
        }
      }
      ctx.restore();
    } else if (it.kind === 'obs') {
      const o = it.o, rad = Math.max(2, o.r * p.scale);
      ctx.save(); ctx.globalAlpha = fade;
      if (o.kind === 'pylon') {
        const base = project(o.x, WORLD.yMin - 1.4, it.z, W, H, camX, camY);
        const grad = ctx.createLinearGradient(p.sx - rad, 0, p.sx + rad, 0);
        grad.addColorStop(0, '#1f1140'); grad.addColorStop(0.5, '#4c1d95'); grad.addColorStop(1, '#160a30');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(p.sx - rad * 0.55, p.sy); ctx.lineTo(p.sx + rad * 0.55, p.sy);
        ctx.lineTo(base.sx + rad * 0.95, base.sy); ctx.lineTo(base.sx - rad * 0.95, base.sy);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(251,113,133,.75)'; ctx.lineWidth = clamp(rad * 0.06, 1, 5); ctx.stroke();
        ctx.shadowColor = '#f43f5e'; ctx.shadowBlur = 18;
        ctx.fillStyle = Math.sin(G.t * 6 + o.spin) > 0 ? '#fb7185' : '#881337';
        ctx.beginPath(); ctx.arc(p.sx, p.sy, Math.max(2.5, rad * 0.3), 0, 6.29); ctx.fill();
      } else {
        ctx.translate(p.sx, p.sy); ctx.rotate(o.spin);
        ctx.shadowColor = '#f43f5e'; ctx.shadowBlur = 20;
        ctx.fillStyle = '#2a0a1e'; ctx.strokeStyle = '#fb7185'; ctx.lineWidth = clamp(rad * 0.09, 1.5, 6);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4, rr = i % 2 ? rad * 0.62 : rad;
          ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0; ctx.fillStyle = '#fda4af';
        ctx.beginPath(); ctx.arc(0, 0, Math.max(2, rad * 0.2), 0, 6.29); ctx.fill();
      }
      ctx.restore();
    } else {
      const o = it.o, rad = Math.max(2.5, o.r * p.scale * (1 + Math.sin(G.t * 5 + o.z) * 0.12));
      ctx.save(); ctx.globalAlpha = fade;
      const g = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, rad * 2.1);
      g.addColorStop(0, 'rgba(209,250,229,.95)'); g.addColorStop(0.35, 'rgba(52,211,153,.75)'); g.addColorStop(1, 'rgba(52,211,153,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.sx, p.sy, rad * 2.1, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#a7f3d0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, rad, G.t * 2.4, G.t * 2.4 + 4.4); ctx.stroke();
      ctx.fillStyle = '#ecfdf5'; ctx.font = `700 ${clamp(rad * 1.05, 9, 30)}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('◷', p.sx, p.sy + 1);
      ctx.restore();
    }
  }
  // speed lines
  const spd = G.mode === 'playing' ? speedAt(G.runT, G.boost) : 30;
  const lineN = Math.round(clamp((spd - 30) / 3, 0, 26) * (G.slowmo ? 0.25 : 1));
  ctx.strokeStyle = 'rgba(165,243,252,.5)'; ctx.lineWidth = 2;
  for (let i = 0; i < lineN; i++) {
    const a = (i * 2.399 + G.t * 0.7) % 6.283;
    const r0 = Math.min(W, H) * (0.34 + ((i * 37 + Math.floor(G.t * 9)) % 10) / 22);
    const cx = W / 2, cy = H * 0.54;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.72);
    ctx.lineTo(cx + Math.cos(a) * (r0 + 46 + spd), cy + Math.sin(a) * (r0 + 46 + spd) * 0.72);
    ctx.stroke();
  }
  // trail
  for (const t of G.trail) {
    ctx.fillStyle = `rgba(251,191,36,${(t.life * 0.75).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(t.x, t.y, 3 + (0.4 - t.life) * 16, 0, 6.29); ctx.fill();
  }
  // player ship (blink while invulnerable)
  if (G.mode !== 'title' || true) {
    const p = project(G.px, G.py, 6, W, H, camX, camY);
    const blink = G.invuln > 0 && Math.sin(G.t * 26) > 0.25;
    if (!blink && G.mode !== 'over') drawShip(ctx, p.sx, p.sy, clamp(Math.min(W, H) / 640, 0.72, 1.25), ship(), G.bank, G.t);
  }
  // particles + popups
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  G.popups.forEach((p, i) => {
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.font = `800 ${p.big ? 30 : 21}px system-ui`;
    ctx.shadowColor = p.color; ctx.shadowBlur = 14;
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,4,32,.85)';
    ctx.strokeText(p.text, W / 2, H * 0.3 - p.yOff - i * 4);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, W / 2, H * 0.3 - p.yOff - i * 4);
  });
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  // slow-mo tint + vignette + damage flash
  if (G.slowmoFx > 0.02) {
    ctx.fillStyle = `rgba(45,212,191,${(G.slowmoFx * 0.13).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(94,234,212,${(G.slowmoFx * 0.8).toFixed(3)})`; ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, W - 8, H - 8);
  }
  if (G.flash > 0) { ctx.fillStyle = `rgba(244,63,94,${(G.flash * 0.4).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,0,12,.5)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (G.shot) {
    // screenshot scene: hold the staged composition, only fx breathe
    G.t += dt * 0.35;
    for (const p of G.particles) { p.x += p.vx * dt * 0.4; p.y += p.vy * dt * 0.4; p.life -= dt * 0.4; }
    G.particles = G.particles.filter(p => p.life > 0);
  } else if (G.mode === 'title' || G.mode === 'hangar' || G.mode === 'help') {
    // attract mode: gentle autopilot drift behind menus
    G.t += dt; G.dist += dt * 34;
    G.px = Math.sin(G.t * 0.55) * 2.6; G.py = 0.5 + Math.sin(G.t * 0.83) * 1.1;
    G.bank = Math.cos(G.t * 0.55) * -0.4;
    if (!G.ringsArr.length) { resetRun(424242); G.mode = G.mode; }
    const dz = 30 * dt;
    G.nextRingZ -= dz;
    for (const r of G.ringsArr) r.z -= dz;
    for (const o of G.obstacles) { o.z -= dz; o.spin += dt * 2; }
    for (const o of G.orbsArr) o.z -= dz;
    G.ringsArr = G.ringsArr.filter(r => r.z > -8);
    G.obstacles = G.obstacles.filter(o => o.z > -8);
    G.orbsArr = G.orbsArr.filter(o => o.z > -8);
    spawnAhead();
    for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    G.particles = G.particles.filter(p => p.life > 0);
  } else if (G.mode !== 'paused') {
    update(dt);
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (G.shake > 0.2) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  drawWorld();
}

// ---------- input ----------
const GAME_KEYS = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd', ' ', 'shift']);
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (GAME_KEYS.has(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  sound.unlock();
  if (k === 'm') toggleMute();
  if (k === 'p' || k === 'escape') {
    if (G.mode === 'playing' || G.mode === 'paused') setPaused(G.mode === 'playing');
    else if (G.mode !== 'title') { G.mode = 'title'; showOverlay('title'); $('hud').classList.add('hidden'); }
  }
  if ((k === 'enter' || k === 'r') && (G.mode === 'title' || G.mode === 'over')) {
    if (G.mode === 'over' && performance.now() - G.overAt < 450) return;
    startRun();
  }
  if (k === 'h' && G.mode === 'title') { G.mode = 'help'; showOverlay('help'); }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { keys.clear(); pointer = null; if (G.mode === 'playing') setPaused(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'playing') setPaused(true); });

function pointerWorld(e) {
  // invert projection at ship depth (z=6) approximately
  const f = H * 0.92, s = f / 6;
  return {
    x: clamp((e.clientX - W / 2) / s + G.px * 0.35, -WORLD.x, WORLD.x),
    y: clamp((H * 0.54 - e.clientY) / s + G.py * 0.3, WORLD.yMin, WORLD.yMax),
  };
}
canvas.addEventListener('pointerdown', e => {
  sound.unlock();
  if (G.mode === 'playing') { pointer = pointerWorld(e); canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', e => { if (pointer && G.mode === 'playing') pointer = pointerWorld(e); });
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { pointer = null; });
canvas.addEventListener('contextmenu', e => e.preventDefault());

// touch buttons: slow-mo + boost (also clickable)
for (const [id, key] of [['btn-slowmo', 'slowmo'], ['btn-boost', 'boost']]) {
  const el = $(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); sound.unlock(); keys.add(key); el.classList.add('on'); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel'])
    el.addEventListener(ev, () => { keys.delete(key); el.classList.remove('on'); });
}
function toggleMute() {
  save.muted = !save.muted; sound.setMuted(save.muted); persist(); refreshTitle();
}
$('btn-start').addEventListener('click', startRun);
$('btn-again').addEventListener('click', startRun);
$('btn-hangar').addEventListener('click', () => { sound.unlock(); sound.ui(); G.mode = 'hangar'; showOverlay('hangar'); });
$('btn-help').addEventListener('click', () => { sound.unlock(); sound.ui(); G.mode = 'help'; showOverlay('help'); });
$('btn-mute').addEventListener('click', () => { sound.unlock(); toggleMute(); });
$('btn-resume').addEventListener('click', () => setPaused(false));
$('btn-quit').addEventListener('click', () => { G.mode = 'title'; showOverlay('title'); $('hud').classList.add('hidden'); sound.engineOff(); });
document.querySelectorAll('[data-back]').forEach(el =>
  el.addEventListener('click', () => { sound.ui(); G.mode = 'title'; showOverlay('title'); }));

// ---------- screenshot scenes (?shot=cover|flight|slowmo|hangar) ----------
function setupShot(name) {
  resetRun(20261219);
  G.shot = true;
  save.total = Math.max(save.total, 9000); // hangar shot shows unlocks; not persisted
  if (name === 'hangar') { G.mode = 'hangar'; showOverlay('hangar'); }
  else if (name === 'cover') {
    G.mode = 'title'; showOverlay('title');
    G.px = -5.4; G.py = 1.9; G.bank = 0.32; // ship visible beside the panel
  }
  else {
    G.mode = 'playing'; showOverlay(null); $('hud').classList.remove('hidden');
    G.runT = name === 'slowmo' ? 55 : 34;
    G.score = name === 'slowmo' ? 8420 : 5210;
    G.combo = name === 'slowmo' ? 11 : 7; G.bestCombo = G.combo;
    G.rings = name === 'slowmo' ? 18 : 12; G.perfects = 5; G.dist = 1230;
    G.px = 0.7; G.py = 0.55; G.bank = -0.34; G.charge = name === 'slowmo' ? 0.62 : 0.8;
    G.slowmo = name === 'slowmo'; G.slowmoFx = name === 'slowmo' ? 1 : 0;
    // stage a photogenic corridor: near ring dead ahead, orb + pylon flanking
    G.ringsArr = [
      { x: 0.7, y: 0.55, z: 17, r: 2.7, bonus: false, hue: 187 },
      { x: -2.6, y: 1.8, z: 46, r: 2.6, bonus: true, hue: 48 },
      { x: 3.0, y: -0.5, z: 76, r: 2.5, bonus: false, hue: 300 },
      { x: -1.2, y: 1.0, z: 104, r: 2.5, bonus: false, hue: 150 },
    ];
    G.obstacles = [
      { x: -4.8, y: -2.8, z: 25, r: 1.25, kind: 'pylon', spin: 1 },
      { x: 5.4, y: 2.6, z: 33, r: 1.05, kind: 'mine', spin: 2 },
      { x: 4.6, y: -3.1, z: 60, r: 1.4, kind: 'pylon', spin: 0 },
      { x: -5.8, y: 3.0, z: 70, r: 0.95, kind: 'mine', spin: 4 },
    ];
    G.orbsArr = [{ x: 3.4, y: 2.1, z: 29, r: 0.62 }, { x: -3.6, y: -1.3, z: 64, r: 0.62 }];
    G.nextRingZ = 140;
    popup(name === 'slowmo' ? '⏳ TIME DILATED ×0.32' : 'PERFECT +450  ×1.5 COMBO 7', name === 'slowmo' ? '#6ee7b7' : '#fde68a', true);
    const p = project(0.7, 0.55, 8, W, H, 0.25, 0.17);
    burst(p.sx, p.sy, '#fbbf24', 40, 1.2);
    burst(p.sx - 190, p.sy + 90, '#22d3ee', 22, 0.9);
    updateHud(speedAt(G.runT));
  }
  // let a few frames paint, then signal the screenshot harness
  let frames = 0;
  const tick = () => { if (++frames >= 6) window.__shotReady = true; else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

resetRun(424242);
G.mode = 'title';
showOverlay('title');
const shot = new URLSearchParams(location.search).get('shot');
if (shot) setupShot(shot);
requestAnimationFrame(frame);
