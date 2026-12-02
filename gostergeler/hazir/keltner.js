// Keltner kanalları (TradingView: "Keltner Channels")
export default {
  ad: "Keltner kanalları", kisa: "KC", panel: "ana", kategori: "volatilite",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), carpan: girdi.ondalik(2, "Çarpan"), kaynak: girdi.kaynak("close"), ustel: girdi.onay(true, "Üstel ortalama kullan"),
    bant: girdi.secim("Average True Range", [["Average True Range", "Ortalama gerçek aralık"], ["True Range", "Gerçek aralık"], ["Range", "Aralık"]], "Bant stili"), atrUzunluk: girdi.sayi(10, "ATR uzunluğu", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const ort = g.ustel ? ta.ema(g.kaynak, g.uzunluk) : ta.sma(g.kaynak, g.uzunluk);
    const aralik = g.bant === "True Range" ? ta.tr(mum, true) : g.bant === "Average True Range" ? ta.atr(mum, g.atrUzunluk) : ta.rma(mum.high.map((h, i) => h - mum.low[i]), g.uzunluk);
    const u = ciz.cizgi(ort.map((m, i) => m + aralik[i] * g.carpan), { ad: "Üst", renk: "#2962FF" });
    ciz.cizgi(ort, { ad: "Temel", renk: "#2962FF" });
    const a = ciz.cizgi(ort.map((m, i) => m - aralik[i] * g.carpan), { ad: "Alt", renk: "#2962FF" });
    ciz.dolgu(u, a, "rgba(33,150,243,0.05)", { ad: "Arkaplan" });
  },
};
