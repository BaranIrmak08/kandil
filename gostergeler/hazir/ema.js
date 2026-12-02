// Üstel hareketli ortalama (TradingView: "Moving Average Exponential")
export default {
  ad: "Üstel hareketli ortalama (EMA)", kisa: "EMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.ema(g.kaynak, g.uzunluk), { ad: "EMA", renk: "#2962FF", kayma: g.kayma }); },
};
