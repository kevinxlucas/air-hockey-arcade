import './style.css';
import { clamp, hypot, reflectPuckOnTable, detectGoal, moveBody, clampPaddleToHalf, resolvePaddleCollision, speedCap } from './physics.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const $ = (id) => document.getElementById(id);

const ui = {
  menu: $('menu'), options: $('options'), pause: $('pause'), hud: $('hud'), countdown: $('countdown'),
  p1Score: $('p1Score'), p2Score: $('p2Score'), p1Level: $('p1Level'), p2Level: $('p2Level'), p2Label: $('p2Label'),
  pauseTitle: $('pauseTitle'), pauseText: $('pauseText')
};

const settings = {
  sound: true,
  haptics: true,
  targetScore: 7,
  aiDifficulty: 'medium'
};

const state = {
  mode: 'menu', // menu | options | play | training | paused | roundPause | gameover
  previousMode: 'menu',
  width: 1,
  height: 1,
  dpr: 1,
  last: performance.now(),
  score: { left: 0, right: 0 },
  levels: { left: 1, right: 1 },
  touches: new Map(),
  particles: [],
  pausedReason: '',
  roundResumeAt: 0,
  winner: null,
  puck: { x: 0, y: 0, vx: 0, vy: 0, r: 14 },
  paddles: {
    left: { x: 0, y: 0, vx: 0, vy: 0, r: 38, baseR: 38, targetX: null, targetY: null, color: '#ff3158', power: 1 },
    right: { x: 0, y: 0, vx: 0, vy: 0, r: 38, baseR: 38, targetX: null, targetY: null, color: '#29a7ff', power: 1 }
  },
  goal: { top: 0, bottom: 0, size: 0 }
};

let audioContext;
function ensureAudio() {
  if (!settings.sound) return null;
  audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}
function blip(type = 'hit', force = 0.5) {
  const ac = ensureAudio();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const filter = ac.createBiquadFilter();
  const intensity = clamp(force, 0, 1);
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(type === 'goal' ? 720 : type === 'level' ? 920 : 1200 + intensity * 900, now);
  filter.Q.value = type === 'hit' ? 5 : 2;
  osc.type = type === 'hit' ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(type === 'goal' ? 220 : type === 'level' ? 520 : 820 + intensity * 520, now);
  osc.frequency.exponentialRampToValueAtTime(type === 'goal' ? 110 : type === 'level' ? 780 : 260 + intensity * 180, now + (type === 'hit' ? 0.055 : 0.22));
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(type === 'goal' ? 0.28 : type === 'level' ? 0.18 : 0.04 + intensity * 0.12, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + (type === 'hit' ? 0.09 : 0.32));
  osc.connect(filter); filter.connect(gain); gain.connect(ac.destination);
  osc.start(now); osc.stop(now + 0.36);
}
function vibrate(pattern) {
  if (settings.haptics && navigator.vibrate) navigator.vibrate(pattern);
}

function showPanel(name) {
  [ui.menu, ui.options, ui.pause].forEach((el) => el.classList.remove('active'));
  if (name) ui[name].classList.add('active');
  ui.hud.classList.toggle('active', ['play','training','paused','roundPause','gameover'].includes(state.mode));
}

function requestImmersive() {
  const root = document.documentElement;
  if (root.requestFullscreen) root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  if (screen.orientation?.lock) screen.orientation.lock('landscape').catch(() => {});
  ensureAudio();
}

function resize() {
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const w = Math.max(320, window.innerWidth);
  const h = Math.max(240, window.innerHeight);
  state.dpr = dpr; state.width = w; state.height = h;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const min = Math.min(w, h);
  state.puck.r = clamp(min * 0.033, 10, 18);
  for (const side of ['left','right']) {
    state.paddles[side].baseR = clamp(min * 0.083, 28, 46);
    applyLevel(side);
  }
  state.goal.size = clamp(h * 0.36, 112, h * 0.48);
  state.goal.top = h / 2 - state.goal.size / 2;
  state.goal.bottom = h / 2 + state.goal.size / 2;
  if (state.mode === 'menu' || state.mode === 'options') resetPositions(false);
}

function applyLevel(side) {
  const p = state.paddles[side];
  const lvl = state.levels[side];
  const scale = Math.min(1.55, 1 + (lvl - 1) * 0.13);
  p.r = p.baseR * scale;
  p.power = Math.min(1.8, 1 + (lvl - 1) * 0.18);
}

