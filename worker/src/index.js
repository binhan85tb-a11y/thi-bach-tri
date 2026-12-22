// Thi trực tiếp Bách Trí: Worker (cổng vào) + Durable Object QuizRoom (một phòng thi).
// Đáp án đúng chỉ nằm ở máy chủ, chỉ gửi cho học sinh sau khi hết giờ từng câu.
import { DurableObject } from 'cloudflare:workers';

const MAX_Q = 200, MAX_P = 150, MAX_BODY = 500_000;
const TTL_LOBBY = 8 * 3600e3, TTL_PLAY = 6 * 3600e3, TTL_END = 3 * 3600e3;
const LIM = { title: 120, text: 4000, passage: 12000, opt: 600, explain: 4000, ans: 200, img: 500, name: 20 };

const json = (o, status = 200, h = {}) =>
  new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json;charset=utf-8', ...h } });

function originOk(origin, env) {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
}
const corsH = (origin, env) =>
  origin && originOk(origin, env)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' }
    : {};

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const int = (v, d) => (Number.isFinite(+v) ? Math.trunc(+v) : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const str = (v, max) => (typeof v === 'string' ? v : '').replace(/\r/g, '').slice(0, max);

// ---- kiểm tra và làm sạch bộ đề ----
export function cleanQuiz(raw) {
  if (!raw || typeof raw !== 'object') return { err: 'Thiếu bộ đề' };
  const list = Array.isArray(raw.questions) ? raw.questions : [];
  if (!list.length) return { err: 'Bộ đề chưa có câu nào' };
  if (list.length > MAX_Q) return { err: `Tối đa ${MAX_Q} câu mỗi bộ đề` };
  const st = raw.settings || {};
  const settings = {
    time: clamp(int(st.time, 30), 5, 600),
    speed: st.speed !== false,
    teams: clamp(int(st.teams, 0), 0, 8),
    autoEnd: st.autoEnd !== false,
    shuffleOpts: !!st.shuffleOpts,
    late: st.late !== false,
  };
  const questions = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i] || {};
    const at = `Câu ${i + 1}: `;
    const type = ['mc', 'multi', 'fill'].includes(r.type) ? r.type : null;
    if (!type) return { err: at + 'kiểu câu không hợp lệ' };
    const text = str(r.text, LIM.text).trim();
    if (!text) return { err: at + 'chưa có nội dung câu hỏi' };
    const q = {
      type, text,
      passage: str(r.passage, LIM.passage).trim(),
      img: /^(https:\/\/|de\/)/.test(r.img || '') ? str(r.img, LIM.img) : '',
      explain: str(r.explain, LIM.explain).trim(),
      time: r.time ? clamp(int(r.time, 0), 5, 600) : 0,
      mult: [0, 1, 2].includes(+r.mult) ? +r.mult : 1,
      fixed: !!r.fixed,
    };
    if (type === 'fill') {
      const a = (Array.isArray(r.answers) ? r.answers : []).map((x) => str(String(x), LIM.ans).trim()).filter(Boolean).slice(0, 12);
      if (!a.length) return { err: at + 'chưa có đáp án' };
      q.answers = a;
    } else {
      const o = (Array.isArray(r.opts) ? r.opts : []).map((x) => str(String(x), LIM.opt).trim());
      if (o.length < 2 || o.length > 6 || o.some((x) => !x)) return { err: at + 'cần 2 đến 6 đáp án, không để trống' };
      const c = [...new Set((Array.isArray(r.correct) ? r.correct : []).map((x) => int(x, -1)))].filter((x) => x >= 0 && x < o.length).sort((a, b) => a - b);
      if (!c.length) return { err: at + 'chưa chọn đáp án đúng' };
      if (type === 'mc' && c.length !== 1) return { err: at + 'câu một đáp án chỉ được có 1 đáp án đúng' };
      q.opts = o; q.correct = c;
    }
    questions.push(q);
  }
  return { quiz: { title: str(raw.title, LIM.title).trim() || 'Bộ đề không tên', settings, questions } };
}

