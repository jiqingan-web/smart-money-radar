// 核心引擎：全网扫描、评分、关注名单、持仓轮询、动态、共识
import * as store from './store.js';
import { info, parseState, markets, LB_URL } from './api.js';
import { DEFAULTS, AUTO_SRC } from './config.js';

export const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

export const S = {
  cfg: { ...DEFAULTS },
  all: null, names: {}, total: 0, scanTime: 0, scanBytes: 0,   // 全网排行榜原始数据
  smart: [],                 // 筛选评分后的聪明钱
  watch: {},                 // addr -> {note, src, added, base, baseT}
  positions: {},             // addr -> parseState()
  mkts: {}, posTime: 0,
  events: [],
  scanning: null,            // {p, stage}
  polling: false, pollErr: '', nextPoll: 0,
};

export async function init() {
  S.cfg = { ...DEFAULTS, ...(await store.get('cfg', {})) };
  S.watch = await store.get('watch', {});
  S.events = await store.get('events', []);
  S.positions = await store.get('positions', {});
  const lb = await store.get('lb', null);
  if (lb) { S.all = lb.all; S.names = lb.names; S.total = lb.total; S.scanTime = lb.time; S.scanBytes = lb.bytes; recompute(); }
  emit('change');
}

export async function saveCfg(patch) {
  Object.assign(S.cfg, patch);
  await store.set('cfg', S.cfg);
  recompute();
  emit('change');
}

// ---------------- 全网扫描 ----------------
export function scan() {
  if (S.scanning) return S.scanning.promise;
  const w = new Worker(new URL('./scan-worker.js', import.meta.url));
  const promise = new Promise((res, rej) => {
    w.onmessage = async (e) => {
      const m = e.data;
      if (m.type === 'progress') { S.scanning.p = m.p; S.scanning.stage = `下载官方数据 ${(m.got / 1e6).toFixed(1)} MB`; emit('scan'); }
      else if (m.type === 'parsing') { S.scanning.stage = '解析与评分中…'; S.scanning.p = 1; emit('scan'); }
      else if (m.type === 'done') {
        Object.assign(S, { all: m.all, names: m.names, total: m.total, scanTime: m.time, scanBytes: m.bytes });
        recompute(); fillBaselines();
        S.scanning = null; w.terminate();
        store.set('lb', { all: m.all, names: m.names, total: m.total, time: m.time, bytes: m.bytes });
        emit('change'); emit('scan'); res();
        kick();
      } else if (m.type === 'error') {
        S.scanning = null; w.terminate(); emit('scan'); emit('toast', { kind: 'err', msg: '扫描失败：' + m.msg }); rej(new Error(m.msg));
      }
    };
  });
  S.scanning = { p: 0, stage: '连接 Hyperliquid…', promise };
  emit('scan');
  w.postMessage({ url: LB_URL });
  return promise;
}

export const scanStale = () => !S.scanTime || Date.now() - S.scanTime > S.cfg.scanMin * 60e3;

export function stats(addr) {
  const s = S.all && S.all[addr];
  if (!s) return null;
  const [av, d, w, m, a, wroi, mroi, aroi, mvlm, avlm] = s;
  return { av, d, w, m, a, wroi, mroi, aroi, mvlm, avlm, turn: av ? mvlm / av : 0, name: S.names[addr] || '' };
}

function pctRank(vals) {
  const s = [...vals].sort((x, y) => x - y), n = s.length;
  const lb = v => { let lo = 0, hi = n; while (lo < hi) { const mid = (lo + hi) >> 1; s[mid] < v ? lo = mid + 1 : hi = mid; } return lo; };
  return vals.map(v => lb(v) / Math.max(n - 1, 1));
}

