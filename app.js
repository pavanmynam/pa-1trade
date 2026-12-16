import * as L from './lib.js';
import { parse, trendOf, TXT } from './ask.js';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (n, d = 2) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const rs = n => n === Infinity || n === -Infinity ? 'Limit ledu' : (n < 0 ? '−₹' : '₹') + num(Math.abs(n), 0);
const signed = n => `<span class="${n >= 0 ? 'up' : 'down'}">${n >= 0 ? '+' : ''}${rs(n)}</span>`;
const day = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
const lakh = n => n >= 1e5 ? num(n / 1e5, 1) + 'L' : n >= 1000 ? num(n / 1000, 0) + 'K' : num(n, 0);
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 4000); }
async function api(p) {
  const r = await fetch('/api/' + p); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'unavailable');
  return j;
}

/* ---------- state ---------- */
const KEY = 'pa1-v7';
const fresh = capital => ({ capital, open: [], closed: [] });
let S = { watch: ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'SBIN'], paper: fresh(100000) };
try {
  const x = JSON.parse(localStorage.getItem(KEY));
  if (x?.paper && Array.isArray(x.paper.open) && Array.isArray(x.paper.closed) && Array.isArray(x.watch)) S = x;
} catch { /* storage off: app still works, just not saved */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Ee browser lo save avvatledu. Page close chesthe data potundi.'); } };
const Q = {};          // latest quotes by Yahoo symbol
const chains = {};     // `${sym}|${expiry}` -> {t, data|null}
const O = { sym: 'NIFTY', expiry: null, live: null, rows: [], legs: [], preset: null, iv: null, lots: 1 };
let T = null, R = null, riskMode = 'eq', riskForm = {}, testForm = { symbol: 'NIFTY', kind: 'sma', a: 20, b: 50, lo: 30, hi: 60, stop: 5, range: '5y' };

const yahoo = s => L.INDEX[s]?.y || s + '.NS';
const spot = s => Q[yahoo(s)]?.price;
const vix = () => Q['^INDIAVIX']?.price / 100 || null;

let stampFail = false;
const clock = (ms, o) => new Date(ms).toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata', ...o });
function stamp() { // time now + whether the market is open + when the shown price is from
  const now = Date.now(), t = Q['^NSEI']?.time, d = new Date(now + 19800000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const open = t && L.istDate(t) === L.istDate(now) && m >= 555 && m < 930;
  $('#stamp').innerHTML = `<b>${clock(now)}</b> ${open ? '<span class="up">Market open</span>' : 'Market close'}<br>${!t ? 'Price data raaledu' : (open ? `Price time: ${clock(t)}` : `${new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })} closing prices`) + (stampFail ? ' (paatadi)' : '')}`;
}
async function loadQuotes(extra = []) {
  const want = [...new Set([...Object.values(L.INDEX).map(i => i.y), '^INDIAVIX', ...S.watch.map(yahoo), ...S.paper.open.map(p => yahoo(p.sym)), ...extra])];
  let failed = false;
  for (let i = 0; i < want.length; i += 25) {
    try { for (const q of (await api('quote?symbols=' + encodeURIComponent(want.slice(i, i + 25).join(',')))).quotes) { if (!q.error) Q[q.symbol] = q; else if (!Q[q.symbol]) Q[q.symbol] = q; else Q[q.symbol].stale = true; } }
    catch { failed = true; }
  }
  stampFail = failed || !!Q['^NSEI']?.stale; stamp();
}
async function loadChain(sym, expiry) {
  if (sym === 'SENSEX') return null; // BSE has no source wired in
  const k = sym + '|' + (expiry || ''), hit = chains[k];
  if (hit && Date.now() - hit.t < (hit.data ? 30000 : 120000)) return hit.data;
  let data = null;
  try { data = await api(`chain?symbol=${sym}${expiry ? '&expiry=' + expiry : ''}`); } catch { /* theory fallback */ }
  chains[k] = { t: Date.now(), data };
  if (data) chains[sym + '|' + data.expiry] = chains[k];
  return data;
}

