// Đọc và ghi bộ đề dạng văn bản đơn giản (dễ nhờ ChatGPT/Claude soạn). Dùng ở trang cô và trong kiểm thử.
const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

const KEYS = {
  title: ['ten', 'ten bo de', 'title', 'bo de'],
  time: ['thoi gian', 'thoi gian moi cau', 'time', 'gio'],
  speed: ['toc do', 'tinh diem theo toc do', 'speed'],
  teams: ['to', 'so to', 'teams', 'doi'],
  shuffle: ['dao dap an', 'shuffle'],
  q: ['cau', 'question', 'q'],
  ans: ['dap an', 'da', 'answer', 'ans'],
  explain: ['giai thich', 'giai', 'loi giai', 'explain', 'huong dan'],
  pts: ['diem', 'points', 'pts'],
  img: ['anh', 'hinh', 'img', 'image'],
  passage: ['doan', 'doan van', 'bai doc', 'passage', 'reading'],
  endpassage: ['het doan', 'het bai doc', 'end passage'],
  fixed: ['co dinh', 'fixed'],
};
const KEY_OF = new Map();
for (const [k, arr] of Object.entries(KEYS)) for (const a of arr) KEY_OF.set(a, k);

const KEY_RE = /^\s*([^:：\n]{1,30}?)\s*(\d{0,3})\s*[:：]\s*(.*)$/;
const OPT_RE = /^\s*([*✓✔+]?)\s*([A-Fa-f])\s*[.)]\s+(.*)$/;
const yes = (v) => /^(co|yes|true|1|bat|on|x)$/.test(strip(v));

function detectKey(line, inQuestion) {
  const m = line.match(KEY_RE);
  if (!m) return null;
  const name = strip(m[1]);
  let k = KEY_OF.get(name);
  if (!k && /^cau\s*\d*$/.test(name)) k = 'q';
  if (!k) return null;
  // "Giải: ..." trong thân câu hỏi mới là lời giải; "Thời gian" trước câu đầu là cài đặt chung
  return { key: k, val: m[3] };
}

