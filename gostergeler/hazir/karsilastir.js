// Karşılaştırma: başka bir sembolü bu grafiğin fiyat ölçeğine oranlayarak çizer
export default {
  ad: "Karşılaştırma", kisa: "", panel: "ana", kategori: "gizli",
  girdiler: { sembol: girdi.sembol("ETHUSDT", "Sembol"), renk: girdi.renk("#FF9800", "Renk") },
  async hesap({ g, mum, ciz, veri }) {
    if (!g.sembol) return;
    const o = await veri.sembol(g.sembol);
    let oran = null;
    const s = o.close.map((c, i) => { if (Number.isNaN(c)) return NaN; if (oran == null) oran = mum.close[i] / c; return c * oran; });
    ciz.cizgi(s, { ad: g.sembol, renk: g.renk, kalinlik: 2 });
  },
};
