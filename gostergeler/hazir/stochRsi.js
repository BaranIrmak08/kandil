// Stokastik RSI (TradingView: "Stochastic RSI")
export default {
  ad: "Stokastik RSI", kisa: "Stoch RSI", panel: "alt", kategori: "osilator",
  girdiler: { k: girdi.sayi(3, "K", { min: 1 }), d: girdi.sayi(3, "D", { min: 1 }), rsi: girdi.sayi(14, "RSI uzunluğu", { min: 1 }), stoch: girdi.sayi(14, "Stokastik uzunluğu", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) {
    const r = ta.rsi(g.kaynak, g.rsi), k = ta.sma(ta.stoch(r, r, r, g.stoch), g.k), d = ta.sma(k, g.d);
    const u = ciz.yatay(80, { ad: "Üst bant", renk: "#787B86" }); ciz.yatay(50, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" }); const a = ciz.yatay(20, { ad: "Alt bant", renk: "#787B86" });
    ciz.dolgu(u, a, "rgba(33,150,243,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(k, { ad: "K", renk: "#2962FF" }); ciz.cizgi(d, { ad: "D", renk: "#FF6D00" });
  },
};
