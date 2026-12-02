// Stokastik (TradingView: "Stochastic")
export default {
  ad: "Stokastik", kisa: "Stoch", panel: "alt", kategori: "osilator",
  girdiler: { k: girdi.sayi(14, "%K uzunluğu", { min: 1 }), kYum: girdi.sayi(1, "%K düzeltme", { min: 1 }), d: girdi.sayi(3, "%D düzeltme", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const k = ta.sma(ta.stoch(mum.close, mum.high, mum.low, g.k), g.kYum), d = ta.sma(k, g.d);
    const u = ciz.yatay(80, { ad: "Üst bant", renk: "#787B86" }); ciz.yatay(50, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" }); const a = ciz.yatay(20, { ad: "Alt bant", renk: "#787B86" });
    ciz.dolgu(u, a, "rgba(33,150,243,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(k, { ad: "%K", renk: "#2962FF" }); ciz.cizgi(d, { ad: "%D", renk: "#FF6D00" });
  },
};
