export default {
  ad: "Hacim ağırlıklı hareketli ortalama (VWMA)", kisa: "VWMA", panel: "ana", kategori: "trend",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close"), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, mum, ta, ciz }) { ciz.cizgi(ta.vwma(g.kaynak, mum.volume, g.uzunluk), { ad: "VWMA", renk: "#2962FF", kayma: g.kayma }); },
};
