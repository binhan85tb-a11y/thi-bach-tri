import { API, $, h, R, RS, LET, connect, timer, stopTimer, LS, clean } from './common.js';
import { parseQuiz, toText, SAMPLE, AI_PROMPT } from './quizfmt.js';
import { amThanh } from './nhac.js';

const app = $('#app');
const H = { conn: null, st: null, code: '', token: '', banner: null, full: false, qrFor: '', qrEl: null, cnt: null };
const brand = () => h('div', { class: 'brand' }, h('i', {}, 'BT'), h('span', {}, 'Thi trực tiếp · Bảng điều khiển của cô'));
const show = (...k) => { app.replaceChildren(...clean(k)); window.scrollTo(0, 0); };
const setBanner = (on) => { if (on && !H.banner) { H.banner = h('div', { class: 'banner' }, 'Mất kết nối, đang nối lại…'); document.body.append(H.banner); } else if (!on && H.banner) { H.banner.remove(); H.banner = null; } };
const base = () => location.origin + location.pathname.replace(/[^/]*$/, '');
const joinUrl = (code) => { const a = new URLSearchParams(location.search).get('api'); return `${base()}?c=${code}${a ? '&api=' + encodeURIComponent(a) : ''}`; };
const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0);

// =============== màn hình soạn đề ===============
async function viewSetup(msg = '') {
  stopTimer(); setBanner(false); amThanh(null);
  if (H.conn) { H.conn.close(); H.conn = null; }
  let keyReq = false, pingErr = '';
  try { keyReq = (await (await fetch(API + '/api/ping')).json()).keyRequired; } catch { pingErr = 'Chưa kết nối được máy chủ phòng thi (' + API + '). Cô kiểm tra mạng, hoặc báo em kiểm tra máy chủ.'; }

  const ta = h('textarea', { spellcheck: 'false', placeholder: 'Dán hoặc gõ bộ đề ở đây. Bấm "Đề mẫu" để xem định dạng.' });
  ta.value = LS.get('thi.draft') || '';
  const pv = h('div', {}), sum = h('div', { class: 'row' }), btn = h('button', { class: 'btn pri lg', disabled: true }, 'Tạo phòng thi');
  const title = h('input', { type: 'text', maxlength: 120, placeholder: 'Tên bộ đề' });
  const time = h('input', { type: 'number', min: 5, max: 600, value: 30 });
  const teams = h('select', {}, ...[0, 2, 3, 4, 5, 6, 8].map((n) => h('option', { value: n }, n ? `${n} tổ` : 'Cá nhân (không chia tổ)')));
  const cb = (label, on) => { const i = h('input', { type: 'checkbox' }); i.checked = on; return [i, h('label', { class: 'chk' }, i, label)]; };
  const [speed, speedL] = cb('Tính điểm theo tốc độ (trả lời càng nhanh điểm càng cao)', true);
  const [autoEnd, autoL] = cb('Tự chuyển sang lời giải khi cả lớp đã trả lời xong', true);
  const [shuffle, shufL] = cb('Đảo thứ tự đáp án trên điện thoại từng em (chống nhìn bài bạn)', false);
  const [late, lateL] = cb('Cho phép vào phòng sau khi đã bắt đầu', true);
  const key = h('input', { type: 'password', placeholder: 'Mã giáo viên', autocomplete: 'current-password', value: LS.get('thi.key') || '' });

  let cur = null;
  const refresh = () => {
    LS.set('thi.draft', ta.value);
    const r = parseQuiz(ta.value); cur = r;
    sum.replaceChildren();
    const n = r.quiz.questions.length;
    if (!ta.value.trim()) pv.replaceChildren(h('p', { class: 'muted' }, 'Chưa có đề. Bấm "Đề mẫu", hoặc nhờ AI soạn bằng nút "Chép lệnh cho AI".'));
    else {
      sum.append(h('span', { class: 'pill' }, `${n} câu`), h('span', { class: 'pill' }, `${r.types.mc} một đáp án`), h('span', { class: 'pill' }, `${r.types.multi} nhiều đáp án`), h('span', { class: 'pill' }, `${r.types.fill} điền đáp án`));
      pv.replaceChildren(...clean([
        ...r.issues.slice(0, 30).map((i) => h('div', { class: 'issue ' + i.level }, `${i.level === 'error' ? '✗' : '!'} Dòng ${i.line}: ${i.msg}`)),
        r.issues.length > 30 && h('div', { class: 'muted small' }, `…và ${r.issues.length - 30} mục khác`),
        n > 0 && previewList(r.quiz)]));
    }
    btn.disabled = !n || r.errors > 0;
    btn.title = r.errors ? 'Sửa hết lỗi màu đỏ trước khi tạo phòng' : '';
  };
  let t0; ta.addEventListener('input', () => { clearTimeout(t0); t0 = setTimeout(refresh, 300); });

  const applyHeader = (r) => {
    const s = r.quiz.settings; if (r.quiz.title) title.value = r.quiz.title;
    if (s.time) time.value = s.time; if (s.speed !== undefined) speed.checked = s.speed;
    if (s.teams !== undefined) teams.value = s.teams; if (s.shuffleOpts !== undefined) shuffle.checked = s.shuffleOpts;
  };
  const load = (text) => { ta.value = text; const r = parseQuiz(text); applyHeader(r); refresh(); };

  const fileIn = h('input', { type: 'file', accept: '.txt,.json,.md', class: 'hidden', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return; const t = await f.text();
    try { if (f.name.endsWith('.json')) { const j = JSON.parse(t); load(toText(j.quiz || j)); return; } } catch {}
    load(t); e.target.value = '';
  } });
  const sets = LS.get('thi.sets') || [];
  const setSel = h('select', { onchange: (e) => { const s = sets[+e.target.value]; if (s) load(s.text); e.target.value = ''; } }, h('option', { value: '' }, `Đề đã lưu (${sets.length})`), ...sets.map((s, i) => h('option', { value: i }, s.name)));
  setSel.value = '';

  const saved = LS.get('thi.host');
  const resume = saved && Date.now() - saved.ts < 8 * 3600e3 && h('div', { class: 'card' }, h('div', { class: 'row sp' },
    h('div', {}, h('b', {}, `Phòng đang mở: ${saved.code}`), h('div', { class: 'muted' }, saved.title)),
    h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => { H.code = saved.code; H.token = saved.token; enterRoom(); } }, 'Vào lại phòng này'), h('button', { class: 'btn', onclick: () => { LS.del('thi.host'); viewSetup(); } }, 'Bỏ'))));

  btn.onclick = async () => {
    const r = parseQuiz(ta.value); if (r.errors || !r.quiz.questions.length) return;
    btn.disabled = true; btn.textContent = 'Đang tạo phòng…';
    const quiz = { title: title.value.trim() || r.quiz.title || 'Bộ đề', settings: { time: +time.value || 30, speed: speed.checked, teams: +teams.value, autoEnd: autoEnd.checked, shuffleOpts: shuffle.checked, late: late.checked }, questions: r.quiz.questions };
    try {
      const res = await fetch(API + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quiz, key: key.value }) });
      const j = await res.json();
      if (!res.ok) { btn.disabled = false; btn.textContent = 'Tạo phòng thi'; return viewSetup(j.error || 'Không tạo được phòng'); }
      if (keyReq) LS.set('thi.key', key.value);
      H.code = j.code; H.token = j.hostToken; H.title = quiz.title;
      LS.set('thi.host', { code: j.code, token: j.hostToken, title: quiz.title, ts: Date.now() });
      enterRoom();
    } catch { btn.disabled = false; btn.textContent = 'Tạo phòng thi'; viewSetup('Không kết nối được máy chủ. Thử lại sau ít phút.'); }
  };

  const copy = async (text, label) => { try { await navigator.clipboard.writeText(text); flash(label + ' ✓'); } catch { flash('Không chép được, hãy bôi đen và chép tay'); } };
  const flashEl = h('span', { class: 'muted small' }); const flash = (t) => { flashEl.textContent = t; setTimeout(() => (flashEl.textContent = ''), 2500); };

  show(brand(), pingErr && h('div', { class: 'err' }, pingErr), msg && h('div', { class: 'err' }, msg), resume,
    h('div', { class: 'two' },
      h('div', {},
        h('div', { class: 'card' }, h('h2', {}, '1. Bộ đề'),
          h('div', { class: 'row', style: 'margin-bottom:10px' },
            h('button', { class: 'btn', onclick: () => load(SAMPLE) }, 'Đề mẫu'),
            h('button', { class: 'btn', onclick: () => fileIn.click() }, 'Mở tệp…'),
            h('button', { class: 'btn', onclick: () => { const t = ta.value; const n = (parseQuiz(t).quiz.title || title.value || 'de-thi').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'de-thi'; const a = h('a', { href: URL.createObjectURL(new Blob([t], { type: 'text/plain;charset=utf-8' })), download: n + '.txt' }); a.click(); } }, 'Lưu ra tệp'),
            h('button', { class: 'btn', onclick: () => { const nm = (title.value || parseQuiz(ta.value).quiz.title || 'Đề ' + new Date().toLocaleDateString('vi-VN')).trim(); const all = LS.get('thi.sets') || []; const i = all.findIndex((s) => s.name === nm); const it = { name: nm, text: ta.value }; if (i >= 0) all[i] = it; else all.unshift(it); LS.set('thi.sets', all.slice(0, 40)); flash('Đã lưu "' + nm + '" trong trình duyệt này'); } }, 'Lưu vào máy'),
            setSel, fileIn, flashEl),
          ta, h('div', { style: 'margin:10px 0' }, sum), pv),
        h('div', { class: 'card' }, h('h3', {}, 'Nhờ AI soạn đề giúp'),
          h('p', { class: 'muted' }, 'Chép lệnh này, dán vào ChatGPT hoặc Claude, rồi dán tiếp bài tập của cô vào cuối. AI sẽ trả về bộ đề đúng định dạng, cô dán vào ô bên trên.'),
          h('button', { class: 'btn', onclick: () => copy(AI_PROMPT, 'Đã chép lệnh') }, 'Chép lệnh cho AI'))),
      h('div', {},
        h('div', { class: 'card' }, h('h2', {}, '2. Cài đặt'),
          h('label', {}, 'Tên bộ đề', title), h('div', { style: 'height:8px' }),
          h('label', {}, 'Thời gian mỗi câu (giây). Câu nào có "Thời gian:" riêng thì theo câu đó', time), h('div', { style: 'height:8px' }),
          h('label', {}, 'Chia tổ', teams), h('div', { style: 'height:10px' }),
          speedL, autoL, shufL, lateL),
        keyReq && h('div', { class: 'card' }, h('h3', {}, 'Mã giáo viên'), key, h('p', { class: 'muted small' }, 'Mã này chỉ cô biết, để người khác không tạo phòng được.')),
        btn)));
  const si = LS.get('thi.draft'); if (si) { const r = parseQuiz(si); if (r.quiz.title) title.value = r.quiz.title; if (r.quiz.settings.time) time.value = r.quiz.settings.time; }
  refresh();
}

