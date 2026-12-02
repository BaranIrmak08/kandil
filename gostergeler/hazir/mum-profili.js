// Mum içi hacim profili (order flow): her mumun üstünde, o mumda hangi fiyattan ne kadar işlem geçtiğini gösteren
// küçük yatay çubuklar. POC = en çok işlem gören seviye; değer alanı = hacmin %70'inin geçtiği bölge.
// İşlemler yalnızca bellekte tutulur (diske yazılmaz); açınca son birkaç saatin işlemleri bir kez indirilir.
export default {
  ad: "Mum içi hacim profili (order flow)", kisa: "Mum profili", panel: "ana", kategori: "akis", hassasiyet: "fiyat",
  girdiler: {
    renklendir: girdi.secim("alsat", [["alsat", "Alım ve satım ayrı"], ["tek", "Tek renk"]], "Çubuklar", { grup: "Görünüm" }),
    adim: girdi.ondalik(0, "Fiyat adımı (0 = otomatik)", { min: 0, grup: "Görünüm" }),
    genislik: girdi.sayi(100, "Genişlik (mum gövdesinin %)", { min: 20, max: 200, grup: "Görünüm" }),
    poc: girdi.onay(true, "POC çizgisi", { grup: "Görünüm" }),
    zemin: girdi.onay(true, "Mumun arkasını koyulaştır (çubuklar daha iyi görünür)", { grup: "Görünüm" }),
    deger: girdi.sayi(70, "Değer alanı (%)", { min: 0, max: 100, grup: "Görünüm" }),
    saat: girdi.ondalik(2, "İndirilecek geçmiş (saat, en fazla 12)", { min: 0, max: 12, adim: 0.5, grup: "Veri" }),
    alis: girdi.renk("rgba(8,153,129,0.75)", "Alım rengi", { grup: "Renkler" }),
    satis: girdi.renk("rgba(242,54,69,0.75)", "Satım rengi", { grup: "Renkler" }),
    tek: girdi.renk("rgba(120,144,180,0.7)", "Tek renk", { grup: "Renkler" }),
    pocRenk: girdi.renk("#f7a600", "POC rengi", { grup: "Renkler" }),
  },
  hesap({ g, mum, ciz, veri }) {
    const a = veri.akis({ adim: g.adim, saat: g.saat });
    if (a.hata) throw new Error(a.hata);
    const adim = a.adim;
    ciz.serbest((ctx, y) => {
      const d = a.durum;
      ctx.font = "11px sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "bottom"; ctx.fillStyle = "rgba(209,212,220,0.75)";
      if (d?.yukleniyor) ctx.fillText(`Mum profili · geçmiş indiriliyor %${Math.round(d.ilerleme * 100)}`, 8, y.yukseklik - 20);
      const bar = y.cubuk.bar; if (bar < 4) return;
      const yg = y.cubuk.halfGapBar ?? bar * 0.4, enGen = 2 * yg * g.genislik / 100;
      for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) {
        const sv = a.mumlar.get(mum.time[i]); if (!sv || !sv.length) continue;
        let enCok = 0, poc = 0, toplam = 0;
        sv.forEach((s, k) => { const t = s[1] + s[2]; toplam += t; if (t > enCok) { enCok = t; poc = k; } });
        // Değer alanı: POC'tan başlayıp hacmi büyük olan komşuya doğru genişlet
        let lo = poc, hi = poc, va = enCok;
        while (va < toplam * g.deger / 100 && (lo > 0 || hi < sv.length - 1)) {
          const asagi = lo > 0 ? sv[lo - 1][1] + sv[lo - 1][2] : -1, yukari = hi < sv.length - 1 ? sv[hi + 1][1] + sv[hi + 1][2] : -1;
          if (yukari >= asagi) { hi++; va += yukari; } else { lo--; va += asagi; }
        }
        const x0 = y.x(i) - yg; // mum gövdesinin sol kenarından sağa doğru
        if (g.zemin) { const ust = y.y(sv[sv.length - 1][0] + adim), alt = y.y(sv[0][0]); ctx.fillStyle = "rgba(19,23,34,0.6)"; ctx.fillRect(x0, ust, Math.max(enGen, 2 * yg), alt - ust); }
        sv.forEach((s, k) => {
          const [p, al, sat] = s, y1 = y.y(p + adim), y2 = y.y(p), hy = Math.max(1, y2 - y1 - (y2 - y1 > 4 ? 1 : 0));
          const t = al + sat, uz = enCok ? enGen * t / enCok : 0;
          ctx.globalAlpha = k >= lo && k <= hi ? 1 : 0.45;
          if (g.renklendir === "alsat") {
            const ua = t ? uz * al / t : 0;
            ctx.fillStyle = g.alis; ctx.fillRect(x0, y1, ua, hy);
            ctx.fillStyle = g.satis; ctx.fillRect(x0 + ua, y1, uz - ua, hy);
          } else { ctx.fillStyle = g.tek; ctx.fillRect(x0, y1, uz, hy); }
        });
        ctx.globalAlpha = 1;
        if (g.poc) {
          const py = y.y(sv[poc][0] + adim / 2);
          ctx.strokeStyle = g.pocRenk; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x0 + enGen, py); ctx.stroke();
        }
      }
    });
  },
};
