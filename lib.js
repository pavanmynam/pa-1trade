// Pure maths: no DOM, no network. Tested by tests/lib.test.js
export const RATE = 0.065;
export const INDEX = {
  NIFTY: { y: '^NSEI', name: 'Nifty 50', step: 50 },
  BANKNIFTY: { y: '^NSEBANK', name: 'Bank Nifty', step: 100 },
  SENSEX: { y: '^BSESN', name: 'Sensex', step: 100 },
};
// Holidays that can shift an expiry. Extend from the exchange's yearly circular.
export const HOLIDAYS = ['2026-12-25', '2027-01-26'];

export function lotSize(sym, expiry) {
  if (sym === 'NIFTY') return 65;
  if (sym === 'BANKNIFTY') return 30;
  return expiry >= '2027-01-01' ? 25 : 20;
}

/* ---------- dates (IST) ---------- */
const DAY = 86400000;
export const istDate = ms => new Date(ms + 19800000).toISOString().slice(0, 10);
export const expiryMs = iso => Date.parse(iso + 'T15:30:00+05:30');
export const yearsTo = (iso, now) => Math.max(0, (expiryMs(iso) - now) / (365 * DAY));
const add = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
function shift(iso) {
  while (HOLIDAYS.includes(iso) || dow(iso) === 0 || dow(iso) === 6) iso = add(iso, -1);
  return iso;
}
export function expiries(sym, now, count = 5) {
  const want = sym === 'SENSEX' ? 4 : 2; // Thu : Tue
  const out = [];
  let d = istDate(now);
  while (dow(d) !== want) d = add(d, 1);
  for (; out.length < count; d = add(d, 7)) {
    const last = add(d, 7).slice(0, 7) !== d.slice(0, 7);
    if (sym === 'BANKNIFTY' && !last) continue;
    const e = shift(d);
    if (expiryMs(e) > now) out.push(e);
  }
  return out;
}

/* ---------- option pricing (Black-Scholes) ---------- */
export function cdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
const pdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
export const intrinsic = (type, S, K) => Math.max(0, type === 'CE' ? S - K : K - S);

export function bs(type, S, K, T, iv, r = RATE) {
  if (T <= 0 || iv <= 0) {
    const itm = type === 'CE' ? S > K : S < K;
    return { price: intrinsic(type, S, K), delta: itm ? (type === 'CE' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0 };
  }
  const q = iv * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / q, d2 = d1 - q;
  const D = K * Math.exp(-r * T), c = type === 'CE', s = c ? 1 : -1;
  return {
    price: Math.max(0, s * (S * cdf(s * d1) - D * cdf(s * d2))),
    delta: c ? cdf(d1) : cdf(d1) - 1,
    gamma: pdf(d1) / (S * q),
    theta: (-S * pdf(d1) * iv / (2 * Math.sqrt(T)) - s * r * D * cdf(s * d2)) / 365,
    vega: S * pdf(d1) * Math.sqrt(T) / 100,
  };
}
export function impliedVol(type, price, S, K, T) {
  if (T <= 0 || price <= bs(type, S, K, T, 0.001).price + 0.01) return null;
  let lo = 0.001, hi = 4;
  if (bs(type, S, K, T, hi).price < price) return null;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    bs(type, S, K, T, m).price < price ? lo = m : hi = m;
  }
  return (lo + hi) / 2;
}
export function theoryChain(S, step, T, iv, n = 10) {
  const atm = Math.round(S / step) * step;
  return Array.from({ length: 2 * n + 1 }, (_, i) => {
    const k = atm + (i - n) * step;
    return { k, ce: { ltp: tick(bs('CE', S, k, T, iv).price) }, pe: { ltp: tick(bs('PE', S, k, T, iv).price) } };
  });
}
export const tick = p => Math.max(0.05, Math.round(p * 20) / 20);

/* ---------- chain reading ---------- */
export function chainStats(rows) {
  let c = 0, p = 0, cw = rows[0], pw = rows[0], best = Infinity, pain = null;
  for (const r of rows) {
    c += r.ce.oi; p += r.pe.oi;
    if (r.ce.oi > cw.ce.oi) cw = r;
    if (r.pe.oi > pw.pe.oi) pw = r;
    let cost = 0;
    for (const x of rows) cost += x.ce.oi * Math.max(0, r.k - x.k) + x.pe.oi * Math.max(0, x.k - r.k);
    if (cost < best) { best = cost; pain = r.k; }
  }
  return { ceOi: c, peOi: p, pcr: c ? p / c : null, maxPain: pain, callWall: cw.k, putWall: pw.k };
}

