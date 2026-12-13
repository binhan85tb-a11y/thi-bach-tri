import { parseQuiz, toText, SAMPLE } from '../docs/quizfmt.js';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✗', m); } else console.log('  ✓', m); };

const r = parseQuiz(SAMPLE);
ok(r.errors === 0, 'đề mẫu không lỗi: ' + JSON.stringify(r.issues));
ok(r.quiz.title === 'Mẫu: Toán và Tiếng Anh' && r.quiz.settings.time === 30, 'đọc tên và thời gian chung');
ok(r.quiz.questions.length === 5, '5 câu');
ok(r.types.mc === 2 && r.types.multi === 1 && r.types.fill === 2, 'phân loại ' + JSON.stringify(r.types));
const [q1, q2, q3, q4, q5] = r.quiz.questions;
ok(q1.type === 'mc' && q1.correct[0] === 2 && q1.opts.length === 4 && q1.text.includes('\\sqrt{16}'), 'câu 1 giữ công thức');
ok(q2.type === 'multi' && q2.correct.join() === '0,2' && q2.time === 40, 'câu 2 nhiều đáp án + thời gian riêng');
ok(q3.type === 'fill' && q3.answers.join('~') === '1/2~0,5' && q3.mult === 2, 'câu 3 điền, 2 đáp án, điểm x2');
ok(q4.passage.startsWith('Lan gets up') && q4.type === 'mc' && q4.correct[0] === 1, 'câu 4 có đoạn văn');
ok(q5.passage.startsWith('Lan gets up') && q5.type === 'fill', 'câu 5 vẫn dùng đoạn văn đến khi hết đoạn');
ok(q4.explain.includes('Classes start'), 'giải thích giữ nguyên');

const t = toText(r.quiz); const r2 = parseQuiz(t);
ok(r2.errors === 0 && r2.quiz.questions.length === 5 && JSON.stringify(r2.quiz.questions.map((q) => q.correct || q.answers)) === JSON.stringify(r.quiz.questions.map((q) => q.correct || q.answers)), 'ghi ra văn bản rồi đọc lại giống nhau');

const bad = parseQuiz(`Câu 1: không có đáp án đúng
A. a
B. b
---
Câu 2: thiếu đáp án
---
Câu 3: một đáp án
A. chỉ một
---
Câu 4: dùng dòng đáp án chữ cái
A. a
B. b
C. c
Đáp án: A, C
---
Câu 5: Điểm bất thường
Đáp án: x
Điểm: 7
Thời gian: 2`);
ok(bad.errors === 3, 'phát hiện 3 lỗi: ' + bad.issues.filter((i) => i.level === 'error').map((i) => i.msg.slice(0, 30)).join(' / '));
ok(bad.quiz.questions.length === 2 && bad.quiz.questions[0].type === 'multi', 'câu 4 đọc "Đáp án: A, C" thành nhiều đáp án');
ok(bad.issues.filter((i) => i.level === 'warn').length === 2, 'cảnh báo điểm và thời gian');

const t2 = parseQuiz('Câu 1: Dấu hai chấm: không sao\nĐáp án: a:b');
ok(t2.errors === 0 && t2.quiz.questions[0].answers[0] === 'a:b', 'dấu : trong nội dung không bị hiểu nhầm');
const t3 = parseQuiz('Câu 1: Xin chào\nA. 1\nB. 2\nĐáp án: B\nGiải: vì B\ntiếp tục giải thích\n---');
ok(t3.quiz.questions[0].correct[0] === 1 && t3.quiz.questions[0].explain.includes('tiếp tục'), 'giải thích nhiều dòng, đáp án bằng chữ cái');
console.log(fails ? `\nCÓ ${fails} LỖI` : '\nPARSER ĐẠT');
process.exit(fails ? 1 : 0);
