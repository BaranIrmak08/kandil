// Bollinger bant genişliği: (üst - alt) / temel
export default {
  ad: "Bollinger bant genişliği", kisa: "BBW", panel: "alt", kategori: "volatilite", hassasiyet: 4,
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), carpan: girdi.ondalik(2, "StdSapma") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.bbw(g.kaynak, g.uzunluk, g.carpan), { ad: "BBW", renk: "#2962FF" }); },
};
