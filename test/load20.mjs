// Thử phòng 20 học sinh cùng trả lời. Chạy: node load20.mjs <quiz.json> [API]
import fs from 'fs'; import WebSocket from 'ws';
const API = process.argv[3] || 'http://localhost:8787', quiz = JSON.parse(fs.readFileSync(process.argv[2]));
const r = await (await fetch(API + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quiz }) })).json();
const open = () => new Promise((res) => { const w = new WebSocket(API.replace(/^http/, 'ws') + '/ws/' + r.code, { headers: { Origin: 'http://localhost:8080' } }); w.st = null; w.on('message', (d) => { const s = d.toString(); if (s[0] === '{') { const m = JSON.parse(s); if (m.t === 'st') w.st = m; } }); w.on('open', () => res(w)); });
const until = async (f) => { for (let i = 0; i < 500; i++) { if (f()) return; await new Promise((z) => setTimeout(z, 20)); } throw new Error('timeout'); };
const host = await open(); host.send(JSON.stringify({ t: 'hello', role: 'host', token: r.hostToken }));
const ps = []; for (let i = 0; i < 20; i++) { const w = await open(); w.send(JSON.stringify({ t: 'join', name: 'HS ' + (i + 1) })); ps.push(w); }
await until(() => host.st?.players?.length === 20); host.send(JSON.stringify({ t: 'start' }));
for (let qi = 0; qi < quiz.questions.length; qi++) {
  const q = quiz.questions[qi];
  await until(() => ps.every((p) => p.st?.phase === 'question' && p.st.qi === qi));
  ps.forEach((p) => p.send(JSON.stringify({ t: 'answer', qi, a: q.type === 'fill' ? q.answers[0] : q.type === 'multi' ? q.correct : q.correct[0] })));
  await until(() => host.st.phase === 'reveal' && host.st.qi === qi);
  if (host.st.stats.right !== 20) throw new Error('câu ' + (qi + 1) + ': đúng ' + host.st.stats.right);
  host.send(JSON.stringify({ t: 'next' }));
}
await until(() => host.st.phase === 'end'); console.log('20 em, ' + quiz.questions.length + ' câu: ĐẠT'); process.exit(0);
