// Daily candles from Yahoo Finance.
const OK = /^[\^A-Z0-9&.\-]{1,20}$/;
const RANGES = ['1y', '2y', '5y', '10y'];

export default async function handler(req, res) {
  const symbol = String(req.query.symbol || '').toUpperCase();
  const range = String(req.query.range || '1y');
  if (!OK.test(symbol) || !RANGES.includes(range)) return res.status(400).json({ error: 'bad_request' });
  try {
    const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(9000) });
    const d = (await r.json())?.chart?.result?.[0];
    const q = d?.indicators?.quote?.[0];
    if (!d?.timestamp || !q) return res.status(404).json({ error: 'not_found' });
    const candles = d.timestamp
      .map((t, i) => ({
        d: new Date(t * 1000 + 19800000).toISOString().slice(0, 10), // IST date
        o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i],
      }))
      .filter(x => x.o && x.h && x.l && x.c);
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({ symbol, candles });
  } catch {
    res.status(502).json({ error: 'unavailable' });
  }
}