/* ---------- small charts ---------- */
function spark(a, up) {
  if (!a || a.length < 2) return '';
  const lo = Math.min(...a), hi = Math.max(...a), y = v => 40 - (v - lo) / (hi - lo || 1) * 36;
  return `<svg class="spark" viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="var(--${up ? 'up' : 'down'})" stroke-width="2" vector-effect="non-scaling-stroke" points="${a.map((v, i) => `${(i / (a.length - 1) * 200).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/></svg>`;
}
function payoffChart(legs, s, lot) {
  const ks = legs.map(l => l.k), be = L.analyze(legs).breakevens;
  const far = Math.max(s * 0.02, ...[...ks, ...be.filter(b => Math.abs(b / s - 1) < .12)].map(k => Math.abs(k - s) * 1.35));
  const a = s - far, b = s + far, xs = [...new Set([a, ...ks, ...be, s, b])].filter(x => x >= a && x <= b).sort((m, n) => m - n);
  const v = xs.map(x => L.payoff(legs, x) * lot), hi = Math.max(0, ...v), lo = Math.min(0, ...v);
  const X = x => 8 + (x - a) / (b - a) * 344, Y = y => 22 + (hi - y) / (hi - lo || 1) * 140, z = Y(0);
  const line = xs.map((x, i) => `${X(x).toFixed(1)},${Y(v[i]).toFixed(1)}`).join(' '), area = `${X(a)},${z} ${line} ${X(b)},${z}`;
  return `<svg class="chart" viewBox="0 0 360 200" role="img" aria-label="Expiry roju market level batti profit loss graph">
  <clipPath id="cu"><rect width="360" height="${z}"/></clipPath><clipPath id="cd"><rect y="${z}" width="360" height="${200 - z}"/></clipPath>
  <polygon points="${area}" fill="var(--up)" opacity=".22" clip-path="url(#cu)"/><polygon points="${area}" fill="var(--down)" opacity=".22" clip-path="url(#cd)"/>
  <line x1="8" x2="352" y1="${z}" y2="${z}" stroke="var(--mute)" stroke-width="1"/>
  <line x1="${X(s)}" x2="${X(s)}" y1="16" y2="172" stroke="var(--accent)" stroke-dasharray="3 4"/>
  <polyline points="${line}" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linejoin="round"/>
  <text x="${X(s)}" y="11" text-anchor="middle">Ippudu ${num(s, 0)}</text><text x="8" y="192">${num(a, 0)}</text><text x="352" y="192" text-anchor="end">${num(b, 0)}</text></svg>`;
}
function curveChart(c) {
  const all = c.flatMap(p => [p.v, p.h]), lo = Math.min(...all), hi = Math.max(...all), st = Math.max(1, Math.floor(c.length / 300));
  const pts = c.filter((_, i) => i % st === 0 || i === c.length - 1);
  const path = k => pts.map((p, i) => `${(8 + i / (pts.length - 1) * 344).toFixed(1)},${(12 + (hi - p[k]) / (hi - lo || 1) * 150).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 360 186" role="img" aria-label="Strategy vs buy and hold graph"><polyline points="${path('h')}" fill="none" stroke="var(--mute)" stroke-width="1.5"/><polyline points="${path('v')}" fill="none" stroke="var(--accent)" stroke-width="2.2"/><text x="8" y="182">${day(c[0].d)}</text><text x="352" y="182" text-anchor="end">${day(c.at(-1).d)}</text></svg><p class="note"><span style="color:var(--accent)">Green</span>: nee strategy. Grey: modati roju koni vadileste.</p>`;
}

/* ---------- market ---------- */
const chg = q => { const d = q.price - q.prev; return `<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${num(d)} (${d >= 0 ? '+' : ''}${num(d / q.prev * 100)}%)</span>`; };
function market() {
  const card = (y, name) => {
    const q = Q[y];
    return `<div class="panel"><h3>${name}</h3>${q?.price ? `<div class="big">${num(q.price)}</div>${chg(q)}${spark(q.spark, q.price >= q.prev)}` : `<p class="note">${q ? 'Data raaledu. Konchem sepu tarvata chudu.' : 'Vastondi…'}</p>`}</div>`;
  };
  view.innerHTML = `<div id="home">${homeHtml()}</div><div id="day">${D || '<h2>Eeroju check</h2><p class="note">Lekka kadutondi…</p>'}</div><div class="panel row"><div><b>Share scan</b><small>30 pedda shares: e rule ippudu match ayyindi, gatham lo entha work ayyindi</small></div><button class="go" data-go="scan">Scan chudu</button></div><div class="panel row"><div><b>Expert help kaavala?</b><small>SEBI registered broker / adviser ni ela vethakali, nijama kaada ela check cheyyali</small></div><button class="go" data-go="expert">Chudu</button></div><h2>Index</h2><div class="grid">${['BANKNIFTY', 'SENSEX'].map(k => card(L.INDEX[k].y, L.INDEX[k].name)).join('')}${card('^INDIAVIX', 'India VIX (bhayam meter)')}</div>
  <div class="two"><section><h2>Naa stocks</h2><form id="addw" class="form"><label>NSE symbol<input name="s" placeholder="ITC" autocapitalize="characters" autocomplete="off" maxlength="16" required></label><button class="go">Add cheyyi</button></form>
  <div class="panel" style="margin-top:12px">${S.watch.map(s => { const q = Q[yahoo(s)]; return `<div class="row"><div><b>${esc(s)}</b>${q?.price ? `<small>₹${num(q.price)}</small>` : `<small>${q ? 'Data raaledu' : 'Vastondi…'}</small>`}</div><div>${q?.price ? chg(q) : ''}<div><button class="quiet" data-study="${esc(s)}">Report</button><button class="quiet" data-unwatch="${esc(s)}" aria-label="${esc(s)} teeseyyi">Teeseyyi</button></div></div></div>`; }).join('') || '<p class="note">Stocks levu. Paina symbol add cheyyi.</p>'}</div></section>
  <section id="study">${R || '<h2>Stock report</h2><p class="note">Edaina stock lo "Report" nokku. Trend, RSI, roju entha kadulutundo numbers vastayi.</p>'}</section></div>`;
  bindHome();
  $('#addw').onsubmit = async e => {
    e.preventDefault();
    const s = e.target.s.value.trim().toUpperCase();
    if (!/^[A-Z0-9&\-]{1,16}$/.test(s)) return toast('NSE symbol matrame: example ITC, TATASTEEL');
    if (S.watch.includes(s)) return toast(s + ' already undi');
    if (S.watch.length >= 15) return toast('15 stocks varaku matrame');
    await loadQuotes([yahoo(s)]);
    if (!Q[yahoo(s)]?.price) return toast(`${s} dorakaledu. Spelling check cheyyi.`);
    S.watch.push(s); save(); market();
  };
}
async function study(s) {
  $('#study').innerHTML = `<h2>${esc(s)} report</h2><p class="note">Lekka kadutondi…</p>`;
  try {
    const c = (await api(`history?symbol=${encodeURIComponent(yahoo(s))}&range=2y`)).candles;
    if (c.length < 60) throw 0;
    const cl = c.map(x => x.c), p = cl.at(-1), m20 = L.sma(cl, 20).at(-1), m50 = L.sma(cl, 50).at(-1), m200 = L.sma(cl, 200).at(-1), r = L.rsi(cl).at(-1), at = L.atr(c);
    const yr = c.slice(-250), hi = Math.max(...yr.map(x => x.h)), lo = Math.min(...yr.map(x => x.l));
    const above = [m20, m50, m200].filter(Boolean).filter(m => p > m).length, tot = [m20, m50, m200].filter(Boolean).length;
    R = `<h2>${esc(s)} report</h2><div class="panel">${spark(cl.slice(-250), p >= cl.slice(-250)[0])}<p class="note">Gatha 1 year. Last close: ${day(c.at(-1).d)}</p>
    <dl class="facts"><div><dt>Close</dt><dd>₹${num(p)}</dd></div><div><dt>20 day average</dt><dd>₹${num(m20)}</dd></div><div><dt>50 day average</dt><dd>₹${num(m50)}</dd></div>${m200 ? `<div><dt>200 day average</dt><dd>₹${num(m200)}</dd></div>` : ''}<div><dt>RSI (14)</dt><dd>${num(r, 0)}</dd></div><div><dt>1 year high / low</dt><dd>${num(hi, 0)} / ${num(lo, 0)}</dd></div><div><dt>Rojuki sagatu move</dt><dd>₹${num(at)} (${num(at / p * 100, 1)}%)</dd></div></dl>
    <ul style="padding-left:20px"><li>Price ${tot} averages lo ${above} paina undi${above === tot ? ': gatha trend paiki' : above === 0 ? ': gatha trend kindiki' : ': trend clear ga ledu'}.</li><li>1 year high nunchi ${num((1 - p / hi) * 100, 1)}% kinda undi.</li><li>RSI ${r > 70 ? '70 paina: ee madhya speed ga perigindi.' : r < 30 ? '30 kinda: ee madhya speed ga padindi.' : '30-70 madhya: normal.'}</li><li>Stop-loss ₹${num(at)} kanna daggara pedithe, mamulu kadalika ke hit avvachu.</li></ul>
    <p class="note">Idi jarigina daani lekka. Repu em avutundo cheppadu.</p><button data-buy="${esc(s)}">Risk lekka veyyi</button></div>`;
  } catch { R = `<h2>${esc(s)} report</h2><p class="warn">Ee stock history raaledu. Konchem sepu tarvata try cheyyi.</p>`; }
  if ($('#study')) { $('#study').innerHTML = R; $('#study').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }); }
}

