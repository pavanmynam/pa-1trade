// Real option chain from NSE (Nifty / Bank Nifty). NSE often refuses cloud servers.
// When it does we say so, and the page shows clearly labelled theory prices instead.
const H = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: '*/*',
  Referer: 'https://www.nseindia.com/option-chain',
};
const M = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const iso = s => { const [d, m, y] = String(s).split('-'); return M[m] ? `${y}-${M[m]}-${d.padStart(2, '0')}` : null; };
const side = o => o && ({ ltp: o.lastPrice || 0, oi: o.openInterest || 0, chg: o.changeinOpenInterest || 0, iv: o.impliedVolatility || 0, vol: o.totalTradedVolume || 0 });

export default async function handler(req, res) {
  const symbol = String(req.query.symbol || '').toUpperCase();
  const want = String(req.query.expiry || '');
  if (!['NIFTY', 'BANKNIFTY'].includes(symbol) || (want && !/^\d{4}-\d\d-\d\d$/.test(want))) {
    return res.status(400).json({ error: 'bad_request' });
  }
  try {
    const signal = AbortSignal.timeout(9000);
    const home = await fetch('https://www.nseindia.com/option-chain', { headers: { ...H, Accept: 'text/html' }, signal });
    const cookie = (home.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const get = async p => {
      const r = await fetch('https://www.nseindia.com/api/' + p, { headers: { ...H, cookie }, signal });
      if (!r.ok) throw new Error('nse ' + r.status);
      return r.json();
    };
    const info = await get(`option-chain-contract-info?symbol=${symbol}`);
    const raw = info.expiryDates || [];
    if (!raw.length) throw new Error('no expiries');
    const pick = raw.find(x => iso(x) === want) || raw[0];
    const j = await get(`option-chain-v3?type=Indices&symbol=${symbol}&expiry=${encodeURIComponent(pick)}`);
    const rows = (j.records?.data || [])
      .map(x => ({ k: x.strikePrice, ce: side(x.CE), pe: side(x.PE) }))
      .filter(x => x.k && x.ce && x.pe)
      .sort((a, b) => a.k - b.k);
    if (!rows.length) throw new Error('empty');
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=30');
    res.status(200).json({ symbol, expiry: iso(pick), expiries: raw.map(iso).filter(Boolean), spot: j.records.underlyingValue, stamp: j.records.timestamp, rows });
  } catch (e) {
    console.error('chain', symbol, e.message);
    res.setHeader('Cache-Control', 's-maxage=60');
    res.status(502).json({ error: 'nse_unavailable' });
  }
}
