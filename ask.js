// Question -> what it is about -> answer from real numbers. No DOM, no network.
const ALIAS = [
  ['BANKNIFTY', /bank\s*-?nifty|బ్యాంక్\s*నిఫ్టీ|बैंक\s*निफ्टी|banknifty/i],
  ['NIFTY', /nifty|నిఫ్టీ|निफ्टी/i],
  ['SENSEX', /sensex|సెన్సెక్స్|सेंसेक्स/i],
  ['RELIANCE', /reliance|రిలయన్స్|रिलायंस/i], ['TCS', /\btcs\b|టీసీఎస్|टीसीएस/i], ['INFY', /infosys|infy|ఇన్ఫోసిస్|इंफोसिस|इन्फोसिस/i],
  ['HDFCBANK', /hdfc|హెచ్\s*డీ\s*ఎఫ్\s*సీ|एचडीएफसी/i], ['ICICIBANK', /icici|ఐసీఐసీఐ|आईसीआईसीआई/i], ['SBIN', /\bsbi\b|\bsbin\b|state bank|ఎస్\s*బీ\s*ఐ|एसबीआई/i],
  ['ITC', /\bitc\b|ఐటీసీ|आईटीसी/i], ['AXISBANK', /axis|యాక్సిస్|एक्सिस/i], ['KOTAKBANK', /kotak|కోటక్|कोटक/i], ['BAJFINANCE', /bajaj fin|bajfinance|బజాజ్ ఫైనాన్స్/i],
  ['BHARTIARTL', /airtel|bharti|ఎయిర్\s*టెల్|एयरटेल/i], ['TATASTEEL', /tata\s*steel|టాటా స్టీల్|टाटा स्टील/i], ['LT', /larsen|\bl\s*&\s*t\b/i], ['WIPRO', /wipro|విప్రో|विप्रो/i],
  ['MARUTI', /maruti|మారుతి|मारुति/i], ['TITAN', /titan|టైటాన్|टाइटन/i], ['SUNPHARMA', /sun\s*pharma|సన్ ఫార్మా/i],
];
const COMMON = new Set('the a is up or down buy sell today now what which how price trend go will market share stock stocks shares trade konala konu ammala ammu cheyala cheyyi cheyyala cheyocha vaddu ela undi enti em eroju eeroju ippudu ivala repu bagunda bagundi perugutunda padutunda emi ki lo ga na naa ni bro anna kya hai aaj me mein kharidu becho kaisa can i should tell me about of for in call put option options ce pe good bad'.split(' '));

export function parse(q) {
  if (/hero|zero|హీరో|జీరో|हीरो|जीरो/i.test(q)) return { go: 'hero' };
  const hit = ALIAS.find(([, re]) => re.test(q));
  if (hit) return { sym: hit[0] };
  if (/(which|e|ye|edi|best|ఏ|कौन)\s*(good\s*)?(share|stock|షేర్|शेयर)|scan/i.test(q)) return { go: 'scan' };
  const w = (q.toUpperCase().match(/[A-Z][A-Z0-9&-]{1,15}/g) || []).filter(x => !COMMON.has(x.toLowerCase()));
  if (w.length && w.length <= 3) return { guess: w };
  if (/trade|market|today|eroju|eeroju|ట్రేడ్|మార్కెట్|ఈరోజు|ఈ రోజు|मार्केट|आज|ट्रेड/i.test(q)) return { go: 'day' };
  return {};
}

export const trendOf = f => f.price > f.m20 && f.price > f.m50 ? 'up' : f.price < f.m20 && f.price < f.m50 ? 'down' : 'mixed';
const n = (x, d = 0) => Number(x).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

