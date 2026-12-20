// Teknik analiz kütüphanesi: Pine Script'teki ta.* fonksiyonlarının karşılıkları.
// Seri = sayı dizisi; Pine'daki "na" burada NaN. JavaScript'te NaN ile karşılaştırma Pine'daki gibi false döner.
// Kaynak: TradingView Pine v5/v6 başvuru kılavuzundaki tanımlar ve "Pine eşdeğeri" örnek kodları.

const NA = NaN;
export const na = v => v === undefined || v === null || Number.isNaN(v);
const tam = n => Math.max(1, Math.floor(n));
const bos = n => new Array(n).fill(NA);
const uzun = (...s) => Math.max(...s.filter(Array.isArray).map(x => x.length), 0);
const al = (x, i) => (Array.isArray(x) ? x[i] : x); // seri ya da sabit
export const seri = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ---------- Yardımcılar ----------
export function nz(s, yerine = 0) { return Array.isArray(s) ? s.map(v => (na(v) ? yerine : v)) : na(s) ? yerine : s; }
export function fixnan(s) { let son = NA; return s.map(v => (na(v) ? son : (son = v))); }
export function gecmis(s, n = 1) { return s.map((_, i) => (i - n >= 0 ? s[i - n] : NA)); } // s[n]
export function harita(f, ...seriler) { const n = uzun(...seriler); return seri(n, i => f(...seriler.map(x => al(x, i)), i)); }
export const topla = (a, b) => harita((x, y) => x + y, a, b);
export const cikar = (a, b) => harita((x, y) => x - y, a, b);
export const carp = (a, b) => harita((x, y) => x * y, a, b);
export const bol = (a, b) => harita((x, y) => x / y, a, b); // sıfıra bölme: Pine'daki gibi na
export const ortalamaDeger = (...s) => harita((...v) => v.reduce((t, x) => t + x, 0) / v.length, ...s); // math.avg
export const enBuyuk = (...s) => harita((...v) => (v.some(na) ? NA : Math.max(...v)), ...s);
export const enKucuk = (...s) => harita((...v) => (v.some(na) ? NA : Math.min(...v)), ...s);
export const mutlak = s => s.map(v => Math.abs(v));

// Pine'da bölme sonucu sonsuzsa na olur
const bolSonuc = (a, b) => { const r = a / b; return Number.isFinite(r) ? r : NA; };