function previewList(quiz) {
  const d = h('details', {}, h('summary', {}, 'Xem thử cách hiển thị (kiểm tra công thức)'));
  let done = false;
  d.addEventListener('toggle', () => {
    if (!d.open || done) return; done = true;
    quiz.questions.slice(0, 60).forEach((q, i) => d.append(h('div', { class: 'pv' }, h('b', {}, `Câu ${i + 1}`), q.passage && R(q.passage, 'passage'), R(q.text),
      q.opts ? q.opts.map((o, k) => h('div', { class: 'o' + (q.correct.includes(k) ? ' right' : '') }, `${q.correct.includes(k) ? '✓' : ' '} ${LET[k]}. `, RS(o))) : h('div', { class: 'o right' }, 'Đáp án: ' + q.answers.join(' | ')),
      q.explain && h('div', { class: 'muted small' }, 'Giải thích: ', RS(q.explain)))));
    if (quiz.questions.length > 60) d.append(h('p', { class: 'muted' }, `…và ${quiz.questions.length - 60} câu nữa`));
  });
  return d;
}

// =============== trong phòng ===============
function enterRoom() {
  show(brand(), h('div', { class: 'card center' }, 'Đang vào phòng…'));
  if (H.conn) H.conn.close();
  H.conn = connect(H.code, { state: (ok) => setBanner(!ok), open() { H.conn.send({ t: 'hello', role: 'host', token: H.token }); }, msg: onMsg });
}
function onMsg(m) {
  if (m.t === 'err') { if (m.fatal) { LS.del('thi.host'); viewSetup(m.msg); } return; }
  if (m.t === 'cnt') { if (H.cnt) H.cnt.textContent = `${m.answered}/${m.online}`; return; }
  if (m.t === 'st') { H.st = m; render(); }
}
const send = (o) => H.conn && H.conn.send(o);

