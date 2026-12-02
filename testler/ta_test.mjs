// ta.js'i Node'da çalıştır: 1) elle bilinen örnekler 2) gerçek veride sonuçları dosyaya yaz
import fs from "fs";
const ta = (await import(new URL("./ta.mjs", import.meta.url))).ta;
const yakin = (a, b, e = 1e-9) => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
let hata = 0, say = 0;
const bekle = (ad, gercek, beklenen) => { say++; const ok = Array.isArray(beklenen) ? beklenen.every((b, i) => yakin(gercek[i], b)) : yakin(gercek, beklenen); if (!ok) { hata++; console.log("HATA", ad, JSON.stringify(gercek), "beklenen", JSON.stringify(beklenen)); } };
const s1_20 = Array.from({ length: 20 }, (_, i) => i + 1);
// SMA: 1..20'nin 5'lik ortalaması → 3,4,...,18 (ilk 4 na)
bekle("sma", ta.sma(s1_20, 5), [NaN, NaN, NaN, NaN, 3, 4, 5, 6]);
// EMA: ilk değer SMA, sonra alfa=2/6
{ const e = ta.ema([1, 2, 3, 4, 5, 6], 5); bekle("ema seed", e[4], 3); bekle("ema 2.", e[5], (2 / 6) * 6 + (4 / 6) * 3); }
// RMA: alfa = 1/n
{ const r = ta.rma([2, 4, 6, 8], 2); bekle("rma", r, [NaN, 3, 4.5, 6.25]); }
// WMA 3: (1*1+2*2+3*3)/6
bekle("wma", ta.wma([1, 2, 3], 3)[2], 14 / 6);
// Sabit fiyatta RSI: değişim yok → down=0 → 100
bekle("rsi sabit", ta.rsi(Array(30).fill(5), 14)[29], 100);
// Sürekli artan fiyat: RSI = 100; sürekli düşen: 0
bekle("rsi artan", ta.rsi(s1_20, 14)[19], 100); bekle("rsi düşen", ta.rsi(s1_20.slice().reverse(), 14)[19], 0);
// RSI ilk değeri 15. çubukta (indeks 14) çıkar: ilk değişim indeks 1'de
{ const r = ta.rsi(s1_20, 14); bekle("rsi ilk", [Number.isNaN(r[13]), Number.isNaN(r[14])], [1, 0]); }
// stdev (n'ye bölen): [2,4,4,4,5,5,7,9] → 2
bekle("stdev", ta.stdev([2, 4, 4, 4, 5, 5, 7, 9], 8)[7], 2);
// highest/lowest
bekle("highest", ta.highest([1, 5, 2, 4], 3), [NaN, NaN, 5, 5]); bekle("lowest", ta.lowest([1, 5, 2, 4], 3), [NaN, NaN, 1, 2]);
// change, roc
bekle("change", ta.change([1, 4, 9]), [NaN, 3, 5]); bekle("roc", ta.roc([100, 110], 1)[1], 10);
// crossover/crossunder
bekle("crossover", ta.crossover([1, 3, 2], [2, 2, 2]).map(Number), [0, 1, 0]); bekle("crossunder", ta.crossunder([3, 1, 2], [2, 2, 2]).map(Number), [0, 1, 0]);
// linreg tam doğru üzerinde: y = 2x + 1 → son değer
bekle("linreg", ta.linreg([1, 3, 5, 7, 9], 5)[4], 9);
// percentrank: önceki 4 değerin kaçı ≤ bugün
bekle("percentrank", ta.percentrank([1, 2, 3, 4, 2.5], 4)[4], 50);
// barssince / valuewhen
bekle("barssince", ta.barssince([false, true, false, false]), [NaN, 0, 1, 2]); bekle("valuewhen", ta.valuewhen([0, 1, 0, 1, 0], [10, 20, 30, 40, 50], 1)[4], 20);
// pivothigh: 5'lik tepede (sol 2 sağ 2) → 2 çubuk sonra bildirilir
bekle("pivothigh", ta.pivothigh([1, 2, 5, 3, 1, 0], 2, 2)[4], 5);
// stoch: kapanış aralığın en üstündeyse 100
{ const m = { high: [10, 11, 12], low: [9, 9, 9], close: [9.5, 10, 12] }; bekle("stoch", ta.stoch(m.close, m.high, m.low, 3)[2], 100); }
// TR ilk çubuk ve ATR
{ const m = { high: [10, 12], low: [8, 9], close: [9, 11] }; bekle("tr", ta.tr(m, true), [2, 3]); bekle("tr na", ta.tr(m, false)[0], NaN); }
// OBV
bekle("obv", ta.obv([1, 2, 2, 1], [5, 6, 7, 8]), [0, 6, 6, -2]);
// MACD = ema(hızlı) - ema(yavaş)
{ const s = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5); const [m] = ta.macd(s, 12, 26, 9); const e1 = ta.ema(s, 12), e2 = ta.ema(s, 26); bekle("macd", m[59], e1[59] - e2[59]); }
// Bollinger: sabit seride bantlar ortada
{ const [b, u, l] = ta.bb(Array(30).fill(7), 20, 2); bekle("bb", [b[29], u[29], l[29]], [7, 7, 7]); }
console.log(`Elle bilinen örnekler: ${say - hata}/${say} doğru`);

// Gerçek veri
const d = JSON.parse(fs.readFileSync(process.argv[2]));
const m = { open: d.map(x => x.o), high: d.map(x => x.h), low: d.map(x => x.l), close: d.map(x => x.c), volume: d.map(x => x.v), time: d.map(x => x.t) };
const hlc3 = m.close.map((c, i) => (m.high[i] + m.low[i] + c) / 3);
const [dp, dm, adx] = ta.dmi(m, 14, 14), [st, yon] = ta.supertrend(m, 3, 10), [mc, sg, hs] = ta.macd(m.close, 12, 26, 9);
const gun = m.time.map((t, i) => i === 0 || Math.floor(t / 864e5) !== Math.floor(m.time[i - 1] / 864e5));
const sonuc = {
  sma20: ta.sma(m.close, 20), ema9: ta.ema(m.close, 9), rma14: ta.rma(m.close, 14), wma9: ta.wma(m.close, 9), stdev20: ta.stdev(m.close, 20),
  rsi14: ta.rsi(m.close, 14), atr14: ta.atr(m, 14), stoch14: ta.stoch(m.close, m.high, m.low, 14), cci20: ta.cci(hlc3, 20), mfi14: ta.mfi(hlc3, m.volume, 14),
  dmiArti: dp, dmiEksi: dm, adx, sar: ta.sar(m, 0.02, 0.02, 0.2), supertrend: st, stYon: yon, macd: mc, macdSinyal: sg, macdHist: hs,
  obv: ta.obv(m.close, m.volume), vwap: ta.vwap(hlc3, m.volume, gun, 1)[0], linreg20: ta.linreg(m.close, 20),
};
fs.writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(sonuc).map(([k, v]) => [k, v.map(x => (Number.isNaN(x) ? null : x))]))));
console.log("js tamam");
