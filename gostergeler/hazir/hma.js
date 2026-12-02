export default {
  ad: "Hull hareketli ortalama (HMA)", kisa: "HMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.hma(g.kaynak, g.uzunluk), { ad: "HMA", renk: "#2962FF" }); },
};
