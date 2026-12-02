// MACD (TradingView: "MACD"); histogram renkleri TradingView'daki dört renk kuralıyla
export default {
  ad: "MACD", kisa: "MACD", panel: "alt", kategori: "osilator", hassasiyet: "fiyat",
  girdiler: { hizli: girdi.sayi(12, "Hızlı uzunluk", { min: 1 }), yavas: girdi.sayi(26, "Yavaş uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), sinyal: girdi.sayi(9, "Sinyal düzeltme", { min: 1 }),
    osTip: girdi.secim("EMA", ["SMA", "EMA"], "Osilatör MA türü"), sinTip: girdi.secim("EMA", ["SMA", "EMA"], "Sinyal MA türü") },
  hesap({ g, ta, ciz }) {
    const f = g.osTip === "SMA" ? ta.sma(g.kaynak, g.hizli) : ta.ema(g.kaynak, g.hizli), s = g.osTip === "SMA" ? ta.sma(g.kaynak, g.yavas) : ta.ema(g.kaynak, g.yavas);
    const m = f.map((x, i) => x - s[i]), sg = g.sinTip === "SMA" ? ta.sma(m, g.sinyal) : ta.ema(m, g.sinyal), h = m.map((x, i) => x - sg[i]);
    ciz.yatay(0, { ad: "Sıfır çizgisi", renk: "rgba(120,123,134,0.5)", cizgiStil: "duz" });
    ciz.cizgi(h, { ad: "Histogram", stil: "sutun", renk: h.map((v, i) => (v >= 0 ? (h[i - 1] < v ? "#26A69A" : "#B2DFDB") : (h[i - 1] < v ? "#FFCDD2" : "#FF5252"))) });
    ciz.cizgi(m, { ad: "MACD", renk: "#2962FF" });
    ciz.cizgi(sg, { ad: "Sinyal", renk: "#FF6D00" });
    ciz.alarm(h.map((v, i) => i > 0 && v >= 0 && h[i - 1] < 0), "MACD histogramı pozitife döndü");
    ciz.alarm(h.map((v, i) => i > 0 && v < 0 && h[i - 1] >= 0), "MACD histogramı negatife döndü");
  },
};
