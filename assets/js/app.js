import { BRAND, DEFAULTS, AUTO_SRC } from './config.js';
import * as C from './core.js';
import { S, bus } from './core.js';
import { info, parseState, allFills, allFunding, thirdParty, f } from './api.js';
import { analyze, pnlDrawdown, toCSV } from './analytics.js';
import { $, $$, esc, usd, pct, cls, px, ago, dt, dur, num, avatar, toast, modal, confirmBox, table, lineChart, lsBar, download, beep } from './ui.js';

const main = () => $('#main');
const TS = {};   // 各表格的排序/分页状态，跨刷新保留
function tbl(id, rows, cols, opts = {}) {
  const el = $('#' + id); if (!el) return;
  el._st = TS[id] ||= { k: opts.sortKey, d: opts.sortDir ?? -1, page: 1 };
  return table(el, rows, cols, opts);
}
const UI = { discoverTab: 'official', feedF: { src: '', coin: '', kind: '', min: 0, dir: '' }, consSrc: '', consOpen: new Set(), watchSrc: '', sel: new Set(), cg: null, hd: null, wallet: {} };

// ---------------- 路由 ----------------
const ROUTES = {
  '': ['总览', overview], discover: ['发现聪明钱', discover], watch: ['监控名单', watchPage],
  feed: ['实时动态', feed], consensus: ['多空共识', consensusPage], wallet: ['钱包详情', walletPage], settings: ['设置', settings],
};
function route() {
  const [, name = '', arg] = location.hash.replace(/^#\/?/, '#/').split('/');
  const r = ROUTES[name] || ROUTES[''];
  $$('.nav a').forEach(a => a.classList.toggle('on', a.dataset.r === (ROUTES[name] ? name : '')));
  $('#pageTitle').textContent = r[0];
  document.title = `${r[0]} · ${BRAND.name}`;
  UI.route = name; UI.arg = arg;
  main().scrollTop = 0;
  r[1](arg, true);
  document.body.classList.remove('nav-open');
}
function rerender() {
  // 用户正在输入时不刷新，避免打断
  const a = document.activeElement;
  if (a && main().contains(a) && a.matches('input,textarea,select')) return;
  if ($('.modal-wrap')) return;
  const r = ROUTES[UI.route] || ROUTES[''];
  const y = main().scrollTop;
  r[1](UI.arg, false);
  main().scrollTop = y;
}

// ---------------- 通用片段 ----------------
const niceName = a => { const l = C.label(a); if (l !== C.short(a)) return l; const r = S.smart.find(x => x.addr === a); return r ? `聪明钱 #${r.rank}` : '未命名钱包'; };
const walletCell = (a, sub) => `<div class="wcell">${avatar(a)}<div><a href="#/wallet/${a}" class="wname">${esc(niceName(a))}</a><div class="wsub mono">${C.short(a)}${sub ? ' · ' + sub : ''}</div></div></div>`;
const srcTags = a => C.srcsOf(a).map(s => `<span class="chip">${esc(s)}</span>`).join('');
const posTags = (pos, n = 3) => Object.entries(pos || {}).sort((a, b) => Math.abs(b[1].val) - Math.abs(a[1].val)).slice(0, n)
  .map(([c, p]) => `<span class="pt ${p.sz > 0 ? 'L' : 'S'}">${esc(c)} ${p.sz > 0 ? '多' : '空'} ${usd(p.val)}</span>`).join('') || '<span class="muted">空仓</span>';
const kpi = (label, value, sub = '', c = '') => `<div class="kpi"><div class="kl">${label}</div><div class="kv ${c}">${value}</div><div class="ks">${sub}</div></div>`;
const starBtn = a => { const on = !!S.watch[a]; return `<button class="star ${on ? 'on' : ''}" data-star="${a}" title="${on ? '已在监控名单' : '加入监控名单'}">${on ? '★' : '☆'}</button>`; };
function bindStars(root = main()) {
  $$('[data-star]', root).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const a = b.dataset.star;
    if (S.watch[a]) { if (await confirmBox(`从监控名单移除 ${esc(C.label(a))}？`, '移除')) { await C.unwatch([a]); toast('已移除'); } }
    else addDialog([{ addr: a, note: '' }], '手动添加');
  });
}
function addDialog(items, defSrc) {
  const srcs = C.sources().filter(s => s !== AUTO_SRC);
  const m = modal(`<h3>加入监控名单</h3><p class="muted">共 ${items.length} 个地址。给它们指定一个来源分组，之后可以按来源对比谁的名单更赚钱。</p>
    <label class="field"><span>来源分组</span><input id="dSrc" list="dSrcL" value="${esc(defSrc)}"><datalist id="dSrcL">${srcs.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>
    ${items.length === 1 ? `<label class="field"><span>备注（可选）</span><input id="dNote" placeholder="例如：某某大V / 疑似内幕" value="${esc(items[0].note || '')}"></label>` : ''}
    <div class="actions"><button class="btn ghost" data-x>取消</button><button class="btn" data-ok>加入监控</button></div>`);
  $('[data-x]', m.el).onclick = m.close;
  $('#dSrc', m.el).focus();
  $('[data-ok]', m.el).onclick = async () => {
    if (items.length === 1 && $('#dNote', m.el)) items[0].note = $('#dNote', m.el).value;
    const r = await C.importAddrs(items, $('#dSrc', m.el).value || '手动添加');
    m.close(); toast(`已加入：新增 ${r.added} 个${r.updated ? `，更新 ${r.updated} 个` : ''}。下一轮刷新开始监控`);
    UI.sel.clear(); rerender();
  };
}

function emptyScan() {
  return `<div class="hero"><div class="hero-ic">◎</div><h2>还没有扫描全网数据</h2><p>一键下载 Hyperliquid 官方全部约 4.7 万个交易账户的盈亏数据（约 40MB），在本机筛出持续盈利的大钱包，并自动开始监控。</p>
  <button class="btn lg" data-scan>一键扫描全网聪明钱</button></div>`;
}
function bindScan(root = main()) { $$('[data-scan]', root).forEach(b => b.onclick = () => C.scan().then(() => toast(`扫描完成：${num(S.total)} 个账户 → ${S.smart.length} 个聪明钱`)).catch(() => { })); }

// ================= 总览 =================
function overview() {
  if (!S.all && !Object.keys(S.watch).length) { main().innerHTML = emptyScan(); bindScan(); return; }
  const wl = C.watchlist(), cons = C.consensus(), gs = C.groups();
  let L = 0, Sh = 0, up = 0;
  for (const a in S.positions) for (const p of Object.values(S.positions[a].pos)) { p.sz > 0 ? L += p.val : Sh += p.val; up += p.upnl; }
  const day = S.events.filter(e => Date.now() - e.t < 86400e3);
  const dayBull = day.filter(e => e.bull).reduce((s, e) => s + e.dntl, 0), dayBear = day.filter(e => !e.bull).reduce((s, e) => s + e.dntl, 0);
  const top = Object.entries(S.positions).map(([a, p]) => ({ a, up: Object.values(p.pos).reduce((s, x) => s + x.upnl, 0), ntl: p.ntl, av: p.av, pos: p.pos })).sort((x, y) => y.up - x.up);
  main().innerHTML = `
  <div class="kpis">
    ${kpi('监控中的钱包', num(wl.size), `全网扫描 ${C.autoSet().size} · 自选 ${Object.keys(S.watch).length}`)}
    ${kpi('聪明钱净敞口', usd(L - Sh, { sign: true }), `多 ${usd(L)} / 空 ${usd(Sh)}`, cls(L - Sh))}
    ${kpi('聪明钱浮动盈亏', usd(up, { sign: true }), `持仓总额 ${usd(L + Sh)}`, cls(up))}
    ${kpi('24 小时大额动作', num(day.length) + ' 笔', `<span class="up">看多 ${usd(dayBull)}</span> · <span class="dn">看空 ${usd(dayBear)}</span>`)}
  </div>
  <div class="grid2">
    <section class="card"><div class="card-h"><h3>多空共识 · 持仓最集中的币种</h3><a href="#/consensus" class="more">全部 →</a></div>
      ${cons.length ? `<div class="cons-mini">${cons.slice(0, 10).map(g => `<a class="cm" href="#/consensus"><b>${esc(g.coin)}</b><span class="${cls(g.chg)} small">${pct(g.chg, 1, true)}</span>${lsBar(g.long, g.short)}<span class="${cls(g.net)} r">${usd(g.net, { sign: true })}</span><span class="muted small r">${g.nl}多 / ${g.ns}空</span></a>`).join('')}</div>` : '<div class="empty">首轮持仓读取中…</div>'}
    </section>
    <section class="card"><div class="card-h"><h3>实时动态</h3><a href="#/feed" class="more">全部 →</a></div>
      <div class="feed compact">${S.events.slice(0, 9).map(evRow).join('') || '<div class="empty">第一轮只记录基线，之后有开平仓才会出现</div>'}</div>
    </section>
  </div>
  <div class="grid2">
    <section class="card"><div class="card-h"><h3>浮盈最多的监控钱包</h3></div><div id="tTop"></div></section>
    <section class="card"><div class="card-h"><h3>来源对比</h3><a href="#/watch" class="more">管理 →</a></div><div id="tGrp"></div></section>
  </div>`;
  tbl('tTop', top.slice(0, 8), [
    { k: 'a', t: '钱包', fmt: x => walletCell(x.a), sortable: false },
    { k: 'pos', t: '主要持仓', fmt: x => posTags(x.pos, 2), sortable: false },
    { k: 'up', t: '浮盈', align: 'r', fmt: x => usd(x.up, { sign: true }), cls: x => cls(x.up) },
  ], { sortKey: 'up' });
  tbl('tGrp', gs, grpCols(true), { sortKey: null });
  bindLinks();
}
function bindLinks() { }