export function recompute() {
  if (!S.all) { S.smart = []; return; }
  const c = S.cfg, out = [];
  for (const addr in S.all) {
    const x = stats(addr);
    if (x.av < c.minAV || x.a < c.minAllPnl || x.m < c.minMonthPnl) continue;
    x.mm = x.turn > c.mmRatio;
    if (c.requireActive && !(x.mvlm > 0)) continue;
    if (c.excludeMM && x.mm) continue;
    x.addr = addr; out.push(x);
  }
  if (out.length) {
    const pa = pctRank(out.map(x => x.a)), pm = pctRank(out.map(x => x.m)), pr = pctRank(out.map(x => x.mroi)),
      pw = pctRank(out.map(x => x.w)), pt = pctRank(out.map(x => x.aroi));
    out.forEach((x, i) => {
      const cons = ['d', 'w', 'm', 'a'].filter(k => x[k] > 0).length / 4;
      x.cons = cons;
      x.score = Math.round(1000 * (0.30 * pa[i] + 0.20 * pm[i] + 0.20 * pr[i] + 0.10 * pw[i] + 0.10 * pt[i] + 0.10 * cons)) / 10;
    });
  }
  out.sort((a, b) => b.score - a.score);
  out.forEach((x, i) => x.rank = i + 1);
  S.smart = out;
}

// ---------------- 关注名单 ----------------
export const autoSet = () => new Set(S.cfg.autoWatch ? S.smart.slice(0, S.cfg.autoTop).map(x => x.addr) : []);
export function watchlist() {
  const s = autoSet();
  for (const a in S.watch) s.add(a);
  return s;
}
export function srcsOf(addr, aset = autoSet()) {
  const r = [];
  if (aset.has(addr)) r.push(AUTO_SRC);
  if (S.watch[addr]) r.push(S.watch[addr].src || '手动添加');
  return r;
}
export function label(addr) {
  const w = S.watch[addr];
  if (w && w.note) return w.note;
  if (S.names[addr]) return S.names[addr];
  return short(addr);
}
export const short = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';

function fillBaselines() {
  let ch = false;
  for (const a in S.watch) {
    const w = S.watch[a];
    if (w.base == null && S.all && S.all[a]) { w.base = S.all[a][4]; w.baseT = S.scanTime; ch = true; }
  }
  if (ch) store.set('watch', S.watch);
}

export const ADDR_RE = /0x[0-9a-fA-F]{40}/g;

// 从任意文本里识别地址与备注；items 也可以直接传 [{addr,note}]
export async function importAddrs(items, src) {
  src = (src || '手动添加').trim().slice(0, 24);
  let added = 0, updated = 0;
  for (const it of items) {
    const a = it.addr.toLowerCase();
    const note = (it.note || '').trim().slice(0, 40);
    if (S.watch[a]) { if (note) S.watch[a].note = note; S.watch[a].src = src; updated++; }
    else { S.watch[a] = { note, src, added: Date.now() }; added++; }
  }
  fillBaselines();
  await store.set('watch', S.watch);
  emit('change');
  kick();
  return { added, updated };
}
export function parseText(text) {
  const items = [], bad = [], seen = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const ms = [...line.matchAll(ADDR_RE)];
    if (!ms.length) { bad.push(line); continue; }
    // 一行多个地址时各自加入，备注取去掉地址后的文字
    const rest = line.replace(ADDR_RE, ' ').replace(/[\s,，;；|:：\-—·•]+/g, ' ').trim();
    for (const m of ms) {
      const a = m[0].toLowerCase();
      if (seen.has(a)) continue;
      seen.add(a);
      items.push({ addr: a, note: ms.length === 1 ? rest : '' });
    }
  }
  return { items, bad };
}
export async function unwatch(addrs) {
  for (const a of addrs) delete S.watch[a];
  await store.set('watch', S.watch);
  emit('change');
}
export async function setWatch(addr, patch) {
  S.watch[addr] = { ...(S.watch[addr] || { added: Date.now(), src: '手动添加' }), ...patch };
  fillBaselines();
  await store.set('watch', S.watch);
  emit('change'); kick();
}
export async function renameSrc(from, to) {
  for (const a in S.watch) if ((S.watch[a].src || '手动添加') === from) S.watch[a].src = to;
  await store.set('watch', S.watch); emit('change');
}
export async function removeSrc(src) {
  await unwatch(Object.keys(S.watch).filter(a => (S.watch[a].src || '手动添加') === src));
}
export function sources() {
  const s = new Set(Object.values(S.watch).map(w => w.src || '手动添加'));
  return [AUTO_SRC, ...[...s].sort()];
}

