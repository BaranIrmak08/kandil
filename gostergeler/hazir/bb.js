// Bollinger bantları (TradingView: "Bollinger Bands")
export default {
  ad: "Bollinger bantları", kisa: "BB", panel: "ana", kategori: "volatilite",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), tip: girdi.secim("SMA", ["SMA", "EMA", "SMMA (RMA)", "WMA", "VWMA"], "Temel MA türü"), kaynak: girdi.kaynak("close"), carpan: girdi.ondalik(2, "StdSapma", { min: 0.001 }), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, mum, ta, ciz }) {
    const temel = ta.ort(g.tip, g.kaynak, g.uzunluk, mum.volume), sd = ta.stdev(g.kaynak, g.uzunluk);
    ciz.cizgi(temel, { ad: "Temel", renk: "#FF6D00", kayma: g.kayma });
    const u = ciz.cizgi(temel.map((b, i) => b + g.carpan * sd[i]), { ad: "Üst", renk: "#2962FF", kayma: g.kayma });
    const a = ciz.cizgi(temel.map((b, i) => b - g.carpan * sd[i]), { ad: "Alt", renk: "#2962FF", kayma: g.kayma });
    ciz.dolgu(u, a, "rgba(33,150,243,0.05)", { ad: "Arkaplan" });
  },
};
