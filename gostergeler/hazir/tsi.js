// Gerçek güç endeksi (TradingView: "True Strength Index")
export default {
  ad: "Gerçek güç endeksi (TSI)", kisa: "TSI", panel: "alt", kategori: "osilator", hassasiyet: 2,
  girdiler: { uzun: girdi.sayi(25, "Uzun uzunluk", { min: 1 }), kisa: girdi.sayi(13, "Kısa uzunluk", { min: 1 }), sinyal: girdi.sayi(13, "Sinyal uzunluğu", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const t = ta.tsi(mum.close, g.kisa, g.uzun).map(v => 100 * v); // TradingView göstergesi 100 ile çarpar (ta.tsi -1..1 verir)
    ciz.yatay(0, { ad: "Sıfır", renk: "#787B86" });
    ciz.cizgi(t, { ad: "True Strength Index", renk: "#2962FF" }); ciz.cizgi(ta.ema(t, g.sinyal), { ad: "Sinyal", renk: "#E91E63" });
  },
};