// ---------- Ortalamalar ----------
// ta.sma: son n değerin ortalaması; pencerede na varsa na
export function sma(s, n) {
  n = tam(n); const o = bos(s.length); let t = 0, nanSay = 0;
  for (let i = 0; i < s.length; i++) {
    const v = s[i]; if (na(v)) nanSay++; else t += v;
    if (i >= n) { const c = s[i - n]; if (na(c)) nanSay--; else t -= c; }
    if (i >= n - 1 && nanSay === 0) o[i] = t / n;
  }
  // Uzun serilerde kayan toplam yuvarlama hatası birikmesin diye her 2000 adımda bir yeniden topla
  if (s.length > 2000) for (let i = n - 1; i < s.length; i += 2000) { let x = 0, bozuk = false; for (let j = i - n + 1; j <= i; j++) { if (na(s[j])) { bozuk = true; break; } x += s[j]; } if (!bozuk) o[i] = x / n; }
  return o;
}
// ta.ema: alfa = 2/(n+1); ilk değer ilk n geçerli değerin SMA'sı (TradingView yerleşik davranışı)
export function ema(s, n) { return ustel(s, tam(n), 2 / (tam(n) + 1)); }
// ta.rma: alfa = 1/n; ilk değer SMA (Pine kılavuzundaki pine_rma)
export function rma(s, n) { return ustel(s, tam(n), 1 / tam(n)); }
function ustel(s, n, alfa) {
  const o = bos(s.length); let e = NA, t = 0, say = 0;
  for (let i = 0; i < s.length; i++) {
    const v = s[i];
    if (na(v)) { if (na(e)) { t = 0; say = 0; } continue; }
    if (na(e)) { t += v; say++; if (say === n) { e = t / n; o[i] = e; } }
    else { e = alfa * v + (1 - alfa) * e; o[i] = e; }
  }
  return o;
}
// ta.wma: ağırlıklar n, n-1, ..., 1 (en yeni en ağır)
export function wma(s, n) {
  n = tam(n); const o = bos(s.length), b = n * (n + 1) / 2;
  for (let i = n - 1; i < s.length; i++) { let t = 0, bozuk = false; for (let j = 0; j < n; j++) { const v = s[i - j]; if (na(v)) { bozuk = true; break; } t += v * (n - j); } if (!bozuk) o[i] = t / b; }
  return o;
}
// ta.hma: wma(2*wma(n/2) - wma(n), floor(sqrt(n)))
export function hma(s, n) { n = tam(n); const a = wma(s, tam(n / 2)), b = wma(s, n); return wma(harita((x, y) => 2 * x - y, a, b), tam(Math.floor(Math.sqrt(n)))); }
// ta.vwma: sma(kaynak*hacim)/sma(hacim)
export function vwma(s, hacim, n) { return harita(bolSonuc, sma(carp(s, hacim), n), sma(hacim, n)); }
// ta.swma: 4 çubuk, ağırlıklar 1/6, 2/6, 2/6, 1/6
export function swma(s) { return s.map((_, i) => (i < 3 ? NA : s[i - 3] / 6 + s[i - 2] * 2 / 6 + s[i - 1] * 2 / 6 + s[i] / 6)); }
// ta.alma: Arnaud Legoux
// Pine'da merkez (m) varsayılan olarak aşağı yuvarlanmaz (floor=false)
export function alma(s, n, ofset = 0.85, sigma = 6, asagiYuvarla = false) {
  n = tam(n); const m = asagiYuvarla ? Math.floor(ofset * (n - 1)) : ofset * (n - 1), sd = n / sigma, o = bos(s.length);
  const w = seri(n, i => Math.exp(-((i - m) ** 2) / (2 * sd * sd))), ws = w.reduce((a, b) => a + b, 0);
  for (let i = n - 1; i < s.length; i++) { let t = 0, bozuk = false; for (let j = 0; j < n; j++) { const v = s[i - (n - 1 - j)]; if (na(v)) { bozuk = true; break; } t += v * w[j]; } if (!bozuk) o[i] = t / ws; }
  return o;
}
// Tür adına göre ortalama (göstergelerdeki "MA türü" girdisi için)
export function ort(tip, s, n, hacim) {
  switch (String(tip).toUpperCase()) {
    case "EMA": return ema(s, n); case "RMA": case "SMMA (RMA)": return rma(s, n); case "WMA": return wma(s, n);
    case "VWMA": return vwma(s, hacim, n); case "HMA": return hma(s, n); default: return sma(s, n);
  }
}