/* ---------- strategies. leg = {type:'CE'|'PE', side:1|-1, k, price, qty (lots)} ---------- */
export const PRESETS = {
  longCall: { name: 'Call Buy', view: 'Market baaga perugutundi ani nee view aithe', legs: [['CE', 1, 0]] },
  longPut: { name: 'Put Buy', view: 'Market baaga padutundi ani nee view aithe', legs: [['PE', 1, 0]] },
  bullPut: { name: 'Bull Put Credit Spread', view: 'Market padadu (perigina, akkade unna parledu) ani nee view aithe', legs: [['PE', -1, -2], ['PE', 1, -4]] },
  bearCall: { name: 'Bear Call Credit Spread', view: 'Market peragadu (padina, akkade unna parledu) ani nee view aithe', legs: [['CE', -1, 2], ['CE', 1, 4]] },
  condor: { name: 'Iron Condor (2 credit spreads mix)', view: 'Market oka range lone untundi ani nee view aithe', legs: [['PE', 1, -5], ['PE', -1, -3], ['CE', -1, 3], ['CE', 1, 5]] },
  ironFly: { name: 'Iron Butterfly', view: 'Market ikkade aagutundi ani nee view aithe', legs: [['PE', 1, -4], ['PE', -1, 0], ['CE', -1, 0], ['CE', 1, 4]] },
  bullCall: { name: 'Bull Call Debit Spread', view: 'Market konchem perugutundi ani nee view aithe', legs: [['CE', 1, 0], ['CE', -1, 3]] },
  bearPut: { name: 'Bear Put Debit Spread', view: 'Market konchem padutundi ani nee view aithe', legs: [['PE', 1, 0], ['PE', -1, -3]] },
  straddle: { name: 'Long Straddle', view: 'Pedda move vastundi, kani eto teliyadu ani nee view aithe', legs: [['CE', 1, 0], ['PE', 1, 0]] },
};
export const payoff = (legs, S) =>
  legs.reduce((a, l) => a + l.side * l.qty * (intrinsic(l.type, S, l.k) - l.price), 0);

// All results are per unit; multiply by lot size for rupees.
export function analyze(legs) {
  const ks = [...new Set(legs.map(l => l.k))].sort((a, b) => a - b);
  const pts = [0, ...ks], vals = pts.map(s => payoff(legs, s));
  const slope = legs.reduce((a, l) => a + (l.type === 'CE' ? l.side * l.qty : 0), 0);
  const be = [];
  for (let i = 1; i < pts.length; i++) {
    const a = vals[i - 1], b = vals[i];
    if (a * b < 0) be.push(pts[i - 1] + (pts[i] - pts[i - 1]) * a / (a - b));
    else if (b === 0 && a !== 0) be.push(pts[i]);
  }
  const end = vals.at(-1);
  if (slope && end && end * slope < 0) be.push(pts.at(-1) - end / slope);
  return {
    maxProfit: slope > 0 ? Infinity : Math.max(...vals),
    maxLoss: slope < 0 ? -Infinity : Math.min(...vals),
    breakevens: be,
    credit: legs.reduce((a, l) => a - l.side * l.qty * l.price, 0),
  };
}
// Model chance that payoff at expiry is above zero. An estimate, not a promise.
export function chanceOfProfit(legs, S, T, iv) {
  if (T <= 0 || iv <= 0) return null;
  const q = iv * Math.sqrt(T), mu = Math.log(S) + (RATE - iv * iv / 2) * T;
  const F = x => x <= 0 ? 0 : x === Infinity ? 1 : cdf((Math.log(x) - mu) / q);
  const edges = [0, ...analyze(legs).breakevens, Infinity];
  let p = 0;
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1], b = edges[i];
    const mid = b === Infinity ? Math.max(a, ...legs.map(l => l.k)) * 1.5 + 1 : (a + b) / 2;
    if (payoff(legs, mid) > 0) p += F(b) - F(a);
  }
  return p;
}
// Rough only. The broker's SPAN margin is the real figure.
export function marginEstimate(legs, S, lot) {
  const { maxLoss, credit } = analyze(legs);
  const shorts = legs.filter(l => l.side < 0).reduce((a, l) => a + l.qty, 0);
  if (!shorts) return -credit * lot;
  const naked = 0.15 * S * lot * shorts;
  return maxLoss === -Infinity ? naked : Math.min(-maxLoss * lot, naked);
}