/* ---------- home: ask box + Nifty snapshot ---------- */
if (!TXT[S.lang]) S.lang = 'te';
const A = { q: '', out: '', said: '', busy: false, listening: false };
let rec = null;
const hist = {};
async function candles(sym) {
  const h = hist[sym];
  if (h && Date.now() - h.t < 900000) return h.c;
  const c = (await api(`history?symbol=${encodeURIComponent(yahoo(sym))}&range=1y`)).candles;
  hist[sym] = { t: Date.now(), c }; return c;
}
async function facts(sym) {
  const q = Q[yahoo(sym)]; if (!q?.price) return null;
  const c = await candles(sym), cl = c.map(x => x.c), last = c.slice(-20), chain = L.INDEX[sym] ? await loadChain(sym, L.expiries(sym, Date.now(), 1)[0]) : null, st = chain && L.chainStats(chain.rows);
  return { name: L.INDEX[sym]?.name || sym, index: !!L.INDEX[sym], price: q.price, chg: (q.price / q.prev - 1) * 100, m20: L.sma(cl, 20).at(-1), m50: L.sma(cl, 50).at(-1), rsi: L.rsi(cl).at(-1), atr: L.atr(c), lo: Math.min(...last.map(x => x.l)), hi: Math.max(...last.map(x => x.h)), pcr: st?.pcr, pain: st?.maxPain, call: st?.callWall, put: st?.putWall };
}
let N = null; // Nifty snapshot
function snapHtml() {
  const t = TXT[S.lang], q = Q['^NSEI'], v = x => x == null ? '–' : num(x, 0);
  if (!q?.price) return `<p class="warn">${t.fail}</p>`;
  return `<div class="panel hero"><small>${t.spot}</small><div class="big">${num(q.price)}</div>${chg(q)}</div>
  <div class="tiles"><div class="panel"><small>PCR</small><div class="big">${N?.pcr ? num(N.pcr) : '–'}</div></div><div class="panel"><small>${t.pain}</small><div class="big">${v(N?.pain)}</div></div><div class="panel"><small>${t.res}</small><div class="big">${v(N?.call)}</div></div><div class="panel"><small>${t.sup}</small><div class="big">${v(N?.put)}</div></div></div>
  ${N && !N.pcr ? `<p class="note">${t.nochain}</p>` : ''}<div class="panel"><small>${t.trend}</small><b>${N ? t[trendOf(N)] : t.wait}</b></div>`;
}
function homeHtml() {
  const t = TXT[S.lang];
  return `<div class="langs" role="group" aria-label="Language">${[['te', 'తెలుగు'], ['en', 'EN'], ['hi', 'हिं']].map(([k, n]) => `<button data-lang="${k}" aria-pressed="${k === S.lang}">${n}</button>`).join('')}</div>
  <form id="ask" class="panel askbox"><input name="q" value="${esc(A.q)}" placeholder="${t.ph}" aria-label="${t.ask}" autocomplete="off" enterkeyhint="search"><button type="button" id="mic" aria-label="Mic" aria-pressed="${A.listening}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><button class="go">${t.ask}</button></form><div id="aout" aria-live="polite">${A.out}</div><div id="snap">${snapHtml()}</div>`;
}
const paintAsk = h => { A.out = h; if ($('#aout')) $('#aout').innerHTML = h; };
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = { te: 'te-IN', en: 'en-IN', hi: 'hi-IN' }[S.lang]; speechSynthesis.speak(u);
}
async function ask(q, aloud) {
  q = q.trim(); if (!q || A.busy) return;
  const t = TXT[S.lang], p = parse(q); A.q = q;
  if (p.go === 'scan') { location.hash = 'scan'; return; }
  if (p.go === 'hero') { location.hash = 'options'; toast('Hero-Zero ee page lo kindaki undi'); return; }
  if (p.go === 'day') { $('#day')?.scrollIntoView({ block: 'start' }); return; }
  A.busy = true; paintAsk(`<p class="note">${t.wait}</p>`);
  try {
    let sym = p.sym;
    if (sym && !L.INDEX[sym] && !spot(sym)) await loadQuotes([yahoo(sym)]);
    if (p.guess) { await loadQuotes(p.guess.map(yahoo)); sym = p.guess.find(g => spot(g)); }
    const f = sym && await facts(sym);
    if (!f) paintAsk(`<p class="warn">${sym ? t.fail : t.none}</p>`);
    else {
      A.said = t.say(f) + ' ' + t.end;
      paintAsk(`<div class="panel"><b>${esc(q)}</b><p>${esc(t.say(f))}</p><p class="note">${t.end}</p><button data-speak="1">${t.speak}</button> ${f.index ? '' : `<button data-buy="${esc(sym)}">Risk</button>`}</div>`);
      if (aloud) speak(A.said);
    }
  } catch { paintAsk(`<p class="warn">${t.fail}</p>`); }
  A.busy = false;
}
function mic() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition, t = TXT[S.lang];
  if (!R) return toast(t.nomic);
  if (A.listening) return rec.stop();
  const set = on => { A.listening = on; $('#mic')?.setAttribute('aria-pressed', on); };
  rec = new R(); rec.lang = { te: 'te-IN', en: 'en-IN', hi: 'hi-IN' }[S.lang];
  rec.onresult = e => { const q = e.results[0][0].transcript; if ($('#ask')) $('#ask').q.value = q; ask(q, true); };
  rec.onerror = e => { if (e.error !== 'aborted') toast(e.error === 'service-not-allowed' ? t.nomic : t.micno); };
  rec.onend = () => set(false);
  try { rec.start(); set(true); toast(t.listen); } catch { set(false); toast(t.nomic); }
}
function bindHome() {
  $('#ask').onsubmit = e => { e.preventDefault(); e.target.q.blur(); ask(e.target.q.value, false); };
  $('#ask').q.oninput = e => A.q = e.target.value;
  $('#mic').onclick = mic;
}
async function homeView() {
  try { const f = await facts('NIFTY'); if (f) N = f; } catch { /* keep the last one */ }
  if ($('#snap')) $('#snap').innerHTML = snapHtml();
}

/* ---------- day check ---------- */
let D = '', dayData = null;
async function dayView() {
  const n = Q['^NSEI'], v = Q['^INDIAVIX'];
  if (!n?.price || !v?.price) { D = '<h2>Eeroju check</h2><p class="warn">Market data raaledu. Data lekunda trade cheyyaku.</p>'; return paintDay(); }
  try {
    if (!dayData || Date.now() - dayData.t > 900000) {
      const [a, b] = await Promise.all(['^NSEI', '^INDIAVIX'].map(y => api(`history?symbol=${encodeURIComponent(y)}&range=1y`)));
      dayData = { t: Date.now(), nifty: a.candles, vix: b.candles };
    }
    const now = Date.now(), today = L.istDate(now), ist = new Date(now + 19800000), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes() - 555;
    const open = L.istDate(n.time) === today && mins >= 0 && mins < 375;
    const exp = ['NIFTY', 'SENSEX'].filter(s => L.expiries(s, Date.parse(today + 'T00:00:00+05:30'), 1)[0] === today).map(s => L.INDEX[s].name).join(', ');
    const done = S.paper.closed.filter(c => L.istDate(c.end) === today);
    const r = L.dayCheck({ nifty: dayData.nifty, vix: dayData.vix, price: n.price, prev: n.prev, vixNow: v.price, expiry: exp, minutes: open ? mins : -1, todayPnl: done.reduce((a, c) => a + c.pnl, 0), todayLosses: done.filter(c => c.pnl < 0).length, capital: S.paper.capital });
    const bad = r.filter(x => x.bad).length, stop = r.some(x => x.stop);
    const [h, p] = stop ? ['Eeroju inka vaddu', 'Nee loss limit datindi (2% leda 3 loss trades). Repu chuddam.'] : !open ? ['Market close', 'Ippudu trade ledu. Kindivi last session numbers.'] : bad >= 2 ? ['Eeroju vaddu', `${bad} warnings unnayi. Aagadam kuda oka decision ye.`] : bad ? ['Jagratha', '1 warning undi. Nee rule match ayithe, chinna quantity tho matrame.'] : ['Warnings levu', 'Ante "konu" ani kaadu. Nee rule match ayithe ne, stop-loss tho.'];
    D = `<h2>Eeroju check</h2><div class="panel"><div class="big ${stop || (open && bad >= 2) ? 'down' : ''}">${h}</div><p>${p}</p>${r.map(x => `<div class="row"><div><b>${x.t}</b><small>${esc(x.d)}</small></div><div class="${x.bad || x.stop ? 'down' : 'up'}">${x.stop ? 'Aagu' : x.bad ? 'Warning' : 'OK'}</div></div>`).join('')}</div><p class="note">Idi risk check matrame, market eto veltundo cheppadu. RBI, budget, results news nuvve chusuko.</p>`;
  } catch { D = '<h2>Eeroju check</h2><p class="warn">History data raaledu, check cheyyalekapoyam.</p>'; }
  paintDay();
}
const paintDay = () => { if ($('#day')) $('#day').innerHTML = D; };