// ---- Worker ----
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    let origin = req.headers.get('Origin') || '';
    if (origin === url.origin) origin = ''; // cùng địa chỉ với trang thì luôn cho phép
    const ch = corsH(origin, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ch });
    const room = (code) => env.ROOM.get(env.ROOM.idFromName(code));

    if (url.pathname === '/api/ping') return json({ ok: true, keyRequired: !!env.KEY_HASH }, 200, ch);

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!originOk(origin, env)) return json({ error: 'Nguồn không được phép' }, 403, ch);
      const body = await req.text();
      if (body.length > MAX_BODY) return json({ error: 'Bộ đề quá lớn' }, 413, ch);
      let b; try { b = JSON.parse(body); } catch { return json({ error: 'Dữ liệu không đúng' }, 400, ch); }
      if (env.KEY_HASH && (await sha256(String(b.key || ''))) !== env.KEY_HASH) return json({ error: 'Sai mã giáo viên' }, 401, ch);
      const r = cleanQuiz(b.quiz);
      if (r.err) return json({ error: r.err }, 400, ch);
      const hostToken = crypto.randomUUID();
      for (let i = 0; i < 8; i++) {
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const res = await room(code).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ quiz: r.quiz, code, hostToken }) });
        if (res.status === 200) return json({ code, hostToken }, 200, ch);
      }
      return json({ error: 'Không tạo được phòng, thử lại' }, 503, ch);
    }

    let m = url.pathname.match(/^\/api\/room\/(\d{6})$/);
    if (m) {
      const res = await room(m[1]).fetch('https://room/info');
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json;charset=utf-8', ...ch } });
    }

    m = url.pathname.match(/^\/ws\/(\d{6})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Cần WebSocket', { status: 426 });
      if (!originOk(origin, env)) return new Response('Nguồn không được phép', { status: 403 });
      return room(m[1]).fetch(req);
    }
    return json({ error: 'Không tìm thấy' }, 404, ch);
  },
};

// ---- tiện ích chấm điểm ----
function norm(s) {
  return String(s).normalize('NFC').toLowerCase()
    .replace(/[“”„‟]/g, '"').replace(/[‘’‚‛]/g, "'")
    .replace(/\s+/g, ' ').trim().replace(/[.!?。]+$/, '');
}
function num(s) {
  const t = s.replace(/\s/g, '');
  if (/^[+-]?\d+([.,]\d+)?$/.test(t)) return parseFloat(t.replace(',', '.'));
  const f = t.match(/^([+-]?\d+)\/(\d+)$/);
  if (f && +f[2] !== 0) return +f[1] / +f[2];
  return null;
}
function eqAns(a, b) {
  if (a === b) return true;
  const x = num(a), y = num(b);
  return x !== null && y !== null && Math.abs(x - y) < 1e-9 * Math.max(1, Math.abs(x));
}
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const key3 = (i) => String(i).padStart(3, '0');

