export default {
  ad: "Arnaud Legoux hareketli ortalama (ALMA)", kisa: "ALMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(9, "Pencere boyutu", { min: 1 }), ofset: girdi.ondalik(0.85, "Ofset", { adim: 0.01 }), sigma: girdi.ondalik(6, "Sigma"), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.alma(g.kaynak, g.uzunluk, g.ofset, g.sigma), { ad: "ALMA", renk: "#2962FF" }); },
};
