// 品牌与默认参数 —— 改产品名只改这里
export const BRAND = {
  name: '聪明钱雷达',
  en: 'Smart Money Radar',
  tagline: 'Hyperliquid 链上盈利钱包发现与实时监控',
  version: '1.0.0',
};

export const DEFAULTS = {
  // 全网扫描筛选
  minAV: 1_000_000,        // 账户资金下限
  minAllPnl: 1_000_000,    // 累计盈利下限
  minMonthPnl: 0,          // 30 天盈利下限
  requireActive: true,     // 近 30 天必须有成交
  excludeMM: true,         // 剔除做市 / 高频
  mmRatio: 100,            // 月成交额 / 资金 超过此倍数视为做市
  // 监控
  autoWatch: true,         // 自动监控评分前 N 名
  autoTop: 80,
  pollSec: 60,
  scanMin: 30,             // 全网扫描缓存有效期（分钟）
  eventMin: 100_000,       // 持仓变化 ≥ 此金额记为动态
  alertMin: 1_000_000,     // ≥ 此金额弹通知
  notify: true,
  sound: true,
  // 第三方数据源（经部署时自带的转发函数访问）
  proxyBase: '',           // 留空 = 同域 /api/
  cgKey: '',               // CoinGlass API Key（留空则使用运营方在服务端配置的 Key）
  hdKey: '',               // Hyperdash Data API Key
};

export const AUTO_SRC = '全网扫描';