export class QuizRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.s = null; this.qs = []; this.players = new Map(); this._lb = null;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get('s')) || null;
      if (this.s) {
        this.qs = [...(await ctx.storage.list({ prefix: 'q:' })).values()];
        for (const p of (await ctx.storage.list({ prefix: 'p:' })).values()) this.players.set(p.id, p);
      }
    });
  }

  // ----- vào/ra -----
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      if (this.s) return new Response('exists', { status: 409 });
      const { quiz, code, hostToken } = await req.json();
      const now = Date.now();
      this.s = { code, hostToken, title: quiz.title, settings: quiz.settings, nq: quiz.questions.length, phase: 'lobby', qi: -1, qStart: 0, qEnd: 0, locked: false, created: now, cleanupAt: now + TTL_LOBBY };
      this.qs = quiz.questions;
      const items = { s: this.s };
      quiz.questions.forEach((q, i) => { items['q:' + key3(i)] = q; });
      const keys = Object.keys(items);
      for (let i = 0; i < keys.length; i += 100) {
        const chunk = {}; for (const k of keys.slice(i, i + 100)) chunk[k] = items[k];
        await this.ctx.storage.put(chunk);
      }
      await this.sched();
      return new Response('ok');
    }
    if (url.pathname === '/info') {
      if (!this.s) return json({ error: 'Không có phòng này' }, 404);
      return json({ title: this.s.title, teams: this.s.settings.teams, phase: this.s.phase, locked: this.s.locked, ended: this.s.phase === 'end' });
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Cần WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: null });
    if (!this.s) { server.send(JSON.stringify({ t: 'err', code: 'noroom', msg: 'Không có phòng này (mã sai hoặc phòng đã đóng)' })); server.close(1000, 'noroom'); }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > 4000) return;
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (!this.s) return ws.send(JSON.stringify({ t: 'err', code: 'noroom', msg: 'Phòng đã đóng' }));
    const att = ws.deserializeAttachment() || {};
    if (m.t === 'hello') return this.hello(ws, m);
    if (m.t === 'join') return att.role ? undefined : this.join(ws, m);
    if (att.role === 'host') return this.hostCmd(ws, m);
    if (att.role === 'p') return this.playerCmd(ws, att.pid, m);
  }

  webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    try { ws.close(1000, 'bye'); } catch {}
    if (att.role) this.sendHost();
  }
  webSocketError() {}

  err(ws, code, msg, fatal = false) { try { ws.send(JSON.stringify({ t: 'err', code, msg, fatal })); } catch {} }

  hello(ws, m) {
    if (m.role === 'host') {
      if (m.token !== this.s.hostToken) return this.err(ws, 'badtoken', 'Phiên của cô đã hết hạn hoặc sai mã', true);
      ws.serializeAttachment({ role: 'host' });
      return ws.send(JSON.stringify(this.hostView()));
    }
    const p = this.players.get(m.pid);
    if (!p || p.token !== m.token) return this.err(ws, 'badplayer', 'Cần nhập lại tên để vào phòng', true);
    ws.serializeAttachment({ role: 'p', pid: p.id });
    ws.send(JSON.stringify(this.playerView(p.id)));
    this.sendHost();
  }

  async join(ws, m) {
    const s = this.s;
    if (s.phase === 'end') return this.err(ws, 'ended', 'Phòng thi đã kết thúc', true);
    if (s.locked) return this.err(ws, 'locked', 'Cô đã khóa phòng, không vào thêm được', true);
    if (!s.settings.late && s.phase !== 'lobby') return this.err(ws, 'started', 'Phòng đã bắt đầu thi', true);
    const name = String(m.name || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIM.name);
    if (!name) return this.err(ws, 'name', 'Nhập tên của em');
    let team = 0;
    if (s.settings.teams > 0) team = clamp(int(m.team, 0), 1, s.settings.teams);
    if (s.settings.teams > 0 && !int(m.team, 0)) return this.err(ws, 'team', 'Chọn tổ của em');
    const low = name.toLowerCase();
    let p = [...this.players.values()].find((x) => x.name.toLowerCase() === low);
    if (p) {
      if (this.isOnline(p.id)) return this.err(ws, 'dup', 'Đã có bạn dùng tên này, thêm họ hoặc lớp vào tên nhé');
      p.token = crypto.randomUUID(); // nối lại từ máy khác khi bạn cũ đang offline
      if (team) p.team = team;
    } else {
      if (this.players.size >= MAX_P) return this.err(ws, 'full', 'Phòng đã đủ người', true);
      p = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name, team, score: 0, streak: 0, ans: {}, joined: Date.now() };
      this.players.set(p.id, p);
    }
    this._lb = null;
    this.ctx.storage.put('p:' + p.id, p);
    this.touch();
    ws.serializeAttachment({ role: 'p', pid: p.id });
    ws.send(JSON.stringify({ t: 'joined', pid: p.id, token: p.token, name: p.name }));
    ws.send(JSON.stringify(this.playerView(p.id)));
    this.sendHost();
  }

  // ----- lệnh của cô -----
  hostCmd(ws, m) {
    const s = this.s;
    switch (m.t) {
      case 'start': if (s.phase === 'lobby' && this.players.size > 0) this.startQuestion(0); break;
      case 'next':
        if (s.phase === 'reveal') { if (s.qi + 1 < s.nq) this.startQuestion(s.qi + 1); else this.finish(); }
        break;
      case 'endq': if (s.phase === 'question') this.closeQuestion(); break;
      case 'finish': if (s.phase === 'question' || s.phase === 'reveal') this.finish(); break;
      case 'lock': s.locked = !!m.v; this.save(); this.broadcast(); break;
      case 'kick': {
        const p = this.players.get(m.pid); if (!p) break;
        for (const w of this.ctx.getWebSockets()) { const a = w.deserializeAttachment() || {}; if (a.pid === p.id) { this.err(w, 'kicked', 'Cô đã mời em ra khỏi phòng', true); try { w.close(4000, 'kicked'); } catch {} } }
        this.players.delete(p.id); this.ctx.storage.delete('p:' + p.id); this._lb = null;
        if (s.phase === 'question') this.maybeAutoEnd();
        this.sendHost(); break;
      }
      case 'reset':
        if (s.phase === 'lobby') break;
        for (const p of this.players.values()) { p.score = 0; p.streak = 0; p.ans = {}; this.ctx.storage.put('p:' + p.id, p); }
        s.phase = 'lobby'; s.qi = -1; this._lb = null; this.touch(); this.save(); this.sched(); this.broadcast(); break;
    }
  }

  // ----- lệnh của học sinh -----
  playerCmd(ws, pid, m) {
    const s = this.s, p = this.players.get(pid);
    if (!p) return;
    if (m.t === 'answer') {
      if (s.phase !== 'question' || m.qi !== s.qi || Date.now() > s.qEnd + 600 || p.ans[s.qi]) return;
      const q = this.qs[s.qi], order = this.order(pid, s.qi);
      let a, d;
      if (q.type === 'mc') {
        d = int(m.a, -1); if (d < 0 || d >= q.opts.length) return;
        a = order[d];
      } else if (q.type === 'multi') {
        if (!Array.isArray(m.a)) return;
        d = [...new Set(m.a.map((x) => int(x, -1)))].filter((x) => x >= 0 && x < q.opts.length);
        if (!d.length) return;
        a = d.map((x) => order[x]).sort((x, y) => x - y); d.sort((x, y) => x - y);
      } else {
        a = d = String(m.a ?? '').trim().slice(0, LIM.ans); if (!a) return;
      }
      const limit = this.limit(s.qi);
      p.ans[s.qi] = { a, d, ms: clamp(Date.now() - s.qStart, 0, limit) };
      this.ctx.storage.put('p:' + p.id, p);
      ws.send(JSON.stringify({ t: 'ack', qi: s.qi }));
      this.sendHost({ cnt: true });
      this.maybeAutoEnd();
    } else if (m.t === 'review' && s.phase === 'end') {
      ws.send(JSON.stringify({ t: 'review', items: this.review(pid) }));
    }
  }

  // ----- luồng trò chơi -----
  limit(i) { return (this.qs[i].time || this.s.settings.time) * 1000; }

  startQuestion(i) {
    const s = this.s, now = Date.now();
    s.qi = i; s.phase = 'question'; s.qStart = now; s.qEnd = now + this.limit(i);
    this.touch(); this.save(); this.sched(); this.broadcast();
  }

  maybeAutoEnd() {
    const s = this.s;
    if (s.phase !== 'question' || !s.settings.autoEnd) return;
    const on = this.onlineSet();
    let need = 0, got = 0;
    for (const p of this.players.values()) if (on.has(p.id)) { need++; if (p.ans[s.qi]) got++; }
    if (need > 0 && got >= need) this.closeQuestion();
  }

  closeQuestion() {
    const s = this.s;
    if (s.phase !== 'question') return;
    const q = this.qs[s.qi], limit = this.limit(s.qi);
    for (const p of this.players.values()) {
      const a = p.ans[s.qi];
      if (!a) { p.streak = 0; continue; }
      a.ok = this.judge(q, a.a);
      a.pts = a.ok ? Math.round(1000 * q.mult * (s.settings.speed ? 1 - 0.5 * (a.ms / limit) : 1)) : 0;
      p.score += a.pts; p.streak = a.ok ? p.streak + 1 : 0;
      this.ctx.storage.put('p:' + p.id, p);
    }
    s.phase = 'reveal'; this._lb = null;
    this.touch(); this.save(); this.sched(); this.broadcast();
  }

  finish() {
    const s = this.s;
    if (s.phase === 'question') this.closeQuestion();
    s.phase = 'end'; s.cleanupAt = Date.now() + TTL_END; this._lb = null;
    this.save(); this.sched(); this.broadcast();
  }

  async alarm() {
    const s = this.s; if (!s) return;
    const now = Date.now();
    if (s.phase === 'question' && now >= s.qEnd - 30) this.closeQuestion();
    if (now >= s.cleanupAt) {
      for (const w of this.ctx.getWebSockets()) { this.err(w, 'noroom', 'Phòng đã đóng', true); try { w.close(1000, 'closed'); } catch {} }
      await this.ctx.storage.deleteAll();
      this.s = null; this.players.clear(); this.qs = []; return;
    }
    await this.sched();
  }

  judge(q, a) {
    if (q.type === 'mc') return q.correct.includes(a);
    if (q.type === 'multi') return a.length === q.correct.length && q.correct.every((i) => a.includes(i));
    const x = norm(a); return q.answers.some((t) => eqAns(norm(t), x));
  }

  // ----- trạng thái và lưu trữ -----
  touch() { const s = this.s; if (s.phase !== 'end') s.cleanupAt = Date.now() + (s.phase === 'lobby' ? TTL_LOBBY : TTL_PLAY); }
  save() { return this.ctx.storage.put('s', this.s); }
  async sched() {
    const s = this.s; if (!s) return;
    let at = s.cleanupAt;
    if (s.phase === 'question' && s.qEnd < at) at = s.qEnd;
    await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 5));
  }

  onlineSet() {
    const on = new Set();
    for (const w of this.ctx.getWebSockets()) { const a = w.deserializeAttachment() || {}; if (a.role === 'p') on.add(a.pid); }
    return on;
  }
  isOnline(pid) { return this.onlineSet().has(pid); }

  order(pid, qi) {
    const q = this.qs[qi], n = q.opts ? q.opts.length : 0, id = [...Array(n).keys()];
    if (!this.s.settings.shuffleOpts || q.fixed || n < 3) return id;
    const r = rng(fnv(`${pid}:${qi}:${this.s.code}`));
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [id[i], id[j]] = [id[j], id[i]]; }
    return id;
  }

  lb() {
    if (this._lb) return this._lb;
    const list = [...this.players.values()].map((p) => ({ p, ok: Object.values(p.ans).filter((a) => a.ok).length }));
    list.sort((a, b) => b.p.score - a.p.score || a.p.name.localeCompare(b.p.name, 'vi'));
    const rank = new Map(); let last = -1, r = 0;
    list.forEach((x, i) => { if (x.p.score !== last) { r = i + 1; last = x.p.score; } rank.set(x.p.id, r); });
    const teams = [];
    if (this.s.settings.teams > 0) {
      for (let t = 1; t <= this.s.settings.teams; t++) {
        const m = list.filter((x) => x.p.team === t);
        if (m.length) { const sum = m.reduce((a, x) => a + x.p.score, 0); teams.push({ team: t, n: m.length, sum, avg: Math.round(sum / m.length) }); }
      }
      teams.sort((a, b) => b.avg - a.avg);
    }
    return (this._lb = { list, rank, teams });
  }

  pubQ(q, order, reveal) {
    const o = { type: q.type, text: q.text, passage: q.passage, img: q.img, mult: q.mult, multi: q.type === 'multi', limit: this.limit(this.s.qi) };
    if (q.opts) o.opts = order.map((i) => q.opts[i]);
    if (reveal) {
      o.explain = q.explain;
      if (q.type === 'fill') o.answers = q.answers; else o.correct = q.correct.map((c) => order.indexOf(c)).sort((a, b) => a - b);
    }
    return o;
  }

  base() {
    const s = this.s;
    return { t: 'st', code: s.code, title: s.title, phase: s.phase, qi: s.qi, nq: s.nq, locked: s.locked, teams: s.settings.teams, speed: s.settings.speed, shuffle: s.settings.shuffleOpts, np: this.players.size, online: this.onlineSet().size };
  }

  hostView() {
    const s = this.s, v = this.base(), lb = this.lb();
    if (s.phase === 'lobby') {
      const on = this.onlineSet();
      v.players = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, team: p.team, on: on.has(p.id) }));
    } else if (s.phase === 'question') {
      const q = this.qs[s.qi];
      v.q = this.pubQ(q, q.opts ? [...q.opts.keys()] : [], false);
      v.left = Math.max(0, s.qEnd - Date.now());
      v.answered = [...this.players.values()].filter((p) => p.ans[s.qi]).length;
    } else if (s.phase === 'reveal') {
      const q = this.qs[s.qi], id = q.opts ? [...q.opts.keys()] : [];
      v.q = this.pubQ(q, id, true);
      const st = { right: 0, wrong: 0, none: 0, opts: q.opts ? q.opts.map(() => 0) : null, top: {} };
      for (const p of this.players.values()) {
        const a = p.ans[s.qi];
        if (!a) { st.none++; continue; }
        if (a.ok) st.right++; else st.wrong++;
        if (q.type === 'mc') st.opts[a.a]++;
        else if (q.type === 'multi') a.a.forEach((i) => st.opts[i]++);
        else { const k = norm(a.a); st.top[k] = (st.top[k] || 0) + 1; }
      }
      if (q.type === 'fill') st.top = Object.entries(st.top).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a, n]) => ({ a, n }));
      v.stats = st;
      v.top = lb.list.slice(0, 10).map((x) => ({ rank: lb.rank.get(x.p.id), name: x.p.name, team: x.p.team, score: x.p.score, gain: x.p.ans[s.qi]?.pts || 0 }));
      v.teamBoard = lb.teams; v.last = s.qi + 1 >= s.nq;
    } else {
      v.board = lb.list.map((x) => ({ rank: lb.rank.get(x.p.id), name: x.p.name, team: x.p.team, score: x.p.score, ok: x.ok }));
      v.teamBoard = lb.teams;
      v.qstats = this.qs.map((q, i) => {
        let ok = 0, n = 0;
        for (const p of this.players.values()) { const a = p.ans[i]; if (a) { n++; if (a.ok) ok++; } }
        return { i, text: q.text.slice(0, 140), ok, n, total: this.players.size };
      });
      v.full = {
        questions: this.qs.map((q) => q.text.slice(0, 80)),
        rows: lb.list.map((x) => ({ name: x.p.name, team: x.p.team, score: x.p.score, marks: this.qs.map((_, i) => { const a = x.p.ans[i]; return a ? (a.ok ? a.pts : 0) : null; }) })),
      };
    }
    return v;
  }

  playerView(pid) {
    const s = this.s, p = this.players.get(pid), lb = this.lb(), v = this.base();
    v.me = { id: p.id, name: p.name, team: p.team, score: p.score, rank: lb.rank.get(pid), streak: p.streak };
    if (s.phase === 'question') {
      const q = this.qs[s.qi];
      v.q = this.pubQ(q, this.order(pid, s.qi), false);
      v.left = Math.max(0, s.qEnd - Date.now());
      const a = p.ans[s.qi]; v.done = !!a; if (a) v.mine = a.d;
    } else if (s.phase === 'reveal') {
      const q = this.qs[s.qi], a = p.ans[s.qi];
      v.q = this.pubQ(q, this.order(pid, s.qi), true);
      v.res = { ok: a ? !!a.ok : null, pts: a ? a.pts : 0, mine: a ? a.d : null, of: this.players.size, last: s.qi + 1 >= s.nq };
    } else if (s.phase === 'end') {
      v.res = { of: this.players.size, correct: Object.values(p.ans).filter((a) => a.ok).length };
      if (s.settings.teams) v.teamBoard = lb.teams;
    }
    return v;
  }

  review(pid) {
    const p = this.players.get(pid); if (!p) return [];
    let prevPassage = '';
    return this.qs.map((q, i) => {
      const order = this.order(pid, i), a = p.ans[i];
      const it = { type: q.type, text: q.text, img: q.img, explain: q.explain, ok: a ? !!a.ok : null, pts: a ? a.pts : 0, mine: a ? a.d : null };
      if (q.passage && q.passage !== prevPassage) it.passage = q.passage;
      prevPassage = q.passage || prevPassage;
      if (q.opts) { it.opts = order.map((k) => q.opts[k]); it.correct = q.correct.map((c) => order.indexOf(c)).sort((x, y) => x - y); } else it.answers = q.answers;
      return it;
    });
  }

  // ----- gửi tin -----
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  sendHost(opt = {}) {
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      if (a.role !== 'host') continue;
      if (opt.cnt) this.send(w, { t: 'cnt', answered: [...this.players.values()].filter((p) => p.ans[this.s.qi]).length, np: this.players.size, online: this.onlineSet().size });
      else this.send(w, this.hostView());
    }
  }
  broadcast() {
    const hv = JSON.stringify(this.hostView());
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      if (a.role === 'host') { try { w.send(hv); } catch {} } else if (a.role === 'p' && this.players.has(a.pid)) this.send(w, this.playerView(a.pid));
    }
  }
}