// ---------- Pencere istatistikleri ----------
// math.sum: pencerede na varsa na
// Penceredeki sıfır olmayan eleman sayılır: hepsi sıfırsa sonuç tam 0 (kayan toplamın yuvarlama artığı CMF'de uydurma değer üretiyordu, R16)
export function toplam(s, n) { n = tam(n); const o = bos(s.length); let t = 0, nanSay = 0, dolu = 0; for (let i = 0; i < s.length; i++) { if (na(s[i])) nanSay++; else { t += s[i]; if (s[i] !== 0) dolu++; } if (i >= n) { const c = s[i - n]; if (na(c)) nanSay--; else { t -= c; if (c !== 0) dolu--; } } if (!dolu) t = 0; if (i >= n - 1 && !nanSay) o[i] = t; } return o; }
// ta.cum: başlangıçtan beri toplam (na eklenmez)
export function cum(s) { let t = 0; return s.map(v => (t += na(v) ? 0 : v)); }
// ta.stdev (biased=true: n'ye böler, TradingView varsayılanı)
export function stdev(s, n, yanli = true) {
  n = tam(n); const m = sma(s, n);
  return m.map((mu, i) => { if (na(mu)) return NA; let t = 0; for (let j = 0; j < n; j++) t += (s[i - j] - mu) ** 2; return Math.sqrt(t / (yanli ? n : n - 1)); });
}
export function variance(s, n, yanli = true) { return stdev(s, n, yanli).map(v => v * v); }
// ta.dev: ortalamadan ortalama mutlak sapma
export function dev(s, n) { n = tam(n); const m = sma(s, n); return m.map((mu, i) => { if (na(mu)) return NA; let t = 0; for (let j = 0; j < n; j++) t += Math.abs(s[i - j] - mu); return t / n; }); }
// ta.highest / ta.lowest: son n çubuk (na'lar atlanır); ilk n-1 çubukta na
export function highest(s, n) { n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; let x = -Infinity; for (let j = i - n + 1; j <= i; j++) if (!na(s[j]) && s[j] > x) x = s[j]; return x === -Infinity ? NA : x; }); }
export function lowest(s, n) { n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; let x = Infinity; for (let j = i - n + 1; j <= i; j++) if (!na(s[j]) && s[j] < x) x = s[j]; return x === Infinity ? NA : x; }); }
// ta.highestbars / lowestbars: en yüksek/düşük değerin kaç çubuk önce olduğu (negatif)
export function highestbars(s, n) { n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; let x = -Infinity, k = NA; for (let j = i - n + 1; j <= i; j++) if (!na(s[j]) && s[j] >= x) { x = s[j]; k = j - i; } return k; }); }
export function lowestbars(s, n) { n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; let x = Infinity, k = NA; for (let j = i - n + 1; j <= i; j++) if (!na(s[j]) && s[j] <= x) { x = s[j]; k = j - i; } return k; }); }
// ta.median
export function median(s, n) { n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; const p = s.slice(i - n + 1, i + 1); if (p.some(na)) return NA; p.sort((a, b) => a - b); return n % 2 ? p[(n - 1) / 2] : (p[n / 2 - 1] + p[n / 2]) / 2; }); }
// ta.percentrank: önceki n değerden bugünkünden küçük ya da eşit olanların yüzdesi
export function percentrank(s, n) { n = tam(n); return s.map((v, i) => { if (i < n) return NA; let k = 0; for (let j = 1; j <= n; j++) if (s[i - j] <= v) k++; return 100 * k / n; }); }
// ta.correlation (Pearson)
export function correlation(a, b, n) {
  n = tam(n); return a.map((_, i) => { if (i < n - 1) return NA; let sa = 0, sb = 0; for (let j = 0; j < n; j++) { sa += a[i - j]; sb += b[i - j]; } const ma = sa / n, mb = sb / n; let c = 0, va = 0, vb = 0; for (let j = 0; j < n; j++) { const x = a[i - j] - ma, y = b[i - j] - mb; c += x * y; va += x * x; vb += y * y; } return bolSonuc(c, Math.sqrt(va * vb)); });
}
// ta.linreg: en küçük kareler doğrusu; değer = kesişim + eğim * (n - 1 - ofset)
export function linreg(s, n, ofset = 0) {
  n = tam(n); return s.map((_, i) => { if (i < n - 1) return NA; let sx = 0, sy = 0, sxy = 0, sxx = 0; for (let j = 0; j < n; j++) { const x = j, y = s[i - n + 1 + j]; if (na(y)) return NA; sx += x; sy += y; sxy += x * y; sxx += x * x; } const egim = (n * sxy - sx * sy) / (n * sxx - sx * sx), kes = (sy - egim * sx) / n; return kes + egim * (n - 1 - ofset); });
}

// ---------- Değişim ve fiyat ----------
export function change(s, n = 1) { n = tam(n); return s.map((v, i) => (i - n >= 0 ? v - s[i - n] : NA)); }  // tam(): negatif uzunluk geleceği okutuyordu (R25)
export const mom = change;
export function roc(s, n) { n = tam(n); return s.map((v, i) => (i - n >= 0 ? bolSonuc(100 * (v - s[i - n]), s[i - n]) : NA)); }
export function rising(s, n) { n = tam(n); return s.map((v, i) => { if (i < n) return false; for (let j = 1; j <= n; j++) if (!(v > s[i - j])) return false; return true; }); }
export function falling(s, n) { n = tam(n); return s.map((v, i) => { if (i < n) return false; for (let j = 1; j <= n; j++) if (!(v < s[i - j])) return false; return true; }); }
// ta.tr(handle_na): ilk çubukta handle_na=true ise yüksek-düşük, değilse na
export function tr(m, naIsle = false) {
  return m.high.map((h, i) => (i === 0 ? (naIsle ? h - m.low[0] : NA) : Math.max(h - m.low[i], Math.abs(h - m.close[i - 1]), Math.abs(m.low[i] - m.close[i - 1]))));
}
// ta.atr = ta.rma(ta.tr(true), n)
export function atr(m, n) { return rma(tr(m, true), n); }