export function parseQuiz(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const issues = [];
  const settings = {}; let title = '';
  const questions = [];
  let cur = null, field = null, passage = '', pIdx = 0, started = 0;
  const err = (line, msg) => issues.push({ line, level: 'error', msg });
  const warn = (line, msg) => issues.push({ line, level: 'warn', msg });

  const finish = () => {
    if (!cur) return;
    const q = cur; cur = null; field = null;
    const at = `Câu ${q.n}`;
    q.text = q.text.trim();
    if (!q.text) return err(q.line, `${at}: chưa có nội dung câu hỏi`);
    const out = { text: q.text, passage: q.passage, explain: q.explain.trim(), img: q.img, mult: q.mult, fixed: q.fixed };
    if (q.time) out.time = q.time;
    if (q.opts.length) {
      if (q.opts.length < 2) return err(q.line, `${at}: cần ít nhất 2 đáp án A, B`);
      const correct = new Set(q.opts.map((o, i) => (o.star ? i : -1)).filter((i) => i >= 0));
      if (q.ansRaw) {
        const letters = q.ansRaw.toUpperCase().match(/\b[A-F]\b/g);
        if (letters && /^[A-Fa-f](\s*[,;&\s]\s*[A-Fa-f])*\.?$/.test(q.ansRaw.trim())) letters.forEach((l) => { const i = l.charCodeAt(0) - 65; if (i < q.opts.length) correct.add(i); });
      }
      if (!correct.size) return err(q.line, `${at}: chưa đánh dấu đáp án đúng (thêm * trước đáp án đúng, ví dụ *B. 12, hoặc dòng "Đáp án: B")`);
      out.type = correct.size > 1 ? 'multi' : 'mc';
      out.opts = q.opts.map((o) => o.text.trim());
      out.correct = [...correct].sort((a, b) => a - b);
      if (out.opts.length > 6) return err(q.line, `${at}: tối đa 6 đáp án`);
      if (out.opts.some((o) => !o)) return err(q.line, `${at}: có đáp án để trống`);
    } else {
      const ans = (q.ansRaw || '').split(/\s*[|;]\s*/).map((s) => s.trim()).filter(Boolean);
      if (!ans.length) return err(q.line, `${at}: không có đáp án A, B, C... và cũng chưa có dòng "Đáp án:" (câu điền đáp án)`);
      out.type = 'fill'; out.answers = ans;
    }
    questions.push(out);
  };

  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n], ln = n + 1;
    if (/^\s*-{3,}\s*$/.test(raw)) { finish(); continue; }
    const k = detectKey(raw, !!cur);
    if (k) {
      const { key, val } = k;
      if (key === 'q') {
        finish();
        cur = { n: ++started, line: ln, text: val, opts: [], explain: '', ansRaw: '', time: 0, mult: 1, img: '', fixed: false, passage };
        field = 'text'; continue;
      }
      if (key === 'passage') { finish(); passage = val; pIdx = ln; field = 'passage'; continue; }
      if (key === 'endpassage') { finish(); passage = ''; field = null; continue; }
      if (!cur) { // cài đặt chung
        if (key === 'title') title = val.trim();
        else if (key === 'time') { const t = parseInt(val, 10); if (t >= 5 && t <= 600) settings.time = t; else warn(ln, 'Thời gian phải từ 5 đến 600 giây'); }
        else if (key === 'speed') settings.speed = yes(val);
        else if (key === 'teams') settings.teams = Math.min(8, Math.max(0, parseInt(val, 10) || 0));
        else if (key === 'shuffle') settings.shuffleOpts = yes(val);
        continue;
      }
      if (key === 'ans') { cur.ansRaw = val.trim(); field = 'ans'; continue; }
      if (key === 'explain') { cur.explain = val; field = 'explain'; continue; }
      if (key === 'time') { const t = parseInt(val, 10); if (t >= 5 && t <= 600) cur.time = t; else warn(ln, 'Thời gian phải từ 5 đến 600 giây'); continue; }
      if (key === 'pts') { const t = String(val).replace(/[^\d]/g, ''); cur.mult = [0, 1, 2].includes(+t) ? +t : 1; if (t !== '' && ![0, 1, 2].includes(+t)) warn(ln, 'Điểm chỉ nhận 0, 1 hoặc 2 (nhân với 1000)'); continue; }
      if (key === 'img') { if (/^(https:\/\/|de\/)/.test(val.trim())) cur.img = val.trim(); else warn(ln, 'Ảnh phải là đường dẫn bắt đầu bằng https://'); continue; }
      if (key === 'fixed') { cur.fixed = yes(val); continue; }
      if (key === 'title' || key === 'speed' || key === 'teams' || key === 'shuffle') { warn(ln, `"${key}" chỉ đặt ở đầu bộ đề, trước câu đầu tiên`); continue; }
    }
    if (cur) {
      const o = raw.match(OPT_RE);
      if (o && field !== 'explain' && field !== 'ans') {
        cur.opts.push({ star: !!o[1], text: o[3] }); field = 'opt'; continue;
      }
      if (field === 'text') cur.text += '\n' + raw;
      else if (field === 'opt') { if (raw.trim()) cur.opts[cur.opts.length - 1].text += ' ' + raw.trim(); }
      else if (field === 'explain') cur.explain += '\n' + raw;
      else if (field === 'ans') { if (raw.trim()) cur.ansRaw += ' | ' + raw.trim(); }
      else if (field === 'passage') passage += '\n' + raw;
    } else if (field === 'passage') passage += '\n' + raw;
    else if (raw.trim()) warn(ln, `Dòng này nằm ngoài câu hỏi nên bị bỏ qua: "${raw.trim().slice(0, 40)}"`);
    // nếu đang đọc đoạn văn, giữ nguyên xuống dòng; cắt khoảng trắng cuối đoạn khi dùng
    if (!cur && field === 'passage') passage = passage.replace(/\s+$/, '');
  }
  finish();
  for (const q of questions) q.passage = (q.passage || '').trim();
  const types = { mc: 0, multi: 0, fill: 0 }; questions.forEach((q) => types[q.type]++);
  return { quiz: { title: title || '', settings, questions }, issues, types, errors: issues.filter((i) => i.level === 'error').length };
}

