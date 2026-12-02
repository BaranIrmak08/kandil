export default {
  ad: "Standart sapma", kisa: "StDev", panel: "alt", kategori: "volatilite", hassasiyet: "fiyat",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.stdev(g.kaynak, g.uzunluk), { ad: "StDev", renk: "#2962FF" }); },
};
