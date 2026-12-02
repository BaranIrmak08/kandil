// Parabolik SAR (TradingView: "Parabolic SAR"), ta.sar ile
export default {
  ad: "Parabolik SAR", kisa: "SAR", panel: "ana", kategori: "trend",
  girdiler: { bas: girdi.ondalik(0.02, "Başlangıç", { adim: 0.01 }), artis: girdi.ondalik(0.02, "Artış", { adim: 0.01 }), enfazla: girdi.ondalik(0.2, "En fazla", { adim: 0.01 }) },
  hesap({ g, mum, ta, ciz }) { ciz.cizgi(ta.sar(mum, g.bas, g.artis, g.enfazla), { ad: "ParabolicSAR", renk: "#2962FF", stil: "arti" }); },
};
