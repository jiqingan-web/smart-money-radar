// 钱包历史分析：把成交还原成一笔笔完整交易（从开仓到平仓），算胜率、盈亏比、持仓时长、风格
import { f } from './api.js';

const SPOT_RE = /^@|\//;   // 现货成交的 coin 形如 @107 或 PURR/USDC，单独处理

export function analyze(fills, funding = []) {
  const perp = fills.filter(x => !SPOT_RE.test(x.coin));
  const byCoin = {};
  for (const x of perp) (byCoin[x.coin] ||= []).push(x);

  const trades = [];     // 完整交易
  const open = [];       // 尚未平仓的交易
  for (const [coin, list] of Object.entries(byCoin)) {
    let cur = null;
    for (const x of list) {
      const sz = f(x.sz), start = f(x.startPosition), side = x.side === 'B' ? 1 : -1;
      const end = start + side * sz;
      const pnl = f(x.closedPnl), fee = f(x.fee), px = f(x.px);
      if (!cur) {
        // 第一笔成交之前已经有仓位：这段交易开头看不到，标记为不完整
        cur = { coin, dir: start !== 0 ? Math.sign(start) : Math.sign(end), t0: x.time, partial: start !== 0, pnl: 0, fee: 0, maxNtl: 0, fills: 0, entryNtl: 0, entrySz: 0, exitNtl: 0, exitSz: 0 };
      }
      const flips = start !== 0 && end !== 0 && Math.sign(start) !== Math.sign(end);
      cur.pnl += pnl; cur.fee += fee; cur.fills++;
      const opening = Math.abs(end) > Math.abs(start) && !flips;
      if (opening) { cur.entryNtl += sz * px; cur.entrySz += sz; }
      else { const closed = flips ? Math.abs(start) : sz; cur.exitNtl += closed * px; cur.exitSz += closed; }
      cur.maxNtl = Math.max(cur.maxNtl, Math.abs(flips ? start : end) * px);
      if (end === 0 || flips) {
        cur.t1 = x.time; trades.push(finish(cur));
        cur = null;
        if (flips) {
          cur = { coin, dir: Math.sign(end), t0: x.time, partial: false, pnl: 0, fee: 0, maxNtl: Math.abs(end) * px, fills: 1, entryNtl: Math.abs(end) * px, entrySz: Math.abs(end), exitNtl: 0, exitSz: 0 };
        }
      }
    }
    if (cur) { cur.t1 = null; open.push(finish(cur)); }
  }
  trades.sort((a, b) => b.t1 - a.t1);

  const full = trades.filter(t => !t.partial);
  const wins = full.filter(t => t.net > 0), losses = full.filter(t => t.net <= 0);
  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
  const grossWin = sum(wins, 'net'), grossLoss = -sum(losses, 'net');
  const holds = full.map(t => t.hold).sort((a, b) => a - b);
  const median = a => a.length ? a[a.length >> 1] : null;
  const span = fills.length ? fills[fills.length - 1].time - fills[0].time : 0;

  // 币种表现
  const coins = {};
  for (const t of trades) {
    const c = coins[t.coin] ||= { coin: t.coin, n: 0, net: 0, win: 0, long: 0, short: 0, vol: 0 };
    c.n++; c.net += t.net; c.win += t.net > 0 ? 1 : 0; t.dir > 0 ? c.long++ : c.short++; c.vol += t.maxNtl;
  }
  const fundSum = funding.reduce((s, x) => s + f(x.delta?.usdc), 0);

  const medHold = median(holds);
  const style = medHold == null ? '—' : medHold < 15 * 60e3 ? '超短线' : medHold < 6 * 3600e3 ? '日内' : medHold < 3 * 86400e3 ? '短波段' : medHold < 20 * 86400e3 ? '波段' : '中长线';

  return {
    nFills: fills.length, nPerp: perp.length, from: fills[0]?.time, to: fills[fills.length - 1]?.time, span,
    trades, open, nFull: full.length,
    winRate: full.length ? wins.length / full.length : null,
    avgWin: wins.length ? grossWin / wins.length : null,
    avgLoss: losses.length ? grossLoss / losses.length : null,
    payoff: wins.length && losses.length && grossLoss ? (grossWin / wins.length) / (grossLoss / losses.length) : null,
    profitFactor: grossLoss ? grossWin / grossLoss : (grossWin ? Infinity : null),
    net: sum(trades, 'net') + sum(open, 'net'), fees: sum(trades, 'fee') + sum(open, 'fee'), openNet: sum(open, 'net'),
    best: full.reduce((m, t) => !m || t.net > m.net ? t : m, null),
    worst: full.reduce((m, t) => !m || t.net < m.net ? t : m, null),
    medHold, style,
    longShare: full.length ? full.filter(t => t.dir > 0).length / full.length : null,
    perDay: span > 0 ? full.length / (span / 86400e3) : null,
    top3Share: (() => { const s = full.map(t => t.net).filter(x => x > 0).sort((a, b) => b - a); const tot = s.reduce((a, b) => a + b, 0); return tot ? ((s[0] || 0) + (s[1] || 0) + (s[2] || 0)) / tot : null; })(),
    coins: Object.values(coins).sort((a, b) => b.net - a.net),
    funding: fundSum, nFunding: funding.length,
  };
}

function finish(c) {
  return {
    coin: c.coin, dir: c.dir, t0: c.t0, t1: c.t1, partial: c.partial,
    hold: c.t1 ? c.t1 - c.t0 : Date.now() - c.t0,
    pnl: c.pnl, fee: c.fee, net: c.pnl - c.fee, maxNtl: c.maxNtl, fills: c.fills,
    entry: c.entrySz ? c.entryNtl / c.entrySz : null, exit: c.exitSz ? c.exitNtl / c.exitSz : null,
    ret: c.maxNtl ? (c.pnl - c.fee) / c.maxNtl : null,
  };
}

// 累计盈亏曲线的最大回撤（美元），不受出入金影响
export function pnlDrawdown(series) {
  let peak = -Infinity, amt = 0, t = null;
  for (const [ts, v] of series) { const x = +v; if (x > peak) peak = x; if (peak - x > amt) { amt = peak - x; t = ts; } }
  return { amt, t };
}

// 账户价值曲线的最大回撤
export function maxDrawdown(series) {
  let peak = -Infinity, mdd = 0;
  for (const [, v] of series) { const x = +v; if (x > peak) peak = x; if (peak > 0) mdd = Math.max(mdd, (peak - x) / peak); }
  return mdd;
}

export function toCSV(trades) {
  const head = ['币种', '方向', '开仓时间', '平仓时间', '持仓时长(小时)', '开仓均价', '平仓均价', '最大仓位(USD)', '已实现盈亏', '手续费', '净盈亏', '收益率', '是否完整'];
  const iso = t => t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) : '';
  const rows = trades.map(t => [t.coin, t.dir > 0 ? '多' : '空', iso(t.t0), iso(t.t1), (t.hold / 3600e3).toFixed(2), t.entry ?? '', t.exit ?? '', t.maxNtl.toFixed(2), t.pnl.toFixed(2), t.fee.toFixed(2), t.net.toFixed(2), t.ret != null ? (t.ret * 100).toFixed(2) + '%' : '', t.partial ? '开头缺失' : '是']);
  return '﻿' + [head, ...rows].map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
}