export const TXT = {
  te: {
    ph: 'అడగండి: నిఫ్టీ ఎలా ఉంది? Reliance?', ask: 'అడుగు', listen: 'వింటున్నాను…', spot: 'నిఫ్టీ 50', pain: 'మ్యాక్స్ పెయిన్', res: 'ఎక్కువ Call OI', sup: 'ఎక్కువ Put OI', trend: 'ట్రెండ్', wait: 'చూస్తున్నాను…', speak: 'వినిపించు',
    up: 'పైకి: 20, 50 రోజుల సగటు కన్నా పైన ఉంది', down: 'కిందికి: 20, 50 రోజుల సగటు కన్నా కింద ఉంది', mixed: 'క్లియర్ ట్రెండ్ లేదు: సగటుల మధ్య ఉంది',
    none: 'అర్థం కాలేదు. నిఫ్టీ, సెన్సెక్స్ లేదా షేర్ పేరు ఇంగ్లీష్ లో చెప్పండి. ఉదాహరణ: ITC', fail: 'డేటా రాలేదు. కొంచెం సేపటి తర్వాత అడగండి.', nochain: 'NSE ఆప్షన్ డేటా రాలేదు',
    nomic: 'ఈ బ్రౌజర్ లో మైక్ పని చేయదు. కీబోర్డ్ లో ఉన్న మైక్ నొక్కి మాట్లాడండి.', micno: 'మైక్ వినలేదు. Permission ఇచ్చి మళ్ళీ నొక్కండి.',
    say: f => `${f.name} ${n(f.price, 2)}. ముందు రోజు కన్నా ${n(Math.abs(f.chg), 2)}% ${f.chg < 0 ? 'తగ్గింది' : 'పెరిగింది'}. ట్రెండ్ ${TXT.te[trendOf(f)]}. RSI ${n(f.rsi)}. గత 20 రోజుల్లో ${n(f.lo)} నుంచి ${n(f.hi)} మధ్య తిరిగింది.${f.pcr ? ` PCR ${n(f.pcr, 2)}, మ్యాక్స్ పెయిన్ ${n(f.pain)}.` : ''} రోజుకి మామూలుగా ${n(f.atr)} ${f.index ? 'పాయింట్లు' : 'రూపాయలు'} కదులుతుంది.`,
    end: 'రేపు పైకా కిందికా ఎవరూ ఖచ్చితంగా చెప్పలేరు. కొనే ముందు స్టాప్ లాస్ పెట్టి Risk లో లెక్క చూడండి.',
  },
  en: {
    ph: 'Ask: How is Nifty? Reliance?', ask: 'Ask', listen: 'Listening…', spot: 'Nifty 50', pain: 'Max pain', res: 'Highest Call OI', sup: 'Highest Put OI', trend: 'Trend', wait: 'Checking…', speak: 'Read aloud',
    up: 'Up: above its 20 and 50 day averages', down: 'Down: below its 20 and 50 day averages', mixed: 'No clear trend: between its averages',
    none: 'I did not get that. Say Nifty, Sensex or an NSE share name, for example ITC.', fail: 'Data did not load. Try again in a while.', nochain: 'NSE option data did not load',
    nomic: 'The mic does not work in this browser. Use the mic on your keyboard.', micno: 'Could not hear you. Allow the mic and try again.',
    say: f => `${f.name} is at ${n(f.price, 2)}, ${f.chg < 0 ? 'down' : 'up'} ${n(Math.abs(f.chg), 2)}% from the previous close. Trend ${TXT.en[trendOf(f)].toLowerCase()}. RSI ${n(f.rsi)}. The last 20 days ranged from ${n(f.lo)} to ${n(f.hi)}.${f.pcr ? ` PCR ${n(f.pcr, 2)}, max pain ${n(f.pain)}.` : ''} It usually moves about ${n(f.atr)} ${f.index ? 'points' : 'rupees'} a day.`,
    end: 'Nobody can say for sure where it goes tomorrow. Before buying, set a stop-loss and check the size in Risk.',
  },
  hi: {
    ph: 'पूछें: निफ्टी कैसा है? Reliance?', ask: 'पूछें', listen: 'सुन रहा हूँ…', spot: 'निफ्टी 50', pain: 'मैक्स पेन', res: 'सबसे ज़्यादा Call OI', sup: 'सबसे ज़्यादा Put OI', trend: 'ट्रेंड', wait: 'देख रहा हूँ…', speak: 'सुनाओ',
    up: 'ऊपर: 20 और 50 दिन के औसत से ऊपर', down: 'नीचे: 20 और 50 दिन के औसत से नीचे', mixed: 'साफ़ ट्रेंड नहीं: औसतों के बीच है',
    none: 'समझ नहीं आया। निफ्टी, सेंसेक्स या शेयर का नाम अंग्रेज़ी में बताएं, जैसे ITC', fail: 'डेटा नहीं आया। थोड़ी देर बाद पूछें।', nochain: 'NSE ऑप्शन डेटा नहीं आया',
    nomic: 'इस ब्राउज़र में माइक नहीं चलता। कीबोर्ड का माइक इस्तेमाल करें।', micno: 'आवाज़ नहीं आई। माइक की अनुमति देकर फिर दबाएं।',
    say: f => `${f.name} ${n(f.price, 2)} पर है, पिछले दिन से ${n(Math.abs(f.chg), 2)}% ${f.chg < 0 ? 'नीचे' : 'ऊपर'}। ट्रेंड ${TXT.hi[trendOf(f)]}। RSI ${n(f.rsi)}। पिछले 20 दिन में ${n(f.lo)} से ${n(f.hi)} के बीच रहा।${f.pcr ? ` PCR ${n(f.pcr, 2)}, मैक्स पेन ${n(f.pain)}।` : ''} रोज़ आम तौर पर ${n(f.atr)} ${f.index ? 'पॉइंट' : 'रुपये'} हिलता है।`,
    end: 'कल कहाँ जाएगा, पक्का कोई नहीं बता सकता। खरीदने से पहले स्टॉप लॉस लगाकर Risk में हिसाब देखें।',
  },
};