/* ---------- share scan ---------- */
const BIG = ['RELIANCE', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK', 'BAJFINANCE', 'TCS', 'INFY', 'HCLTECH', 'WIPRO', 'TECHM', 'ITC', 'HINDUNILVR', 'NESTLEIND', 'TITAN', 'ASIANPAINT', 'MARUTI', 'M&M', 'EICHERMOT', 'SUNPHARMA', 'CIPLA', 'DRREDDY', 'LT', 'NTPC', 'POWERGRID', 'ONGC', 'TATASTEEL', 'HINDALCO', 'BHARTIARTL'];
let X = null, scanning = false, rule = 'trend';
async function runScan() {
  if (scanning) return; scanning = true;
  const got = {}, todo = [...BIG]; let n = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (todo.length) {
      const s = todo.shift();
      try { const r = L.scan((await api(`history?symbol=${encodeURIComponent(yahoo(s))}&range=5y`)).candles); if (r) got[s] = r; } catch { /* counted as missing */ }
      n++; if ($('#prog')) $('#prog').textContent = `${n} / ${BIG.length} shares…`;
    }
  }));
  X = { t: Date.now(), got }; scanning = false;
  if (tab() === 'scan') scanView();
}
const pc = v => `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${num(v, 1)}%</span>`;
function scanView() {
  if (!X || Date.now() - X.t > 1800000) { view.innerHTML = '<h2>Share scan</h2><p class="note" id="prog">Modalu avutondi…</p>'; return runScan(); }
  const all = Object.entries(X.got);
  if (!all.length) { X = null; view.innerHTML = '<h2>Share scan</h2><p class="warn">Data raaledu. Konchem sepu tarvata try cheyyi.</p>'; return; }
  const base = L.summary(all.flatMap(([, r]) => r.base)), hit = all.filter(([, r]) => r.rules[rule].now);
  view.innerHTML = `<h2>E rule baaga work ayyindi?</h2><p class="note">${all.length} pedda shares, sumaaru 4 years. Signal vachaka konu, ${L.HOLD} trading days tarvata ammu. ${L.COST}% kharchu teesesam.</p>
  <div class="scroll"><table><thead><tr><th>Rule</th><th>Trades</th><th>Gelichinavi</th><th>Sagatu</th></tr></thead><tbody>${Object.entries(L.RULES).map(([k, u]) => { const m = L.summary(all.flatMap(([, r]) => r.rules[k].past)); return `<tr><td><b>${u.name}</b></td>${m ? `<td>${m.n}</td><td>${num(m.win, 0)}%</td><td>${pc(m.avg)}</td>` : '<td colspan="3">Ledu</td>'}</tr>`; }).join('')}<tr><td>E roju aina</td><td>–</td><td>${num(base.win, 0)}%</td><td>${pc(base.avg)}</td></tr></tbody></table></div>
  <p class="note"><b>Ela chadavali:</b> rule sagatu, "E roju aina" line kanna baaga ekkuva unte ne daaniki viluva. Kakapothe aa rule emi ivvatledu.</p>
  <h2>Ippudu match ayinavi</h2><div class="seg">${Object.entries(L.RULES).map(([k, u]) => `<button data-rule="${k}" aria-pressed="${k === rule}">${u.name}</button>`).join('')}</div><p class="note">${L.RULES[rule].about}</p>
  <div class="panel">${hit.map(([s, r]) => { const m = L.summary(r.rules[rule].past); return `<div class="row"><div><b>${esc(s)}</b><small>₹${num(r.price)}, RSI ${num(r.rsi, 0)}, roju move ₹${num(r.atr)}</small><small>${m ? `Ee share lo gatham: ${m.n} sarlu, ${num(m.win, 0)}% gelichindi, sagatu ${num(m.avg, 1)}%` : 'Gatham lo ee rule raaledu'}</small></div><button data-buy="${esc(s)}" data-px="${r.price}">Risk lekka</button></div>`; }).join('') || '<p class="note">Ippudu e share kuda match avvaledu. Force cheyyaku.</p>'}</div>
  <p class="warn">Match ayyindi ante "konu" ani kaadu. Oka share lo 10-20 sarlu jarigindi chala takkuva proof. Ivi ippudu pedda companies kabatti gatham results nijam kanna baaga kanipistayi.</p>${all.length < BIG.length ? `<p class="note">${BIG.length - all.length} shares data raaledu.</p>` : ''}`;
}

