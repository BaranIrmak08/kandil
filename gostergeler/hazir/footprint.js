// Footprint (order flow): mumun her fiyat seviyesinde piyasa emriyle satanların (sol) ve alanların (sağ) hacmi.
// Dengesizlik: bir seviyedeki alım, bir alt seviyedeki satımın (çapraz) belirlenen katıysa yeşil; tersi kırmızı.
// POC: mumun en çok işlem gören seviyesi. Yakınlaştırınca sayılar, uzaklaştırınca renkli ısı görünümü çıkar.
// İşlemler yalnızca bellekte tutulur (diske yazılmaz); açınca son birkaç saatin işlemleri bir kez indirilir.
export default {
  ad: "Footprint (order flow)", kisa: "Footprint", panel: "ana", kategori: "akis", hassasiyet: "fiyat",
  girdiler: {
    gosterim: girdi.secim("alsat", [["alsat", "Satış × Alış"], ["delta", "Delta"], ["hacim", "Toplam hacim"]], "Hücrede", { grup: "Görünüm" }),
    adim: girdi.ondalik(0, "Fiyat adımı (0 = otomatik)", { min: 0, grup: "Görünüm" }),
    poc: girdi.onay(true, "POC (en yoğun seviye) çerçevesi", { grup: "Görünüm" }),
    ozet: girdi.onay(true, "Mumun altında delta ve hacim", { grup: "Görünüm" }),
    saat: girdi.ondalik(2, "İndirilecek geçmiş (saat, en fazla 12)", { min: 0, max: 12, adim: 0.5, grup: "Veri" }),
    dengesizlik: girdi.onay(true, "Dengesizlikleri renklendir", { grup: "Dengesizlik" }),
    oran: girdi.sayi(300, "Dengesizlik oranı (%)", { min: 110, max: 2000, grup: "Dengesizlik" }),
    alis: girdi.renk("#089981", "Alım rengi", { grup: "Renkler" }),
    satis: girdi.renk("#f23645", "Satım rengi", { grup: "Renkler" }),
    pocRenk: girdi.renk("#f7a600", "POC rengi", { grup: "Renkler" }),
  },
  hesap({ g, mum, ciz, veri, sembol }) {
    const a = veri.akis({ adim: g.adim, saat: g.saat });
    if (a.hata) throw new Error(a.hata);
    const adim = a.adim, oran = g.oran / 100;
    const kisa = v => {
      const m = Math.abs(v);
      const s = m >= 1e6 ? (v / 1e6).toFixed(1) + "M" : m >= 1e4 ? (v / 1e3).toFixed(0) + "K" : m >= 1e3 ? (v / 1e3).toFixed(1) + "K" : m >= 100 ? v.toFixed(0) : m >= 10 ? v.toFixed(1) : m >= 1 ? v.toFixed(2) : v.toFixed(3);
      return s.replace(".", ",");
    };
    ciz.serbest((ctx, y) => {
      const bar = y.cubuk.bar, w = Math.max(1, bar * 0.92);
      // Bilgi satırı (sol alt): veri kapsamı ve indirme durumu
      const d = a.durum;
      ctx.font = "11px sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "bottom"; ctx.fillStyle = "rgba(209,212,220,0.75)";
      const saatYaz = t => new Date(t).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
      let bilgi = `Footprint · adım ${String(adim).replace(".", ",")}`;
      if (y.cubuk.bar < 3) bilgi += " · yakınlaştır";
      if (d?.yukleniyor) bilgi += ` · geçmiş indiriliyor %${Math.round(d.ilerleme * 100)}`;
      if (d?.en_eski) bilgi += ` · ${saatYaz(d.en_eski)}'den beri (${d.islem.toLocaleString("tr-TR")} işlem, bellekte)`;
      if (!d) bilgi += " · bağlanıyor…";
      if (d && !d.canli) bilgi += " · canlı akış bekleniyor";
      if (d?.hata) bilgi += " · " + d.hata;
      ctx.fillText(bilgi, 8, y.yukseklik - 6);
      if (bar < 3) return;

      for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) {
        const sv = a.mumlar.get(mum.time[i]); if (!sv || !sv.length) continue;
        const harita = new Map(sv.map(s => [Math.round(s[0] / adim), s]));
        let enCok = 0, poc = null, topAl = 0, topSat = 0;
        for (const s of sv) { const t = s[1] + s[2]; topAl += s[1]; topSat += s[2]; if (t > enCok) { enCok = t; poc = s; } }
        const cx = y.x(i), x0 = cx - w / 2;
        const hucre = Math.abs(y.y(sv[0][0]) - y.y(sv[0][0] + adim));
        const yaziVar = bar >= 46 && hucre >= 10;
        // Mumun gövdesini örten zemin
        const ust = y.y(sv[sv.length - 1][0] + adim), alt = y.y(sv[0][0]);
        if (yaziVar) { ctx.fillStyle = "rgba(19,23,34,0.92)"; ctx.fillRect(x0, ust, w, alt - ust); }
        for (const s of sv) {
          const [p, al, sat] = s, y1 = y.y(p + adim), y2 = y.y(p), hy = Math.max(1, y2 - y1 - (yaziVar ? 1 : 0));
          const toplam = al + sat, yog = enCok ? toplam / enCok : 0;
          const altSev = harita.get(Math.round(p / adim) - 1), ustSev = harita.get(Math.round(p / adim) + 1);
          // Çapraz karşılaştırma: alım (p) ↔ bir alttaki satım (p − adım); satım (p) ↔ bir üstteki alım (p + adım)
          const altSat = altSev ? altSev[2] : 0, ustAl = ustSev ? ustSev[1] : 0;
          const alimBaskin = g.dengesizlik && altSat > 0 && al >= oran * altSat;
          const satimBaskin = g.dengesizlik && ustAl > 0 && sat >= oran * ustAl;
          if (!yaziVar) {
            // Isı görünümü: renk deltanın yönü, koyuluk hacim
            ctx.globalAlpha = 0.25 + 0.65 * yog;
            ctx.fillStyle = al >= sat ? g.alis : g.satis;
            ctx.fillRect(x0, y1, w, hy);
            ctx.globalAlpha = 1;
            continue;
          }
          // Sol yarı satış, sağ yarı alış; arka plan hacimle koyulaşır
          ctx.globalAlpha = 0.12 + 0.45 * yog;
          ctx.fillStyle = g.satis; ctx.fillRect(x0, y1, w / 2, hy);
          ctx.fillStyle = g.alis; ctx.fillRect(cx, y1, w / 2, hy);
          ctx.globalAlpha = 1;
          ctx.font = `${Math.min(12, Math.max(9, hucre - 3))}px sans-serif`; ctx.textBaseline = "middle";
          const orta = y1 + hy / 2;
          if (g.gosterim === "alsat") {
            ctx.textAlign = "right"; ctx.fillStyle = satimBaskin ? "#ff6b78" : "rgba(209,212,220,0.9)"; ctx.font = (satimBaskin ? "bold " : "") + ctx.font;
            ctx.fillText(kisa(sat), cx - 3, orta);
            ctx.font = `${alimBaskin ? "bold " : ""}${Math.min(12, Math.max(9, hucre - 3))}px sans-serif`;
            ctx.textAlign = "left"; ctx.fillStyle = alimBaskin ? "#3ddc97" : "rgba(209,212,220,0.9)";
            ctx.fillText(kisa(al), cx + 3, orta);
          } else {
            const v = g.gosterim === "delta" ? al - sat : toplam;
            ctx.textAlign = "center"; ctx.fillStyle = g.gosterim === "delta" ? (v >= 0 ? "#3ddc97" : "#ff6b78") : "rgba(209,212,220,0.9)";
            ctx.fillText((g.gosterim === "delta" && v > 0 ? "+" : "") + kisa(v), cx, orta);
          }
        }
        if (g.poc && poc) {
          ctx.strokeStyle = g.pocRenk; ctx.lineWidth = 1;
          const y1 = y.y(poc[0] + adim), y2 = y.y(poc[0]);
          ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y1) + 0.5, Math.round(w) - 1, Math.max(1, Math.round(y2 - y1) - 1));
        }
        if (yaziVar) {
          // Mumun kendisi: sol kenarda ince gövde ve fitil
          const yon = mum.close[i] >= mum.open[i];
          ctx.fillStyle = yon ? g.alis : g.satis;
          ctx.fillRect(x0 - 3, y.y(mum.high[i]), 1, Math.max(1, y.y(mum.low[i]) - y.y(mum.high[i])));
          const go = y.y(Math.max(mum.open[i], mum.close[i])), gk = y.y(Math.min(mum.open[i], mum.close[i]));
          ctx.fillRect(x0 - 4.5, go, 4, Math.max(1, gk - go));
        }
        if (g.ozet && bar >= 46) {
          const dlt = topAl - topSat;
          ctx.font = "11px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
          ctx.fillStyle = dlt >= 0 ? "#3ddc97" : "#ff6b78";
          ctx.fillText("Δ " + (dlt > 0 ? "+" : "") + kisa(dlt), cx, alt + 4);
          ctx.fillStyle = "rgba(209,212,220,0.7)";
          ctx.fillText(kisa(topAl + topSat), cx, alt + 17);
        }
      }
    });
  },
};
