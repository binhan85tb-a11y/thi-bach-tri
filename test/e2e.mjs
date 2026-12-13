// Kiểm thử đầu-cuối: giả lập cô + học sinh qua WebSocket. Chạy: node e2e.mjs [http://localhost:8787]
import WebSocket from 'ws';
const API = process.argv[2] || 'http://localhost:8787';
const WS = API.replace(/^http/, 'ws');
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  ✗', msg); } else console.log('  ✓', msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cli {
  constructor(code) {
    this.msgs = []; this.waiters = []; this.st = null;
    this.ws = new WebSocket(`${WS}/ws/${code}`, { headers: { Origin: 'http://localhost:8080' } });
    this.ws.on('message', (d) => {
      const s = d.toString(); if (s === 'pong') return;
      const m = JSON.parse(s); this.msgs.push(m); if (m.t === 'st') this.st = m;
      this.waiters = this.waiters.filter((w) => !(w.f(m) && (w.r(m), true)));
    });
    this.opened = new Promise((r) => this.ws.on('open', r));
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  wait(f, ms = 9000) {
    const hit = this.msgs.slice().reverse().find((m) => false); // chỉ chờ tin mới
    return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); this.waiters.push({ f, r: (m) => { clearTimeout(t); res(m); } }); });
  }
  phase(p, ms) { return this.st && this.st.phase === p ? Promise.resolve(this.st) : this.wait((m) => m.t === 'st' && m.phase === p, ms); }
}