/* ---------- charges (rates from 1 Apr 2026, discount broker, approximate) ---------- */
export function optionCharges(buyValue, sellValue, orders) {
  const turn = buyValue + sellValue, brokerage = 20 * orders, exch = turn * 0.000355, sebi = turn * 0.000001;
  return brokerage + exch + sebi + sellValue * 0.0015 + buyValue * 0.00003 + 0.18 * (brokerage + exch + sebi);
}
export function deliveryCharges(buyValue, sellValue) {
  const turn = buyValue + sellValue, exch = turn * 0.0000307, sebi = turn * 0.000001;
  return turn * 0.001 + exch + sebi + buyValue * 0.00015 + 0.18 * (exch + sebi) + (sellValue ? 15.34 : 0);
}

/* ---------- risk ---------- */
export function positionSize({ capital, riskPct, entry, stop, lot = 1 }) {
  const per = Math.abs(entry - stop);
  if (!(capital > 0 && riskPct > 0 && entry > 0 && stop >= 0 && per > 0 && lot > 0)) return null;
  const risk = capital * riskPct / 100;
  const byRisk = Math.floor(risk / (per * lot) + 1e-9), byCash = Math.floor(capital / (entry * lot) + 1e-9);
  const lots = Math.min(byRisk, byCash);
  return { risk, lots, qty: lots * lot, loss: lots * lot * per, value: lots * lot * entry, cashLimited: byCash < byRisk };
}

/* ---------- indicators ---------- */
export function sma(a, n) {
  let s = 0;
  return a.map((x, i) => { s += x; if (i >= n) s -= a[i - n]; return i >= n - 1 ? s / n : null; });
}
export function rsi(a, n = 14) {
  const out = Array(a.length).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i < a.length; i++) {
    const d = a[i] - a[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    if (i >= n) out[i] = g + l === 0 ? 50 : 100 * g / (g + l);
  }
  return out;
}
export function atr(c, n = 14) {
  if (c.length <= n) return null;
  const tr = c.slice(1).map((x, i) => Math.max(x.h - x.l, Math.abs(x.h - c[i].c), Math.abs(x.l - c[i].c)));
  let v = tr.slice(0, n).reduce((a, b) => a + b) / n;
  for (const t of tr.slice(n)) v = (v * (n - 1) + t) / n;
  return v;
}

