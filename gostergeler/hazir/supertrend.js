// Supertrend (TradingView: "Supertrend"), ta.supertrend ile
export default {
  ad: "Supertrend", kisa: "Supertrend", panel: "ana", kategori: "trend",
  girdiler: { atr: girdi.sayi(10, "ATR uzunluğu", { min: 1 }), carpan: girdi.ondalik(3, "Çarpan", { adim: 0.01 }) },
  hesap({ g, mum, ta, ciz }) {
    const [st, yon] = ta.supertrend(mum, g.carpan, g.atr);
    const govde = ciz.cizgi(mum.open.map((o, i) => (o + mum.close[i]) / 2), { ad: "Gövde ortası", gorunmez: true, goster: false, olcekDisi: true });
    const yuk = ciz.cizgi(st.map((v, i) => (yon[i] < 0 ? v : NaN)), { ad: "Yükseliş", renk: "#4CAF50", stil: "cizgiKirik" });
    const dus = ciz.cizgi(st.map((v, i) => (yon[i] > 0 ? v : NaN)), { ad: "Düşüş", renk: "#FF5252", stil: "cizgiKirik" });
    ciz.dolgu(govde, yuk, "rgba(76,175,80,0.1)", { ad: "Yükseliş dolgusu" });
    ciz.dolgu(govde, dus, "rgba(255,82,82,0.1)", { ad: "Düşüş dolgusu" });
    ciz.alarm(yon.map((y, i) => i > 0 && y < 0 && yon[i - 1] > 0), "Supertrend yükselişe döndü");
    ciz.alarm(yon.map((y, i) => i > 0 && y > 0 && yon[i - 1] < 0), "Supertrend düşüşe döndü");
  },
};
