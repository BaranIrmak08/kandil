// Hacim (TradingView: "Volume"); mumların altında kendi ölçeğinde
export default {
  ad: "Hacim", kisa: "Hacim", panel: "ana_ayri", olcekYuzde: 22, kategori: "hacim", hassasiyet: 2,
  girdiler: { ma: girdi.sayi(20, "Ortalama uzunluğu", { min: 1 }), maGoster: girdi.onay(false, "Hacim ortalamasını göster"), oncekiKapanis: girdi.onay(false, "Rengi önceki kapanışa göre belirle") },
  hesap({ g, mum, ta, ciz }) {
    const yukari = mum.close.map((c, i) => (g.oncekiKapanis ? (i === 0 ? c >= mum.open[i] : c >= mum.close[i - 1]) : c >= mum.open[i]));
    ciz.cizgi(mum.volume, { ad: "Hacim", stil: "sutun", renk: yukari.map(y => (y ? "rgba(8,153,129,0.5)" : "rgba(242,54,69,0.5)")) });
    if (g.maGoster) ciz.cizgi(ta.sma(mum.volume, g.ma), { ad: "Hacim MA", renk: "#2962FF" });
  },
};
