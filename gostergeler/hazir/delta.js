// Hacim deltası (order flow): her mumda piyasa emriyle alanların hacmi eksi satanların hacmi.
// Veri Binance'in mum verisindeki "taker buy" hacminden gelir: bütün geçmişte çalışır, ek indirme yok.
export default {
  ad: "Delta (alım − satım hacmi)", kisa: "Delta", panel: "alt", kategori: "akis", hassasiyet: 2,
  girdiler: {
    gosterim: girdi.secim("delta", [["delta", "Delta"], ["ayri", "Alım ve satım ayrı"]], "Gösterim"),
    yuzde: girdi.onay(false, "Hacme oranla göster (%)"),
    yukari: girdi.renk("rgba(8,153,129,0.8)", "Alım rengi"),
    asagi: girdi.renk("rgba(242,54,69,0.8)", "Satım rengi"),
  },
  hesap({ g, mum, ciz }) {
    if (!mum.alim.some(x => !Number.isNaN(x))) throw new Error("Bu sembolde alıcı/satıcı ayrımı yok: delta yalnızca Binance spot ve vadeli sembollerinde çalışır.");
    const oran = (x, i) => (g.yuzde ? (mum.volume[i] ? (x / mum.volume[i]) * 100 : 0) : x);
    if (g.gosterim === "ayri") {
      ciz.cizgi(mum.alim.map(oran), { ad: "Alım", stil: "sutun", renk: g.yukari });
      ciz.cizgi(mum.satim.map((x, i) => -oran(x, i)), { ad: "Satım", stil: "sutun", renk: g.asagi });
    } else {
      const d = mum.delta.map(oran);
      ciz.cizgi(d, { ad: "Delta", stil: "sutun", renk: d.map(x => (x >= 0 ? g.yukari : g.asagi)) });
    }
    ciz.yatay(0, { ad: "Sıfır", renk: "rgba(120,123,134,0.5)", cizgiStil: "kesik" });
  },
};
