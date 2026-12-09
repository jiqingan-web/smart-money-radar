// Hyperliquid 官方公开接口 + 限速（官方每 IP 1200 权重/分钟，这里留余量用 900）
export const INFO = 'https://api.hyperliquid.xyz/info';
export const LB_URL = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const LIGHT = new Set(['clearinghouseState', 'allMids', 'l2Book', 'orderStatus', 'spotClearinghouseState', 'exchangeStatus']);

class Limiter {
  constructor(perMin) { this.cap = perMin; this.tokens = perMin; this.last = Date.now(); }
  async take(w) {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(this.cap, this.tokens + (now - this.last) / 60000 * this.cap);
      this.last = now;
      if (this.tokens >= w) { this.tokens -= w; return; }
      await sleep((w - this.tokens) / this.cap * 60000 + 30);
    }
  }
}
const lim = new Limiter(900);

export async function info(body, { retries = 3 } = {}) {
  await lim.take(LIGHT.has(body.type) ? 2 : 20);
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(INFO, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 429) throw new Error('429');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      // 成交、资金费这类接口每返回 20 条额外计 1 权重
      if (Array.isArray(j) && j.length > 20 && !LIGHT.has(body.type)) await lim.take(Math.floor(j.length / 20));
      return j;
    } catch (e) {
      if (i >= retries) throw e;
      await sleep(e.message === '429' ? 8000 * (i + 1) : 1500 * (i + 1));
    }
  }
}

export const f = x => { const v = +x; return Number.isFinite(v) ? v : 0; };

export function parseState(st) {
  const pos = {};
  for (const ap of st.assetPositions || []) {
    const p = ap.position, sz = f(p.szi);
    if (!sz) continue;
    pos[p.coin] = {
      sz, entry: f(p.entryPx), val: f(p.positionValue), upnl: f(p.unrealizedPnl),
      lev: p.leverage?.value, ltype: p.leverage?.type, liq: f(p.liquidationPx), roe: f(p.returnOnEquity),
      fund: f(p.cumFunding?.sinceOpen),
    };
  }
  const ms = st.marginSummary || {};
  return { av: f(ms.accountValue), ntl: f(ms.totalNtlPos), margin: f(ms.totalMarginUsed), wd: f(st.withdrawable), pos, t: Date.now() };
}

export async function markets() {
  const m = await info({ type: 'metaAndAssetCtxs' });
  const out = {};
  m[0].universe.forEach((u, i) => {
    const c = m[1][i] || {};
    out[u.name] = { mark: f(c.markPx), prev: f(c.prevDayPx), oi: f(c.openInterest) * f(c.markPx), funding: f(c.funding), vlm: f(c.dayNtlVlm), maxLev: u.maxLeverage };
  });
  return out;
}

// 拉取一个钱包官方能给的全部成交（官方只保留最近约 1 万笔），按时间正序
export async function allFills(addr, onProgress) {
  let start = 0, out = [], pages = 0;
  while (pages < 12) {
    const r = await info({ type: 'userFillsByTime', user: addr, startTime: start, aggregateByTime: true });
    pages++;
    if (!r.length) break;
    out = out.concat(r);
    onProgress && onProgress(out.length);
    if (r.length < 2000) break;
    start = r[r.length - 1].time + 1;
  }
  const seen = new Set();
  return out.filter(x => { const k = x.tid + ':' + x.time; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.time - b.time);
}

export async function allFunding(addr, since = 0) {
  let start = since, out = [], pages = 0;
  while (pages < 20) {
    const r = await info({ type: 'userFunding', user: addr, startTime: start });
    pages++;
    if (!r.length) break;
    out = out.concat(r);
    if (r.length < 500) break;
    start = r[r.length - 1].time + 1;
  }
  return out;
}

// ---- 第三方数据源（CoinGlass / Hyperdash），经同域转发函数 /api/cg/* /api/hd/* ----
// 静态托管（GitHub Pages）没有同域转发函数：没填转发地址时直接给出明确提示
const STATIC_HOST = /\.github\.io$/.test(location.hostname);
export async function thirdParty(base, kind, path, key) {
  if (!base && STATIC_HOST) {
    throw new Error('当前是静态版网站，暂不支持一键抓取 CoinGlass / Hyperdash。请用「粘贴名单」导入地址，或在设置里填写转发服务地址。');
  }
  const url = (base || '').replace(/\/$/, '') + `/api/${kind}/${path.replace(/^\//, '')}`;
  const headers = key ? { 'x-user-key': key } : {};
  const r = await fetch(url, { headers });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch (e) { throw new Error(`数据源返回异常（HTTP ${r.status}）：${txt.slice(0, 120)}`); }
  if (!r.ok) throw new Error(j.detail || j.title || j.msg || j.error || ('HTTP ' + r.status));
  return j;
}
