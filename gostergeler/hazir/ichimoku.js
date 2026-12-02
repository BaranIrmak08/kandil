// Ichimoku bulutu (TradingView: "Ichimoku Cloud"); öncü çizgiler ileriye, gecikmeli çizgi geriye kaydırılır
export default {
  ad: "Ichimoku bulutu", kisa: "Ichimoku", panel: "ana", kategori: "trend",
  girdiler: { donusum: girdi.sayi(9, "Dönüşüm çizgisi uzunluğu", { min: 1 }), temel: girdi.sayi(26, "Temel çizgi uzunluğu", { min: 1 }), oncuB: girdi.sayi(52, "Öncü aralık B uzunluğu", { min: 1 }), kayma: girdi.sayi(26, "Gecikmeli aralık kaydırması", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const orta = n => { const h = ta.highest(mum.high, n), l = ta.lowest(mum.low, n); return h.map((x, i) => (x + l[i]) / 2); };
    const don = orta(g.donusum), tem = orta(g.temel), a = don.map((x, i) => (x + tem[i]) / 2), b = orta(g.oncuB);
    ciz.cizgi(don, { ad: "Dönüşüm çizgisi", renk: "#2962FF" });
    ciz.cizgi(tem, { ad: "Temel çizgi", renk: "#B71C1C" });
    ciz.cizgi(mum.close, { ad: "Gecikmeli aralık", renk: "#43A047", kayma: -g.kayma + 1 });
    const p1 = ciz.cizgi(a, { ad: "Öncü aralık A", renk: "#A5D6A7", kayma: g.kayma - 1 }), p2 = ciz.cizgi(b, { ad: "Öncü aralık B", renk: "#EF9A9A", kayma: g.kayma - 1 });
    ciz.dolgu(p1, p2, a.map((x, i) => (x > b[i] ? "rgba(67,160,71,0.1)" : "rgba(244,67,54,0.1)")), { ad: "Bulut" });
  },
};