function grpCols(mini) {
  const c = [
    { k: 'src', t: '来源', fmt: x => `<b>${esc(x.src)}</b>`, sortable: false },
    { k: 'n', t: '钱包数', align: 'r', fmt: x => num(x.n) + (x.nodata ? `<span class="muted small"> (${x.nodata} 无数据)</span>` : '') },
    { k: 'm', t: '30 天盈亏', align: 'r', fmt: x => usd(x.m, { sign: true }), cls: x => cls(x.m) },
    { k: 'winRate', t: '30 天盈利占比', align: 'r', fmt: x => pct(x.winRate, 0) },
  ];
  if (!mini) c.push(
    { k: 'w', t: '7 天盈亏', align: 'r', fmt: x => usd(x.w, { sign: true }), cls: x => cls(x.w) },
    { k: 'medRoi', t: '30 天 ROI 中位数', align: 'r', fmt: x => pct(x.medRoi), cls: x => cls(x.medRoi) },
  );
  c.push({ k: 'since', t: '加入后盈亏 <span class="hint" title="从加入监控那一刻起算的盈亏。挑人时看到的业绩都是“已知的过去”，这一列才是真正的样本外表现，最适合比较哪个来源靠谱">?</span>', align: 'r', fmt: x => x.src === AUTO_SRC ? '<span class="muted small">名单随扫描变化</span>' : x.nsince ? `${usd(x.since, { sign: true })}<span class="muted small"> · ${x.nsince} 个</span>` : '<span class="muted small">待下次扫描</span>', cls: x => cls(x.since) });
  if (!mini) c.push(
    { k: 'net', t: '当前净敞口', align: 'r', fmt: x => usd(x.net, { sign: true }), cls: x => cls(x.net) },
    { k: 'upnl', t: '当前浮盈', align: 'r', fmt: x => usd(x.upnl, { sign: true }), cls: x => cls(x.upnl) },
    { k: 'act', t: '', sortable: false, align: 'r', fmt: x => x.src === AUTO_SRC ? '' : `<button class="btn ghost sm" data-ren="${esc(x.src)}">改名</button> <button class="btn ghost sm danger-t" data-rms="${esc(x.src)}">删除</button>` },
  );
  return c;
}