function levelFromScore(score) { return Math.min(6, 1 + Math.floor(score / 3)); }

function updateHud() {
  ui.p1Score.textContent = state.score.left;
  ui.p2Score.textContent = state.score.right;
  ui.p1Level.textContent = `Nível ${state.levels.left}`;
  ui.p2Level.textContent = `Nível ${state.levels.right}`;
  ui.p2Label.textContent = state.mode === 'training' ? 'IA' : 'Jogador 2';
}

function resetPositions(kick = true, scorer = null) {
  const { width: w, height: h } = state;
  state.paddles.left.x = w * 0.22; state.paddles.left.y = h / 2;
  state.paddles.right.x = w * 0.78; state.paddles.right.y = h / 2;
  for (const side of ['left','right']) {
    const p = state.paddles[side]; p.vx = 0; p.vy = 0; p.targetX = null; p.targetY = null;
  }
  state.puck.x = w / 2; state.puck.y = h / 2;
  const dir = scorer === 'left' ? 1 : scorer === 'right' ? -1 : (Math.random() > 0.5 ? 1 : -1);
  state.puck.vx = kick ? dir * Math.min(520, w * 0.62) : 0;
  state.puck.vy = kick ? (Math.random() - 0.5) * Math.min(300, h * 0.55) : 0;
  state.particles = [];
  updateHud();
}

function start(mode) {
  requestImmersive();
  state.mode = mode;
  state.score.left = 0; state.score.right = 0;
  state.levels.left = 1; state.levels.right = 1;
  applyLevel('left'); applyLevel('right');
  showPanel(null);
  resetPositions(true);
}

function pauseGame(title = 'Pausa', text = 'O jogo está em pausa.') {
  if (!['play','training','roundPause'].includes(state.mode)) return;
  state.previousMode = state.mode === 'roundPause' ? state.previousMode : state.mode;
  state.mode = 'paused'; ui.pauseTitle.textContent = title; ui.pauseText.textContent = text; showPanel('pause');
}
function resumeGame() { state.mode = state.previousMode || 'play'; showPanel(null); state.last = performance.now(); }

function scoreGoal(side) {
  state.score[side] += 1;
  blip('goal', 1); vibrate([45]);
  for (let i=0; i<32; i++) state.particles.push({ x: state.width/2, y: state.height/2, vx:(Math.random()-0.5)*520, vy:(Math.random()-0.5)*360, life: 0.55, color: side === 'left' ? '#ff3158' : '#29a7ff' });
  const oldLevel = state.levels[side];
  state.levels[side] = levelFromScore(state.score[side]);
  if (state.levels[side] > oldLevel) {
    applyLevel(side); setTimeout(() => blip('level', 0.9), 120); vibrate([20, 35, 20]);
  }
  updateHud();
  if (state.score[side] >= settings.targetScore) {
    state.mode = 'gameover'; state.winner = side;
    ui.pauseTitle.textContent = `${side === 'left' ? 'Jogador 1' : (state.previousMode === 'training' ? 'IA' : 'Jogador 2')} venceu!`;
    ui.pauseText.textContent = `Resultado ${state.score.left} - ${state.score.right}`;
    showPanel('pause'); return;
  }
  state.previousMode = state.mode === 'training' ? 'training' : 'play';
  state.mode = 'roundPause';
  state.roundResumeAt = performance.now() + 950;
  resetPositions(false, side);
}

function canvasPoint(evt) {
  const rect = canvas.getBoundingClientRect();
  return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
}
function sideForPoint(x) { return x < state.width / 2 ? 'left' : 'right'; }
function assignTouch(touch) {
  if (state.mode !== 'play' && !(state.mode === 'training' && sideForPoint(canvasPoint(touch).x) === 'left')) return;
  const pt = canvasPoint(touch); const side = sideForPoint(pt.x);
  if (state.mode === 'training' && side === 'right') return;
  state.touches.set(touch.identifier, side);
  const p = state.paddles[side]; p.targetX = pt.x; p.targetY = pt.y; clampPaddleToHalf(p, state, side);
}
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); ensureAudio(); for (const t of e.changedTouches) assignTouch(t); }, { passive:false });
canvas.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) { const side = state.touches.get(t.identifier); if (!side) continue; const pt = canvasPoint(t); const p = state.paddles[side]; p.targetX = pt.x; p.targetY = pt.y; } }, { passive:false });
canvas.addEventListener('touchend', (e) => { for (const t of e.changedTouches) state.touches.delete(t.identifier); });
canvas.addEventListener('touchcancel', (e) => { for (const t of e.changedTouches) state.touches.delete(t.identifier); });
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; ensureAudio(); const side = sideForPoint(canvasPoint(e).x); if (state.mode === 'training' && side === 'right') return; canvas.setPointerCapture?.(e.pointerId); state.touches.set(e.pointerId, side); const pt = canvasPoint(e); state.paddles[side].targetX = pt.x; state.paddles[side].targetY = pt.y; });
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const side = state.touches.get(e.pointerId); if (!side) return; const pt = canvasPoint(e); state.paddles[side].targetX = pt.x; state.paddles[side].targetY = pt.y; });
canvas.addEventListener('pointerup', (e) => state.touches.delete(e.pointerId));

