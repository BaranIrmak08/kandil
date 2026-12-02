// Göreceli güç endeksi (TradingView: "Relative Strength Index")
export default {
  ad: "Göreceli güç endeksi (RSI)", kisa: "RSI", panel: "alt", kategori: "osilator",
  girdiler: { uzunluk: girdi.sayi(14, "RSI uzunluğu", { min: 1 }), kaynak: girdi.kaynak("close"),
    maTip: girdi.secim("Yok", ["Yok", "SMA", "SMA + Bollinger Bands", "EMA", "SMMA (RMA)", "WMA", "VWMA"], "MA türü"), maUzunluk: girdi.sayi(14, "MA uzunluğu", { min: 1 }), bbCarpan: girdi.ondalik(2, "BB StdSapma") },
  hesap({ g, mum, ta, ciz }) {
    const r = ta.rsi(g.kaynak, g.uzunluk);
    const ust = ciz.yatay(70, { ad: "Üst bant", renk: "#787B86" });
    ciz.yatay(50, { ad: "Orta bant", renk: "rgba(120,123,134,0.5)" });
    const alt = ciz.yatay(30, { ad: "Alt bant", renk: "#787B86" });
    ciz.dolgu(ust, alt, "rgba(126,87,194,0.1)", { ad: "Arkaplan" });
    ciz.cizgi(r, { ad: "RSI", renk: "#7E57C2" });
    if (g.maTip !== "Yok") {
      const tip = g.maTip === "SMA + Bollinger Bands" ? "SMA" : g.maTip, ma = ta.ort(tip, r, g.maUzunluk, mum.volume);
      ciz.cizgi(ma, { ad: "RSI tabanlı MA", renk: "#FFEB3B" });
      if (g.maTip === "SMA + Bollinger Bands") {
        const sd = ta.stdev(r, g.maUzunluk);
        const u = ciz.cizgi(ma.map((m, i) => m + sd[i] * g.bbCarpan), { ad: "Üst Bollinger", renk: "#4CAF50" }), a = ciz.cizgi(ma.map((m, i) => m - sd[i] * g.bbCarpan), { ad: "Alt Bollinger", renk: "#4CAF50" });
        ciz.dolgu(u, a, "rgba(76,175,80,0.1)", { ad: "Bollinger dolgusu" });
      }
    }
    ciz.alarm(ta.crossover(r, 70), "RSI 70'i yukarı kesti"); ciz.alarm(ta.crossunder(r, 30), "RSI 30'u aşağı kesti");
  },
};