function top(st) {
  return h('div', { class: 'hostbar' }, h('b', {}, st.title), h('span', { class: 'pill' }, `Phòng ${st.code}`), h('span', { class: 'pill' }, `${st.online}/${st.np} em đang online`),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn', onclick: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen() }, 'Toàn màn hình'),
    h('button', { class: 'btn bad', onclick: () => { if (st.phase === 'end' || confirm('Rời bảng điều khiển? Phòng vẫn mở, cô có thể vào lại trong 8 giờ.')) viewSetup(); } }, 'Thoát'));
}

function render() {
  const st = H.st; H.cnt = null;
  stopTimer(); amThanh(st);
  if (st.phase === 'lobby') return viewLobby(st);
  if (st.phase === 'question') return viewQuestion(st);
  if (st.phase === 'reveal') return viewReveal(st);
  viewEnd(st);
}

function qrEl(code) {
  if (H.qrFor === code && H.qrEl) return H.qrEl;
  const q = window.qrcode(0, 'M'); q.addData(joinUrl(code)); q.make();
  H.qrFor = code; return (H.qrEl = h('div', { class: 'qr', html: q.createSvgTag({ scalable: true, cellSize: 4, margin: 3 }) }));
}

function viewLobby(st) {
  const siteHost = location.host + location.pathname.replace(/[^/]*$/, '').replace(/\/$/, '');
  show(top(st),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'gap:28px' },
      h('div', { class: 'grow' }, h('div', { style: 'font-size:1.3rem' }, 'Vào bằng điện thoại: ', h('b', {}, siteHost)), h('div', { class: 'muted' }, 'Nhập mã phòng hoặc quét mã QR'), h('div', { class: 'bigcode' }, st.code)),
      qrEl(st.code))),
    h('div', { class: 'card' }, h('h3', {}, `Học sinh trong phòng (${st.players.length})`),
      st.players.length ? h('div', { class: 'chips' }, st.players.map((p) => h('span', { class: 'chip' + (p.on ? '' : ' off') }, p.name, p.team ? ` · Tổ ${p.team}` : '', h('button', { title: 'Mời ra khỏi phòng', onclick: () => { if (confirm(`Mời ${p.name} ra khỏi phòng?`)) send({ t: 'kick', pid: p.id }); } }, '×')))) : h('p', { class: 'muted' }, 'Chưa có ai vào. Học sinh mở trang và nhập mã phòng.')),
    h('div', { class: 'row' },
      h('button', { class: 'btn pri lg', disabled: !st.players.length, onclick: () => send({ t: 'start' }) }, `Bắt đầu thi (${st.players.length} em)`),
      h('button', { class: 'btn', onclick: () => send({ t: 'lock', v: !st.locked }) }, st.locked ? 'Mở khóa phòng' : 'Khóa phòng (không cho vào thêm)')));
}

