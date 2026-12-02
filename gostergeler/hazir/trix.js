export default {
  ad: "TRIX", kisa: "TRIX", panel: "alt", kategori: "osilator", hassasiyet: 3,
  girdiler: { uzunluk: girdi.sayi(18, "Uzunluk", { min: 1 }) },
  hesap({ g, mum, ta, ciz }) {
    const e = ta.ema(ta.ema(ta.ema(mum.close.map(Math.log), g.uzunluk), g.uzunluk), g.uzunluk);
    ciz.yatay(0, { ad: "Sıfır", renk: "#787B86" });
    ciz.cizgi(ta.change(e).map(v => 10000 * v), { ad: "TRIX", renk: "#F44336" });
  },
};