function updatePaddles(dt) {
  for (const side of ['left','right']) {
    const p = state.paddles[side];
    const prevX = p.x, prevY = p.y;
    if (state.mode === 'training' && side === 'right') updateAI(dt);
    if (p.targetX != null) {
      const snap = Math.min(1, dt * 24);
      p.x += (p.targetX - p.x) * snap;
      p.y += (p.targetY - p.y) * snap;
      clampPaddleToHalf(p, state, side);
      p.vx = (p.x - prevX) / Math.max(dt, 0.001);
      p.vy = (p.y - prevY) / Math.max(dt, 0.001);
      const maxPaddleSpeed = Math.min(2600, state.width * 2.6);
      const sp = hypot(p.vx, p.vy);
      if (sp > maxPaddleSpeed) { p.vx *= maxPaddleSpeed/sp; p.vy *= maxPaddleSpeed/sp; }
    } else {
      p.vx *= Math.max(0, 1 - dt * 9); p.vy *= Math.max(0, 1 - dt * 9);
    }
  }
}

function updateAI(dt) {
  const p = state.paddles.right;
  const diffs = {
    easy: { speed: 4.2, error: 58, attack: 0.22 },
    medium: { speed: 6.8, error: 28, attack: 0.46 },
    hard: { speed: 9.8, error: 12, attack: 0.72 }
  }[settings.aiDifficulty];
  const puck = state.puck;
  let tx = state.width * 0.79;
  let ty = state.height / 2;
  if (puck.x > state.width * 0.42 || puck.vx > 0) {
    const time = clamp((p.x - puck.x) / Math.max(140, Math.abs(puck.vx)), 0, 1.2);
    tx = state.width * (puck.x > state.width * 0.66 ? 0.70 : 0.78 - diffs.attack * 0.12);
    ty = puck.y + puck.vy * time + Math.sin(performance.now()/330) * diffs.error;
  }
  if (puck.x > state.width * 0.66 && Math.random() < diffs.attack * dt * 2) tx = state.width * 0.56;
  p.targetX = tx; p.targetY = ty;
}

function update(dt, now) {
  if (state.mode === 'roundPause') {
    const remaining = Math.max(0, state.roundResumeAt - now);
    ui.countdown.textContent = remaining > 0 ? 'Preparar…' : '';
    if (remaining <= 0) { state.mode = state.previousMode; resetPositions(true); }
    return;
  }
  ui.countdown.textContent = '';
  if (!['play','training'].includes(state.mode)) return;
  updatePaddles(dt);
  const puckMax = Math.min(2200, Math.max(state.width, state.height) * 2.1);
  moveBody(state.puck, dt, 0.32, puckMax);
  if (reflectPuckOnTable(state.puck, state, state.goal)) blip('hit', 0.22);
  for (const side of ['left','right']) {
    const force = resolvePaddleCollision(state.paddles[side], state.puck, puckMax);
    if (force) { blip('hit', clamp(force / puckMax, 0.15, 1)); if (force > puckMax * 0.82) vibrate(8); spark(state.puck.x, state.puck.y, state.paddles[side].color, force / puckMax); }
  }
  speedCap(state.puck, puckMax);
  const goal = detectGoal(state.puck, state.width, state.goal);
  if (goal) scoreGoal(goal);
  for (const p of state.particles) { p.x += p.vx*dt; p.y += p.vy*dt; p.life -= dt; p.vx *= 0.97; p.vy *= 0.97; }
  state.particles = state.particles.filter(p => p.life > 0);
}

function spark(x, y, color, force) {
  const count = Math.round(3 + force * 8);
  for (let i=0; i<count; i++) state.particles.push({ x, y, vx:(Math.random()-0.5)*380*force, vy:(Math.random()-0.5)*380*force, life:0.18+Math.random()*0.22, color });
}