/* ---------- options ---------- */
const lot = () => L.lotSize(O.sym, O.expiry);
const yrs = () => L.yearsTo(O.expiry, Date.now());
const S0 = () => O.live?.spot || spot(O.sym);
function atmIv() {
  if (O.iv) return O.iv;
  if (O.live) {
    const s = S0(), r = O.rows.reduce((a, x) => Math.abs(x.k - s) < Math.abs(a.k - s) ? x : a), v = [r.ce.iv, r.pe.iv].filter(x => x > 0);
    if (v.length) return v.reduce((a, b) => a + b) / v.length / 100;
  }
  return vix();
}
const premium = (type, k) => {
  const r = O.rows.find(x => x.k === k), p = r?.[type.toLowerCase()].ltp;
  return p > 0 ? p : L.tick(L.bs(type, S0(), k, yrs(), atmIv()).price);
};
async function openOptions(reset) {
  const listed = L.expiries(O.sym, Date.now());
  if (reset || !O.expiry) { O.expiry = listed[0]; O.legs = []; O.preset = null; O.iv = null; O.live = null; O.rows = []; }
  if (tab() === 'options') view.innerHTML = '<p class="note">Option chain vastondi…</p>';
  const me = O.sym + O.expiry;
  let live = await loadChain(O.sym, O.expiry);
  if (me !== O.sym + O.expiry) return;
  if (live && live.expiry !== O.expiry) { O.legs = []; O.expiry = live.expiry; }
  O.live = live;
  const s = S0();
  if (live) { const i = live.rows.findIndex(r => r.k >= s); O.rows = live.rows.slice(Math.max(0, i - 15), i + 15); }
  else if (s && atmIv()) O.rows = L.theoryChain(s, L.INDEX[O.sym].step, yrs(), atmIv(), 12);
  else O.rows = [];
  if (tab() === 'options') options();
}
function options() {
  const s = S0(), live = O.live, exps = live?.expiries?.filter(e => L.expiryMs(e) > Date.now()).slice(0, 8) || L.expiries(O.sym, Date.now());
  if (!exps.includes(O.expiry)) exps.unshift(O.expiry);
  const head = `<h2>Options</h2><div class="seg">${Object.entries(L.INDEX).map(([k, i]) => `<button data-sym="${k}" aria-pressed="${k === O.sym}">${i.name}</button>`).join('')}</div>
  <div class="form"><label>Expiry<select id="exp">${exps.map(e => `<option value="${e}" ${e === O.expiry ? 'selected' : ''}>${day(e)}</option>`).join('')}</select></label>${live ? `<p><small>Spot</small><b>${num(s)}</b></p>` : `<label>IV % (volatility)<input id="iv" type="number" inputmode="decimal" min="1" max="200" step="0.1" value="${atmIv() ? (atmIv() * 100).toFixed(1) : ''}"></label>`}</div>`;
  if (!O.rows.length) {
    view.innerHTML = head + `<p class="warn">Market price raaledu, anduke chain chupinchatledu. Fake numbers pettam.</p>`;
    return bindOptions();
  }
  const st = live && L.chainStats(live.rows), atm = O.rows.reduce((a, x) => Math.abs(x.k - s) < Math.abs(a.k - s) ? x : a).k;
  const cell = (r, t) => { const o = r[t]; return o.ltp > 0 ? `<button data-leg="${t.toUpperCase()}|${r.k}" aria-label="${r.k} ${t.toUpperCase()} add cheyyi">${num(o.ltp)}</button>` : '–'; };
  view.innerHTML = head + (live
    ? `<p class="note">NSE chain, ${esc(live.stamp || '')}. Konni nimishalu late undochu. OI ante open contracts.</p><dl class="facts"><div><dt>PCR (Put OI ÷ Call OI)</dt><dd>${st.pcr ? num(st.pcr) : '–'}</dd></div><div><dt>Max pain</dt><dd>${num(st.maxPain, 0)}</dd></div><div><dt>Ekkuva Call OI</dt><dd>${num(st.callWall, 0)}</dd></div><div><dt>Ekkuva Put OI</dt><dd>${num(st.putWall, 0)}</dd></div></dl>`
    : `<p class="warn"><b>Ivi theory prices, market prices kaavu.</b> ${O.sym === 'SENSEX' ? 'Sensex chain ki free source ledu.' : 'NSE chain ippudu raaledu.'} Spot + IV tho formula lekka idi. Broker app lo unna nijamaina premium ni kinda leg lo type cheyyi.</p>`) + `
  <div class="two"><section><h2>Strategy</h2><label>Ready strategy<select id="preset"><option value="">Nene legs pettukunta</option>${Object.entries(L.PRESETS).map(([k, p]) => `<option value="${k}" ${k === O.preset ? 'selected' : ''}>${p.name}</option>`).join('')}</select></label><div id="build"></div></section>
  <section><h2>Option chain</h2><p class="note">Price meeda nokkithe Buy leg ga add avutundi.</p><div class="scroll" id="chain"><table><thead><tr>${live ? '<th>OI</th>' : ''}<th>Call ₹</th><th>Strike</th><th>Put ₹</th>${live ? '<th>OI</th>' : ''}</tr></thead><tbody>${O.rows.map(r => `<tr class="${r.k === atm ? 'atm' : ''}">${live ? `<td>${lakh(r.ce.oi)}</td>` : ''}<td>${cell(r, 'ce')}</td><td><b>${num(r.k, 0)}</b></td><td>${cell(r, 'pe')}</td>${live ? `<td>${lakh(r.pe.oi)}</td>` : ''}</tr>`).join('')}</tbody></table></div></section></div>${heroView()}`;
  const box = $('#chain'), a = box.querySelector('.atm'); if (a) box.scrollTop = a.offsetTop - box.clientHeight / 2;
  bindOptions(); build();
}
function heroView() {
  const h = L.heroZero(O.rows, S0(), yrs(), atmIv(), lot());
  return `<h2>Hero-Zero</h2><p class="warn"><b>Idi lottery laantidi.</b> Ekkuva sarlu motham premium zero avutundi. Potey parledu anukune dabbu tho matrame, mundu paper lo.</p>${h.length ? `<div class="scroll"><table><thead><tr><th>Option</th><th>1 lot</th><th>Zero</th><th>Profit</th><th>10x</th><th>Move</th></tr></thead><tbody>${h.map(x => `<tr><td><button data-leg="${x.type}|${x.k}">${x.k} ${x.type}<br>₹${num(x.p)}</button></td><td>${rs(x.cost)}</td><td class="down">${num(x.zero * 100, 0)}%</td><td>${num(x.win * 100, 0)}%</td><td>${x.ten < 0.001 ? '<0.1' : num(x.ten * 100, 1)}%</td><td>${x.move > 0 ? '+' : ''}${num(x.move, 1)}%</td></tr>`).join('')}</tbody></table></div><p class="note">Zero, Profit, 10x ante aa chance entha. Move ante profit ki index entha kadalalo. ₹1-25 options, expiry varaku unchithe. Chances formula andaaja, charges kalapaledu.${O.live ? '' : ' Premiums theory prices.'} Option meeda nokkithe paina Strategy lo add avutundi.</p>` : '<p class="note">Ee expiry lo ₹1-25 madhya options ikkada levu. Daggari expiry chudu.</p>'}`;
}
function bindOptions() {
  $('#exp').onchange = e => { O.expiry = e.target.value; O.legs = []; O.preset = null; O.iv = null; openOptions(); };
  if ($('#iv')) $('#iv').onchange = e => { const v = +e.target.value; if (v >= 1 && v <= 200) { O.iv = v / 100; const p = O.preset; openOptions().then(() => { if (p) usePreset(p); }); } };
  if ($('#preset')) $('#preset').onchange = e => usePreset(e.target.value);
}
function usePreset(p) {
  O.preset = p || null;
  if (p) {
    const st = L.INDEX[O.sym].step, atm = Math.round(S0() / st) * st;
    O.legs = L.PRESETS[p].legs.map(([type, side, off]) => ({ type, side, k: atm + off * st, qty: 1, price: premium(type, atm + off * st) }));
  } else O.legs = [];
  build();
}
function build() {
  const b = $('#build'); if (!b) return;
  if (!O.legs.length) { b.innerHTML = '<p class="note">Ready strategy select cheyyi, leda chain lo price nokku. Profit, loss, breakeven anni ikkada kanipistayi.</p>'; return; }
  b.innerHTML = `${O.preset ? `<p class="note">${L.PRESETS[O.preset].view}, ee setup vaadataru. View tappu aithe loss.</p>` : ''}
  <div style="margin-top:12px">${O.legs.map((l, i) => `<div class="leg" data-i="${i}"><label>Side<select data-f="side" class="${l.side > 0 ? 'b' : 's'}"><option value="1" ${l.side > 0 ? 'selected' : ''}>Buy</option><option value="-1" ${l.side < 0 ? 'selected' : ''}>Sell</option></select></label><label>Type<select data-f="type"><option ${l.type === 'CE' ? 'selected' : ''}>CE</option><option ${l.type === 'PE' ? 'selected' : ''}>PE</option></select></label><label>Strike<input data-f="k" type="number" inputmode="numeric" step="${L.INDEX[O.sym].step}" value="${l.k}"></label><label>Premium<input data-f="price" type="number" inputmode="decimal" step="0.05" min="0.05" value="${l.price}"></label><button class="quiet" data-del="${i}" aria-label="Leg teeseyyi">✕</button></div>`).join('')}</div>
  <div id="out"></div>`;
  b.querySelectorAll('[data-f]').forEach(e => e.onchange = () => {
    const l = O.legs[e.closest('.leg').dataset.i], f = e.dataset.f;
    if (f === 'type') l.type = e.value; else { const v = +e.value; if (!(f === 'side' || v > 0)) return toast('Number sarigga pettu'); l[f] = v; }
    if (f === 'k' || f === 'type') l.price = premium(l.type, l.k);
    O.preset = null; $('#preset').value = ''; build();
  });
  result();
}
function result() {
  const n = lot() * O.lots, s = S0(), a = L.analyze(O.legs), iv = atmIv(), t = yrs(), pop = L.chanceOfProfit(O.legs, s, t, iv);
  const g = O.legs.reduce((x, l) => { const v = L.bs(l.type, s, l.k, t, L.impliedVol(l.type, l.price, s, l.k, t) || iv), m = l.side * l.qty * n; return { d: x.d + v.delta * m, th: x.th + v.theta * m, v: x.v + v.vega * m }; }, { d: 0, th: 0, v: 0 });
  const bv = O.legs.reduce((x, l) => x + (l.side > 0 ? l.price * n : 0), 0), sv = O.legs.reduce((x, l) => x + (l.side < 0 ? l.price * n : 0), 0);
  const ch = L.optionCharges(bv + sv, bv + sv, O.legs.length * 2), m = L.marginEstimate(O.legs, s, n);
  const broken = a.maxLoss >= 0 || a.maxProfit <= 0;
  $('#out').innerHTML = `<div class="panel">${payoffChart(O.legs, s, n)}
  <dl class="facts"><div><dt>Max profit</dt><dd class="up">${rs(a.maxProfit * n)}</dd></div><div><dt>Max loss</dt><dd class="down">${a.maxLoss === -Infinity ? 'Limit ledu' : rs(Math.abs(a.maxLoss * n))}</dd></div><div><dt>${a.credit >= 0 ? 'Vachedi (credit)' : 'Kattedi (debit)'}</dt><dd>${rs(Math.abs(a.credit * n))}</dd></div><div><dt>Breakeven</dt><dd>${a.breakevens.map(x => num(x, 0)).join(', ') || '–'}</dd></div><div><dt>Profit chance (model)</dt><dd>${pop == null ? '–' : num(pop * 100, 0) + '%'}</dd></div><div><dt>Charges (in + out)</dt><dd>~${rs(ch)}</dd></div><div><dt>Block ayye dabbu</dt><dd>~${rs(m)}</dd></div><div><dt>Rojuki theta</dt><dd>${signed(g.th)}</dd></div><div><dt>Index 1 point perigithe</dt><dd>${g.d >= 0 ? '+' : '−'}₹${num(Math.abs(g.d), 1)}</dd></div></dl>
  ${a.maxLoss === -Infinity ? '<p class="warn"><b>Loss ki limit ledu.</b> Oka Buy leg add chesthe loss ki hadu vastundi.</p>' : ''}${broken ? '<p class="warn">Premiums sarigga levu: ilaa profit/loss undadu. Rendu prices malli check cheyyi.</p>' : ''}
  <p class="note">Numbers charges ki mundu, expiry varaku unchithe. Profit chance oka formula andaaja matrame: chance ekkuva unte saadharananga gelichedi takkuva, odipoyedi ekkuva. Nijamaina margin broker cheptadu.</p>
  <div class="form"><label>Lots (1 lot = ${lot()})<input id="lots" type="number" inputmode="numeric" min="1" max="50" value="${O.lots}"></label><button class="go" id="ptrade" ${broken ? 'disabled' : ''}>Paper trade pettu</button></div></div>`;
  $('#lots').onchange = e => { O.lots = Math.min(50, Math.max(1, Math.floor(+e.target.value) || 1)); result(); };
  $('#ptrade').onclick = paperOption;
}

