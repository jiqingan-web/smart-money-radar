// 在后台线程下载并解析官方排行榜（约 40MB），避免页面卡顿
self.onmessage = async (e) => {
  const { url } = e.data;
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('排行榜下载失败 HTTP ' + r.status);
    const len = +r.headers.get('content-length') || 40e6;
    const rd = r.body.getReader();
    const chunks = []; let got = 0, lastPost = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      chunks.push(value); got += value.length;
      const now = Date.now();
      if (now - lastPost > 120) { postMessage({ type: 'progress', p: Math.min(got / len, 1), got }); lastPost = now; }
    }
    postMessage({ type: 'parsing' });
    const buf = new Uint8Array(got); let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    const rows = JSON.parse(new TextDecoder().decode(buf)).leaderboardRows;
    const all = {}, names = {};
    for (const r of rows) {
      const w = {};
      for (const [k, v] of r.windowPerformances) w[k] = v;
      const a = r.ethAddress.toLowerCase();
      // [资金, 日盈亏, 周盈亏, 月盈亏, 累计盈亏, 周ROI, 月ROI, 累计ROI, 月成交额, 累计成交额]
      all[a] = [+r.accountValue, +w.day.pnl, +w.week.pnl, +w.month.pnl, +w.allTime.pnl, +w.week.roi, +w.month.roi, +w.allTime.roi, +w.month.vlm, +w.allTime.vlm];
      if (r.displayName) names[a] = r.displayName;
    }
    postMessage({ type: 'done', all, names, total: rows.length, time: Date.now(), bytes: got });
  } catch (err) {
    postMessage({ type: 'error', msg: String(err && err.message || err) });
  }
};
