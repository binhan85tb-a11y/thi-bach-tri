import { API, $, h, R, RS, LET, connect, timer, stopTimer, LS, clean } from './common.js';

const app = $('#app');
const P = { code: '', conn: null, st: null, joinInfo: null, sess: null, local: null, review: null, banner: null, msgErr: '' };

const brand = () => h('div', { class: 'brand' }, h('i', {}, 'BT'), h('span', {}, 'Thi trực tiếp · Trung tâm Bách Trí'));
const show = (...k) => { stopTimer(); app.replaceChildren(...clean([brand(), ...k])); window.scrollTo(0, 0); };
const setBanner = (on) => { if (on && !P.banner) { P.banner = h('div', { class: 'banner' }, 'Mất kết nối, đang nối lại…'); document.body.append(P.banner); } else if (!on && P.banner) { P.banner.remove(); P.banner = null; } };

// ---------- bước 1: nhập mã phòng ----------
function viewCode(msg = '', prefill = '') {
  const inp = h('input', { type: 'text', class: 'big', inputmode: 'numeric', maxlength: 6, placeholder: 'Mã phòng', autocomplete: 'off', value: prefill });
  const go = async (e) => { e && e.preventDefault(); const c = inp.value.replace(/\D/g, ''); if (c.length !== 6) return viewCode('Mã phòng gồm 6 số', c); await lookup(c); };
  show(h('form', { class: 'card', onsubmit: go },
    h('h2', {}, 'Vào phòng thi'), h('p', { class: 'muted' }, 'Nhập mã 6 số hiện trên màn hình của cô.'),
    inp, msg && h('div', { class: 'err' }, msg),
    h('button', { class: 'btn pri block lg', style: 'margin-top:12px', type: 'submit' }, 'Tiếp tục')));
  inp.focus();
}

async function lookup(code) {
  show(h('div', { class: 'card center' }, 'Đang tìm phòng…'));
  try {
    const r = await fetch(`${API}/api/room/${code}`);
    if (r.status === 404) return viewCode('Không tìm thấy phòng này. Em kiểm tra lại mã nhé.', code);
    const info = await r.json();
    const s = LS.get('thi.s.' + code);
    if (info.ended && !(s && s.token)) return viewCode('Phòng thi này đã kết thúc.', code);
    P.code = code; P.joinInfo = info;
    if (s && s.token) { P.sess = s; return enter(); }
    viewName();
  } catch { viewCode('Chưa kết nối được máy chủ. Em kiểm tra mạng rồi thử lại.', code); }
}

// ---------- bước 2: nhập tên ----------
function viewName(msg = '') {
  const info = P.joinInfo; let team = 0;
  const name = h('input', { type: 'text', maxlength: 20, placeholder: 'Họ và tên của em', autocomplete: 'name', value: (P.sess && P.sess.name) || LS.get('thi.name') || '' });
  const teams = info.teams > 0 && h('div', { class: 'row', style: 'margin:12px 0' }, h('b', {}, 'Tổ:'), ...Array.from({ length: info.teams }, (_, i) =>
    h('button', { type: 'button', class: 'btn', 'data-t': i + 1, onclick: (e) => { team = i + 1; [...e.currentTarget.parentNode.querySelectorAll('button')].forEach((b) => b.classList.toggle('pri', b === e.currentTarget)); } }, `Tổ ${i + 1}`)));
  const go = (e) => {
    e.preventDefault();
    if (!name.value.trim()) return viewName('Nhập tên của em nhé.');
    if (info.teams > 0 && !team) return viewName('Chọn tổ của em nhé.');
    LS.set('thi.name', name.value.trim());
    P.joinData = { name: name.value.trim(), team }; enter();
  };
  show(h('form', { class: 'card', onsubmit: go },
    h('h2', {}, info.title), h('p', { class: 'muted' }, `Phòng ${P.code}`),
    name, teams, msg && h('div', { class: 'err' }, msg),
    h('button', { class: 'btn pri block lg', style: 'margin-top:12px', type: 'submit' }, 'Vào phòng'),
    h('p', { class: 'center' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); P.conn && P.conn.close(); P.conn = null; viewCode(); } }, 'Đổi mã phòng'))));
  setTimeout(() => name.focus(), 50);
}

