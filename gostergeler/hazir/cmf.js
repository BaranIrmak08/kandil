// Chaikin para akışı (TradingView: "Chaikin Money Flow")
export default {
  ad: "Chaikin para akışı (CMF)", kisa: "CMF", panel: "alt", kategori: "hacim", hassasiyet: 3,
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const ad = mum.close.map((c, i) => { const h = mum.high[i], l = mum.low[i]; return (c === h && c === l) || h === l ? 0 : ((2 * c - l - h) / (h - l)) * mum.volume[i]; });
    const pay = ta.toplam(ad, g.uzunluk), payda = ta.toplam(mum.volume, g.uzunluk);
    ciz.yatay(0, { ad: "Sıfır", renk: "#787B86" });
    ciz.cizgi(pay.map((x, i) => (payda[i] ? x / payda[i] : NaN)), { ad: "MF", renk: "#43A047" });  // hacimsiz pencere: değer yok (R16)
  },
};