/* ---------- paper trading ---------- */
const SLIP = 0.005; // pretend we lose 0.5% of the premium on each fill
const usable = () => { const p = S.paper; return p.capital + p.closed.reduce((a, c) => a + c.pnl, 0) - p.open.reduce((a, x) => a + x.block, 0); };
function canOpen(block) {
  if (block <= usable()) return true;
  toast(`Paper dabbu chaaladu: ${rs(block)} kaavali, ${rs(usable())} undi`); return false;
}
function paperOption() {
  const n = lot() * O.lots, s = S0(), t = yrs(), iv = atmIv();
  if (t <= 0) return toast('Ee expiry aipoyindi');
  const block = Math.max(0, L.marginEstimate(O.legs, s, n));
  if (!canOpen(block)) return;
  const bv = O.legs.reduce((a, l) => a + (l.side > 0 ? l.price * n : 0), 0), sv = O.legs.reduce((a, l) => a + (l.side < 0 ? l.price * n : 0), 0);
  S.paper.open.push({ id: Date.now(), kind: 'opt', sym: O.sym, expiry: O.expiry, n, block, name: O.preset ? L.PRESETS[O.preset].name : 'Custom', at: Date.now(), cost: L.optionCharges(bv, sv, O.legs.length) + SLIP * (bv + sv), legs: O.legs.map(l => ({ ...l, iv: L.impliedVol(l.type, l.price, s, l.k, t) || iv })) });
  save(); location.hash = 'paper';
}
// Current value of one position. Real chain price if we have it, else theory with the IV from entry.
function mark(p) {
  const s = spot(p.sym);
  if (p.kind === 'eq') return s ? { gross: (s - p.entry) * p.qty, exit: L.deliveryCharges(0, s * p.qty), src: 'live' } : null;
  const c = chains[p.sym + '|' + p.expiry]?.data; let real = true, gross = 0, bv = 0, sv = 0;
  if (!s) return null;
  for (const l of p.legs) {
    let px = c?.rows.find(r => r.k === l.k)?.[l.type.toLowerCase()].ltp;
    if (!(px > 0)) { real = false; px = L.bs(l.type, s, l.k, L.yearsTo(p.expiry, Date.now()), l.iv).price; }
    gross += l.side * l.qty * (px - l.price) * p.n;
    l.side > 0 ? sv += px * p.n : bv += px * p.n;
  }
  return { gross, exit: L.optionCharges(bv, sv, p.legs.length) + SLIP * (bv + sv), src: real ? 'NSE price' : 'theory price' };
}
function finish(p, pnl, how) {
  S.paper.open = S.paper.open.filter(x => x.id !== p.id);
  S.paper.closed.unshift({ name: p.name, sym: p.sym, at: p.at, end: Date.now(), pnl, how });
  save();
}
async function settle() { // expired options: use that day's closing level
  for (const p of S.paper.open.filter(x => x.kind === 'opt' && L.expiryMs(x.expiry) + 3600000 < Date.now())) {
    try {
      const c = (await api(`history?symbol=${encodeURIComponent(yahoo(p.sym))}&range=1y`)).candles.find(x => x.d === p.expiry);
      if (!c) continue;
      let itm = 0; for (const l of p.legs) if (l.side > 0) itm += L.intrinsic(l.type, c.c, l.k) * p.n;
      finish(p, L.payoff(p.legs, c.c) * p.n - p.cost - itm * 0.0015, `Expiry, ${num(c.c, 0)} daggara`);
    } catch { /* try again on next refresh */ }
  }
}
function stageHtml() {
  const c = S.paper.capital, g = L.stages(S.paper.closed, c), want = 10000 / c * 100;
  return `<h2>Stages</h2><div class="panel"><div class="big">${g.at >= 3 ? '3 stages ayyayi' : `Stage ${g.at + 1}: ${g.list[g.at].name}`}</div>${g.at >= 3 ? '<p>Practice lo nilabaddav. Ayina real money lo bhayam, slippage veru. Poyina parledu anukune chinna amount tho matrame.</p>' : '<p>3 stages ayyevaraku real money vaddu.</p>'}
  ${g.list.map((s, i) => `<details ${i === g.at ? 'open' : ''}><summary>${i + 1}. ${s.name} <span class="${s.done && i < g.at ? 'up' : ''}">${i < g.at ? 'Ayyindi' : i === g.at ? 'Ippudu' : 'Tarvata'}</span></summary>${s.checks.map(([t, ok, v]) => `<div class="row"><div>${t}</div><div class="${ok ? 'up' : ''}">${ok ? 'OK, ' : ''}${v}</div></div>`).join('')}</details>`).join('')}</div>
  <div class="panel" style="margin-top:12px"><h3>Nijamga rojuki entha vastondi?</h3><dl class="facts"><div><dt>Sagatu roju</dt><dd>${g.perDay == null ? '–' : signed(g.perDay)}</dd></div><div><dt>Profit rojulu</dt><dd>${g.days ? `${g.green} / ${g.days}` : '–'}</dd></div><div><dt>Best roju</dt><dd>${g.best == null ? '–' : signed(g.best)}</dd></div><div><dt>Worst roju</dt><dd>${g.worstDay == null ? '–' : signed(g.worstDay)}</dd></div></dl><p class="note">Rojuki ₹10,000 kaavali ante ${rs(c)} meeda roju ${num(want, want < 1 ? 1 : 0)}% ravali. ${want > 1 ? 'Adi roju evariki saadhyam kaadu. Target kosam lots penchaku.' : ''}</p></div>`;
}
function paper() {
  const P = S.paper, done = P.closed.reduce((a, c) => a + c.pnl, 0), marks = P.open.map(mark);
  const run = marks.reduce((a, m, i) => a + (m ? m.gross - m.exit - P.open[i].cost : 0), 0), wins = P.closed.filter(c => c.pnl > 0).length;
  view.innerHTML = `<h2>Paper trading</h2><p class="note">Fake dabbu, real market. Broker ki emi vellavu.</p>
  <div class="panel"><small>Account value</small><div class="big">${rs(P.capital + done + run)}</div><dl class="facts"><div><dt>Motham profit/loss</dt><dd>${signed(done + run)}</dd></div><div><dt>Vaadagaligedi</dt><dd>${rs(usable())}</dd></div><div><dt>Close ayina trades</dt><dd>${P.closed.length}</dd></div><div><dt>Gelichinavi</dt><dd>${P.closed.length ? `${wins} (${num(wins / P.closed.length * 100, 0)}%)` : '–'}</dd></div></dl>${P.closed.length && P.closed.length < 30 ? '<p class="note">30 trades ayyevaraku ee % ni nammaku. Luck kuda undochu.</p>' : ''}</div>
  ${stageHtml()}<div class="two"><section><h2>Open trades</h2>${P.open.length ? P.open.map((p, i) => { const m = marks[i]; return `<div class="panel" style="margin-bottom:12px"><div class="row"><div><b>${esc(p.name)}</b><small>${p.kind === 'eq' ? `${p.qty} shares @ ₹${num(p.entry)}${p.stop ? `, stop ₹${num(p.stop)}` : ''}` : `${L.INDEX[p.sym].name}, ${day(p.expiry)}, qty ${p.n}`}</small></div><div>${m ? signed(m.gross - m.exit - p.cost) : '–'}<small>${m?.src || 'price raaledu'}</small></div></div>${p.legs ? p.legs.map(l => `<small>${l.side > 0 ? 'Buy' : 'Sell'} ${l.k} ${l.type} @ ${num(l.price)}</small>`).join('') : ''}${p.stop && spot(p.sym) <= p.stop ? '<p class="warn">Nee stop-loss hit ayyindi.</p>' : ''}<button data-close="${p.id}" ${m ? '' : 'disabled'} style="margin-top:10px">Trade close cheyyi</button></div>`; }).join('') : '<p class="note">Open trades levu. Options lo strategy kattu, leda Risk lo stock lekka vesi paper trade pettu.</p>'}</section>
  <section><h2>History</h2>${P.closed.length ? `<div class="panel">${P.closed.slice(0, 50).map(c => `<div class="row"><div><b>${esc(c.name)}</b><small>${esc(c.sym)}, ${new Date(c.end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. ${esc(c.how)}</small></div><div>${signed(c.pnl)}</div></div>`).join('')}</div>` : '<p class="note">Close chesina trades ikkada vastayi.</p>'}
  <h2>Malli modalu</h2><form id="reset" class="form"><label>Fake capital ₹<input name="c" type="number" inputmode="numeric" min="1000" max="100000000" value="${P.open.length || P.closed.length ? P.capital : 20000}" required></label><button>Reset cheyyi</button></form></section></div>
  <p class="note">Profit/loss lo charges, 0.5% slippage kalipi unnayi. Data ee phone browser lo ne save avutundi.</p>`;
  $('#reset').onsubmit = e => { e.preventDefault(); const c = +e.target.c.value; if ((!P.open.length && !P.closed.length) || confirm('Paper trades anni delete avutayi. Reset cheyyala?')) { S.paper = fresh(c); save(); paper(); } };
}