function viewQuestion(st) {
  const q = st.q, fill = h('i'), num = h('span', { class: 'tnum' });
  H.cnt = h('b', {}, `${st.answered}/${st.online}`);
  const body = h('div', { class: 'hq' });
  if (q.passage) body.append(R(q.passage, 'passage'));
  body.append(R(q.text, 'qtext'));
  if (q.img) body.append(h('img', { class: 'qimg', src: q.img, alt: '', referrerpolicy: 'no-referrer' }));
  if (q.opts) body.append(h('div', { class: 'opts' }, q.opts.map((o, i) => h('div', { class: 'opt', 'data-i': i }, !st.shuffle && h('span', { class: 'lt' }, LET[i]), RS(o, 'tx')))));
  else body.append(h('div', { class: 'card center muted' }, 'Học sinh đang gõ đáp án trên điện thoại…'));
  show(top(st),
    h('div', { class: 'hostbar' }, h('b', {}, `Câu ${st.qi + 1}/${st.nq}`), h('span', { class: 'pill' }, 'Đã trả lời ', H.cnt), q.multi && h('span', { class: 'pill' }, 'Nhiều đáp án'), q.mult !== 1 && h('span', { class: 'pill' }, q.mult ? 'Điểm x2' : 'Không tính điểm'),
      h('div', { class: 'tbar' }, fill), num, h('button', { class: 'btn pri', onclick: () => send({ t: 'endq' }) }, 'Kết thúc câu')),
    body);
  timer(fill, num, st.left, q.limit);
}

