export const API = (new URLSearchParams(location.search).get('api') || window.THI_API || '').replace(/\/$/, '');
export const $ = (s, r = document) => r.querySelector(s);

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(2)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Văn bản có công thức $...$ $$...$$, **đậm**, __gạch chân__, *nghiêng*. Mọi thứ khác được thoát an toàn.
export function rich(text) {
  const t = String(text ?? '').replace(/\\\$/g, '\u0001');
  const parts = t.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g);
  return parts.map((p, i) => {
    if (i % 2) {
      const disp = p.startsWith('$$') || p.startsWith('\\[');
      const inner = (p.startsWith('$$') ? p.slice(2, -2) : p.startsWith('$') ? p.slice(1, -1) : p.slice(2, -2)).replace(/\u0001/g, '\\$');
      try { if (window.katex) return window.katex.renderToString(inner, { displayMode: disp, throwOnError: false }); } catch {}
      return esc(p);
    }
    return esc(p)
      .replace(/https:\/\/[^\s]+\.mp3/g, '🎧 nghe file do cô phát')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<u>$1</u>')
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1<i>$2</i>')
      .replace(/\u0001/g, '$');
  }).join('');
}
export const R = (text, cls = '') => h('div', { class: ('rich ' + cls).trim(), html: rich(text) });
export const RS = (text, cls = '') => h('span', { class: ('rich ' + cls).trim(), html: rich(text) });

export const LET = 'ABCDEF';
export const clean = (a) => a.flat(3).filter((x) => x != null && x !== false && x !== '');

export function connect(code, handlers) {
  let ws, closed = false, tries = 0, pingT;
  const url = API.replace(/^http/, 'ws') + '/ws/' + code;
  function open() {
    ws = new WebSocket(url);
    ws.onopen = () => { tries = 0; handlers.state && handlers.state(true); handlers.open && handlers.open(); clearInterval(pingT); pingT = setInterval(() => ws.readyState === 1 && ws.send('ping'), 20000); };
    ws.onmessage = (e) => { if (e.data === 'pong') return; try { handlers.msg(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => { clearInterval(pingT); if (closed) return; handlers.state && handlers.state(false); setTimeout(open, Math.min(4000, 400 * ++tries)); };
  }
  open();
  return { send: (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }, close() { closed = true; clearInterval(pingT); try { ws.close(); } catch {} } };
}

let _timer;
export function timer(fill, num, leftMs, totalMs) {
  clearInterval(_timer);
  const end = performance.now() + leftMs;
  const tick = () => {
    const l = Math.max(0, end - performance.now());
    fill.style.width = (100 * l / Math.max(1, totalMs)) + '%';
    num.textContent = Math.ceil(l / 1000);
    if (l <= 0) clearInterval(_timer);
  };
  tick(); _timer = setInterval(tick, 100);
}
export const stopTimer = () => clearInterval(_timer);

export const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
