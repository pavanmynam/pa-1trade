// Live price from Yahoo Finance. If Yahoo fails we return an error: never a made-up price.
const OK = /^[\^A-Z0-9&.\-]{1,20}$/;

async function one(symbol) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`;
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) });
    const j = await r.json();
    const res = j?.chart?.result?.[0];
    const m = res?.meta;
    const prev = m?.previousClose ?? m?.chartPreviousClose;
    if (!m?.regularMarketPrice || !prev) return { symbol, error: 'not_found' };
    return {
      symbol,
      name: m.shortName || m.longName || symbol,
      price: m.regularMarketPrice,
      prev,
      high: m.regularMarketDayHigh ?? null,
      low: m.regularMarketDayLow ?? null,
      time: (m.regularMarketTime || 0) * 1000,
      spark: (res.indicators?.quote?.[0]?.close || []).filter(x => x != null),
    };
  } catch {
    return { symbol, error: 'unavailable' };
  }
}

export default async function handler(req, res) {
  const list = [...new Set(String(req.query.symbols || '').toUpperCase().split(',').filter(Boolean))];
  if (!list.length || list.length > 25 || list.some(s => !OK.test(s))) {
    return res.status(400).json({ error: 'bad_symbols' });
  }
  const quotes = await Promise.all(list.map(one));
  res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');
  res.status(200).json({ quotes });
}