function viewReveal(st) {
  const q = st.q, s = st.stats, total = st.np || 1;
  const body = h('div', { class: 'hq' });
  if (q.passage) body.append(R(q.passage, 'passage'));
  body.append(R(q.text, 'qtext'));
  if (q.opts) {
    body.append(h('div', { class: 'opts' }, q.opts.map((o, i) => h('div', { class: 'opt bar' + (q.correct.includes(i) ? ' right' : ' dim'), 'data-i': i },
      h('div', { class: 'fillbar', style: `width:${pct(s.opts[i], total)}%` }), !st.shuffle && h('span', { class: 'lt' }, q.correct.includes(i) ? '✓' : LET[i]), RS(o, 'tx'), h('span', { class: 'cnt' }, s.opts[i])))));
  } else {
    body.append(h('div', { class: 'card' }, h('div', { style: 'font-size:1.3rem' }, h('b', {}, 'Đáp án: '), q.answers.join('  hoặc  ')),
      s.top.length ? h('div', { style: 'margin-top:8px' }, h('div', { class: 'muted' }, 'Các câu trả lời phổ biến:'), s.top.map((t) => h('span', { class: 'pill' }, `${t.a} · ${t.n}`))) : null));
  }
  if (q.explain) body.append(h('div', { class: 'expl' }, h('h3', {}, 'Giải thích'), R(q.explain)));
  const list = st.top.slice(0, H.full ? 10 : 5);
  const side = h('div', {},
    h('div', { class: 'card' }, h('h3', {}, 'Kết quả câu này'), h('div', {}, h('span', { class: 'pill', style: 'background:#26c28144' }, `Đúng ${s.right}`), h('span', { class: 'pill', style: 'background:#f0575c44' }, `Sai ${s.wrong}`), h('span', { class: 'pill' }, `Chưa trả lời ${s.none}`)),
      h('div', { class: 'meter', style: 'margin-top:10px' }, h('i', { style: `width:${pct(s.right, s.right + s.wrong + s.none)}%` })), h('div', { class: 'muted small' }, `${pct(s.right, s.right + s.wrong + s.none)}% đúng`)),
    h('div', { class: 'card' }, h('h3', {}, 'Bảng xếp hạng'), h('ol', { class: 'lb' }, list.map((p) => h('li', {}, h('span', {}, `${p.rank}. ${p.name}`, p.team ? ` (Tổ ${p.team})` : ''), h('span', {}, h('b', {}, p.score), p.gain ? h('span', { class: 'g' }, ` +${p.gain}`) : null)))),
      h('button', { class: 'btn', style: 'margin-top:8px', onclick: () => { H.full = !H.full; render(); } }, H.full ? 'Thu gọn' : 'Xem 10 bạn đầu')),
    st.teamBoard.length ? h('div', { class: 'card' }, h('h3', {}, 'Các tổ (điểm trung bình)'), h('ol', { class: 'lb' }, st.teamBoard.map((t, i) => h('li', {}, h('span', {}, `${i + 1}. Tổ ${t.team} (${t.n} em)`), h('b', {}, t.avg))))) : null);
  show(top(st), h('div', { class: 'hostbar' }, h('b', {}, `Câu ${st.qi + 1}/${st.nq}: kết quả`), h('span', { class: 'grow' }),
    h('button', { class: 'btn pri lg', onclick: () => send({ t: 'next' }) }, st.last ? 'Kết thúc và xem kết quả →' : 'Câu tiếp theo →'), h('span', { class: 'muted small' }, 'Phím cách')),
    h('div', { class: 'two' }, body, side));
}