/* ---------- backtest: decide on today's close, trade at next day's open ---------- */
export function backtest(candles, { kind, a, b, stopPct = 0, capital = 100000 }) {
  const cl = candles.map(x => x.c);
  const f = kind === 'sma' ? sma(cl, a) : rsi(cl, 14), s = kind === 'sma' ? sma(cl, b) : null;
  const ready = i => kind === 'sma' ? s[i] != null : f[i] != null;
  const start = candles.findIndex((_, i) => ready(i)) + 1;
  if (start < 1 || start >= candles.length - 1) return null;
  let cash = capital, qty = 0, entry = 0, cost = 0, day = '', order = 0, charges = 0;
  const trades = [], curve = [];
  const sell = (px, d) => {
    const v = qty * px, ch = deliveryCharges(0, v);
    cash += v - ch; charges += ch;
    trades.push({ in: day, out: d, entry, exit: px, pnl: v - ch - cost });
    qty = 0;
  };
  const hold = Math.floor(capital / (candles[start].o * 1.0013));
  const hb = hold * candles[start].o, holdCash = capital - hb - deliveryCharges(hb, 0);
  for (let i = start; i < candles.length; i++) {
    const x = candles[i];
    if (order === 1 && !qty) {
      qty = Math.floor(cash / (x.o * 1.0013));
      if (qty) { const v = qty * x.o, ch = deliveryCharges(v, 0); cost = v + ch; cash -= cost; charges += ch; entry = x.o; day = x.d; }
    } else if (order === -1 && qty) sell(x.o, x.d);
    order = 0;
    if (qty && stopPct) {
      const sp = entry * (1 - stopPct / 100);
      if (x.l <= sp) sell(Math.min(x.o, sp), x.d);
    }
    curve.push({ d: x.d, v: cash + qty * x.c, h: holdCash + hold * x.c });
    if (kind === 'sma') {
      if (!qty && f[i] > s[i] && f[i - 1] != null && s[i - 1] != null && f[i - 1] <= s[i - 1]) order = 1;
      else if (qty && f[i] < s[i]) order = -1;
    } else {
      if (!qty && f[i] < a) order = 1;
      else if (qty && f[i] > b) order = -1;
    }
  }
  const open = qty > 0;
  if (open) { sell(candles.at(-1).c, candles.at(-1).d); curve.at(-1).v = cash; }
  const dd = key => { let pk = 0, m = 0; for (const p of curve) { pk = Math.max(pk, p[key]); m = Math.max(m, 1 - p[key] / pk); } return m * 100; };
  const final = curve.at(-1).v, hf = curve.at(-1).h;
  return {
    final, ret: (final / capital - 1) * 100, holdRet: (hf / capital - 1) * 100, dd: dd('v'), holdDd: dd('h'),
    trades, wins: trades.filter(t => t.pnl > 0).length, charges, curve, open, from: candles[start].d, to: candles.at(-1).d,
  };
}

/* ---------- share scan: which rule matches now, and how it did before ---------- */
export const RULES = {
  trend: { name: 'Trend', about: 'Price 50 day paina, 50 day 200 day paina, RSI 50-70', ok: (x, i) => x.c[i] > x.m50[i] && x.m50[i] > x.m200[i] && x.r[i] >= 50 && x.r[i] <= 70 },
  dip: { name: 'Dip', about: '200 day paina undi, kani RSI 40 kinda', ok: (x, i) => x.c[i] > x.m200[i] && x.r[i] < 40 },
  high: { name: 'Breakout', about: 'Gatha 55 days high ni datindi, 200 day paina undi', ok: (x, i) => x.c[i] > x.m200[i] && x.c[i] > Math.max(...x.h.slice(i - 55, i)) },
};
export const HOLD = 20, COST = 0.25; // trading days held; % round-trip cost
export function scan(candles) {
  const c = candles.map(x => x.c), h = candles.map(x => x.h), n = c.length - 1;
  if (n < 260) return null;
  const x = { c, h, m50: sma(c, 50), m200: sma(c, 200), r: rsi(c) };
  const fwd = i => (c[i + HOLD] / candles[i + 1].o - 1) * 100 - COST; // buy next open, sell 20 days on
  const base = [];
  for (let i = 200; i + HOLD <= n; i++) base.push(fwd(i));
  const rules = {};
  for (const [k, rule] of Object.entries(RULES)) {
    const past = [];
    for (let i = 200; i + HOLD <= n; i++) if (rule.ok(x, i)) { past.push(fwd(i)); i += HOLD - 1; } // no overlaps
    rules[k] = { now: rule.ok(x, n), past };
  }
  return { price: c[n], date: candles[n].d, rsi: x.r[n], atr: atr(candles), rules, base };
}
export const summary = a => a.length ? { n: a.length, win: a.filter(v => v > 0).length / a.length * 100, avg: a.reduce((s, v) => s + v, 0) / a.length } : null;

/* ---------- hero-zero: cheap out-of-the-money options with honest odds ---------- */
export function heroZero(rows, S, T, iv, lot, max = 25) {
  const one = (r, type) => {
    const o = r[type.toLowerCase()], p = o?.ltp;
    if (!(p >= 1 && p <= max) || (type === 'CE' ? r.k <= S : r.k >= S) || o.vol === 0) return null;
    const v = impliedVol(type, p, S, r.k, T) || iv, at = price => chanceOfProfit([{ type, side: 1, k: r.k, qty: 1, price }], S, T, v);
    const be = type === 'CE' ? r.k + p : r.k - p;
    return { type, k: r.k, p, cost: p * lot, move: (be / S - 1) * 100, zero: 1 - at(0.001), win: at(p), ten: at(10 * p) };
  };
  const pick = type => rows.map(r => one(r, type)).filter(Boolean).sort((a, b) => Math.abs(a.k - S) - Math.abs(b.k - S)).slice(0, 4);
  return [...pick('CE'), ...pick('PE')];
}

