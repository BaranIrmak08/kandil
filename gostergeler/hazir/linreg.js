export default {
  ad: "Doğrusal regresyon eğrisi", kisa: "LSMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(25, "Uzunluk", { min: 1 }), ofset: girdi.sayi(0, "Ofset"), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.linreg(g.kaynak, g.uzunluk, g.ofset), { ad: "LSMA", renk: "#2962FF" }); },
};
