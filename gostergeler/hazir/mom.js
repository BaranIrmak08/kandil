export default {
  ad: "Momentum", kisa: "Mom", panel: "alt", kategori: "osilator", hassasiyet: "fiyat",
  girdiler: { uzunluk: girdi.sayi(10, "Uzunluk", { min: 1 }), kaynak: girdi.kaynak("close") },
  hesap({ g, ta, ciz }) { ciz.cizgi(ta.mom(g.kaynak, g.uzunluk), { ad: "Momentum", renk: "#2962FF" }); },
};
