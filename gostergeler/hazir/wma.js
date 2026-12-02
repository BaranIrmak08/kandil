export default {
  ad: "Ağırlıklı hareketli ortalama (WMA)", kisa: "WMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(9, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.wma(g.kaynak, g.uzunluk), { ad: "WMA", renk: "#2962FF", kayma: g.kayma }); },
};
