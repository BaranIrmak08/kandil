export default {
  ad: "Değişim oranı (ROC)", kisa: "ROC", panel: "alt", kategori: "osilator",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.yatay(0, { ad: "Sıfır", renk: "#787B86" }); ciz.cizgi(ta.roc(g.kaynak, g.uzunluk), { ad: "ROC", renk: "#2962FF" }); },
};
