// Ortalama gerçek aralık (TradingView: "Average True Range")
export default {
  ad: "Ortalama gerçek aralık (ATR)", kisa: "ATR", panel: "alt", kategori: "volatilite", hassasiyet: "fiyat",
  girdiler: { uzunluk: girdi.sayi(14, "Uzunluk", { min: 1 }), tip: girdi.secim("RMA", ["RMA", "SMA", "EMA", "WMA"], "Düzeltme") },
  hesap({ g, mum, ta, ciz }) { ciz.cizgi(ta.ort(g.tip, ta.tr(mum, true), g.uzunluk), { ad: "ATR", renk: "#B71C1C" }); },
};
