// VWAP (TradingView: "VWAP"). Dönem başı: kriptoda UTC 00:00, forex/metal/endekste New York 17:00
export default {
  ad: "Hacim ağırlıklı ortalama fiyat (VWAP)", kisa: "VWAP", panel: "ana", kategori: "hacim",
  girdiler: { capa: girdi.secim("gun", [["gun", "Seans"], ["hafta", "Hafta"], ["ay", "Ay"]], "Çapa dönemi"), kaynak: girdi.kaynak("hlc3"),
    gunlukGizle: girdi.onay(false, "1G ve üstünde gizle"), bant1: girdi.onay(true, "Bant 1"), carpan1: girdi.ondalik(1, "Bant 1 çarpanı"),
    bant2: girdi.onay(false, "Bant 2"), carpan2: girdi.ondalik(2, "Bant 2 çarpanı"), bant3: girdi.onay(false, "Bant 3"), carpan3: girdi.ondalik(3, "Bant 3 çarpanı") },
  hesap({ g, mum, ta, ciz, seans, tf, renk }) {
    if (g.gunlukGizle && tf.ms >= 864e5) return;
    const capa = seans[g.capa];
    const [v] = ta.vwap(g.kaynak, mum.volume, capa, 1);
    ciz.cizgi(v, { ad: "VWAP", renk: "#2962FF" });
    [[g.bant1, g.carpan1, "#4CAF50"], [g.bant2, g.carpan2, "#808000"], [g.bant3, g.carpan3, "#00897B"]].forEach(([acik, c, r], i) => {
      if (!acik) return;
      const [, u, a] = ta.vwap(g.kaynak, mum.volume, capa, c);
      const ub = ciz.cizgi(u, { ad: `Üst bant ${i + 1}`, renk: r }), ab = ciz.cizgi(a, { ad: `Alt bant ${i + 1}`, renk: r });
      ciz.dolgu(ub, ab, renk.saydam(r, 0.05), { ad: `Bant ${i + 1} dolgusu` });
    });
  },
};