// ================= 动态 =================
function evRow(e) {
  return `<div class="ev">
    <div class="ev-k ${e.bull ? 'bull' : 'bear'}">${esc(e.kind)}</div>
    <div class="ev-b"><div><a href="#/wallet/${e.addr}" class="wname">${esc(e.who)}</a> ${(e.srcs || []).map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div>
      <div class="ev-d"><b>${esc(e.coin)}</b> ${usd(e.dntl)} @ ${px(e.px)} <span class="muted">→ ${e.sz ? `现持 ${e.sz > 0 ? '多' : '空'} ${usd(e.ntl)}${e.lev ? ` · ${e.lev}x` : ''} · 均价 ${px(e.entry)}` : '已清仓'}${e.closedUpnl != null ? ` · 平仓前浮盈 <span class="${cls(e.closedUpnl)}">${usd(e.closedUpnl, { sign: true })}</span>` : ''}</span></div></div>
    <div class="ev-t muted" title="${dt(e.t)}">${ago(e.t)}</div></div>`;
}
function feed() {
  const F = UI.feedF, coins = [...new Set(S.events.map(e => e.coin))].sort();
  const r = S.events.filter(e => (!F.src || (e.srcs || []).includes(F.src)) && (!F.coin || e.coin === F.coin) && (!F.kind || e.kind.includes(F.kind)) && e.dntl >= F.min * 1e4 && (!F.dir || (F.dir === 'bull') === e.bull));
  const byDay = {};
  for (const e of r.slice(0, 800)) (byDay[new Date(e.t).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })] ||= []).push(e);
  main().innerHTML = `
  <div class="toolbar">
    <select id="fSrc"><option value="">全部来源</option>${C.sources().map(s => `<option ${s === F.src ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <select id="fCoin"><option value="">全部币种</option>${coins.map(c => `<option ${c === F.coin ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="fKind"><option value="">全部动作</option>${['开', '加', '减', '平', '反手'].map(k => `<option ${k === F.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
    <select id="fDir"><option value="">多空都看</option><option value="bull" ${F.dir === 'bull' ? 'selected' : ''}>只看看多动作</option><option value="bear" ${F.dir === 'bear' ? 'selected' : ''}>只看看空动作</option></select>
    <label class="inl">金额 ≥ <input id="fMin" type="number" min="0" value="${F.min || ''}" placeholder="0" style="width:80px"> 万</label>
    <span class="grow"></span>
    <button class="btn ghost sm" id="fNotif">${S.cfg.notify ? '🔔 通知已开' : '🔕 通知已关'}</button>
    <button class="btn ghost sm danger-t" id="fClr">清空记录</button>
  </div>
  <p class="muted small">每 ${S.cfg.pollSec} 秒对比一次所有监控钱包的持仓，变化 ≥ ${usd(S.cfg.eventMin)} 记一条，≥ ${usd(S.cfg.alertMin)} 弹通知。两次刷新之间开了又平的仓看不到，完整操作请进钱包详情查看成交记录。</p>
  ${Object.entries(byDay).map(([d, es]) => `<section class="card"><div class="card-h"><h3>${d}</h3><span class="muted small">${es.length} 笔</span></div><div class="feed">${es.map(evRow).join('')}</div></section>`).join('') || '<div class="card empty">暂无符合条件的动态</div>'}`;
  const upd = () => { Object.assign(F, { src: $('#fSrc').value, coin: $('#fCoin').value, kind: $('#fKind').value, dir: $('#fDir').value, min: +$('#fMin').value || 0 }); feed(); };
  ['#fSrc', '#fCoin', '#fKind', '#fDir'].forEach(s => $(s).onchange = upd);
  $('#fMin').onchange = upd;
  $('#fNotif').onclick = async () => { if (!S.cfg.notify) await askNotify(); await C.saveCfg({ notify: !S.cfg.notify }); feed(); };
  $('#fClr').onclick = async () => { if (await confirmBox('清空全部动态记录？此操作不可恢复。', '清空')) { await C.clearEvents(); feed(); } };
}

// ================= 多空共识 =================
function consensusPage() {
  const rows = C.consensus(UI.consSrc);
  const L = rows.reduce((s, g) => s + g.long, 0), Sh = rows.reduce((s, g) => s + g.short, 0);
  const n = Object.keys(S.positions).filter(a => !UI.consSrc || C.srcsOf(a).includes(UI.consSrc)).length;
  main().innerHTML = `
  <div class="toolbar"><select id="cSrc"><option value="">全部来源</option>${C.sources().map(s => `<option ${s === UI.consSrc ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
  <span class="muted small">基于 ${n} 个钱包的当前持仓 · 更新于 ${ago(S.posTime)}</span></div>
  <div class="kpis">${kpi('总多头', usd(L), '', 'up')}${kpi('总空头', usd(Sh), '', 'dn')}${kpi('多空比', Sh ? (L / Sh).toFixed(2) : '—', L > Sh ? '整体偏多' : '整体偏空')}${kpi('涉及币种', rows.length, '')}</div>
  <section class="card"><div id="tCons"></div></section>
  <p class="muted small">提示：选出来的“聪明钱”是近期赚钱的人，单边行情里他们自然集中在顺势方向；很多巨鲸还有对冲仓位或其他平台头寸。共识适合当情绪参考，不建议单独作为开仓依据。</p>`;
  $('#cSrc').onchange = e => { UI.consSrc = e.target.value; consensusPage(); };
  tbl('tCons', rows, [
    { k: 'coin', t: '币种', fmt: x => `<b>${esc(x.coin)}</b> <span class="caret">${UI.consOpen.has(x.coin) ? '▾' : '▸'}</span>` },
    { k: 'mark', t: '价格', align: 'r', fmt: x => px(x.mark) },
    { k: 'chg', t: '24h', align: 'r', fmt: x => pct(x.chg, 1, true), cls: x => cls(x.chg) },
    { k: 'long', t: '多头', align: 'r', fmt: x => usd(x.long), cls: 'up' },
    { k: 'short', t: '空头', align: 'r', fmt: x => usd(x.short), cls: 'dn' },
    { k: 'ls', t: '多空占比', fmt: x => lsBar(x.long, x.short), sort: x => x.long / (x.gross || 1) },
    { k: 'net', t: '净多', align: 'r', fmt: x => `<b>${usd(x.net, { sign: true })}</b>`, cls: x => cls(x.net) },
    { k: 'nl', t: '多 / 空人数', align: 'r', fmt: x => `<span class="up">${x.nl}</span> / <span class="dn">${x.ns}</span>`, sort: x => x.nl - x.ns },
    { k: 'lentry', t: '多头均价', align: 'r', fmt: x => px(x.lentry) },
    { k: 'sentry', t: '空头均价', align: 'r', fmt: x => px(x.sentry) },
    { k: 'upnl', t: '浮盈合计', align: 'r', fmt: x => usd(x.upnl, { sign: true }), cls: x => cls(x.upnl) },
    { k: 'funding', t: '资金费率/时', align: 'r', fmt: x => x.funding != null ? (x.funding * 100).toFixed(4) + '%' : '—', cls: x => cls(x.funding) },
    { k: 'share', t: '占全网持仓', align: 'r', fmt: x => pct(x.share) },
  ], {
    sortKey: 'gross', pageSize: 60,
    onRow: x => { UI.consOpen.has(x.coin) ? UI.consOpen.delete(x.coin) : UI.consOpen.add(x.coin); consensusPage(); },
  });
  // 展开持有人
  $$('#tCons tbody tr[data-i]').forEach(tr => {
    const coin = tr.querySelector('b')?.textContent;
    if (!UI.consOpen.has(coin)) return;
    const g = rows.find(r => r.coin === coin);
    const sub = document.createElement('tr');
    sub.className = 'sub';
    sub.innerHTML = `<td colspan="13"><div class="holders">${g.holders.slice(0, 30).map(h => `<a class="holder ${h.ntl > 0 ? 'L' : 'S'}" href="#/wallet/${h.addr}">${avatar(h.addr, 18)}<span>${esc(C.label(h.addr))}</span><b>${h.ntl > 0 ? '多' : '空'} ${usd(Math.abs(h.ntl))}</b><span class="muted">@${px(h.entry)} · ${h.lev}x</span><span class="${cls(h.upnl)}">${usd(h.upnl, { sign: true })}</span></a>`).join('')}</div></td>`;
    tr.after(sub);
  });
}

// ================= 发现 =================
function discover() {
  const tab = UI.discoverTab;
  main().innerHTML = `
  <div class="tabs">
    <button data-t="official" class="${tab === 'official' ? 'on' : ''}">官方全网扫描<span class="badge">免费</span></button>
    <button data-t="cg" class="${tab === 'cg' ? 'on' : ''}">CoinGlass 巨鲸</button>
    <button data-t="hd" class="${tab === 'hd' ? 'on' : ''}">Hyperdash 交易员筛选</button>
    <button data-t="paste" class="${tab === 'paste' ? 'on' : ''}">粘贴识别</button>
  </div><div id="dBody"></div>`;
  $$('.tabs button').forEach(b => b.onclick = () => { UI.discoverTab = b.dataset.t; UI.sel.clear(); discover(); });
  ({ official: discOfficial, cg: discCG, hd: discHD, paste: discPaste })[tab]();
}

function selBar(rows, srcDefault) {
  const n = UI.sel.size;
  return `<div class="selbar ${n ? 'show' : ''}"><span>已选 <b>${n}</b> 个</span><button class="btn sm" id="selAdd">加入监控</button><button class="btn ghost sm" id="selClr">取消选择</button></div>`;
}
function bindSel(rows, srcDefault, redraw) {
  $$('[data-sel]').forEach(c => c.onchange = () => { c.checked ? UI.sel.add(c.dataset.sel) : UI.sel.delete(c.dataset.sel); redraw(); });
  const all = $('#selAll');
  if (all) all.onchange = () => { rows.forEach(r => all.checked ? UI.sel.add(r.addr) : UI.sel.delete(r.addr)); redraw(); };
  if ($('#selAdd')) $('#selAdd').onclick = () => addDialog([...UI.sel].map(a => ({ addr: a, note: rows.find(r => r.addr === a)?.note || '' })), srcDefault);
  if ($('#selClr')) $('#selClr').onclick = () => { UI.sel.clear(); redraw(); };
}
const selCol = rows => ({ k: 'sel', t: `<input type="checkbox" id="selAll" ${rows.length && rows.every(r => UI.sel.has(r.addr)) ? 'checked' : ''}>`, sortable: false, fmt: x => `<input type="checkbox" data-sel="${x.addr}" ${UI.sel.has(x.addr) ? 'checked' : ''}>` });

function discOfficial() {
  const c = S.cfg, b = $('#dBody');
  if (!S.all && !S.scanning) { b.innerHTML = emptyScan(); bindScan(b); return; }
  const q = UI.offQ || '';
  const rows = S.smart.filter(x => !q || x.addr.includes(q.toLowerCase()) || (x.name || '').toLowerCase().includes(q.toLowerCase()));
  const aset = C.autoSet();
  b.innerHTML = `
  <div class="filters card">
    <label class="field sm"><span>账户资金 ≥</span><select data-c="minAV">${[1e5, 5e5, 1e6, 5e6, 1e7].map(v => `<option value="${v}" ${c.minAV == v ? 'selected' : ''}>${usd(v)}</option>`).join('')}</select></label>
    <label class="field sm"><span>累计盈利 ≥</span><select data-c="minAllPnl">${[0, 1e5, 5e5, 1e6, 5e6, 1e7].map(v => `<option value="${v}" ${c.minAllPnl == v ? 'selected' : ''}>${usd(v)}</option>`).join('')}</select></label>
    <label class="field sm"><span>30 天盈利 ≥</span><select data-c="minMonthPnl">${[-1e12, 0, 1e5, 5e5, 1e6].map(v => `<option value="${v}" ${c.minMonthPnl == v ? 'selected' : ''}>${v < -1e10 ? '不限' : usd(v)}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" data-c="requireActive" ${c.requireActive ? 'checked' : ''}> 近 30 天有交易</label>
    <label class="chk" title="月成交额超过资金 ${c.mmRatio} 倍的通常是做市商或高频程序，盈利来自返佣而非方向判断，跟单意义不大"><input type="checkbox" data-c="excludeMM" ${c.excludeMM ? 'checked' : ''}> 剔除做市 / 高频</label>
    <span class="grow"></span>
    <input id="offQ" placeholder="搜索地址或昵称" value="${esc(q)}" style="width:180px">
    <button class="btn ghost" data-scan ${S.scanning ? 'disabled' : ''}>↻ 重新扫描</button>
  </div>
  <p class="muted small">全网 ${num(S.total)} 个账户 → 符合条件 <b>${num(S.smart.length)}</b> 个 · 数据更新于 ${ago(S.scanTime)} · 评分 = 累计盈利 30% + 30 天盈利 20% + 30 天 ROI 20% + 7 天盈利 10% + 累计 ROI 10% + 多周期稳定性 10%（组内百分位）。${c.autoWatch ? `评分前 ${c.autoTop} 名自动监控（▣ 标记）。` : ''}</p>
  ${selBar()}
  <section class="card"><div id="tOff"></div></section>`;
  $$('[data-c]', b).forEach(el => el.onchange = () => C.saveCfg({ [el.dataset.c]: el.type === 'checkbox' ? el.checked : +el.value }).then(discOfficial));
  $('#offQ').oninput = e => { UI.offQ = e.target.value; clearTimeout(UI._t); UI._t = setTimeout(() => { discOfficial(); $('#offQ').focus(); $('#offQ').setSelectionRange(99, 99); }, 250); };
  bindScan(b);
  tbl('tOff', rows, [
    selCol(rows),
    { k: 'rank', t: '#', align: 'r', fmt: x => `${aset.has(x.addr) ? '<span class="auto" title="自动监控中">▣</span>' : ''}${x.rank}` },
    { k: 'addr', t: '钱包', fmt: x => walletCell(x.addr), sortable: false },
    { k: 'score', t: '评分', align: 'r', fmt: x => `<span class="score" style="--s:${x.score}">${x.score.toFixed(1)}</span>` },
    { k: 'av', t: '账户资金', align: 'r', fmt: x => usd(x.av) },
    { k: 'd', t: '今日', align: 'r', fmt: x => usd(x.d, { sign: true }), cls: x => cls(x.d) },
    { k: 'w', t: '7 天', align: 'r', fmt: x => usd(x.w, { sign: true }), cls: x => cls(x.w) },
    { k: 'm', t: '30 天', align: 'r', fmt: x => usd(x.m, { sign: true }), cls: x => cls(x.m) },
    { k: 'mroi', t: '30 天 ROI', align: 'r', fmt: x => pct(x.mroi, 1, true), cls: x => cls(x.mroi) },
    { k: 'a', t: '累计盈亏', align: 'r', fmt: x => usd(x.a, { sign: true }), cls: x => cls(x.a) },
    { k: 'turn', t: '月换手', align: 'r', fmt: x => `<span class="muted">${x.turn.toFixed(1)}x</span>` },
    { k: 'pos', t: '当前持仓', fmt: x => S.positions[x.addr] ? posTags(S.positions[x.addr].pos, 2) : '<span class="muted small">未监控</span>', sortable: false },
    { k: 'st', t: '', sortable: false, fmt: x => starBtn(x.addr) },
  ], { sortKey: 'score', onRow: x => location.hash = '#/wallet/' + x.addr });
  bindSel(rows, '全网扫描精选', discOfficial); bindStars(b);
}

function needKey(kind, err) {
  const name = kind === 'cg' ? 'CoinGlass' : 'Hyperdash';
  return `<div class="card notice"><h3>${name} 数据源暂不可用</h3><p class="muted">${esc(err)}</p>
  <p>这个数据源用的是 ${name} 官方付费接口，需要满足两点：<br>① 网站已按交付说明部署（自带转发函数 <code>/api/${kind}/</code>）；<br>② 运营方在服务端配置了 API Key，或在「设置 → 数据源」里填写你自己的 Key。</p>
  <a class="btn ghost" href="#/settings">前往设置</a></div>`;
}

async function discCG() {
  const b = $('#dBody'), st = UI.cg ||= { loading: false, rows: null, alerts: null, err: '', onlyProfit: true };
  const draw = () => {
    if (st.err) { b.innerHTML = needKey('cg', st.err).replace('<a class="btn ghost" href="#/settings">前往设置</a>', '<a class="btn ghost" href="#/settings">前往设置</a> <button class="btn" id="cgGo">重试</button>'); $('#cgGo').onclick = load; return; }
    if (!st.rows) { b.innerHTML = `<div class="hero"><div class="hero-ic">◉</div><h2>CoinGlass 巨鲸持仓</h2><p>一键抓取 CoinGlass 跟踪的全部 Hyperliquid 大额持仓（单仓 ≥ 100 万美元），并与官方盈亏数据交叉，筛出“仓位大且真在赚钱”的钱包。</p><button class="btn lg" id="cgGo" ${st.loading ? 'disabled' : ''}>${st.loading ? '抓取中…' : '一键抓取'}</button></div>`; $('#cgGo').onclick = load; return; }
    let rows = st.rows.map(r => ({ ...r, s: C.stats(r.addr) }));
    if (st.onlyProfit) rows = rows.filter(r => r.s && r.s.a > 0 && r.s.m > 0);
    b.innerHTML = `<div class="toolbar"><label class="chk"><input type="checkbox" id="cgP" ${st.onlyProfit ? 'checked' : ''}> 只看累计与 30 天都盈利的</label>${S.all ? '' : '<span class="warn small">尚未扫描全网，无法交叉盈亏数据 <button class="btn ghost sm" data-scan>扫描</button></span>'}<span class="grow"></span><span class="muted small">抓取于 ${ago(st.t)} · ${st.rows.length} 个巨鲸钱包</span><button class="btn ghost sm" id="cgGo">↻ 刷新</button></div>
    ${selBar()}<section class="card"><div id="tCG"></div></section>
    ${st.alerts?.length ? `<section class="card"><div class="card-h"><h3>CoinGlass 最近巨鲸开平仓</h3></div><div id="tCGA"></div></section>` : ''}`;
    $('#cgP').onchange = e => { st.onlyProfit = e.target.checked; draw(); };
    $('#cgGo').onclick = load; bindScan(b);
    tbl('tCG', rows, [
      selCol(rows),
      { k: 'addr', t: '钱包', fmt: x => walletCell(x.addr), sortable: false },
      { k: 'val', t: '巨鲸持仓', align: 'r', fmt: x => usd(x.val) },
      { k: 'coins', t: '持仓明细', fmt: x => x.pos.slice(0, 3).map(p => `<span class="pt ${p.size > 0 ? 'L' : 'S'}">${esc(p.symbol)} ${p.size > 0 ? '多' : '空'} ${usd(p.value)}</span>`).join(''), sortable: false },
      { k: 'upnl', t: '浮盈', align: 'r', fmt: x => usd(x.upnl, { sign: true }), cls: x => cls(x.upnl) },
      { k: 'm', t: '30 天盈亏', align: 'r', sort: x => x.s?.m, fmt: x => x.s ? usd(x.s.m, { sign: true }) : '—', cls: x => cls(x.s?.m) },
      { k: 'a', t: '累计盈亏', align: 'r', sort: x => x.s?.a, fmt: x => x.s ? usd(x.s.a, { sign: true }) : '—', cls: x => cls(x.s?.a) },
      { k: 'mroi', t: '30 天 ROI', align: 'r', sort: x => x.s?.mroi, fmt: x => x.s ? pct(x.s.mroi, 1, true) : '—', cls: x => cls(x.s?.mroi) },
      { k: 'st', t: '', sortable: false, fmt: x => starBtn(x.addr) },
    ], { sortKey: 'val', onRow: x => location.hash = '#/wallet/' + x.addr });
    if (st.alerts?.length) tbl('tCGA', st.alerts, [
      { k: 'create_time', t: '时间', fmt: x => dt(x.create_time) },
      { k: 'user', t: '钱包', fmt: x => walletCell(x.user.toLowerCase()), sortable: false },
      { k: 'act', t: '动作', fmt: x => `<span class="${(x.position_action === 1) === (x.position_size > 0) ? 'up' : 'dn'}">${x.position_action === 1 ? '开' : '平'}${x.position_size > 0 ? '多' : '空'}</span>`, sortable: false },
      { k: 'symbol', t: '币种', fmt: x => `<b>${esc(x.symbol)}</b>` },
      { k: 'position_value_usd', t: '金额', align: 'r', fmt: x => usd(x.position_value_usd) },
      { k: 'entry_price', t: '开仓价', align: 'r', fmt: x => px(x.entry_price) },
      { k: 'st', t: '', sortable: false, fmt: x => starBtn(x.user.toLowerCase()) },
    ], { sortKey: 'create_time', pageSize: 20 });
    bindSel(rows, 'CoinGlass巨鲸', draw); bindStars(b);
  };
  async function load() {
    st.loading = true; st.err = ''; draw();
    try {
      const [pos, al] = await Promise.all([
        thirdParty(S.cfg.proxyBase, 'cg', 'api/hyperliquid/whale-position', S.cfg.cgKey),
        thirdParty(S.cfg.proxyBase, 'cg', 'api/hyperliquid/whale-alert', S.cfg.cgKey).catch(() => ({ data: [] })),
      ]);
      if (pos.code !== '0' && pos.code !== 0) throw new Error(pos.msg || '接口返回错误 ' + pos.code);
      const by = {};
      for (const p of pos.data || []) {
        const a = p.user.toLowerCase(), g = by[a] ||= { addr: a, val: 0, upnl: 0, pos: [], note: '' };
        g.val += +p.position_value_usd || 0; g.upnl += +p.unrealized_pnl || 0;
        g.pos.push({ symbol: p.symbol, size: +p.position_size, value: +p.position_value_usd });
      }
      Object.values(by).forEach(g => g.pos.sort((x, y) => y.value - x.value));
      st.rows = Object.values(by); st.alerts = al.data || []; st.t = Date.now();
    } catch (e) { st.err = e.message; }
    st.loading = false; draw();
  }
  draw();
}

async function discHD() {
  const b = $('#dBody'), st = UI.hd ||= { q: { sort: 'pnlPerpMonth', min_account_value: '100000', min_pnl: '100000', min_winrate: '', tag: '', min_copy_score: '', limit: 200 }, rows: null, err: '', loading: false };
  const opt = (k, list) => `<select data-q="${k}">${list.map(([v, t]) => `<option value="${v}" ${String(st.q[k]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const draw = () => {
    b.innerHTML = `<div class="filters card">
      <label class="field sm"><span>排序</span>${opt('sort', [['pnlPerpMonth', '30 天盈利'], ['pnlPerpWeek', '7 天盈利'], ['pnlPerpAllTime', '累计盈利'], ['winrate30d', '30 天胜率'], ['sharpe30d', '30 天夏普'], ['copyScoreV2', '跟单评分'], ['accountValue', '账户资金']])}</label>
      <label class="field sm"><span>资金 ≥</span>${opt('min_account_value', [['', '不限'], ['10000', '$1万'], ['100000', '$10万'], ['1000000', '$100万'], ['10000000', '$1000万']])}</label>
      <label class="field sm"><span>30 天盈利 ≥</span>${opt('min_pnl', [['', '不限'], ['0', '$0'], ['10000', '$1万'], ['100000', '$10万'], ['1000000', '$100万']])}</label>
      <label class="field sm"><span>30 天胜率 ≥</span>${opt('min_winrate', [['', '不限'], ...[0.4, 0.5, 0.6, 0.7].map(v => [v, (v * 100) + '%'])])}</label>
      <label class="field sm"><span>风格</span>${opt('tag', [['', '不限'], ['scalp', '超短线'], ['intraday', '日内'], ['swing', '波段'], ['position', '中长线'], ['algo', '程序化']])}</label>
      <label class="field sm"><span>跟单评分 ≥</span>${opt('min_copy_score', [['', '不限'], ['50', '50'], ['70', '70'], ['90', '90']])}</label>
      <span class="grow"></span><button class="btn" id="hdGo" ${st.loading ? 'disabled' : ''}>${st.loading ? '抓取中…' : '一键抓取'}</button></div>
      <div id="hdOut"></div>`;
    $$('[data-q]', b).forEach(s => s.onchange = () => { st.q[s.dataset.q] = s.value; });
    $('#hdGo').onclick = load;
    const out = $('#hdOut');
    if (st.err) { out.innerHTML = needKey('hd', st.err); return; }
    if (!st.rows) { out.innerHTML = `<div class="card muted">设置好条件后点「一键抓取」。Hyperdash 提供胜率、夏普、最大回撤、跟单评分等官方排行榜没有的指标，每个钱包每天更新一次。</div>`; return; }
    const rows = st.rows;
    out.innerHTML = `${selBar()}<section class="card"><div id="tHD"></div></section>`;
    const n = v => v == null ? null : +v;
    tbl('tHD', rows, [
      selCol(rows),
      { k: 'addr', t: '钱包', fmt: x => walletCell(x.addr, x.display_name ? esc(x.display_name) : ''), sortable: false },
      { k: 'account_value', t: '资金', align: 'r', sort: x => n(x.account_value), fmt: x => usd(n(x.account_value)) },
      { k: 'pnl_month', t: '30 天盈亏', align: 'r', sort: x => n(x.pnl_month), fmt: x => usd(n(x.pnl_month), { sign: true }), cls: x => cls(n(x.pnl_month)) },
      { k: 'pnl_alltime', t: '累计盈亏', align: 'r', sort: x => n(x.pnl_alltime), fmt: x => usd(n(x.pnl_alltime), { sign: true }), cls: x => cls(n(x.pnl_alltime)) },
      { k: 'winrate_30d', t: '30 天胜率', align: 'r', sort: x => n(x.winrate_30d), fmt: x => pct(n(x.winrate_30d), 0) },
      { k: 'sharpe_30d', t: '夏普', align: 'r', sort: x => n(x.sharpe_30d), fmt: x => n(x.sharpe_30d)?.toFixed(2) ?? '—' },
      { k: 'max_drawdown_month', t: '月最大回撤', align: 'r', sort: x => n(x.max_drawdown_month), fmt: x => pct(n(x.max_drawdown_month), 0), cls: 'dn' },
      { k: 'copy_score_v2', t: '跟单评分', align: 'r', sort: x => n(x.copy_score_v2 ?? x.copy_score), fmt: x => n(x.copy_score_v2 ?? x.copy_score)?.toFixed(0) ?? '—' },
      { k: 'tag', t: '风格', fmt: x => x.tag ? `<span class="chip">${esc({ scalp: '超短线', intraday: '日内', swing: '波段', position: '中长线', algo: '程序化' }[x.tag] || x.tag)}</span>` : '' },
      { k: 'st', t: '', sortable: false, fmt: x => starBtn(x.addr) },
    ], { sortKey: null, onRow: x => location.hash = '#/wallet/' + x.addr });
    bindSel(rows, 'Hyperdash', draw); bindStars(b);
  };
  async function load() {
    st.loading = true; st.err = ''; draw();
    try {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(st.q)) if (v !== '' && v != null) p.set(k, v);
      if (st.q.min_winrate) p.set('winrate_window', '30d');
      if (st.q.min_pnl !== '') p.set('timeframe', '30d');
      const j = await thirdParty(S.cfg.proxyBase, 'hd', 'v1/traders/screener?' + p, S.cfg.hdKey);
      st.rows = (j.data || []).map(r => ({ ...r, addr: r.address.toLowerCase(), note: r.display_name || '' }));
    } catch (e) { st.err = e.message; }
    st.loading = false; draw();
  }
  draw();
}

function discPaste() {
  const b = $('#dBody');
  b.innerHTML = `<section class="card"><div class="card-h"><h3>粘贴识别</h3></div>
  <p class="muted">把推特帖子、网页、群聊里的整段文字直接粘贴进来，自动识别其中所有的 0x 地址，地址同一行的其余文字作为备注。</p>
  <textarea id="pTxt" rows="9" placeholder="例如：&#10;麻吉大哥 0x020c...4a5f 又加仓了 ETH 多单&#10;0x5b5d...c060 疑似内幕哥&#10;……">${esc(UI.pTxt || '')}</textarea>
  <div class="toolbar"><label class="field sm inline"><span>来源分组</span><input id="pSrc" list="pSrcL" placeholder="如：推特-链上侦探" style="width:200px" value="${esc(UI.pSrc || '')}"><datalist id="pSrcL">${C.sources().filter(s => s !== AUTO_SRC).map(s => `<option value="${esc(s)}">`).join('')}</datalist></label><span class="grow"></span><button class="btn" id="pGo">识别并加入监控</button></div>
  <div id="pPrev"></div></section>`;
  const prev = () => {
    const { items, bad } = C.parseText($('#pTxt').value);
    $('#pPrev').innerHTML = items.length || bad.length ? `<p class="small">识别到 <b>${items.length}</b> 个地址${bad.length ? `，<span class="warn">${bad.length} 行没有地址将被忽略</span>` : ''}</p>
      <div class="chips">${items.slice(0, 60).map(i => `<span class="chip">${C.short(i.addr)}${i.note ? ' · ' + esc(i.note) : ''}${S.watch[i.addr] ? ' ✓' : ''}</span>`).join('')}${items.length > 60 ? '…' : ''}</div>` : '';
  };
  $('#pTxt').oninput = () => { UI.pTxt = $('#pTxt').value; prev(); };
  $('#pSrc').oninput = () => { UI.pSrc = $('#pSrc').value; };
  prev();
  $('#pGo').onclick = async () => {
    const { items } = C.parseText($('#pTxt').value);
    if (!items.length) return toast('没有识别到地址', 'err');
    const r = await C.importAddrs(items, $('#pSrc').value || '手动添加');
    toast(`已加入：新增 ${r.added} 个，更新 ${r.updated} 个`);
    UI.pTxt = ''; location.hash = '#/watch';
  };
}

// ================= 监控名单 =================
function watchPage() {
  const gs = C.groups(), src = UI.watchSrc, q = (UI.wq || '').toLowerCase();
  const rows = Object.entries(S.watch).map(([a, w]) => {
    const s = C.stats(a), p = S.positions[a];
    return { addr: a, note: w.note, src: w.src || '手动添加', added: w.added, s, p, since: s && w.base != null ? s.a - w.base : null, upnl: p ? Object.values(p.pos).reduce((t, x) => t + x.upnl, 0) : null };
  }).filter(r => (!src || r.src === src) && (!q || r.addr.includes(q) || (r.note || '').toLowerCase().includes(q)));
  main().innerHTML = `
  <div class="toolbar"><button class="btn" id="wAdd">＋ 添加地址</button><a class="btn ghost" href="#/discover">去发现聪明钱</a><span class="grow"></span><button class="btn ghost sm" id="wExp">导出备份</button><label class="btn ghost sm">导入备份<input type="file" id="wImp" accept=".json" hidden></label></div>
  <section class="card"><div class="card-h"><h3>来源对比</h3><span class="muted small">按来源分组统计，看哪一类名单真正在赚钱</span></div><div id="tG"></div></section>
  <div class="toolbar"><div class="seg">${['', ...C.sources().filter(s => s !== AUTO_SRC)].map(s => `<button data-src="${esc(s)}" class="${s === src ? 'on' : ''}">${s ? esc(s) : '全部自选'}</button>`).join('')}</div><span class="grow"></span><input id="wq" placeholder="搜索地址或备注" value="${esc(UI.wq || '')}" style="width:180px"></div>
  ${UI.sel.size ? `<div class="selbar show"><span>已选 <b>${UI.sel.size}</b> 个</span><button class="btn sm" id="wMove">改来源</button><button class="btn sm danger" id="wDel">移除</button><button class="btn ghost sm" id="selClr">取消选择</button></div>` : ''}
  <section class="card"><div id="tW"></div></section>`;
  tbl('tG', gs, grpCols(false), { sortKey: null });
  $$('[data-ren]').forEach(b => b.onclick = () => {
    const m = modal(`<h3>重命名来源</h3><label class="field"><span>新名称</span><input id="rn" value="${esc(b.dataset.ren)}"></label><div class="actions"><button class="btn" id="rnOk">保存</button></div>`);
    $('#rnOk', m.el).onclick = async () => { await C.renameSrc(b.dataset.ren, $('#rn', m.el).value.trim() || b.dataset.ren); m.close(); watchPage(); };
  });
  $$('[data-rms]').forEach(b => b.onclick = async () => { if (await confirmBox(`删除来源「${esc(b.dataset.rms)}」下的全部地址？`, '删除')) { await C.removeSrc(b.dataset.rms); watchPage(); } });
  $$('[data-src]').forEach(b => b.onclick = () => { UI.watchSrc = b.dataset.src; UI.sel.clear(); watchPage(); });
  $('#wq').oninput = e => { UI.wq = e.target.value; clearTimeout(UI._t); UI._t = setTimeout(() => { watchPage(); $('#wq').focus(); $('#wq').setSelectionRange(99, 99); }, 250); };
  $('#wAdd').onclick = () => { UI.discoverTab = 'paste'; location.hash = '#/discover'; };
  $('#wExp').onclick = () => download(`监控名单备份-${new Date().toISOString().slice(0, 10)}.json`, C.exportBackup(), 'application/json');
  $('#wImp').onchange = async e => { try { const n = await C.importBackup(await e.target.files[0].text()); toast(`已导入 ${n} 个地址`); watchPage(); } catch (err) { toast(err.message, 'err'); } };
  if ($('#wDel')) $('#wDel').onclick = async () => { if (await confirmBox(`移除选中的 ${UI.sel.size} 个地址？`, '移除')) { await C.unwatch([...UI.sel]); UI.sel.clear(); watchPage(); } };
  if ($('#wMove')) $('#wMove').onclick = () => addDialog([...UI.sel].map(a => ({ addr: a, note: S.watch[a]?.note || '' })), '');
  if ($('#selClr')) $('#selClr').onclick = () => { UI.sel.clear(); watchPage(); };
  tbl('tW', rows, [
    selCol(rows),
    { k: 'addr', t: '钱包', fmt: x => walletCell(x.addr), sortable: false },
    { k: 'src', t: '来源', fmt: x => `<span class="chip">${esc(x.src)}</span>` },
    { k: 'av', t: '账户资金', align: 'r', sort: x => x.p?.av ?? x.s?.av, fmt: x => usd(x.p?.av ?? x.s?.av) },
    { k: 'w', t: '7 天', align: 'r', sort: x => x.s?.w, fmt: x => usd(x.s?.w, { sign: true }), cls: x => cls(x.s?.w) },
    { k: 'm', t: '30 天', align: 'r', sort: x => x.s?.m, fmt: x => usd(x.s?.m, { sign: true }), cls: x => cls(x.s?.m) },
    { k: 'a', t: '累计', align: 'r', sort: x => x.s?.a, fmt: x => usd(x.s?.a, { sign: true }), cls: x => cls(x.s?.a) },
    { k: 'since', t: '加入后', align: 'r', fmt: x => usd(x.since, { sign: true }), cls: x => cls(x.since) },
    { k: 'pos', t: '当前持仓', fmt: x => x.p ? posTags(x.p.pos, 3) : '<span class="muted small">等待刷新</span>', sortable: false },
    { k: 'upnl', t: '浮盈', align: 'r', fmt: x => usd(x.upnl, { sign: true }), cls: x => cls(x.upnl) },
    { k: 'added', t: '加入时间', align: 'r', fmt: x => `<span class="muted small">${ago(x.added)}</span>` },
  ], { sortKey: 'm', empty: '还没有自选地址。去「发现聪明钱」一键抓取，或「添加地址」粘贴识别。', onRow: x => location.hash = '#/wallet/' + x.addr });
  bindSel(rows, '', watchPage);
}

// ================= 钱包详情 =================
async function walletPage(addr, fresh) {
  addr = (addr || '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) { main().innerHTML = '<div class="card empty">地址格式不正确</div>'; return; }
  const W = UI.wallet[addr] ||= { win: 'month', metric: 'pnl', state: null, pf: null, hist: null, histLoading: false, err: '' };
  if (fresh || !W.state) {
    if (!W.state) main().innerHTML = '<div class="loading">读取链上数据…</div>';
    try {
      const [st, pf] = await Promise.all([info({ type: 'clearinghouseState', user: addr }), info({ type: 'portfolio', user: addr })]);
      W.state = parseState(st); W.pf = Object.fromEntries(pf); W.t = Date.now();
      if (!Object.keys(S.mkts).length) { const { markets } = await import('./api.js'); S.mkts = await markets(); }
    } catch (e) { W.err = e.message; }
    if (UI.route !== 'wallet' || UI.arg?.toLowerCase() !== addr) return;
  }
  drawWallet(addr, W);
}
function drawWallet(addr, W) {
  if (!W.state) { main().innerHTML = `<div class="card notice">读取失败：${esc(W.err)} <button class="btn ghost sm" onclick="location.reload()">重试</button></div>`; return; }
  const st = W.state, s = C.stats(addr), sm = S.smart.find(x => x.addr === addr), w = S.watch[addr];
  const pos = Object.entries(st.pos).sort((a, b) => Math.abs(b[1].val) - Math.abs(a[1].val));
  const up = pos.reduce((t, [, p]) => t + p.upnl, 0);
  const H = W.hist;
  main().innerHTML = `
  <div class="whead card">
    ${avatar(addr, 52)}
    <div class="wh-main"><h2>${esc(niceName(addr))} ${sm ? `<span class="score" style="--s:${sm.score}">评分 ${sm.score.toFixed(1)} · #${sm.rank}</span>` : ''}</h2>
      <div class="mono muted wh-addr">${addr} <button class="icon-btn" id="cp" title="复制地址">⧉</button></div>
      <div class="wh-tags">${srcTags(addr)}${s?.mm ? '<span class="chip warn">疑似做市</span>' : ''}${w?.note ? '' : ''}</div></div>
    <div class="wh-act">
      ${w ? `<button class="btn ghost" id="wEdit">编辑备注/来源</button><button class="btn ghost danger-t" id="wUn">取消监控</button>` : `<button class="btn" id="wW">☆ 加入监控</button>`}
      <div class="links"><a href="https://app.hyperliquid.xyz/explorer/address/${addr}" target="_blank" rel="noopener">官方浏览器 ↗</a><a href="https://hypurrscan.io/address/${addr}" target="_blank" rel="noopener">Hypurrscan ↗</a><a href="https://hyperdash.com/address/${addr}" target="_blank" rel="noopener">Hyperdash ↗</a></div>
    </div>
  </div>
  <div class="kpis six">
    ${kpi('合约账户价值', usd(st.av), `可提取 ${usd(st.wd)}`)}
    ${kpi('持仓总额', usd(st.ntl), `实际杠杆 ${st.av ? (st.ntl / st.av).toFixed(2) : '0'}x`)}
    ${kpi('未实现盈亏', usd(up, { sign: true }), `${pos.length} 个仓位`, cls(up))}
    ${kpi('30 天盈亏', usd(s?.m, { sign: true }), s ? `ROI ${pct(s.mroi, 1, true)}` : '需先扫描全网', cls(s?.m))}
    ${kpi('累计盈亏', usd(s?.a, { sign: true }), s ? `7 天 ${usd(s.w, { sign: true })}` : '', cls(s?.a))}
    ${(() => { const dd = pnlDrawdown(W.pf?.allTime?.pnlHistory || []); return kpi('历史最大回撤', usd(-dd.amt), dd.amt ? `盈亏从峰值回落 · ${dt(dd.t)}` : '按累计盈亏曲线', dd.amt ? 'dn' : ''); })()}
  </div>
  <section class="card"><div class="card-h"><h3>当前持仓</h3><span class="muted small">更新于 ${ago(W.t)} <button class="icon-btn" id="wRef" title="刷新">↻</button></span></div><div id="tPos"></div></section>
  <section class="card"><div class="card-h"><h3>收益曲线</h3>
    <div class="seg sm">${[['pnl', '累计盈亏'], ['av', '账户价值']].map(([k, t]) => `<button data-m="${k}" class="${W.metric === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="seg sm">${[['day', '24 小时'], ['week', '7 天'], ['month', '30 天'], ['allTime', '全部']].map(([k, t]) => `<button data-w="${k}" class="${W.win === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div id="chart" class="chart-box"></div></section>
  <section class="card"><div class="card-h"><h3>交易行为分析</h3>${H ? `<span class="muted small">基于 ${num(H.nFills)} 笔成交 · ${dt(H.from)} 至 ${dt(H.to)}</span><button class="btn ghost sm" id="csv">导出交易明细 CSV</button>` : ''}</div>
    <div id="hist">${H ? '' : `<div class="hero sm"><p>一键抓取该钱包官方能提供的全部成交（最多约 1 万笔）和资金费记录，还原成一笔笔完整交易，计算胜率、盈亏比、持仓时长、交易风格和币种表现。</p><button class="btn" id="hGo" ${W.histLoading ? 'disabled' : ''}>${W.histLoading ? `抓取中… ${W.histN || 0} 笔` : '一键抓取完整历史'}</button>${W.histErr ? `<p class="dn small">${esc(W.histErr)}</p>` : ''}</div>`}</div></section>`;
  $('#cp').onclick = () => { navigator.clipboard.writeText(addr); toast('地址已复制'); };
  $('#wRef').onclick = () => walletPage(addr, true);
  if ($('#wW')) $('#wW').onclick = () => addDialog([{ addr, note: '' }], '手动添加');
  if ($('#wUn')) $('#wUn').onclick = async () => { if (await confirmBox('取消监控这个钱包？', '取消监控')) { await C.unwatch([addr]); drawWallet(addr, W); } };
  if ($('#wEdit')) $('#wEdit').onclick = () => {
    const m = modal(`<h3>编辑</h3><label class="field"><span>备注</span><input id="eN" value="${esc(w.note || '')}"></label><label class="field"><span>来源分组</span><input id="eS" value="${esc(w.src || '')}" list="eSL"><datalist id="eSL">${C.sources().filter(x => x !== AUTO_SRC).map(x => `<option value="${esc(x)}">`).join('')}</datalist></label><div class="actions"><button class="btn" id="eOk">保存</button></div>`);
    $('#eOk', m.el).onclick = async () => { await C.setWatch(addr, { note: $('#eN', m.el).value.trim(), src: $('#eS', m.el).value.trim() || '手动添加' }); m.close(); drawWallet(addr, W); };
  };
  tbl('tPos', pos.map(([c, p]) => ({ coin: c, ...p, mark: S.mkts[c]?.mark })), [
    { k: 'coin', t: '币种', fmt: x => `<b>${esc(x.coin)}</b>` },
    { k: 'sz', t: '方向', fmt: x => x.sz > 0 ? '<span class="pill up">多</span>' : '<span class="pill dn">空</span>' },
    { k: 'val', t: '仓位价值', align: 'r', fmt: x => usd(x.val) },
    { k: 'lev', t: '杠杆', align: 'r', fmt: x => `${x.lev}x <span class="muted small">${x.ltype === 'cross' ? '全仓' : '逐仓'}</span>` },
    { k: 'entry', t: '开仓均价', align: 'r', fmt: x => px(x.entry) },
    { k: 'mark', t: '标记价格', align: 'r', fmt: x => px(x.mark) },
    { k: 'liq', t: '强平价', align: 'r', fmt: x => x.liq ? `${px(x.liq)} <span class="muted small">${x.mark && Math.abs(x.liq / x.mark - 1) < 1 ? '距 ' + pct(Math.abs(x.liq / x.mark - 1), 0) : ''}</span>` : '—' },
    { k: 'upnl', t: '未实现盈亏', align: 'r', fmt: x => usd(x.upnl, { sign: true }), cls: x => cls(x.upnl) },
    { k: 'roe', t: '回报率', align: 'r', fmt: x => pct(x.roe, 1, true), cls: x => cls(x.roe) },
    { k: 'fund', t: '资金费(本仓)', align: 'r', fmt: x => usd(-x.fund, { sign: true }), cls: x => cls(-x.fund) },
  ], { sortKey: 'val', empty: '当前空仓' });
  const drawChart = () => {
    const d = W.pf?.[W.win];
    lineChart($('#chart'), d ? (W.metric === 'pnl' ? d.pnlHistory : d.accountValueHistory) : null, { height: 240 });
  };
  drawChart();
  $$('[data-w]').forEach(b => b.onclick = () => { W.win = b.dataset.w; drawWallet(addr, W); });
  $$('[data-m]').forEach(b => b.onclick = () => { W.metric = b.dataset.m; drawWallet(addr, W); });
  if ($('#hGo')) $('#hGo').onclick = async () => {
    W.histLoading = true; W.histErr = ''; W.histN = 0; drawWallet(addr, W);
    try {
      const fills = await allFills(addr, n => { W.histN = n; const b = $('#hGo'); if (b) b.textContent = `抓取中… ${num(n)} 笔`; });
      const b = $('#hGo'); if (b) b.textContent = '抓取资金费记录…';
      const fund = fills.length ? await allFunding(addr, fills[0].time) : [];
      W.hist = analyze(fills, fund); W.fills = fills;
    } catch (e) { W.histErr = '抓取失败：' + e.message; }
    W.histLoading = false;
    if (UI.route === 'wallet') drawWallet(addr, W);
  };
  if (H) drawHist(addr, W);
}
function drawHist(addr, W) {
  const H = W.hist;
  if (!H.nFills) { $('#hist').innerHTML = '<div class="empty">该钱包没有成交记录</div>'; return; }
  $('#csv').onclick = () => download(`交易明细-${addr.slice(0, 8)}.csv`, toCSV(H.trades), 'text/csv');
  const spanDays = H.span / 86400e3;
  $('#hist').innerHTML = `
  ${spanDays < 7 ? `<div class="notice-in">⚠️ 这个钱包交易很频繁，官方只保留最近约 1 万笔成交，能看到的只覆盖 ${dur(H.span)}。下面的统计只代表这段时间。</div>` : ''}
  <div class="kpis six">
    ${kpi('完整交易笔数', num(H.nFull), `${H.trades.length - H.nFull} 笔开头缺失未计入 · 未平 ${H.open.length}`)}
    ${kpi('胜率', pct(H.winRate, 1), `盈 ${num(Math.round((H.winRate || 0) * H.nFull))} / 亏 ${num(H.nFull - Math.round((H.winRate || 0) * H.nFull))}`, H.winRate >= 0.5 ? 'up' : '')}
    ${kpi('盈亏比', H.payoff ? H.payoff.toFixed(2) : '—', `均盈 ${usd(H.avgWin)} / 均亏 ${usd(H.avgLoss)}`)}
    ${kpi('利润因子', H.profitFactor == null ? '—' : H.profitFactor === Infinity ? '∞' : H.profitFactor.toFixed(2), '总盈利 ÷ 总亏损，>1.5 较好', H.profitFactor > 1 ? 'up' : 'dn')}
    ${kpi('交易风格', H.style, `持仓中位数 ${dur(H.medHold)}`)}
    ${kpi('交易频率', H.perDay != null ? H.perDay.toFixed(1) + ' 笔/天' : '—', `做多占比 ${pct(H.longShare, 0)}`)}
  </div>
  <div class="kpis six">
    ${kpi('期间已实现净盈亏', usd(H.net, { sign: true }), `含未平仓部分减仓 ${usd(H.openNet, { sign: true })}，不含浮盈`, cls(H.net))}
    ${kpi('手续费', usd(-H.fees, { sign: true }), '', cls(-H.fees))}
    ${kpi('资金费', usd(H.funding, { sign: true }), `${num(H.nFunding)} 条记录`, cls(H.funding))}
    ${kpi('盈利集中度', pct(H.top3Share, 0), '最大 3 笔占总盈利比例，越高越靠运气')}
    ${kpi('最赚一笔', usd(H.best?.net, { sign: true }), H.best ? `${H.best.coin} ${H.best.dir > 0 ? '多' : '空'} · ${dur(H.best.hold)}` : '', 'up')}
    ${kpi('最亏一笔', usd(H.worst?.net, { sign: true }), H.worst ? `${H.worst.coin} ${H.worst.dir > 0 ? '多' : '空'} · ${dur(H.worst.hold)}` : '', 'dn')}
  </div>
  <div class="grid2">
    <div><h4>币种表现</h4><div id="tCoin"></div></div>
    <div><h4>交易明细（最近 ${Math.min(H.trades.length, 500)} 笔）</h4><div id="tTr"></div></div>
  </div>`;
  tbl('tCoin', H.coins, [
    { k: 'coin', t: '币种', fmt: x => `<b>${esc(x.coin)}</b>` },
    { k: 'n', t: '笔数', align: 'r' },
    { k: 'win', t: '胜率', align: 'r', sort: x => x.win / x.n, fmt: x => pct(x.win / x.n, 0) },
    { k: 'long', t: '多 / 空', align: 'r', fmt: x => `<span class="up">${x.long}</span> / <span class="dn">${x.short}</span>` },
    { k: 'net', t: '净盈亏', align: 'r', fmt: x => usd(x.net, { sign: true }), cls: x => cls(x.net) },
  ], { sortKey: 'net', pageSize: 15 });
  tbl('tTr', H.trades.slice(0, 500), [
    { k: 't1', t: '平仓时间', fmt: x => `<span class="small">${dt(x.t1)}</span>` },
    { k: 'coin', t: '币种', fmt: x => `<b>${esc(x.coin)}</b> ${x.dir > 0 ? '<span class="up small">多</span>' : '<span class="dn small">空</span>'}` },
    { k: 'hold', t: '持仓', align: 'r', fmt: x => dur(x.hold) },
    { k: 'maxNtl', t: '最大仓位', align: 'r', fmt: x => usd(x.maxNtl) },
    { k: 'net', t: '净盈亏', align: 'r', fmt: x => usd(x.net, { sign: true }) + (x.partial ? ' <span class="muted small" title="开头的成交已超出官方保留范围">*</span>' : ''), cls: x => cls(x.net) },
  ], { sortKey: 't1', pageSize: 15 });
}

// ================= 设置 =================
function settings() {
  const c = S.cfg;
  const f2 = (k, label, hint = '', type = 'number') => `<label class="field"><span>${label}</span><input data-k="${k}" type="${type}" value="${esc(c[k])}">${hint ? `<em>${hint}</em>` : ''}</label>`;
  const ck = (k, label, hint = '') => `<label class="chk block"><input type="checkbox" data-k="${k}" ${c[k] ? 'checked' : ''}> ${label}${hint ? `<em>${hint}</em>` : ''}</label>`;
  main().innerHTML = `
  <div class="grid2">
    <section class="card"><h3>监控</h3>
      ${ck('autoWatch', '自动监控全网扫描评分前 N 名')}
      ${f2('autoTop', '自动监控人数 N', '建议 50–150')}
      ${f2('pollSec', '刷新间隔（秒）', '最少 20 秒；监控钱包越多，一轮所需时间越长')}
      ${f2('scanMin', '全网数据缓存（分钟）', '超过后自动重新扫描')}
      ${f2('eventMin', '动态记录门槛（美元）')}
      ${f2('alertMin', '弹出通知门槛（美元）')}
      ${ck('notify', '桌面通知', '需浏览器允许；页面需保持打开（可最小化）')}
      ${ck('sound', '提示音')}
      <button class="btn ghost sm" id="tN">发送测试通知</button>
    </section>
    <section class="card"><h3>全网扫描筛选</h3>
      ${f2('minAV', '账户资金下限（美元）')}
      ${f2('minAllPnl', '累计盈利下限（美元）')}
      ${f2('minMonthPnl', '30 天盈利下限（美元）')}
      ${ck('requireActive', '只要近 30 天有交易的')}
      ${ck('excludeMM', '剔除做市 / 高频')}
      ${f2('mmRatio', '做市判定：月成交额 ÷ 资金 >')}
    </section>
  </div>
  <section class="card"><h3>第三方数据源</h3>
    <p class="muted small">CoinGlass 与 Hyperdash 是付费 API，经本站自带的转发函数访问。运营方可在服务端统一配置 Key；也可以在这里填写自己的 Key（只保存在本浏览器）。</p>
    <div class="grid3">
      ${f2('cgKey', 'CoinGlass API Key', 'Startup 及以上套餐', 'password')}
      ${f2('hdKey', 'Hyperdash API Key', '形如 hdk_sk_…', 'password')}
      ${f2('proxyBase', '转发服务地址', '留空 = 本站', 'text')}
    </div>
    <button class="btn ghost sm" id="tCG">测试 CoinGlass</button> <button class="btn ghost sm" id="tHD">测试 Hyperdash</button> <span id="tRes" class="small"></span>
  </section>
  <section class="card"><h3>数据与隐私</h3>
    <p class="muted small">所有监控名单、动态记录和设置都只保存在你当前使用的浏览器里，不会上传到任何服务器。换电脑或浏览器前请先导出备份。</p>
    <button class="btn ghost sm" id="sExp">导出备份</button> <button class="btn ghost sm danger-t" id="sReset">恢复默认设置</button>
  </section>
  <section class="card about"><h3>关于</h3>
    <p><b>${BRAND.name}</b> ${BRAND.en} v${BRAND.version}</p>
    <p class="muted small">数据来源：Hyperliquid 官方公开接口（排行榜、账户持仓、成交、资金费）；可选 CoinGlass、Hyperdash 官方 API。</p>
    <p class="muted small">风险提示：本工具仅提供链上公开数据的整理与展示，不构成任何投资建议。历史盈利不代表未来表现；跟随他人交易存在延迟、滑点及对方持有对冲仓位等风险。加密资产合约交易风险极高，请独立判断、自行承担风险。</p>
  </section>`;
  $$('[data-k]').forEach(el => el.onchange = async () => {
    const k = el.dataset.k;
    let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value.trim();
    if (k === 'pollSec') v = Math.max(20, v);
    if (k === 'notify' && v) await askNotify();
    await C.saveCfg({ [k]: v }); toast('已保存');
  });
  $('#tN').onclick = async () => { await askNotify(); notifyEv({ who: '测试钱包', kind: '开多', coin: 'BTC', dntl: 1234567, px: 100000, ntl: 1234567, sz: 1 }, true); };
  const test = async (kind) => {
    $('#tRes').textContent = '测试中…';
    try {
      const j = kind === 'cg' ? await thirdParty(c.proxyBase, 'cg', 'api/hyperliquid/whale-alert', c.cgKey) : await thirdParty(c.proxyBase, 'hd', 'v1/traders/screener?limit=1', c.hdKey);
      if (kind === 'cg' && j.code !== '0' && j.code !== 0) throw new Error(j.msg || j.code);
      $('#tRes').innerHTML = '<span class="up">✓ 连接成功</span>';
    } catch (e) { $('#tRes').innerHTML = `<span class="dn">✗ ${esc(e.message)}</span>`; }
  };
  $('#tCG').onclick = () => test('cg'); $('#tHD').onclick = () => test('hd');
  $('#sExp').onclick = () => download(`监控名单备份-${new Date().toISOString().slice(0, 10)}.json`, C.exportBackup(), 'application/json');
  $('#sReset').onclick = async () => { if (await confirmBox('把所有参数恢复为默认值？（不会删除监控名单）', '恢复')) { await C.saveCfg({ ...DEFAULTS, cgKey: c.cgKey, hdKey: c.hdKey, proxyBase: c.proxyBase }); settings(); } };
}

// ---------------- 通知 ----------------
async function askNotify() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission === 'denied') toast('浏览器已禁止通知，请在地址栏左侧的网站设置里允许通知', 'err', 6000);
}
function notifyEv(e, force) {
  if (!force && (!S.cfg.notify || e.dntl < S.cfg.alertMin)) return;
  const title = `🐋 ${e.who} ${e.kind} ${e.coin}`, body = `${usd(e.dntl)} @ ${px(e.px)} · 现持仓 ${e.sz ? usd(e.ntl) : '已清仓'}`;
  if ('Notification' in window && Notification.permission === 'granted') {
    const n = new Notification(title, { body, tag: e.id, icon: 'assets/icon.svg' });
    n.onclick = () => { window.focus(); if (e.addr) location.hash = '#/wallet/' + e.addr; };
  }
  if (S.cfg.sound) beep();
  toast(`<b>${esc(title)}</b><br>${esc(body)}`, e.bull === false ? 'bear' : 'bull', 6000);
}

// ---------------- 顶栏状态 ----------------
function status() {
  const el = $('#status');
  if (S.scanning) { el.innerHTML = `<span class="dot busy"></span>${esc(S.scanning.stage)}<span class="bar"><i style="width:${(S.scanning.p * 100).toFixed(0)}%"></i></span>`; return; }
  const n = C.watchlist().size;
  if (!n) { el.innerHTML = '<span class="dot idle"></span>未开始监控'; return; }
  if (S.polling) { el.innerHTML = `<span class="dot busy"></span>刷新持仓 ${Math.round((S.pollProgress || 0) * 100)}%<span class="bar"><i style="width:${((S.pollProgress || 0) * 100).toFixed(0)}%"></i></span>`; return; }
  const sec = Math.max(0, Math.round((S.nextPoll - Date.now()) / 1000));
  el.innerHTML = `<span class="dot ${S.pollErr ? 'err' : 'live'}"></span>${S.pollErr ? '网络异常，稍后重试' : `监控中 · ${n} 个钱包`}<span class="muted">${sec}s</span>`;
}

// ---------------- 启动 ----------------
async function boot() {
  $('#brandName').textContent = BRAND.name;
  $('#brandEn').textContent = BRAND.en;
  $('#search').onkeydown = e => {
    if (e.key !== 'Enter') return;
    const v = e.target.value.trim(), m = v.match(/0x[0-9a-fA-F]{40}/);
    if (m) { location.hash = '#/wallet/' + m[0].toLowerCase(); e.target.value = ''; return; }
    const hit = S.smart.find(x => (x.name || '').toLowerCase() === v.toLowerCase()) || Object.entries(S.watch).find(([, w]) => (w.note || '').toLowerCase().includes(v.toLowerCase()));
    if (hit) { location.hash = '#/wallet/' + (hit.addr || hit[0]); e.target.value = ''; } else toast('请输入完整的 0x 钱包地址', 'err');
  };
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  await C.init();
  bus.addEventListener('change', () => { status(); if (!S.polling) rerender(); });
  bus.addEventListener('scan', () => { status(); if (UI.route === 'discover' && UI.discoverTab === 'official' && !S.scanning) rerender(); if (S.scanning && UI.route === 'discover') { const h = $('.hero'); if (h) h.innerHTML = `<div class="hero-ic spin">◎</div><h2>${esc(S.scanning.stage)}</h2><div class="bar lg"><i style="width:${(S.scanning.p * 100).toFixed(0)}%"></i></div>`; } else if (S.scanning && !S.all) { const h = $('.hero'); if (h) h.innerHTML = `<div class="hero-ic spin">◎</div><h2>${esc(S.scanning.stage)}</h2><div class="bar lg"><i style="width:${(S.scanning.p * 100).toFixed(0)}%"></i></div>`; } });
  bus.addEventListener('poll', status);
  bus.addEventListener('events', e => { e.detail.slice(0, 5).forEach(ev => notifyEv(ev)); });
  setInterval(status, 1000);
  window.addEventListener('hashchange', route);
  route();
  C.startMonitor();
  // 测试/演示用：网址带 ?autoscan 时自动扫描
  if (/[?&]autoscan/.test(location.search) && !S.all) C.scan().catch(() => { });
}
boot();
