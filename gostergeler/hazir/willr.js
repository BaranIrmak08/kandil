// Williams %R (TradingView: "Williams Percent Range")
export default {
  ad: "Williams %R", kisa: "%R", panel: "alt", kategori: "osilator",
  girdiler: { uzunluk: girdi.sayi(14, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, mum, ta, ciz }) {
    const H = ta.highest(mum.high, g.uzunluk), L = ta.lowest(mum.low, g.uzunluk), r = g.kaynak.map((c, i) => 100 * (c - H[i]) / (H[i] - L[i]));
    const u = ciz.yatay(-20, { ad: "Üst bant", renk: "#787B86" }); ciz.yatay(-50, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" }); const a = ciz.yatay(-80, { ad: "Alt bant", renk: "#787B86" });
    ciz.dolgu(u, a, "rgba(126,87,194,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(r, { ad: "%R", renk: "#7E57C2" });
  },
};