addEventListener('keydown', (e) => { if (e.code === 'Space' && H.st && H.st.phase === 'reveal' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); send({ t: 'next' }); } });

function csvOf(st) {
  const f = st.full, q = (v) => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const head = ['Hạng', 'Họ tên', 'Tổ', 'Tổng điểm', 'Số câu đúng', ...f.questions.map((_, i) => 'Câu ' + (i + 1))];
  const rows = f.rows.map((r, i) => [st.board[i].rank, r.name, r.team || '', r.score, st.board[i].ok, ...r.marks.map((m) => (m === null ? '' : m))]);
  return '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
}

function viewEnd(st) {
  const b = st.board, [p1, p2, p3] = b;
  const pod = (p, c) => p ? h('div', { class: c }, h('b', {}, p.name), h('span', {}, `${p.score} điểm`), h('div', { class: 'muted small' }, p.team ? `Tổ ${p.team}` : '')) : h('div', { class: c, style: 'visibility:hidden' });
  const worst = [...st.qstats].filter((x) => x.n).sort((a, b2) => a.ok / a.n - b2.ok / b2.n).slice(0, 5);
  show(top(st), h('h1', { class: 'center' }, 'Kết quả cuối cùng'),
    h('div', { class: 'podium' }, pod(p2, 'p2'), pod(p1, 'p1'), pod(p3, 'p3')),
    h('div', { class: 'two' },
      h('div', { class: 'card' }, h('h3', {}, 'Toàn bộ học sinh'), h('table', { class: 't' }, h('tr', {}, h('th', {}, 'Hạng'), h('th', {}, 'Họ tên'), h('th', {}, 'Tổ'), h('th', { class: 'n' }, 'Điểm'), h('th', { class: 'n' }, 'Đúng')),
        b.map((p) => h('tr', {}, h('td', {}, p.rank), h('td', {}, p.name), h('td', {}, p.team || ''), h('td', { class: 'n' }, p.score), h('td', { class: 'n' }, `${p.ok}/${st.nq}`))))),
      h('div', {},
        st.teamBoard.length ? h('div', { class: 'card' }, h('h3', {}, 'Các tổ'), h('ol', { class: 'lb' }, st.teamBoard.map((t, i) => h('li', {}, h('span', {}, `${i + 1}. Tổ ${t.team} (${t.n} em)`), h('b', {}, `${t.avg} TB`))))) : null,
        h('div', { class: 'card' }, h('h3', {}, 'Câu nên giảng lại'), worst.length ? h('ol', { class: 'lb' }, worst.map((x) => h('li', {}, h('span', {}, `Câu ${x.i + 1}: `, RS(x.text.slice(0, 70))), h('b', {}, `${pct(x.ok, x.n)}%`)))) : h('p', { class: 'muted' }, 'Chưa có dữ liệu.')),
        h('div', { class: 'card' }, h('h3', {}, 'Tỷ lệ đúng từng câu'), st.qstats.map((x) => h('div', { class: 'row', style: 'margin:4px 0' }, h('span', { style: 'width:3.5em' }, `Câu ${x.i + 1}`), h('div', { class: 'meter grow' }, h('i', { style: `width:${pct(x.ok, x.n)}%` })), h('span', { style: 'width:3em;text-align:right' }, x.n ? pct(x.ok, x.n) + '%' : '-')))))),
    h('div', { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'btn pri lg', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([csvOf(st)], { type: 'text/csv;charset=utf-8' })), download: `ket-qua-${st.code}.csv` }); a.click(); } }, 'Tải kết quả (CSV, mở bằng Excel)'),
      h('button', { class: 'btn', onclick: () => { if (confirm('Chơi lại cùng bộ đề? Điểm của các em sẽ về 0 (nhớ tải kết quả trước).')) send({ t: 'reset' }); } }, 'Chơi lại cùng đề'),
      h('button', { class: 'btn', onclick: () => { LS.del('thi.host'); viewSetup(); } }, 'Soạn đề khác')));
}

viewSetup();