export function toText(quiz) {
  const L = [];
  if (quiz.title) L.push(`Tên: ${quiz.title}`);
  const st = quiz.settings || {};
  if (st.time) L.push(`Thời gian: ${st.time}`);
  if (st.speed === false) L.push('Tốc độ: không');
  if (st.teams) L.push(`Số tổ: ${st.teams}`);
  if (st.shuffleOpts) L.push('Đảo đáp án: có');
  L.push('');
  let lastPassage = '';
  quiz.questions.forEach((q, i) => {
    if ((q.passage || '') !== lastPassage) { L.push(q.passage ? `Đoạn: ${q.passage}` : 'Hết đoạn:'); lastPassage = q.passage || ''; L.push(''); }
    L.push(`Câu ${i + 1}: ${q.text}`);
    if (q.opts) q.opts.forEach((o, j) => L.push(`${q.correct.includes(j) ? '*' : ''}${String.fromCharCode(65 + j)}. ${o}`));
    else L.push(`Đáp án: ${q.answers.join(' | ')}`);
    if (q.explain) L.push(`Giải thích: ${q.explain}`);
    if (q.time) L.push(`Thời gian: ${q.time}`);
    if (q.mult !== undefined && q.mult !== 1) L.push(`Điểm: ${q.mult}`);
    if (q.img) L.push(`Ảnh: ${q.img}`);
    if (q.fixed) L.push('Cố định: có');
    L.push('---');
  });
  return L.join('\n');
}

export const SAMPLE = `Tên: Mẫu: Toán và Tiếng Anh
Thời gian: 30
Số tổ: 0

Câu 1: Giá trị của biểu thức $\\sqrt{16} + 3^2$ là
A. 11
B. 12
*C. 13
D. 25
Giải thích: $\\sqrt{16}=4$ và $3^2=9$ nên $4+9=13$.
---
Câu 2: Chọn **tất cả** các số nguyên tố.
*A. 2
B. 9
*C. 11
D. 15
Giải thích: 9 = 3 × 3 và 15 = 3 × 5 nên không phải số nguyên tố.
Thời gian: 40
---
Câu 3: Rút gọn phân số $\\frac{6}{12}$ (viết dạng a/b hoặc số thập phân).
Đáp án: 1/2 | 0,5
Giải thích: Chia cả tử và mẫu cho 6.
Điểm: 2
---
Đoạn: Lan gets up at six every day. She has breakfast at half past six and walks to school with her friends. Classes start at seven thirty.

Câu 4: What time do classes start?
A. At six.
*B. At seven thirty.
C. At half past six.
D. At eight.
Giải thích: Câu cuối của đoạn văn: "Classes start at seven thirty."
---
Câu 5: Fill in the blank: She __ to school every day.
Đáp án: walks
Giải thích: Chủ ngữ số ít "She" nên động từ thêm -s.
`;

export const AI_PROMPT = `Hãy chuyển nội dung bài tập dưới đây thành bộ đề thi trực tiếp theo ĐÚNG định dạng mẫu bên dưới. Chỉ trả về bộ đề, không giải thích thêm.

Quy tắc:
- Mỗi câu bắt đầu bằng "Câu N:" và kết thúc bằng một dòng "---".
- Trắc nghiệm: đáp án viết A. B. C. D. (tối đa 6), đặt dấu * trước đáp án đúng, ví dụ "*B. 12". Có từ 2 đáp án đúng trở lên thì thành câu chọn nhiều đáp án.
- Câu điền đáp án: không có A. B. C., chỉ có dòng "Đáp án: 12 | 12,0" (nhiều cách viết đúng ngăn cách bằng dấu |).
- Công thức toán viết bằng LaTeX trong dấu $...$ (ví dụ $\\frac{a}{b}$, $x^2$, $\\sqrt{x}$).
- Mỗi câu nên có dòng "Giải thích:" ghi lời giải từng bước ngắn gọn, dễ hiểu cho học sinh.
- Bài đọc hiểu: viết "Đoạn: ..." một lần phía trên các câu dùng chung đoạn đó (đoạn dài được), muốn dừng dùng đoạn thì viết "Hết đoạn:".
- Tuỳ chọn trong từng câu: "Thời gian: 45" (giây), "Điểm: 2" (gấp đôi điểm, 0 = không tính điểm), "Ảnh: https://..." (đường dẫn ảnh).
- In đậm bằng **chữ**, gạch chân bằng __chữ__.

Định dạng mẫu:
${SAMPLE}
Nội dung cần chuyển:
`;
