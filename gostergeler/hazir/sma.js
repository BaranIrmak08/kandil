// Hareketli ortalama (TradingView: "Moving Average Simple")
export default {
  ad: "Hareketli ortalama (SMA)", kisa: "MA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.sma(g.kaynak, g.uzunluk), { ad: "MA", renk: "#2962FF", kayma: g.kayma }); },
};
