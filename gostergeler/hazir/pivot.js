// Pivot noktaları (TradingView: "Pivot Points Standard")
const ADLAR = ["P", "R1", "S1", "R2", "S2", "R3", "S3", "R4", "S4", "R5", "S5"];
function seviyeler(tip, H, L, C, O) {
  const P = (H + L + C) / 3, R = H - L, x = {};
  if (tip === "Traditional") Object.assign(x, { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + R, S2: P - R, R3: P * 2 + (H - 2 * L), S3: P * 2 - (2 * H - L), R4: P * 3 + (H - 3 * L), S4: P * 3 - (3 * H - L), R5: P * 4 + (H - 4 * L), S5: P * 4 - (4 * H - L) });
  else if (tip === "Fibonacci") Object.assign(x, { P, R1: P + 0.382 * R, S1: P - 0.382 * R, R2: P + 0.618 * R, S2: P - 0.618 * R, R3: P + R, S3: P - R });
  else if (tip === "Woodie") { const Pw = (H + L + 2 * O) / 4; Object.assign(x, { P: Pw, R1: 2 * Pw - L, S1: 2 * Pw - H, R2: Pw + R, S2: Pw - R, R3: H + 2 * (Pw - L), S3: L - 2 * (H - Pw) }); x.R4 = x.R3 + R; x.S4 = x.S3 - R; }
  else if (tip === "Classic") Object.assign(x, { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + R, S2: P - R, R3: P + 2 * R, S3: P - 2 * R, R4: P + 3 * R, S4: P - 3 * R });
  else if (tip === "Camarilla") { const k = 1.1 * R; Object.assign(x, { P, R1: C + k / 12, S1: C - k / 12, R2: C + k / 6, S2: C - k / 6, R3: C + k / 4, S3: C - k / 4, R4: C + k / 2, S4: C - k / 2 }); x.R5 = (H / L) * C; x.S5 = C - (x.R5 - C); }
  return x;
}
export default {
  ad: "Pivot noktaları (standart)", kisa: "Pivots", panel: "ana", kategori: "trend",
  girdiler: { tip: girdi.secim("Traditional", ["Traditional", "Fibonacci", "Woodie", "Classic", "Camarilla"], "Tür"),
    donem: girdi.secim("auto", [["auto", "Otomatik"], ["gun", "Günlük"], ["hafta", "Haftalık"], ["ay", "Aylık"]], "Pivot zaman dilimi"),
    geri: girdi.sayi(15, "Geriye dönük pivot sayısı", { min: 1 }), etiket: girdi.onay(true, "Etiketleri göster"), fiyat: girdi.onay(true, "Fiyatları göster"), renk: girdi.renk("#FB8C00", "Renk") },
  async hesap({ g, mum, ciz, seans, tf, bicim, veri, sembol }) {
    const donem = g.donem !== "auto" ? g.donem : tf.ms <= 15 * 6e4 ? "gun" : tf.ms < 864e5 ? "hafta" : "ay";
    const bas = seans[donem], parcalar = [];
    for (let i = 0; i < mum.n; i++) {
      if (bas[i]) parcalar.push({ bas: i, H: -Infinity, L: Infinity, O: mum.open[i] });
      const p = parcalar.at(-1); p.H = Math.max(p.H, mum.high[i]); p.L = Math.min(p.L, mum.low[i]); p.C = mum.close[i]; p.son = i;
    }
    // Önceki dönemin yüksek/düşük/kapanışı üst zaman diliminin tam mumundan: 1dk grafikte 1000 mum 16,7 saat olduğu için
    // "dün" yalnızca son saatlerinden hesaplanıyordu (R17). Alınamazsa yalnızca tam olan dönemler kullanılır.
    let ust = null;
    try { ust = await veri.sembol(sembol.ad, { gun: "1d", hafta: "1w", ay: "1M" }[donem]); } catch {}
    for (let k = Math.max(ust ? 1 : 2, parcalar.length - g.geri); k < parcalar.length; k++) {
      const p = parcalar[k], onceki = parcalar[k - 1];
      const u = ust && [ust.high[p.bas], ust.low[p.bas], ust.close[p.bas]].every(Number.isFinite) && ust.time[p.bas] < mum.time[p.bas] ? { H: ust.high[p.bas], L: ust.low[p.bas], C: ust.close[p.bas] } : null;
      if (!u && k < 2) continue;  // ilk (yarım olabilen) dönem önceki sayılmaz
      const sv = seviyeler(g.tip, u ? u.H : onceki.H, u ? u.L : onceki.L, u ? u.C : onceki.C, p.O);
      const bitis = k === parcalar.length - 1 ? p.bas + Math.max(p.son - p.bas, onceki.son - onceki.bas) : p.son + 1;
      for (const ad of ADLAR) {
        if (sv[ad] == null) continue;
        ciz.cizgiNesnesi({ x1: p.bas, y1: sv[ad], x2: bitis, y2: sv[ad], renk: g.renk, kalinlik: 1 });
        if (g.etiket || g.fiyat) ciz.etiket({ i: p.bas, fiyat: sv[ad], yazi: `${g.etiket ? ad : ""}${g.etiket && g.fiyat ? " " : ""}${g.fiyat ? "(" + bicim(sv[ad]) + ")" : ""}`, stil: "sol", renk: null, yaziRenk: g.renk, boyut: 11 });
      }
    }
  },
};