// ---------- Osilatörler ----------
// ta.rsi: up = rma(max(change,0)), down = rma(-min(change,0)); down==0 → 100, up==0 → 0
export function rsi(s, n) {
  const d = change(s), up = rma(d.map(v => (na(v) ? NA : Math.max(v, 0))), n), dn = rma(d.map(v => (na(v) ? NA : -Math.min(v, 0))), n);
  return up.map((u, i) => (na(u) || na(dn[i]) ? NA : dn[i] === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / dn[i])));
}
// ta.stoch: 100 * (kaynak - lowest(düşük, n)) / (highest(yüksek, n) - lowest(düşük, n)); 0/0 → na
export function stoch(kaynak, yuksek, dusuk, n) { const H = highest(yuksek, n), L = lowest(dusuk, n); return kaynak.map((v, i) => bolSonuc(100 * (v - L[i]), H[i] - L[i])); }
// ta.cci: (kaynak - sma) / (0.015 * dev)
export function cci(s, n) { const m = sma(s, n), d = dev(s, n); return s.map((v, i) => bolSonuc(v - m[i], 0.015 * d[i])); }
// ta.mfi (Pine kılavuzundaki eşdeğer): değişim yoksa (na) karşılaştırma false sayılır
export function mfi(s, hacim, n) {
  const d = change(s);
  const ust = toplam(s.map((v, i) => hacim[i] * (d[i] <= 0 ? 0 : v)), n), alt = toplam(s.map((v, i) => hacim[i] * (d[i] >= 0 ? 0 : v)), n);
  return ust.map((u, i) => { const r = bolSonuc(u, alt[i]); return na(r) ? NA : 100 - 100 / (1 + r); });
}
// ta.obv = cum(sign(change(close)) * hacim)
export function obv(kapanis, hacim) { const d = change(kapanis); return cum(d.map((v, i) => (na(v) ? NA : Math.sign(v) * hacim[i]))); }
// ta.wpr (Williams %R)
export function wpr(m, n) { const H = highest(m.high, n), L = lowest(m.low, n); return m.close.map((c, i) => bolSonuc(100 * (c - H[i]), H[i] - L[i])); }
// ta.cmo
export function cmo(s, n) { const d = change(s), u = toplam(d.map(v => (v >= 0 ? v : 0)), n), a = toplam(d.map(v => (v >= 0 ? 0 : -v)), n); return u.map((x, i) => bolSonuc(100 * (x - a[i]), x + a[i])); }
// ta.tsi
export function tsi(s, kisa, uzun2) { const d = change(s), ds = ema(ema(d, uzun2), kisa), ad = ema(ema(mutlak(d), uzun2), kisa); return ds.map((x, i) => bolSonuc(x, ad[i])); }