/* ---------- risk ---------- */
function risk() {
  const eq = riskMode === 'eq', f = { capital: 50000, pct: 1, sym: '', entry: '', stop: '', lot: 65, ...riskForm };
  view.innerHTML = `<h2>Entha konali?</h2><p class="note">Stop-loss hit aithe entha pogottukovadaniki ready o, daani batti quantity.</p>
  <div class="seg"><button data-risk="eq" aria-pressed="${eq}">Stock</button><button data-risk="opt" aria-pressed="${!eq}">Option buying</button></div>
  <div class="two"><form id="rf" class="panel form"><label>Motham capital ₹<input name="capital" type="number" inputmode="numeric" min="1" value="${f.capital}"></label><label>Oka trade lo risk %<input name="pct" type="number" inputmode="decimal" min="0.1" max="100" step="0.1" value="${f.pct}"></label>${eq ? `<label class="wide">NSE symbol (paper trade ki)<input name="sym" value="${esc(f.sym)}" placeholder="ITC" autocapitalize="characters" autocomplete="off"></label>` : `<label class="wide">Lot size<input name="lot" type="number" inputmode="numeric" min="1" value="${f.lot}"></label>`}<label>${eq ? 'Kone price ₹' : 'Premium ₹'}<input name="entry" type="number" inputmode="decimal" min="0" step="0.05" value="${f.entry}"></label><label>Stop-loss ₹<input name="stop" type="number" inputmode="decimal" min="0" step="0.05" value="${f.stop}"></label></form><div id="rout"></div></div>`;
  const form = $('#rf');
  const calc = () => {
    riskForm = { ...riskForm, ...Object.fromEntries(new FormData(form)) };
    const entry = +riskForm.entry, stop = +riskForm.stop, out = $('#rout');
    if (!riskForm.entry || riskForm.stop === '') { out.innerHTML = '<p class="note">Price, stop-loss pettu. Quantity ikkada vastundi.</p>'; return; }
    if (stop >= entry) { out.innerHTML = '<p class="warn">Stop-loss, kone price kanna takkuva undali.</p>'; return; }
    const r = L.positionSize({ capital: +riskForm.capital, riskPct: +riskForm.pct, entry, stop, lot: eq ? 1 : +riskForm.lot });
    if (!r) { out.innerHTML = '<p class="warn">Numbers sarigga pettu.</p>'; return; }
    const one = (entry - stop) * +riskForm.lot;
    out.innerHTML = `<div class="panel"><small>Max quantity</small><div class="big">${eq ? `${num(r.qty, 0)} shares` : `${r.lots} lots (${num(r.qty, 0)} qty)`}</div><dl class="facts"><div><dt>Stop hit aithe loss</dt><dd class="down">${rs(r.loss)}</dd></div><div><dt>Nee limit</dt><dd>${rs(r.risk)}</dd></div><div><dt>Kaavalsina dabbu</dt><dd>${rs(r.value)}</dd></div><div><dt>Varusaga 10 sarlu odithe</dt><dd>${rs(+riskForm.capital * (1 - +riskForm.pct / 100) ** 10)} migulutundi</dd></div></dl>
    ${r.lots ? '' : eq ? '<p class="warn">Ee stop tho 1 share kuda nee limit datutundi.</p>' : `<p class="warn">1 lot ke ${rs(one)} risk, premium ${rs(entry * +riskForm.lot)}. Nee limit ki ee trade saripodu.</p>`}${r.cashLimited ? '<p class="note">Risk batti inka konochu, kani nee capital antha varake saripotundi.</p>' : ''}<p class="note">Gap down aithe stop kanna ekkuva loss ravachu. Charges kalapaledu.</p>${eq && r.qty ? '<button class="go" id="eqp">Paper trade pettu</button>' : ''}</div>`;
    if ($('#eqp')) $('#eqp').onclick = async () => {
      const sym = String(riskForm.sym || '').trim().toUpperCase();
      if (!/^[A-Z0-9&\-]{1,16}$/.test(sym)) return toast('Mundu NSE symbol pettu');
      await loadQuotes([yahoo(sym)]);
      const px = spot(sym); if (!px) return toast(sym + ' price raaledu');
      if (px <= stop) return toast(`Ippudu price ₹${num(px)}: nee stop kanna kinda undi`);
      const live = L.positionSize({ capital: +riskForm.capital, riskPct: +riskForm.pct, entry: px, stop });
      if (!live?.qty) return toast('Ippati price tho quantity 0 vastondi');
      const v = px * live.qty; if (!canOpen(v)) return;
      S.paper.open.push({ id: Date.now(), kind: 'eq', sym, name: sym, qty: live.qty, entry: px, stop, block: v, at: Date.now(), cost: L.deliveryCharges(v, 0) });
      save(); location.hash = 'paper'; toast(`${live.qty} shares, ippati price ₹${num(px)} ki paper trade pettanu`);
    };
  };
  form.oninput = calc; form.onsubmit = e => e.preventDefault(); calc();
}