// ---------- kết nối ----------
function enter() {
  if (P.conn) P.conn.close();
  show(h('div', { class: 'card center' }, 'Đang vào phòng…'));
  P.conn = connect(P.code, {
    state: (ok) => setBanner(!ok),
    open() {
      const s = LS.get('thi.s.' + P.code);
      if (s && s.token) P.conn.send({ t: 'hello', role: 'player', pid: s.pid, token: s.token });
      else if (P.joinData) P.conn.send({ t: 'join', ...P.joinData });
    },
    msg: onMsg,
  });
  LS.set('thi.last', P.code);
}

function fatal(msg) { if (P.conn) { P.conn.close(); P.conn = null; } setBanner(false); LS.del('thi.s.' + P.code); show(h('div', { class: 'card center' }, h('h2', {}, msg), h('button', { class: 'btn pri', onclick: () => viewCode() }, 'Về trang nhập mã'))); }

function onMsg(m) {
  if (m.t === 'joined') { P.sess = { pid: m.pid, token: m.token, name: m.name }; LS.set('thi.s.' + P.code, P.sess); return; }
  if (m.t === 'err') {
    if (m.code === 'badplayer') { LS.del('thi.s.' + P.code); P.sess = null; return lookup(P.code); }
    if (['dup', 'name', 'team'].includes(m.code)) return viewName(m.msg);
    return fatal(m.msg);
  }
  if (m.t === 'ack') { if (P.local && P.local.qi === m.qi) { P.local.sent = true; renderQuestionState(); } return; }
  if (m.t === 'review') { P.review = m.items; return renderEnd(); }
  if (m.t === 'st') { P.st = m; render(); }
}

function topbar(st) {
  const me = st.me;
  return h('div', { class: 'ptop' }, h('span', {}, me.name, me.team ? ` · Tổ ${me.team}` : ''), h('span', { class: 'pscore' }, `${me.score} điểm`));
}

function render() {
  const st = P.st;
  if (st.phase === 'lobby') return renderLobby(st);
  if (st.phase === 'question') return renderQuestion(st);
  if (st.phase === 'reveal') return renderReveal(st);
  renderEnd();
}

function renderLobby(st) {
  show(topbar(st), h('div', { class: 'card center' },
    h('h2', {}, 'Em đã vào phòng'), h('p', { class: 'muted' }, st.title),
    h('p', { style: 'font-size:1.2rem' }, 'Chờ cô bắt đầu…'),
    h('p', { class: 'muted small' }, `${st.np} bạn trong phòng`)));
}

// ---------- câu hỏi ----------
function renderQuestion(st) {
  const q = st.q;
  if (!P.local || P.local.qi !== st.qi) P.local = { qi: st.qi, sel: new Set(), sent: false, mine: null };
  if (st.done) { P.local.sent = true; P.local.mine = st.mine; }
  const fill = h('i'), num = h('span', { class: 'tnum' });
  P.qbox = h('div', {});
  show(topbar(st),
    h('div', { class: 'row', style: 'margin-bottom:8px' }, h('span', { class: 'muted' }, `Câu ${st.qi + 1}/${st.nq}`), h('div', { class: 'tbar grow' }, fill), num),
    P.qbox);
  timer(fill, num, st.left, q.limit * 1);
  renderQuestionState();
}

