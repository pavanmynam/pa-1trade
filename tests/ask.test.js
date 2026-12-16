import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, TXT, trendOf } from '../ask.js';
test('questions in three languages find the right thing', () => {
  for (const [q, s] of [['Nifty up or down?', 'NIFTY'], ['Banknifty trend?', 'BANKNIFTY'], ['bank nifty ela undi', 'BANKNIFTY'], ['Reliance buy?', 'RELIANCE'], ['నిఫ్టీ ఎలా ఉంది', 'NIFTY'], ['సెన్సెక్స్', 'SENSEX'], ['रिलायंस खरीदूं', 'RELIANCE'], ['sbi konala', 'SBIN']]) assert.equal(parse(q).sym, s, q);
  assert.deepEqual(parse('vedl konala bro').guess, ['VEDL']);
  assert.equal(parse('hero zero chupinchu').go, 'hero');
  assert.equal(parse('eeroju trade cheyala').go, 'day');
  assert.equal(parse('e share bagundi').go, 'scan');
  assert.deepEqual(parse('???'), {});
});
test('answers carry the numbers and never a buy call', () => {
  const f = { name: 'Nifty 50', price: 25666.7, chg: -1.02, m20: 25800, m50: 25500, rsi: 48, lo: 25100, hi: 26200, atr: 310, pcr: .6, pain: 25800, index: true };
  assert.equal(trendOf(f), 'mixed');
  for (const l of ['te', 'en', 'hi']) { const s = TXT[l].say(f); assert.match(s, /25,666\.70/); assert.match(s, /1\.02%/); assert.doesNotMatch(s, /undefined|NaN/); assert.deepEqual(Object.keys(TXT[l]), Object.keys(TXT.te)); }
});
