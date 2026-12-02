// Emtia kanal endeksi (TradingView: "Commodity Channel Index")
export default {
  ad: "Emtia kanal endeksi (CCI)", kisa: "CCI", panel: "alt", kategori: "osilator",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("hlc3"), maTip: girdi.secim("Yok", ["Yok", "SMA", "EMA", "SMMA (RMA)", "WMA"], "MA türü"), maUzunluk: girdi.sayi(14, "MA uzunluğu", { min: 1 }) },
  hesap({ g, ta, ciz }) {
    const c = ta.cci(g.kaynak, g.uzunluk);
    const u = ciz.yatay(100, { ad: "Üst bant", renk: "#787B86" }); ciz.yatay(0, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" }); const a = ciz.yatay(-100, { ad: "Alt bant", renk: "#787B86" });
    ciz.dolgu(u, a, "rgba(33,150,243,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(c, { ad: "CCI", renk: "#2962FF" });
    if (g.maTip !== "Yok") ciz.cizgi(ta.ort(g.maTip, c, g.maUzunluk), { ad: "CCI tabanlı MA", renk: "#FFEB3B" });
  },
};