async function create(quiz, key) {
  const r = await fetch(API + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json', Origin: 'http://localhost:8080' }, body: JSON.stringify({ quiz, key }) });
  return { status: r.status, ...(await r.json()) };
}
async function host(code, token) { const h = new Cli(code); await h.opened; h.send({ t: 'hello', role: 'host', token }); await h.phase('lobby'); return h; }
async function join(code, name, team) {
  const p = new Cli(code); await p.opened; p.send({ t: 'join', name, team });
  const j = await p.wait((m) => m.t === 'joined' || m.t === 'err'); p.joined = j; return p;
}

const quiz = {
  title: 'Thử nghiệm', settings: { time: 5, speed: true, teams: 2, autoEnd: true },
  questions: [
    { type: 'mc', text: 'Câu 1: $2+3=?$', opts: ['4', '5', '6', '7'], correct: [1], explain: 'Vì $2+3=5$.' },
    { type: 'multi', text: 'Chọn các số chẵn', opts: ['1', '2', '3', '4'], correct: [1, 3], explain: '2 và 4' },
    { type: 'fill', text: '1/2 bằng bao nhiêu?', answers: ['0.5'], explain: 'Chia 1 cho 2', mult: 2 },
  ],
};

console.log('1) Tạo phòng, kiểm tra dữ liệu xấu');
let r = await create({ title: 'x', questions: [] }); ok(r.status === 400, 'bộ đề rỗng bị từ chối: ' + r.error);
r = await create({ questions: [{ type: 'mc', text: 'a', opts: ['1', '2'], correct: [] }] }); ok(r.status === 400, 'thiếu đáp án đúng bị từ chối: ' + r.error);
r = await create(quiz); ok(r.status === 200 && /^\d{6}$/.test(r.code), 'tạo phòng ' + r.code);
const { code, hostToken } = r;
let info = await (await fetch(`${API}/api/room/${code}`)).json(); ok(info.title === 'Thử nghiệm' && info.teams === 2, 'info phòng đúng');
ok((await fetch(`${API}/api/room/999999`)).status === 404, 'phòng không tồn tại → 404');

console.log('2) Cô và học sinh vào phòng');
const bad = new Cli(code); await bad.opened; bad.send({ t: 'hello', role: 'host', token: 'sai' });
ok((await bad.wait((m) => m.t === 'err')).code === 'badtoken', 'sai mã cô bị từ chối');
const H = await host(code, hostToken);
const A = await join(code, 'An', 1), B = await join(code, 'Bình', 2), C = await join(code, 'Chi', 1);
ok(A.joined.t === 'joined' && !!A.joined.token, 'An vào được');
const dup = await join(code, 'an', 1); ok(dup.joined.t === 'err' && dup.joined.code === 'dup', 'trùng tên bị báo');
const noteam = await join(code, 'Dũng', 0); ok(noteam.joined.t === 'err' && noteam.joined.code === 'team', 'chưa chọn tổ bị báo');
await sleep(200);
ok(H.st.players.length === 3, 'cô thấy 3 học sinh trong phòng chờ');

console.log('3) Câu 1 (trắc nghiệm): An đúng nhanh, Bình sai, Chi bỏ trống → hết giờ tự đóng');
H.send({ t: 'start' });
const q1 = await A.phase('question');
ok(q1.q.opts.length === 4 && q1.q.correct === undefined, 'học sinh nhận câu hỏi, KHÔNG có đáp án');
ok(!JSON.stringify(q1).includes('"correct"'), 'không lộ trường correct');
await sleep(300); A.send({ t: 'answer', qi: 0, a: 1 }); B.send({ t: 'answer', qi: 0, a: 0 });
const t0 = Date.now();
const rv1 = await H.phase('reveal', 9000);
ok(Math.abs(Date.now() - t0 - 4400) < 1500, `tự đóng khi hết giờ (~${Date.now() - t0}ms)`);
ok(rv1.stats.right === 1 && rv1.stats.wrong === 1 && rv1.stats.none === 1, 'thống kê 1 đúng/1 sai/1 bỏ trống');
ok(rv1.stats.opts[1] === 1 && rv1.stats.opts[0] === 1, 'đếm theo đáp án');
ok(rv1.top[0].name === 'An' && rv1.top[0].score > 900 && rv1.top[0].score <= 1000, 'An điểm ~' + rv1.top[0].score);
const aR = await A.phase('reveal');
ok(aR.res.ok === true && aR.res.pts === rv1.top[0].score && aR.q.explain.includes('2+3'), 'An thấy đúng + lời giải');
const bR = await B.phase('reveal'); ok(bR.res.ok === false && bR.res.pts === 0, 'Bình sai 0 điểm');
const cR = await C.phase('reveal'); ok(cR.res.ok === null, 'Chi: hết giờ chưa trả lời');

console.log('4) Câu 2 (nhiều đáp án): cả 3 trả lời → tự đóng ngay');
H.send({ t: 'next' }); await A.phase('question');
await sleep(150);
const nA = A.st.qi; ok(nA === 1, 'sang câu 2');
A.send({ t: 'answer', qi: 1, a: [3, 1] }); B.send({ t: 'answer', qi: 1, a: [1] }); C.send({ t: 'answer', qi: 1, a: [1, 3] });
const t1 = Date.now(); const rv2 = await H.wait((m) => m.t === 'st' && m.phase === 'reveal' && m.qi === 1, 3000);
ok(Date.now() - t1 < 1500, 'đóng sớm khi mọi người đã trả lời');
ok(rv2.stats.right === 2 && rv2.stats.wrong === 1, 'đúng 2 (An, Chi), sai 1 (Bình)');
const rA = await A.wait((m) => m.t === 'st' && m.phase === 'reveal' && m.qi === 1).catch(() => A.st); ok(A.st.res.ok === true, 'An đúng câu nhiều đáp án');

console.log('5) Câu 3 (điền, điểm x2): 1/2, 0,5, 3');
H.send({ t: 'next' }); await A.wait((m) => m.t === 'st' && m.phase === 'question' && m.qi === 2);
A.send({ t: 'answer', qi: 2, a: '1/2' }); B.send({ t: 'answer', qi: 2, a: '0,5' }); C.send({ t: 'answer', qi: 2, a: '3' });
const rv3 = await H.wait((m) => m.t === 'st' && m.phase === 'reveal' && m.qi === 2, 3000);
ok(rv3.stats.right === 2 && rv3.stats.wrong === 1, 'tương đương số: 1/2 và 0,5 đều đúng');
ok(rv3.last === true && rv3.q.answers[0] === '0.5', 'câu cuối, có đáp án');
ok(rv3.top[0].gain > 1800, 'điểm gấp đôi: +' + rv3.top[0].gain);
ok(rv3.teamBoard.length === 2, 'có bảng xếp hạng tổ');

console.log('6) Kết thúc, xem lại bài, nối lại');
H.send({ t: 'next' }); const end = await H.phase('end');
ok(end.board.length === 3 && end.board[0].rank === 1, 'bảng xếp hạng cuối ' + end.board.map((x) => `${x.name}:${x.score}`).join(' '));
ok(end.qstats.length === 3 && end.qstats[0].ok === 1, 'thống kê từng câu');
ok(end.full.rows.length === 3 && end.full.rows[0].marks.length === 3, 'dữ liệu xuất CSV');
A.send({ t: 'review' }); const rev = await A.wait((m) => m.t === 'review');
ok(rev.items.length === 3 && rev.items[0].ok === true && rev.items[0].explain.includes('2+3') && rev.items[1].correct.join() === '1,3', 'An xem lại bài: có đáp án + lời giải');
const A2 = new Cli(code); await A2.opened; A2.send({ t: 'hello', role: 'player', pid: A.joined.pid, token: A.joined.token });
const back = await A2.phase('end'); ok(back.me.name === 'An' && back.me.score > 0, 'nối lại bằng mã thiết bị giữ nguyên điểm');
const A3 = new Cli(code); await A3.opened; A3.send({ t: 'hello', role: 'player', pid: A.joined.pid, token: 'sai' });
ok((await A3.wait((m) => m.t === 'err')).code === 'badplayer', 'sai mã thiết bị bị từ chối');
const late = await join(code, 'Muộn', 1); ok(late.joined.code === 'ended', 'phòng đã kết thúc không vào thêm');

console.log('7) Đảo đáp án theo từng em');
r = await create({ title: 'Đảo', settings: { time: 10, shuffleOpts: true }, questions: [{ type: 'mc', text: 'Chọn Đúng', opts: ['sai1', 'ĐÚNG', 'sai2', 'sai3', 'sai4'], correct: [1] }] });
const H2 = await host(r.code, r.hostToken); const orders = new Set(); const players = [];
for (const n of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) players.push(await join(r.code, n, 0));
H2.send({ t: 'start' });
for (const p of players) { const st = await p.phase('question'); orders.add(st.q.opts.join('|')); const idx = st.q.opts.indexOf('ĐÚNG'); p.send({ t: 'answer', qi: 0, a: idx }); }
ok(orders.size > 1, `thứ tự đáp án khác nhau giữa các em (${orders.size} kiểu)`);
const rv = await H2.phase('reveal'); ok(rv.stats.right === 6, 'em nào chọn đúng chữ "ĐÚNG" cũng được tính đúng (ánh xạ đúng)');
ok(rv.q.opts[1] === 'ĐÚNG', 'màn hình cô giữ thứ tự gốc');

console.log('8) Khóa phòng, mời ra, chơi lại');
r = await create({ title: 'K', settings: { time: 10 }, questions: [{ type: 'mc', text: 'q', opts: ['a', 'b'], correct: [0] }] });
const H3 = await host(r.code, r.hostToken); const k1 = await join(r.code, 'Một', 0);
H3.send({ t: 'lock', v: true }); await sleep(150);
const k2 = await join(r.code, 'Hai', 0); ok(k2.joined.code === 'locked', 'phòng khóa không vào thêm');
H3.send({ t: 'lock', v: false }); await sleep(150);
const k3 = await join(r.code, 'Ba', 0); ok(k3.joined.t === 'joined', 'mở khóa vào lại được');
H3.send({ t: 'kick', pid: k3.joined.pid }); await sleep(200);
ok(H3.st.players.length === 1 + 0 || H3.st.players.length === 1, 'mời Ba ra, còn ' + H3.st.players.length);
H3.send({ t: 'start' }); await k1.phase('question'); k1.send({ t: 'answer', qi: 0, a: 0 });
await H3.phase('reveal'); H3.send({ t: 'finish' }); await H3.phase('end');
H3.send({ t: 'reset' }); const lob = await H3.phase('lobby'); await sleep(200);
ok(H3.st.phase === 'lobby' && H3.st.players[0].name === 'Một', 'chơi lại: về phòng chờ, giữ danh sách');

console.log(fails ? `\nCÓ ${fails} LỖI` : '\nTẤT CẢ ĐẠT');
process.exit(fails ? 1 : 0);