// ---------- Bileşik göstergeler ----------
export function macd(s, hizli, yavas, sinyal) { const m = cikar(ema(s, hizli), ema(s, yavas)), sg = ema(m, sinyal); return [m, sg, cikar(m, sg)]; }
export function bb(s, n, carpan) { const b = sma(s, n), d = stdev(s, n); return [b, harita((x, y) => x + carpan * y, b, d), harita((x, y) => x - carpan * y, b, d)]; }
export function bbw(s, n, carpan) { const [b, u, l] = bb(s, n, carpan); return harita((x, y, z) => bolSonuc(y - z, x), b, u, l); }
// ta.kc: temel = ema(kaynak, n); aralık = ema(tr ya da yüksek-düşük, n)
export function kc(m, s, n, carpan, trKullan = true) { const b = ema(s, n), r = ema(trKullan ? tr(m, false) : cikar(m.high, m.low), n); return [b, harita((x, y) => x + y * carpan, b, r), harita((x, y) => x - y * carpan, b, r)]; }
export function kcw(m, s, n, carpan, trKullan = true) { const [b, u, l] = kc(m, s, n, carpan, trKullan); return harita((x, y, z) => bolSonuc(y - z, x), b, u, l); }
// ta.dmi (Pine kılavuzundaki eşdeğer)
export function dmi(m, diN, adxN) {
  const up = change(m.high), dn = change(m.low).map(v => -v);
  const pdm = up.map((u, i) => (na(u) ? NA : u > dn[i] && u > 0 ? u : 0)), mdm = dn.map((d, i) => (na(d) ? NA : d > up[i] && d > 0 ? d : 0));
  const trur = rma(tr(m, false), diN);
  const arti = fixnan(harita((a, t) => bolSonuc(100 * a, t), rma(pdm, diN), trur)), eksi = fixnan(harita((a, t) => bolSonuc(100 * a, t), rma(mdm, diN), trur));
  const adx = rma(arti.map((p, i) => { const t = p + eksi[i]; return Math.abs(p - eksi[i]) / (t === 0 ? 1 : t); }), adxN).map(v => 100 * v);
  return [arti, eksi, adx];
}
// ta.sar (Pine kılavuzundaki pine_sar ile adım adım aynı)
export function sar(m, bas, artis, enfazla) {
  const n = m.close.length, o = bos(n); let sonuc = NA, uc = NA, hiz = NA, altinda = false;
  for (let i = 0; i < n; i++) {
    let ilkTrend = false;
    if (i === 0) continue;
    if (i === 1) {
      if (m.close[1] > m.close[0]) { altinda = true; uc = m.high[1]; sonuc = m.low[0]; } else { altinda = false; uc = m.low[1]; sonuc = m.high[0]; }
      ilkTrend = true; hiz = bas;
    }
    sonuc = sonuc + hiz * (uc - sonuc);
    if (altinda) { if (sonuc > m.low[i]) { ilkTrend = true; altinda = false; sonuc = Math.max(m.high[i], uc); uc = m.low[i]; hiz = bas; } }
    else if (sonuc < m.high[i]) { ilkTrend = true; altinda = true; sonuc = Math.min(m.low[i], uc); uc = m.high[i]; hiz = bas; }
    if (!ilkTrend) {
      if (altinda) { if (m.high[i] > uc) { uc = m.high[i]; hiz = Math.min(hiz + artis, enfazla); } }
      else if (m.low[i] < uc) { uc = m.low[i]; hiz = Math.min(hiz + artis, enfazla); }
    }
    if (altinda) { sonuc = Math.min(sonuc, m.low[i - 1]); if (i > 1) sonuc = Math.min(sonuc, m.low[i - 2]); }
    else { sonuc = Math.max(sonuc, m.high[i - 1]); if (i > 1) sonuc = Math.max(sonuc, m.high[i - 2]); }
    o[i] = sonuc;
  }
  return o;
}
// ta.supertrend (Pine kılavuzundaki pine_supertrend): [değer, yön]; yön -1 = yükseliş, 1 = düşüş
export function supertrend(m, carpan, atrN) {
  const a = atr(m, atrN), n = m.close.length, st = bos(n), yon = bos(n);
  let oncekiAlt = NA, oncekiUst = NA, oncekiSt = NA;
  for (let i = 0; i < n; i++) {
    const kaynak = (m.high[i] + m.low[i]) / 2;
    let ust = kaynak + carpan * a[i], alt = kaynak - carpan * a[i];
    const pAlt = na(oncekiAlt) ? 0 : oncekiAlt, pUst = na(oncekiUst) ? 0 : oncekiUst, kOnceki = i > 0 ? m.close[i - 1] : NA;
    alt = alt > pAlt || kOnceki < pAlt ? alt : pAlt;
    ust = ust < pUst || kOnceki > pUst ? ust : pUst;
    let y;
    if (i === 0 || na(a[i - 1])) y = 1;
    else if (oncekiSt === pUst) y = m.close[i] > ust ? -1 : 1;
    else y = m.close[i] < alt ? 1 : -1;
    const s = y === -1 ? alt : ust;
    // ATR henüz yokken Pine kodu 0 üretir; TradingView grafikte orada çizgi göstermez → na
    st[i] = na(a[i]) ? NA : s; yon[i] = na(a[i]) ? NA : y;
    oncekiAlt = alt; oncekiUst = ust; oncekiSt = s;
  }
  return [st, yon];
}
// ta.vwap: çapa (yeni dönem başlangıcı) true olduğunda sıfırlanır. [vwap, üst, alt]
export function vwap(kaynak, hacim, capa, carpan = 1) {
  let pv = 0, v = 0, pv2 = 0; const w = bos(kaynak.length), u = bos(kaynak.length), l = bos(kaynak.length);
  for (let i = 0; i < kaynak.length; i++) {
    if (i === 0 || al(capa, i)) { pv = 0; v = 0; pv2 = 0; }
    const h = hacim[i] || 0, s = kaynak[i]; pv += s * h; v += h; pv2 += s * s * h;
    if (v > 0) { const x = pv / v, sd = Math.sqrt(Math.max(0, pv2 / v - x * x)); w[i] = x; u[i] = x + sd * carpan; l[i] = x - sd * carpan; }
  }
  return [w, u, l];
}

