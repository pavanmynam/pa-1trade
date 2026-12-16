# PA1 Trade

pa-1trade.vercel.app: market research and practice tool, in Telugu. It gives no buy/sell tips.

- **Ask box**: type or speak in Telugu, English or Hindi; answers use real data
- **Market**: Nifty, Bank Nifty, Sensex, VIX, watchlist, stock report
- **Options**: chain, PCR, max pain, strategy builder (credit spreads, iron condor and more)
- **Day check, share scan, hero-zero**: warnings, rule history and odds. Never a buy call
- **Expert help**: how to find and verify a SEBI-registered broker, analyst or adviser. Names no firm
- **Risk**: position size from stop-loss
- **Paper**: fake-money trades with charges, saved in the browser
- **Backtest**: moving average and RSI rules on past data

Prices come from Yahoo Finance, the chain from NSE. If a source fails the page says so; it never shows made-up prices.
When NSE refuses, option prices are Black-Scholes values and are labelled "theory".

Lot sizes, holidays and charge rates are in `lib.js`: check them when the exchange or the Budget changes them.

Tests: `node --test tests/lib.test.js tests/ask.test.js`
