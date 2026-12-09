// 界面通用组件
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function usd(v, { sign = false, dec } = {}) {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v), s = v < 0 ? '-' : (sign && v > 0 ? '+' : '');
  if (a >= 1e8) return `${s}$${(a / 1e8).toFixed(dec ?? 2)}亿`;
  if (a >= 1e4) return `${s}$${(a / 1e4).toFixed(dec ?? (a >= 1e6 ? 0 : 1))}万`;
  return `${s}$${a.toFixed(dec ?? 0)}`;
}
export const pct = (v, d = 1, sign = false) => v == null || !Number.isFinite(v) ? '—' : `${sign && v > 0 ? '+' : ''}${(v * 100).toFixed(d)}%`;
export const cls = v => v > 0 ? 'up' : v < 0 ? 'dn' : '';
export function px(v) {
  if (v == null || !Number.isFinite(v) || v === 0) return '—';
  const a = Math.abs(v);
  return a >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : a >= 1 ? v.toFixed(a >= 100 ? 2 : 3) : v.toPrecision(4);
}
export function ago(t) {
  if (!t) return '—';
  const s = (Date.now() - t) / 1000;
  return s < 60 ? `${Math.max(1, Math.round(s))} 秒前` : s < 3600 ? `${Math.round(s / 60)} 分钟前` : s < 86400 ? `${Math.round(s / 3600)} 小时前` : `${Math.round(s / 86400)} 天前`;
}
export const dt = t => t ? new Date(t).toLocaleString('zh-CN', { year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
export function dur(ms) {
  if (ms == null) return '—';
  const m = ms / 60e3;
  return m < 60 ? `${Math.max(1, Math.round(m))} 分钟` : m < 1440 ? `${(m / 60).toFixed(1)} 小时` : `${(m / 1440).toFixed(1)} 天`;
}
export const num = (v, d = 0) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

// 头像：按地址生成稳定的渐变色块
export function avatar(addr, size = 28) {
  const h = parseInt(addr.slice(2, 8), 16) % 360, h2 = parseInt(addr.slice(-6), 16) % 360;
  return `<span class="ava" style="width:${size}px;height:${size}px;background:linear-gradient(135deg,hsl(${h} 65% 55%),hsl(${h2} 70% 40%))"></span>`;
}

// ---------- 提示 ----------
export function toast(msg, kind = 'ok', ms = 3500) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.innerHTML = msg;
  box.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

// ---------- 弹窗 ----------
export function modal(html, { wide = false, onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog"><button class="modal-x" aria-label="关闭">×</button>${html}</div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', key); onClose && onClose(); };
  const key = e => { if (e.key === 'Escape') close(); };
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  $('.modal-x', wrap).onclick = close;
  document.addEventListener('keydown', key);
  document.body.append(wrap);
  return { el: $('.modal', wrap), close };
}
export function confirmBox(msg, okText = '确定') {
  return new Promise(res => {
    const m = modal(`<h3>请确认</h3><p class="muted">${msg}</p><div class="actions"><button class="btn ghost" data-r="0">取消</button><button class="btn danger" data-r="1">${okText}</button></div>`, { onClose: () => res(false) });
    $$('[data-r]', m.el).forEach(b => b.onclick = () => { const v = b.dataset.r === '1'; m.close(); res(v); });
  });
}

// ---------- 可排序表格 ----------
// cols: [{k, t, fmt(row)->html, cls, sort(row)->value, align}]
export function table(el, rows, cols, { sortKey, sortDir = -1, empty = '暂无数据', onRow, pageSize = 100, rowCls } = {}) {
  const st = el._st ||= { k: sortKey, d: sortDir, page: 1 };
  const sig = cols.map(c => c.k).join();
  if (st.cols !== sig) { if (st.cols) st.page = 1; st.cols = sig; }
  const col = cols.find(c => c.k === st.k);
  let r = rows.slice();
  if (col) { const g = col.sort || (x => x[col.k]); r.sort((a, b) => { const x = g(a), y = g(b); return ((x ?? -Infinity) > (y ?? -Infinity) ? 1 : (x ?? -Infinity) < (y ?? -Infinity) ? -1 : 0) * st.d; }); }
  const pages = Math.max(1, Math.ceil(r.length / pageSize));
  st.page = Math.min(st.page, pages);
  const view = r.slice((st.page - 1) * pageSize, st.page * pageSize);
  el.innerHTML = `<div class="tbl-scroll"><table class="tbl"><thead><tr>${cols.map(c => `<th class="${c.align || ''} ${c.sortable === false ? '' : 'sortable'} ${st.k === c.k ? 'on' : ''}" data-k="${c.k}">${c.t}${st.k === c.k ? `<i>${st.d > 0 ? '▲' : '▼'}</i>` : ''}</th>`).join('')}</tr></thead>
  <tbody>${view.length ? view.map((x, i) => `<tr data-i="${i}" class="${onRow ? 'click' : ''} ${rowCls ? rowCls(x) : ''}">${cols.map(c => `<td class="${c.align || ''} ${c.cls ? (typeof c.cls === 'function' ? c.cls(x) : c.cls) : ''}">${c.fmt ? c.fmt(x) : esc(x[c.k])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="empty">${empty}</td></tr>`}</tbody></table></div>
  ${pages > 1 ? `<div class="pager"><button class="btn ghost sm" data-p="-1" ${st.page <= 1 ? 'disabled' : ''}>上一页</button><span>${st.page} / ${pages} · 共 ${r.length} 条</span><button class="btn ghost sm" data-p="1" ${st.page >= pages ? 'disabled' : ''}>下一页</button></div>` : ''}`;
  $$('th.sortable', el).forEach(th => th.onclick = e => { if (e.target.closest('input')) return; const k = th.dataset.k; st.d = st.k === k ? -st.d : -1; st.k = k; table(el, rows, cols, arguments[3]); });
  $$('[data-p]', el).forEach(b => b.onclick = () => { st.page += +b.dataset.p; table(el, rows, cols, arguments[3]); el.scrollIntoView({ block: 'nearest' }); });
  if (onRow) $$('tbody tr[data-i]', el).forEach(tr => tr.onclick = e => { if (e.target.closest('button,a,input,label')) return; onRow(view[+tr.dataset.i], e); });
  return view;
}

// ---------- 折线图（SVG，带十字线和悬浮数值） ----------
export function lineChart(el, series, { height = 220, fmt = usd, color, baseline = true } = {}) {
  if (!series || series.length < 2) { el.innerHTML = '<div class="chart-empty">暂无数据</div>'; return; }
  const W = Math.max(el.clientWidth || 600, 300), H = height, P = { l: 8, r: 64, t: 12, b: 24 };
  const xs = series.map(p => +p[0]), ys = series.map(p => +p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (baseline && y0 > 0 && (y1 - y0) / y1 < 0.02) { /* 平线时留边距 */ }
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad;
  const X = t => P.l + (t - x0) / (x1 - x0 || 1) * (W - P.l - P.r), Y = v => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const up = ys[ys.length - 1] >= ys[0];
  const c = color || (up ? 'var(--up)' : 'var(--dn)');
  const d = series.map((p, i) => `${i ? 'L' : 'M'}${X(+p[0]).toFixed(1)},${Y(+p[1]).toFixed(1)}`).join('');
  const area = d + `L${X(x1).toFixed(1)},${H - P.b}L${X(x0).toFixed(1)},${H - P.b}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(k => y0 + (y1 - y0) * k);
  const gid = 'g' + Math.random().toString(36).slice(2, 8);
  const span = x1 - x0, tf = t => new Date(t).toLocaleDateString('zh-CN', span < 3 * 86400e3 ? { hour: '2-digit', minute: '2-digit', month: '2-digit', day: '2-digit' } : { month: '2-digit', day: '2-digit', ...(span > 300 * 86400e3 ? { year: '2-digit' } : {}) });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="chart">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${W - P.r + 6}" y="${Y(v) + 4}" class="axis">${fmt(v)}</text>`).join('')}
    ${y0 < 0 && y1 > 0 ? `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(0)}" y2="${Y(0)}" class="zero"/>` : ''}
    <path d="${area}" fill="url(#${gid})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>
    <text x="${P.l}" y="${H - 6}" class="axis">${tf(x0)}</text><text x="${W - P.r}" y="${H - 6}" class="axis" text-anchor="end">${tf(x1)}</text>
    <line class="cross" y1="${P.t}" y2="${H - P.b}" style="display:none"/><circle class="dot" r="3.5" fill="${c}" style="display:none"/>
  </svg><div class="tip" style="display:none"></div>`;
  const svg = $('svg', el), cross = $('.cross', el), dot = $('.dot', el), tip = $('.tip', el);
  svg.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * W;
    const t = x0 + (mx - P.l) / (W - P.l - P.r) * (x1 - x0);
    let i = 0, best = Infinity; xs.forEach((x, j) => { const dd = Math.abs(x - t); if (dd < best) { best = dd; i = j; } });
    const cx = X(xs[i]), cy = Y(ys[i]);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.style.display = dot.style.display = tip.style.display = '';
    dot.setAttribute('cx', cx); dot.setAttribute('cy', cy);
    tip.innerHTML = `<b>${fmt(ys[i])}</b><span>${new Date(xs[i]).toLocaleString('zh-CN', { hour12: false })}</span>`;
    const left = cx / W * r.width;
    tip.style.left = Math.min(Math.max(left - 70, 0), r.width - 150) + 'px';
  });
  svg.addEventListener('mouseleave', () => { cross.style.display = dot.style.display = tip.style.display = 'none'; });
}

// 多空比例条
export const lsBar = (l, s) => { const t = l + s || 1; return `<div class="ls"><i class="l" style="width:${l / t * 100}%"></i><i class="s" style="width:${s / t * 100}%"></i></div>`; };

export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.setValueAtTime(880, ctx.currentTime); o.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.start(); o.stop(ctx.currentTime + 0.4);
  } catch (e) { }
}
