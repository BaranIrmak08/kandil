// Donchian kanalları (TradingView: "Donchian Channels")
export default {
  ad: "Donchian kanalları", kisa: "DC", panel: "ana", kategori: "volatilite",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk", { min: 1 }), kayma: girdi.sayi(0, "Kaydırma") },
  hesap({ g, mum, ta, ciz }) {
    const ust = ta.highest(mum.high, g.uzunluk), alt = ta.lowest(mum.low, g.uzunluk);
    ciz.cizgi(ust.map((u, i) => (u + alt[i]) / 2), { ad: "Temel", renk: "#FF6D00", kayma: g.kayma });
    const u = ciz.cizgi(ust, { ad: "Üst", renk: "#2962FF", kayma: g.kayma }), a = ciz.cizgi(alt, { ad: "Alt", renk: "#2962FF", kayma: g.kayma });
    ciz.dolgu(u, a, "rgba(33,150,243,0.05)", { ad: "Arkaplan" });
  },
};