// ---------------- 持仓轮询 ----------------
let timer = null, running = false, looping = false;
export function kick() { if (!running || looping) return; if (timer) { clearTimeout(timer); timer = null; } loop(); }
export function startMonitor() { if (!running) { running = true; loop(); } }

async function loop() {
  if (looping) return;
  looping = true;
  try { await pollRound(); } finally { looping = false; schedule(); }
}

async function pollRound() {
  // 已经扫描过的才自动刷新全网数据；第一次由用户点「一键扫描」触发
  if (S.all && scanStale() && !S.scanning && S.cfg.autoWatch) { try { await scan(); } catch (e) { } }
  const wl = [...watchlist()];
  if (!wl.length) return;
  S.polling = true; emit('poll');
  try {
    S.mkts = await markets();
    const prev = S.positions, next = {}, evs = [];
    let done = 0;
    const q = wl.slice();
    const worker = async () => {
      while (q.length) {
        const a = q.shift();
        try {
          const st = parseState(await info({ type: 'clearinghouseState', user: a }));
          if (prev[a]) evs.push(...diff(a, prev[a], st));
          next[a] = st;
        } catch (e) { if (prev[a]) next[a] = prev[a]; }
        done++; S.pollProgress = done / wl.length; emit('poll');
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    S.positions = next; S.posTime = Date.now(); S.pollErr = '';
    if (evs.length) {
      evs.sort((a, b) => b.dntl - a.dntl);
      S.events = [...evs, ...S.events].slice(0, 5000);
      store.set('events', S.events);
      emit('events', evs);
    }
    store.set('positions', next);
  } catch (e) {
    S.pollErr = String(e.message || e);
  }
  S.polling = false;
  emit('poll'); emit('change');
}
function schedule() {
  if (timer) clearTimeout(timer);
  S.nextPoll = Date.now() + S.cfg.pollSec * 1000;
  timer = setTimeout(loop, S.cfg.pollSec * 1000);
}

function diff(addr, old, nw) {
  const out = [], aset = autoSet();
  const coins = new Set([...Object.keys(old.pos), ...Object.keys(nw.pos)]);
  for (const coin of coins) {
    const o = old.pos[coin]?.sz || 0, n = nw.pos[coin]?.sz || 0;
    if (Math.abs(n - o) < 1e-12) continue;
    const px = S.mkts[coin]?.mark || (nw.pos[coin] || old.pos[coin]).entry;
    const dn = Math.abs(n - o) * px;
    if (dn < S.cfg.eventMin) continue;
    let kind;
    if (!o) kind = n > 0 ? '开多' : '开空';
    else if (!n) kind = o > 0 ? '平多' : '平空';
    else if (o * n < 0) kind = n > 0 ? '反手做多' : '反手做空';
    else if (Math.abs(n) > Math.abs(o)) kind = n > 0 ? '加多' : '加空';
    else kind = n > 0 ? '减多' : '减空';
    const bull = /开多|加多|反手做多|平空|减空/.test(kind);
    out.push({
      id: addr + coin + Date.now(), t: Date.now(), addr, who: label(addr), srcs: srcsOf(addr, aset), coin, kind, bull, px,
      dsz: n - o, dntl: dn, sz: n, ntl: Math.abs(n) * px, lev: nw.pos[coin]?.lev, entry: nw.pos[coin]?.entry,
      closedUpnl: !n ? old.pos[coin]?.upnl : null, av: nw.av,
    });
  }
  return out;
}

export async function clearEvents() { S.events = []; await store.set('events', []); emit('change'); }

// ---------------- 汇总 ----------------
export function consensus(src = '') {
  const aset = autoSet(), agg = {};
  for (const a in S.positions) {
    if (src && !srcsOf(a, aset).includes(src)) continue;
    for (const [coin, p] of Object.entries(S.positions[a].pos)) {
      const px = S.mkts[coin]?.mark || p.entry, ntl = p.sz * px;
      const g = agg[coin] ||= { coin, long: 0, short: 0, nl: 0, ns: 0, upnl: 0, le: 0, lsz: 0, se: 0, ssz: 0, holders: [] };
      if (ntl > 0) { g.long += ntl; g.nl++; g.le += p.entry * p.sz; g.lsz += p.sz; }
      else { g.short -= ntl; g.ns++; g.se += p.entry * -p.sz; g.ssz -= p.sz; }
      g.upnl += p.upnl;
      g.holders.push({ addr: a, ntl, entry: p.entry, lev: p.lev, upnl: p.upnl, liq: p.liq });
    }
  }
  return Object.values(agg).map(g => {
    const m = S.mkts[g.coin] || {};
    g.lentry = g.lsz ? g.le / g.lsz : null; g.sentry = g.ssz ? g.se / g.ssz : null;
    g.net = g.long - g.short; g.gross = g.long + g.short;
    g.mark = m.mark; g.chg = m.prev ? m.mark / m.prev - 1 : null; g.funding = m.funding; g.oi = m.oi;
    g.share = m.oi ? g.gross / m.oi : null;
    g.holders.sort((x, y) => Math.abs(y.ntl) - Math.abs(x.ntl));
    return g;
  }).sort((a, b) => b.gross - a.gross);
}

export function groups() {
  const aset = autoSet(), G = {};
  const mk = src => G[src] ||= { src, n: 0, nodata: 0, w: 0, m: 0, win: 0, rois: [], since: 0, nsince: 0, net: 0, gross: 0, upnl: 0 };
  const add = (src, s, since) => {
    const g = mk(src); g.n++;
    if (!s) { g.nodata++; return; }
    g.w += s.w; g.m += s.m; g.win += s.m > 0 ? 1 : 0; g.rois.push(s.mroi);
    if (since != null) { g.since += since; g.nsince++; }
  };
  for (const a of aset) add(AUTO_SRC, stats(a), null);
  for (const [a, w] of Object.entries(S.watch)) {
    const s = stats(a);
    add(w.src || '手动添加', s, (s && w.base != null) ? s.a - w.base : null);
  }
  for (const a in S.positions) for (const src of srcsOf(a, aset)) {
    const g = G[src]; if (!g) continue;
    for (const p of Object.values(S.positions[a].pos)) { const v = p.sz > 0 ? p.val : -p.val; g.net += v; g.gross += Math.abs(v); g.upnl += p.upnl; }
  }
  return Object.values(G).map(g => {
    const r = g.rois.sort((x, y) => x - y);
    g.medRoi = r.length ? r[r.length >> 1] : null;
    g.winRate = g.n - g.nodata ? g.win / (g.n - g.nodata) : null;
    delete g.rois; return g;
  }).sort((a, b) => (a.src !== AUTO_SRC) - (b.src !== AUTO_SRC) || b.n - a.n);
}

// ---------------- 备份 ----------------
export function exportBackup() {
  return JSON.stringify({ app: 'smart-money-radar', v: 1, t: Date.now(), cfg: { ...S.cfg, cgKey: '', hdKey: '' }, watch: S.watch }, null, 1);
}
export async function importBackup(txt) {
  const j = JSON.parse(txt);
  if (!j.watch) throw new Error('不是有效的备份文件');
  Object.assign(S.watch, j.watch);
  await store.set('watch', S.watch);
  if (j.cfg) await saveCfg({ ...j.cfg, cgKey: S.cfg.cgKey, hdKey: S.cfg.hdKey });
  emit('change'); kick();
  return Object.keys(j.watch).length;
}
