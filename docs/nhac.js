// Thanh âm thanh ở màn hình cô: nhạc nền tự tạo (không dùng bản nhạc có sẵn) và file bài nghe của đề.
// Nhạc mặc định TẮT, chỉ phát khi cô bấm nút. Thanh nằm ngoài #app nên không bị ngắt khi đổi câu.
let ctx = null, gain = null, loop = null, step = 0, on = false, urge = false;
let bar, btn, box, player;

const CHORDS = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]];

function note(freq, at, len, type, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  o.connect(g).connect(gain); o.start(at); o.stop(at + len + 0.05);
}

function tick() {
  if (!player.paused) return; // đang phát bài nghe thì nhạc nghỉ
  const t = ctx.currentTime + 0.05, c = CHORDS[Math.floor(step / 8) % 4];
  note(c[step % 3] * 2, t, 0.22, 'triangle', 0.5);
  if (step % 4 === 0) note(c[0] / 2, t, 0.45, 'sine', 0.9);
  if (urge || step % 2 === 0) note(1760, t, 0.04, 'square', urge ? 0.12 : 0.04);
  step++;
}

function run() { clearInterval(loop); if (on) loop = setInterval(tick, urge ? 170 : 240); }

function toggle() {
  on = !on;
  if (on && !ctx) { ctx = new AudioContext(); gain = ctx.createGain(); gain.gain.value = 0.25; gain.connect(ctx.destination); }
  if (on) ctx.resume();
  btn.textContent = on ? '🔊 Tắt nhạc' : '🔇 Bật nhạc';
  run();
}

function build() {
  bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:50;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  btn = document.createElement('button'); btn.className = 'btn'; btn.textContent = '🔇 Bật nhạc';
  btn.onclick = () => { toggle(); btn.blur(); };
  box = document.createElement('label'); box.textContent = '🎧 Bài nghe '; box.hidden = true;
  player = document.createElement('audio'); player.controls = true; player.preload = 'none'; player.style.verticalAlign = 'middle';
  box.append(player); bar.append(btn, box); document.body.append(bar);
}

// Gọi mỗi lần màn hình phòng thi vẽ lại.
export function amThanh(st) {
  if (!bar) build();
  bar.style.display = st ? 'flex' : 'none';
  if (!st) { player.pause(); if (on) toggle(); return; }
  const m = st.q && /https:\/\/[^\s]+\.mp3/.exec(st.q.passage || '');
  if (m && player.getAttribute('src') !== m[0]) player.src = m[0];
  if (st.q) { box.hidden = !m; if (!m) player.pause(); }
  const u = st.phase === 'question' && st.left <= 10000;
  clearTimeout(amThanh.t);
  if (u !== urge) { urge = u; run(); }
  if (st.phase === 'question' && !u) amThanh.t = setTimeout(() => { urge = true; run(); }, Math.max(0, st.left - 10000));
}