/* ---------- day check: warnings only. "No warnings" never means "buy". ---------- */
export function dayCheck({ nifty, vix, price, prev, vixNow, expiry, minutes, todayPnl, todayLosses, capital }) {
  const c = nifty.map(x => x.c), m20 = sma(c, 20).at(-1), m50 = sma(c, 50).at(-1), a = atr(nifty);
  const up = price > m20 && price > m50, dn = price < m20 && price < m50;
  const rank = vix.filter(x => x.c < vixNow).length / vix.length * 100, mv = Math.abs(price - prev) / a;
  return [
    { t: 'Trend', bad: !up && !dn, d: up ? 'Nifty 20, 50 day averages paina' : dn ? 'Nifty 20, 50 day averages kinda' : 'Averages madhya undi, clear trend ledu' },
    { t: 'VIX', bad: rank > 80, d: `${vixNow.toFixed(1)}. Gatha 1 year lo ${rank.toFixed(0)}% rojula kanna ekkuva` },
    { t: 'Eeroju move', bad: mv > 1, d: mv > 1 ? `Mamulu roju range ni datesindi (${mv.toFixed(1)}x). Ippudu venta padithe late` : `Mamulu roju range lo ${(mv * 100).toFixed(0)}%` },
    { t: 'Expiry', bad: !!expiry, d: expiry ? `${expiry} expiry eeroju. Option prices chala speed ga marutayi` : 'Eeroju Nifty, Sensex expiry ledu' },
    { t: 'Time', bad: minutes >= 0 && minutes < 15, d: minutes >= 0 && minutes < 15 ? 'Modati 15 nimishalu: prices aagavu, aagu' : 'Modati 15 nimishala gola ledu' },
    { t: 'Nee loss limit', stop: todayPnl <= -0.02 * capital || todayLosses >= 3, d: `Paper lo eeroju: ${todayLosses} loss trades` },
  ];
}

/* ---------- practice stages, judged only on closed paper trades ---------- */
export function stages(closed, capital) {
  const t = [...closed].sort((a, b) => a.end - b.end), days = {};
  let eq = capital, peak = capital, dd = 0, worst = 0;
  for (const c of t) {
    eq += c.pnl; peak = Math.max(peak, eq); dd = Math.max(dd, (peak - eq) / peak * 100); worst = Math.min(worst, c.pnl);
    days[istDate(c.end)] = (days[istDate(c.end)] || 0) + c.pnl;
  }
  const d = Object.values(days), n = t.length, total = eq - capital, small = -worst <= capital * 0.05;
  const list = [
    { name: 'Loss ni control cheyyi', checks: [['10 trades close cheyyi', n >= 10, `${n}/10`], ['Oka trade lo 5% kanna ekkuva pogottukoku', n > 0 && small, rsPlain(-worst)]] },
    { name: 'Charges tarvata profit', checks: [['30 trades', n >= 30, `${n}/30`], ['Motham profit lo undali', total > 0, rsPlain(total)], ['Pedda patanam 10% lopala', n > 0 && dd <= 10, dd.toFixed(1) + '%']] },
    { name: 'Nilabadagalava', checks: [['60 trades', n >= 60, `${n}/60`], ['40 veru veru rojulu', d.length >= 40, `${d.length}/40`], ['Inka profit lo undali', total > 0, rsPlain(total)], ['Pedda patanam 10% lopala', n > 0 && dd <= 10, dd.toFixed(1) + '%']] },
  ].map(s => ({ ...s, done: s.checks.every(c => c[1]) }));
  let at = list.findIndex(s => !s.done); if (at < 0) at = list.length;
  return { list, at, days: d.length, perDay: d.length ? total / d.length : null, best: d.length ? Math.max(...d) : null, worstDay: d.length ? Math.min(...d) : null, green: d.filter(x => x > 0).length };
}
const rsPlain = v => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