function renderQuestionState() {
  const st = P.st, q = st.q, L = P.local; if (!P.qbox || st.phase !== 'question') return;
  const box = P.qbox; const keepFocus = document.activeElement && document.activeElement.tagName === 'INPUT';
  const kids = [];
  if (q.passage) kids.push(R(q.passage, 'passage'));
  kids.push(R(q.text, 'qtext'));
  if (q.img) kids.push(h('img', { class: 'qimg', src: q.img, alt: '', referrerpolicy: 'no-referrer' }));
  const send = (a) => { L.mine = a; L.sent = true; P.conn.send({ t: 'answer', qi: st.qi, a }); renderQuestionState(); };
  if (q.type === 'mc') {
    kids.push(h('div', { class: 'opts' }, q.opts.map((o, i) =>
      h('button', { class: 'opt' + (L.sent ? (L.mine === i ? ' sel' : ' dim') : ''), 'data-i': i, disabled: L.sent, onclick: () => send(i) }, h('span', { class: 'lt' }, LET[i]), RS(o, 'tx')))));
  } else if (q.type === 'multi') {
    kids.push(h('p', { class: 'muted small' }, 'Câu này có thể có nhiều đáp án đúng. Chọn hết rồi bấm Gửi.'));
    const chosen = L.sent ? new Set(L.mine || []) : L.sel;
    kids.push(h('div', { class: 'opts' }, q.opts.map((o, i) =>
      h('button', { class: 'opt' + (chosen.has(i) ? ' sel' : L.sent ? ' dim' : ''), 'data-i': i, disabled: L.sent, onclick: () => { L.sel.has(i) ? L.sel.delete(i) : L.sel.add(i); renderQuestionState(); } }, h('span', { class: 'lt' }, chosen.has(i) ? '✓' : LET[i]), RS(o, 'tx')))));
    if (!L.sent) kids.push(h('button', { class: 'btn pri block lg', style: 'margin-top:12px', disabled: !L.sel.size, onclick: () => send([...L.sel].sort((a, b) => a - b)) }, 'Gửi đáp án'));
  } else {
    const inp = h('input', { type: 'text', id: 'fillin', maxlength: 200, placeholder: 'Gõ đáp án của em', autocomplete: 'off', autocapitalize: 'off', value: L.sent ? L.mine : (L.draft || ''), disabled: L.sent, oninput: (e) => { L.draft = e.target.value; } });
    const go = (e) => { e.preventDefault(); const v = inp.value.trim(); if (v) send(v); };
    kids.push(h('form', { onsubmit: go }, inp, !L.sent && h('button', { class: 'btn pri block lg', style: 'margin-top:12px', type: 'submit' }, 'Gửi đáp án')));
  }
  if (L.sent) kids.push(h('div', { class: 'note center' }, '✓ Đã gửi. Chờ hết giờ hoặc khi cả lớp trả lời xong…'));
  box.replaceChildren(...kids);
  if (keepFocus && !L.sent) { const f = box.querySelector('input'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }
}

// ---------- kết quả từng câu ----------
function renderReveal(st) {
  const q = st.q, r = st.res, me = st.me;
  const head = r.ok === true ? ['good', 'Chính xác!', `+${r.pts}`] : r.ok === false ? ['bad', 'Chưa đúng', ''] : ['none', 'Hết giờ, em chưa trả lời', ''];
  const kids = [topbar(st),
    h('div', { class: 'result ' + head[0] }, h('h2', {}, head[1]), head[2] && h('div', { class: 'pts' }, head[2]),
      h('div', {}, `Hạng ${me.rank}/${r.of} · ${me.score} điểm`, me.streak >= 2 ? ` · ${me.streak} câu đúng liên tiếp` : '')),
    R(q.text, 'qtext')];
  if (q.opts) {
    const mine = new Set(Array.isArray(r.mine) ? r.mine : r.mine !== null ? [r.mine] : []);
    kids.push(h('div', { class: 'opts' }, q.opts.map((o, i) => h('div', { class: 'opt' + (q.correct.includes(i) ? ' right' : ' dim') + (mine.has(i) ? ' mine' : ''), 'data-i': i }, h('span', { class: 'lt' }, q.correct.includes(i) ? '✓' : LET[i]), RS(o, 'tx')))));
  } else {
    kids.push(h('div', { class: 'card' }, h('div', {}, h('b', {}, 'Đáp án đúng: '), q.answers.join('  hoặc  ')), r.mine !== null && h('div', { class: 'muted' }, 'Em trả lời: ', r.mine)));
  }
  if (q.explain) kids.push(h('div', { class: 'expl' }, h('h3', {}, 'Giải thích'), R(q.explain)));
  kids.push(h('p', { class: 'center muted' }, r.last ? 'Đây là câu cuối. Chờ cô chốt kết quả…' : 'Chờ cô chuyển sang câu tiếp theo…'));
  show(...kids);
}

// ---------- kết thúc ----------
function renderEnd() {
  const st = P.st; if (!st || st.phase !== 'end') return;
  const me = st.me, r = st.res;
  if (P.review) {
    return show(topbar(st), h('div', { class: 'row sp' }, h('h2', {}, 'Xem lại bài làm'), h('button', { class: 'btn', onclick: () => { P.review = null; renderEnd(); } }, '← Quay lại')),
      h('div', { class: 'review' }, P.review.map((it, i) => {
        const tag = it.ok === true ? ['good', `Đúng +${it.pts}`] : it.ok === false ? ['bad', 'Sai'] : ['none', 'Chưa trả lời'];
        const mine = new Set(Array.isArray(it.mine) ? it.mine : it.mine !== null ? [it.mine] : []);
        return h('div', { class: 'card' },
          h('div', { class: 'row sp' }, h('b', {}, `Câu ${i + 1}`), h('span', { class: 'tag ' + tag[0] }, tag[1])),
          it.passage && R(it.passage, 'passage'), R(it.text, 'qtext'), it.img && h('img', { class: 'qimg', src: it.img, alt: '', referrerpolicy: 'no-referrer' }),
          it.opts ? h('div', { class: 'opts' }, it.opts.map((o, k) => h('div', { class: 'opt' + (it.correct.includes(k) ? ' right' : ' dim') + (mine.has(k) ? ' mine' : ''), 'data-i': k }, h('span', { class: 'lt' }, it.correct.includes(k) ? '✓' : LET[k]), RS(o, 'tx'))))
            : h('div', {}, h('div', {}, h('b', {}, 'Đáp án: '), it.answers.join(' hoặc ')), it.mine !== null && h('div', { class: 'muted' }, 'Em trả lời: ', it.mine)),
          it.explain && h('div', { class: 'expl' }, h('h3', {}, 'Giải thích'), R(it.explain)));
      })));
  }
  const kids = [topbar(st), h('div', { class: 'result good' }, h('h2', {}, 'Hoàn thành!'),
    h('div', { class: 'pts' }, `Hạng ${me.rank}/${r.of}`), h('div', {}, `${me.score} điểm · đúng ${r.correct}/${st.nq} câu`))];
  if (st.teamBoard && st.teamBoard.length) kids.push(h('div', { class: 'card' }, h('h3', {}, 'Xếp hạng các tổ'), h('ol', { class: 'lb' }, st.teamBoard.map((t, i) => h('li', {}, h('span', {}, `${i + 1}. Tổ ${t.team}${t.team === me.team ? ' (tổ em)' : ''}`), h('b', {}, `${t.avg} điểm TB`))))));
  kids.push(h('button', { class: 'btn pri block lg', onclick: () => P.conn.send({ t: 'review' }) }, 'Xem lại bài làm và lời giải'));
  kids.push(h('p', { class: 'center' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); P.conn.close(); LS.del('thi.s.' + P.code); viewCode(); } }, 'Vào phòng khác')));
  show(...kids);
}

// ---------- khởi động ----------
(function boot() {
  const c = (new URLSearchParams(location.search).get('c') || '').replace(/\D/g, '');
  const last = LS.get('thi.last');
  const code = c || '';
  if (code.length === 6) return lookup(code);
  if (last && LS.get('thi.s.' + last)) return lookup(last);
  viewCode();
})();
