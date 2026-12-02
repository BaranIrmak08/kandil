export default {
  ad: "Chande momentum osilatörü (CMO)", kisa: "ChandeMO", panel: "alt", kategori: "osilator",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.yatay(0, { ad: "Sıfır", renk: "#787B86" }); ciz.cizgi(ta.cmo(g.kaynak, g.uzunluk), { ad: "ChandeMO", renk: "#2962FF" }); },
};
