import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lib.js';
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('Black-Scholes textbook value and put-call parity', () => {
  const c = L.bs('CE', 100, 100, 1, 0.2, 0.05), p = L.bs('PE', 100, 100, 1, 0.2, 0.05);
  near(c.price, 10.4506, 1e-3); near(p.price, 5.5735, 1e-3);
  near(c.price - p.price, 100 - 100 * Math.exp(-0.05), 1e-6);
  near(c.delta, 0.6368, 1e-3); near(c.vega, 0.3752, 1e-3); near(c.theta, -6.414 / 365, 1e-4);
});
test('implied vol round trip', () => {
  near(L.impliedVol('PE', L.bs('PE', 25900, 25700, 0.02, 0.13).price, 25900, 25700, 0.02), 0.13, 1e-4);
});
test('bull put credit spread', () => {
  const legs = [{ type: 'PE', side: -1, k: 100, price: 5, qty: 1 }, { type: 'PE', side: 1, k: 90, price: 2, qty: 1 }];
  const a = L.analyze(legs);
  assert.equal(a.credit, 3); assert.equal(a.maxProfit, 3); assert.equal(a.maxLoss, -7);
  assert.deepEqual(a.breakevens, [97]);
  assert.equal(L.marginEstimate(legs, 100, 10), 70 > 150 ? 150 : 70);
});
test('iron condor has two breakevens; chance is inside 0..1', () => {
  const legs = [['PE', 1, 90, 1], ['PE', -1, 95, 2], ['CE', -1, 105, 2], ['CE', 1, 110, 1]].map(([type, side, k, price]) => ({ type, side, k, price, qty: 1 }));
  const a = L.analyze(legs);
  assert.deepEqual(a.breakevens, [93, 107]); assert.equal(a.maxLoss, -3); assert.equal(a.maxProfit, 2);
  const p = L.chanceOfProfit(legs, 100, 0.05, 0.2); assert.ok(p > 0.4 && p < 0.99);
});
test('unlimited sides', () => {
  assert.equal(L.analyze([{ type: 'CE', side: 1, k: 100, price: 4, qty: 1 }]).maxProfit, Infinity);
  const s = L.analyze([{ type: 'CE', side: -1, k: 100, price: 4, qty: 1 }]);
  assert.equal(s.maxLoss, -Infinity); assert.deepEqual(s.breakevens, [104]);
  assert.deepEqual(L.analyze([{ type: 'CE', side: 1, k: 100, price: 5, qty: 1 }, { type: 'PE', side: 1, k: 100, price: 5, qty: 1 }]).breakevens, [90, 110]);
});
test('expiry calendar and lots', () => {
  const now = Date.parse('2026-12-16T22:00:00+05:30');
  assert.deepEqual(L.expiries('NIFTY', now, 3), ['2026-12-22', '2026-12-29', '2027-01-05']);
  assert.deepEqual(L.expiries('BANKNIFTY', now, 2), ['2026-12-29', '2027-01-25']);
  assert.deepEqual(L.expiries('SENSEX', now, 2), ['2026-12-17', '2026-12-24']);
  assert.equal(L.expiries('NIFTY', Date.parse('2026-12-22T15:31:00+05:30'), 1)[0], '2026-12-29');
  assert.equal(L.lotSize('SENSEX', '2026-12-31'), 20); assert.equal(L.lotSize('SENSEX', '2027-01-07'), 25);
});
test('max pain and PCR', () => {
  const r = [[90, 0, 50], [100, 10, 10], [110, 90, 0]].map(([k, c, p]) => ({ k, ce: { oi: c }, pe: { oi: p } }));
  const s = L.chainStats(r);
  near(s.pcr, 0.6); assert.equal(s.maxPain, 100); assert.equal(s.callWall, 110); assert.equal(s.putWall, 90);
});
test('position size never risks more than asked', () => {
  const p = L.positionSize({ capital: 50000, riskPct: 2, entry: 100, stop: 97 });
  assert.equal(p.qty, 333); assert.ok(p.loss <= 1000);
  assert.equal(L.positionSize({ capital: 50000, riskPct: 1, entry: 100, stop: 50, lot: 65 }).lots, 0);
  assert.equal(L.positionSize({ capital: 50000, riskPct: 2, entry: 100, stop: 100 }), null);
});
test('RSI bounds and flat', () => {
  assert.equal(L.rsi(Array.from({ length: 30 }, (_, i) => i + 1)).at(-1), 100);
  assert.equal(L.rsi(Array(30).fill(5)).at(-1), 50);
});
test('backtest uses next open and its money adds up', () => {
  const c = Array.from({ length: 400 }, (_, i) => { const p = 100 + 20 * Math.sin(i / 8); return { d: String(i), o: p, h: p + 1, l: p - 1, c: p + 0.3 }; });
  const r = L.backtest(c, { kind: 'sma', a: 5, b: 20, stopPct: 5 });
  assert.ok(r.trades.length > 2);
  near(r.final, 100000 + r.trades.reduce((a, t) => a + t.pnl, 0), 0.01);
  const cut = L.backtest(c.slice(0, 200), { kind: 'sma', a: 5, b: 20, stopPct: 5 });
  for (const [i, t] of cut.trades.slice(0, -1).entries()) assert.deepEqual(t, r.trades[i]); // no look-ahead
});
const mk = (n, f) => Array.from({ length: n }, (_, i) => { const p = f(i); return { d: String(i), o: p, h: p * 1.01, l: p * 0.99, c: p }; });
test('scan forward return buys the next open and never uses unfinished trades', () => {
  const r = L.scan(mk(600, i => 100 * 1.001 ** i));
  near(r.base[0], (1.001 ** 19 - 1) * 100 - L.COST, 1e-9);
  assert.equal(r.base.length, 600 - 1 - L.HOLD - 200 + 1);
  assert.ok(r.rules.high.past.length === 0 || r.rules.high.past.length <= Math.ceil(r.base.length / L.HOLD));
  assert.equal(L.scan(mk(100, () => 5)), null);
});
test('hero-zero odds are ordered: zero chance high, ten-times chance tiny', () => {
  const T = 5 / 365, S = 25666, rows = L.theoryChain(S, 50, T, 0.13, 25), h = L.heroZero(rows, S, T, 0.13, 65);
  assert.ok(h.length === 8);
  for (const x of h) { assert.ok(x.zero > 0.7 && x.win < 1 - x.zero && x.ten < x.win, JSON.stringify(x)); near(x.cost, x.p * 65); }
});
test('day check flags expiry, high VIX and loss limit', () => {
  const b = { nifty: mk(100, i => 100 + i), vix: mk(100, i => 10 + i / 10), price: 205, prev: 204, vixNow: 25, expiry: 'Nifty', minutes: 60, todayPnl: -3000, todayLosses: 1, capital: 100000 };
  const r = L.dayCheck(b);
  assert.deepEqual(r.map(x => !!(x.bad || x.stop)), [false, true, false, true, false, true]);
});
test('stages open in order and one big loss holds stage 1', () => {
  const day = 86400000, mkT = (n, pnl) => Array.from({ length: n }, (_, i) => ({ end: 1.79e12 + i * day, pnl: typeof pnl === 'function' ? pnl(i) : pnl }));
  assert.equal(L.stages([], 20000).at, 0);
  assert.equal(L.stages(mkT(12, i => i === 3 ? -1500 : 50), 20000).at, 0);
  assert.equal(L.stages(mkT(12, 50), 20000).at, 1);
  assert.equal(L.stages(mkT(35, i => i % 2 ? 200 : -100), 20000).at, 2);
  const r = L.stages(mkT(60, i => i % 2 ? 200 : -100), 20000);
  assert.equal(r.at, 3); near(r.perDay, 50); assert.equal(r.green, 30);
});
