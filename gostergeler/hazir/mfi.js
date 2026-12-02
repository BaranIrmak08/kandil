// Para akışı endeksi (TradingView: "Money Flow Index"), ta.mfi(hlc3)
export default {
  ad: "Para akışı endeksi (MFI)", kisa: "MFI", panel: "alt", kategori: "hacim",
  girdiler: { uzunluk: girdi.sayi(14, "Uzunluk", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const u = ciz.yatay(80, { ad: "Aşırı alım", renk: "#787B86" }); ciz.yatay(50, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" }); const a = ciz.yatay(20, { ad: "Aşırı satım", renk: "#787B86" });
    ciz.dolgu(u, a, "rgba(126,87,194,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(ta.mfi(mum.hlc3, mum.volume, g.uzunluk), { ad: "MF", renk: "#7E57C2" });
  },
};