function drawTable() {
  const w = state.width, h = state.height;
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#07142e'); grad.addColorStop(0.48, '#0a2d64'); grad.addColorStop(1, '#08142f');
  ctx.fillStyle = grad; ctx.fillRect(0,0,w,h);

  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = '#9fe9ff'; ctx.lineWidth = 1;
  const step = Math.max(22, Math.min(w,h)/10);
  for (let x=0; x<w; x+=step) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
  for (let y=0; y<h; y+=step) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
  ctx.restore();

  const rail = Math.max(10, Math.min(w,h)*0.035);
  ctx.strokeStyle = '#dff7ff'; ctx.lineWidth = rail; ctx.lineCap = 'round';
  ctx.shadowColor = '#41dfff'; ctx.shadowBlur = 16;
  ctx.beginPath(); ctx.moveTo(rail/2, rail/2); ctx.lineTo(w-rail/2, rail/2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(rail/2, h-rail/2); ctx.lineTo(w-rail/2, h-rail/2); ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.setLineDash([12, 12]); ctx.strokeStyle = 'rgba(255,255,255,.68)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w/2, 18); ctx.lineTo(w/2, h-18); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(w/2, h/2, Math.min(w,h)*0.16, 0, Math.PI*2); ctx.stroke();

  drawGoal(0, state.goal.top, state.goal.size, '#ff3158');
  drawGoal(w, state.goal.top, state.goal.size, '#29a7ff');
}
function drawGoal(x, top, size, color) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 8; ctx.shadowColor = color; ctx.shadowBlur = 18;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + size); ctx.stroke();
  ctx.restore();
}
function drawDisc(body, fill, ring = '#fff') {
  const g = ctx.createRadialGradient(body.x-body.r*.35, body.y-body.r*.35, body.r*.12, body.x, body.y, body.r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.42, fill); g.addColorStop(1, '#16223c');
  ctx.save(); ctx.shadowColor = fill; ctx.shadowBlur = 18; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(body.x, body.y, body.r, 0, Math.PI*2); ctx.fill();
  ctx.lineWidth = Math.max(2, body.r*.1); ctx.strokeStyle = ring; ctx.globalAlpha = .98; ctx.stroke();
  ctx.restore();
}
function draw() {
  drawTable();
  for (const side of ['left','right']) drawDisc(state.paddles[side], state.paddles[side].color, 'rgba(255,255,255,.95)');
  drawDisc(state.puck, '#ecfbff', '#ffffff');
  for (const p of state.particles) { ctx.save(); ctx.globalAlpha = clamp(p.life*3,0,1); ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(p.x,p.y,3.5,0,Math.PI*2); ctx.fill(); ctx.restore(); }
  if (state.mode === 'menu' || state.mode === 'options') {
    ctx.fillStyle = 'rgba(2,8,22,.58)'; ctx.fillRect(0,0,state.width,state.height);
  }
}
function loop(now) {
  const dt = clamp((now - state.last) / 1000, 0.001, 0.024);
  state.last = now; update(dt, now); draw(); requestAnimationFrame(loop);
}

$('playBtn').addEventListener('click', () => start('play'));
$('trainingBtn').addEventListener('click', () => start('training'));
$('optionsBtn').addEventListener('click', () => { state.mode = 'options'; showPanel('options'); });
$('backBtn').addEventListener('click', () => { state.mode = 'menu'; showPanel('menu'); });
$('pauseBtn').addEventListener('click', () => pauseGame());
$('resumeBtn').addEventListener('click', () => { if (state.mode === 'gameover') start(state.previousMode || 'play'); else resumeGame(); });
$('restartBtn').addEventListener('click', () => start(state.previousMode || 'play'));
$('menuBtn').addEventListener('click', () => { state.mode = 'menu'; showPanel('menu'); resetPositions(false); });
$('soundToggle').addEventListener('change', (e) => settings.sound = e.target.checked);
$('hapticsToggle').addEventListener('change', (e) => settings.haptics = e.target.checked);
$('targetScore').addEventListener('change', (e) => settings.targetScore = clamp(Number(e.target.value) || 7, 3, 21));
$('aiDifficulty').addEventListener('change', (e) => settings.aiDifficulty = e.target.value);
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame('Pausa automática', 'A partida foi pausada.'); });

resize(); resetPositions(false); showPanel('menu'); requestAnimationFrame(loop);
