// İki ortalamanın kesişimi; kesişim noktalarında daire
export default {
  ad: "Hareketli ortalama kesişimi", kisa: "MA Cross", panel: "ana", kategori: "trend",
  girdiler: { kisa: girdi.sayi(9, "Kısa uzunluk", { min: 1 }), uzun: girdi.sayi(21, "Uzun uzunluk", { min: 1 }), tip: girdi.secim("SMA", ["SMA", "EMA", "WMA", "RMA", "HMA"], "Ortalama türü") },
  hesap({ g, mum, ta, ciz }) {
    const k = ta.ort(g.tip, mum.close, g.kisa), u = ta.ort(g.tip, mum.close, g.uzun);
    ciz.cizgi(k, { ad: "Kısa", renk: "#FF6D00" });
    ciz.cizgi(u, { ad: "Uzun", renk: "#43A047" });
    ciz.sekil(ta.cross(k, u), { ad: "Kesişim", sekil: "daire", konum: "fiyat", fiyat: k, renk: "#2962FF", boyut: "kucuk" });
    ciz.alarm(ta.crossover(k, u), "Kısa ortalama uzunu yukarı kesti");
    ciz.alarm(ta.crossunder(k, u), "Kısa ortalama uzunu aşağı kesti");
  },
};
