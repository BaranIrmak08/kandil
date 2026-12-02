// Yön hareket endeksi (TradingView: "Directional Movement Index"), ta.dmi ile
export default {
  ad: "Yön hareket endeksi (DMI / ADX)", kisa: "DMI", panel: "alt", kategori: "trend",
  girdiler: { adx: girdi.sayi(14, "ADX düzeltme", { min: 1 }), di: girdi.sayi(14, "DI uzunluğu", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const [p, m, adx] = ta.dmi(mum, g.di, g.adx);
    ciz.cizgi(adx, { ad: "ADX", renk: "#F50057" }); ciz.cizgi(p, { ad: "+DI", renk: "#2962FF" }); ciz.cizgi(m, { ad: "−DI", renk: "#FF6D00" });
  },
};