/* ---------- backtest ---------- */
function testView() {
  const f = testForm, sm = f.kind === 'sma';
  view.innerHTML = `<h2>Backtest</h2><p class="note">Ee rule gatham lo follow aithe em ayyedo, charges tho saha.</p><div class="two"><form id="tf" class="panel form"><label>Stock / index<input name="symbol" value="${esc(f.symbol)}" autocapitalize="characters" autocomplete="off" required></label><label>Entha kaalam<select name="range">${[['2y', '2 years'], ['5y', '5 years'], ['10y', '10 years']].map(([v, t]) => `<option value="${v}" ${v === f.range ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="wide">Rule<select name="kind"><option value="sma" ${sm ? 'selected' : ''}>Moving average cross</option><option value="rsi" ${sm ? '' : 'selected'}>RSI: padinappudu koni, perigaka ammadam</option></select></label>
  ${sm ? `<label>Chinna average (days)<input name="a" type="number" inputmode="numeric" min="2" max="100" value="${f.a}"></label><label>Pedda average (days)<input name="b" type="number" inputmode="numeric" min="5" max="250" value="${f.b}"></label>` : `<label>RSI inthakanna kinda kone<input name="lo" type="number" inputmode="numeric" min="5" max="50" value="${f.lo}"></label><label>RSI inthakanna paina amme<input name="hi" type="number" inputmode="numeric" min="40" max="95" value="${f.hi}"></label>`}
  <label>Stop-loss % (0 = vaddu)<input name="stop" type="number" inputmode="decimal" min="0" max="50" step="0.5" value="${f.stop}"></label><button class="go">Test cheyyi</button></form><div id="tout">${T || '<p class="note">₹1,00,000 tho modalu pedithe result ikkada vastundi.</p>'}</div></div>`;
  const form = $('#tf'), read = () => { for (const [k, v] of new FormData(form)) testForm[k] = ['symbol', 'range', 'kind'].includes(k) ? v : +v; };
  form.kind.onchange = () => { read(); T = null; testView(); };
  form.onsubmit = async e => {
    e.preventDefault(); read();
    const s = testForm.symbol = testForm.symbol.trim().toUpperCase(), out = $('#tout');
    if (!/^[A-Z0-9&\-]{1,16}$/.test(s)) return toast('NSE symbol, leda NIFTY / BANKNIFTY / SENSEX');
    const a = testForm.kind === 'sma' ? testForm.a : testForm.lo, b = testForm.kind === 'sma' ? testForm.b : testForm.hi;
    if (a >= b) return toast('Modati number chinnadi undali');
    out.innerHTML = '<p class="note">Test avutondi…</p>';
    try {
      const r = L.backtest((await api(`history?symbol=${encodeURIComponent(yahoo(s))}&range=${testForm.range}`)).candles, { kind: testForm.kind, a, b, stopPct: testForm.stop });
      T = !r ? '<p class="warn">Ee rule ki saripada history ledu.</p>' : `<div class="panel"><h3>${esc(s)}, ${day(r.from)} nunchi ${day(r.to)}</h3>${curveChart(r.curve)}<dl class="facts"><div><dt>Strategy return</dt><dd class="${r.ret >= 0 ? 'up' : 'down'}">${num(r.ret, 1)}%</dd></div><div><dt>Koni vadileste</dt><dd>${num(r.holdRet, 1)}%</dd></div><div><dt>Trades / gelichinavi</dt><dd>${r.trades.length} / ${r.wins}</dd></div><div><dt>Pedda patanam</dt><dd class="down">${num(r.dd, 1)}%</dd></div><div><dt>Vadileste patanam</dt><dd>${num(r.holdDd, 1)}%</dd></div><div><dt>Charges</dt><dd>${rs(r.charges)}</dd></div></dl><p class="${r.ret > r.holdRet ? 'note' : 'warn'}">${r.ret > r.holdRet ? 'Ee period lo koni vadileyyadam kanna ekkuva vachindi. Vere stocks, vere periods lo kuda test chesthene nammochu.' : 'Ee rule kanna koni vadilesthe ekkuva vachedi.'}${r.trades.length < 30 ? ` ${r.trades.length} trades matrame, idi proof ki chaaladu.` : ''}</p>${L.INDEX[s] ? '<p class="note">Index ni direct ga konalem, ETF laga lekka vesam.</p>' : ''}<p class="note">Dividends, tax kalapaledu. Gatham lo work aindi ante repu avutundani kaadu.</p></div>`;
    } catch { T = `<p class="warn">${esc(s)} history raaledu. Symbol check cheyyi.</p>`; }
    if ($('#tout')) $('#tout').innerHTML = T;
  };
}

/* ---------- registered help ---------- */
// Points to SEBI's own pages and names no firm: this app must not look like a recommendation.
function expertView() {
  const link = (u, t) => `<a class="go" href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  const who = [
    ['Stock broker', 'INZ', 'Nee order ni exchange ki pampistaru. Trade nirnayam needi.'],
    ['Research Analyst (RA)', 'INH', 'Enni konali, ekkada entry, stop-loss, exit: calls ivvochu. Order nuvve pedatav.'],
    ['Investment Adviser (IA)', 'INA', 'Nee dabbu, vayasu, risk batti personal salaha istaru. Fee teesukuntaru.'],
    ['Portfolio Manager (PMS)', 'INP', 'Nee badulu vaalle manage chestaru. Kanisam ₹50 lakh kaavali.'],
  ];
  const ask = ['SEBI registration number entha? SEBI site lo peru match avutunda?', 'Fee entha? Profit lo vaata adigite anumaninchu.', 'Gatham results ki proof unda? Nashtapoyina trades kuda chupistara?', 'Stop-loss prathi call lo istara?', 'Dabbu evari account ki? Nee sontha broker account ki matrame pampali.'];
  const bad = ['"Roju guaranteed profit" ani cheppadam', 'Nee broker password, OTP adagadam', 'Telegram / WhatsApp link tho kotha trading app install cheyyamanadam', 'Personal UPI ki dabbu pampamanadam', '"Ippude join avvu, seats aipotunnayi" ani tondara pettadam'];
  view.innerHTML = `<h2>Registered expert help</h2><p class="note">PA1 Trade tips ivvadu, evarini recommend cheyyadu. Evarini aina nammadaniki mundu ikkada check cheyyi.</p>
  <h2>Evaru em cheyyagalaru?</h2><div class="panel">${who.map(([n, c, d]) => `<div class="row"><div><b>${n}</b><small>${d}</small></div><div>${c}…</div></div>`).join('')}</div>
  <p class="note">Kudivaipu unnavi registration number modati aksharalu.</p>
  <h2>1. SEBI lo verify cheyyi</h2><div class="panel"><p>Peru leda registration number tho vethuku. Kanipinchakapothe aagipo.</p><p>${link('https://www.sebi.gov.in/intermediaries.html', 'SEBI registered list')}</p><p>Dabbu pampe mundu UPI ID leda bank account check cheyyi.</p><p>${link('https://siportal.sebi.gov.in/intermediary/sebi-check', 'SEBI Check')}</p></div>
  <h2>2. Ee prashnalu adugu</h2><div class="panel">${ask.map(t => `<div class="row"><div style="text-align:left">${t}</div></div>`).join('')}</div>
  <h2>3. Ivi vinte vadiley</h2><div class="panel">${bad.map(t => `<div class="row"><div class="down" style="text-align:left">${t}</div></div>`).join('')}</div>
  <p class="warn"><b>Registered ayina profit guarantee undadu.</b> Vaalla calls ni kuda mundu Paper lo petti chudu, 30 trades tarvata nirnayinchuko.</p><button class="go" data-go="paper">Paper lo test cheyyi</button>`;
}

/* ---------- routing ---------- */
const tabs = { market: () => { market(); homeView(); dayView(); }, scan: scanView, expert: expertView, options: () => openOptions(), risk, paper, test: testView };
const tab = () => tabs[location.hash.slice(1)] ? location.hash.slice(1) : 'market';
async function refreshMarks() {
  await settle();
  await Promise.all([...new Set(S.paper.open.filter(p => p.kind === 'opt').map(p => p.sym + '|' + p.expiry))].map(k => loadChain(...k.split('|'))));
}
async function show() {
  const t = tab();
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + (['scan', 'expert'].includes(t) ? 'market' : t) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#toast').hidden = true; scrollTo(0, 0); tabs[t]();
  if (t === 'paper') { await refreshMarks(); if (tab() === 'paper') paper(); }
}
view.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.study) study(d.study);
  else if (d.unwatch) { S.watch = S.watch.filter(x => x !== d.unwatch); save(); market(); }
  else if (d.buy) { riskMode = 'eq'; riskForm = { ...riskForm, sym: d.buy, entry: spot(d.buy) || (d.px ? (+d.px).toFixed(2) : ''), stop: '' }; location.hash = 'risk'; }
  else if (d.lang) { S.lang = d.lang; A.out = ''; save(); market(); }
  else if (d.speak) speak(A.said);
  else if (d.go) location.hash = d.go;
  else if (d.rule) { rule = d.rule; scanView(); }
  else if (d.sym) { O.sym = d.sym; openOptions(true); }
  else if (d.leg) { if (O.legs.length >= 6) return toast('6 legs varaku matrame'); const [type, k] = d.leg.split('|'); O.legs.push({ type, side: 1, k: +k, qty: 1, price: premium(type, +k) }); O.preset = null; $('#preset').value = ''; build(); toast(`Buy ${k} ${type} add ayyindi`); }
  else if (d.del) { O.legs.splice(+d.del, 1); O.preset = null; $('#preset').value = ''; build(); }
  else if (d.risk) { riskMode = d.risk; riskForm = { ...riskForm, entry: '', stop: '' }; risk(); }
  else if (d.close) { const p = S.paper.open.find(x => x.id === +d.close), m = p && mark(p); if (m) { finish(p, m.gross - m.exit - p.cost, 'Nuvve close chesav'); paper(); } }
});
addEventListener('hashchange', show);
async function tickle() {
  if (document.hidden) return;
  await loadQuotes();
  const typing = view.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
  if (typing) return;
  if (tab() === 'market' && !A.listening && !A.busy) { market(); homeView(); dayView(); }
  if (tab() === 'paper') { await refreshMarks(); if (tab() === 'paper') paper(); }
}
await loadQuotes(); show(); setInterval(tickle, 20000); setInterval(stamp, 10000);