// ---------- Koşullar ----------
export function crossover(a, b) { const n = uzun(a, b); return seri(n, i => i > 0 && al(a, i) > al(b, i) && al(a, i - 1) <= al(b, i - 1)); }
export function crossunder(a, b) { const n = uzun(a, b); return seri(n, i => i > 0 && al(a, i) < al(b, i) && al(a, i - 1) >= al(b, i - 1)); }
export function cross(a, b) { const x = crossover(a, b), y = crossunder(a, b); return x.map((v, i) => v || y[i]); }
// ta.barssince: koşulun en son doğru olmasından bu yana geçen çubuk
export function barssince(k) { let son = -1; return k.map((v, i) => { if (v) son = i; return son < 0 ? NA : i - son; }); }
// ta.valuewhen: koşulun n'inci son doğru olduğu çubuktaki kaynak değeri
export function valuewhen(k, s, sira = 0) { const yerler = []; return k.map((v, i) => { if (v) yerler.push(i); const j = yerler[yerler.length - 1 - sira]; return j == null ? NA : al(s, j); }); }
// ta.pivothigh / pivotlow: pivot, sağdaki n çubuk tamamlanınca (i'de) bildirilir; değer i - sag çubuğundaki değer
// Eşitlik kuralı: pivot, iki yandaki bütün çubuklardan kesin olarak büyük (küçük) olmalı
export function pivothigh(s, sol, sag) {
  return s.map((_, i) => { const p = i - sag; if (p - sol < 0) return NA; const v = s[p]; if (na(v)) return NA; for (let j = p - sol; j <= p + sag; j++) if (j !== p && !(s[j] < v)) return NA; return v; });
}
export function pivotlow(s, sol, sag) {
  return s.map((_, i) => { const p = i - sag; if (p - sol < 0) return NA; const v = s[p]; if (na(v)) return NA; for (let j = p - sol; j <= p + sag; j++) if (j !== p && !(s[j] > v)) return NA; return v; });
}

// Hepsi tek nesnede (göstergelere "ta" olarak verilir)
export const ta = {
  na, nz, fixnan, gecmis, harita, topla, cikar, carp, bol, ortalamaDeger, enBuyuk, enKucuk, mutlak, seri,
  sma, ema, rma, wma, hma, vwma, swma, alma, ort, toplam, sum: toplam, cum, stdev, variance, dev, highest, lowest, highestbars, lowestbars, median, percentrank, correlation, linreg,
  change, mom, roc, rising, falling, tr, atr, rsi, stoch, cci, mfi, obv, wpr, cmo, tsi, macd, bb, bbw, kc, kcw, dmi, sar, supertrend, vwap,
  crossover, crossunder, cross, barssince, valuewhen, pivothigh, pivotlow,
};
