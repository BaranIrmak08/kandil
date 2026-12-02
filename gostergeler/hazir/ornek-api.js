// ÖRNEK: Gösterge sisteminin bütün çizim komutları tek dosyada. Kopyalayıp kendi göstergene başlangıç yapabilirsin.
export default {
  ad: "Örnek: bütün çizim komutları", kisa: "Örnek", panel: "ana", kategori: "diger",
  girdiler: {
    uzunluk: girdi.sayi(20, "Ortalama uzunluğu", { min: 1, grup: "Hesap" }),
    pivot: girdi.sayi(5, "Pivot genişliği", { min: 1, grup: "Hesap" }),
    karsi: girdi.sembol("ETHUSDT", "Karşılaştırılacak sembol", { grup: "Hesap", ipucu: "Tabloda bu sembolün değişimi de gösterilir" }),
    mumBoya: girdi.onay(true, "Mumları trende göre boya", { grup: "Görünüm" }),
    arkaplan: girdi.onay(true, "Aşırı hareketlerde arkaplanı boya", { grup: "Görünüm" }),
    tablo: girdi.onay(true, "Bilgi tablosu", { grup: "Görünüm" }),
  },
  async hesap({ mum, g, ta, ciz, veri, renk, bicim, sembol }) {
    const n = mum.n, e = ta.ema(mum.close, g.uzunluk);

    // plot: rengi her çubukta yöne göre değişen çizgi
    const cizgi = ciz.cizgi(e, { ad: "EMA", kalinlik: 2, renk: e.map((v, i) => (v >= e[i - 1] ? "#089981" : "#F23645")) });
    // fill: EMA ile kapanış arası
    const kap = ciz.cizgi(mum.close, { ad: "Kapanış", gorunmez: true, goster: false });
    ciz.dolgu(cizgi, kap, mum.close.map((c, i) => (c >= e[i] ? "rgba(8,153,129,0.08)" : "rgba(242,54,69,0.08)")), { ad: "EMA dolgusu" });

    // barcolor: kapanış EMA'nın üstündeyse yeşil, altındaysa kırmızı
    if (g.mumBoya) ciz.mumRengi(mum.close.map((c, i) => (c >= e[i] ? "#26A69A" : "#EF5350")));

    // bgcolor: bir çubukta %1'den büyük hareket
    if (g.arkaplan) ciz.arkaplan(mum.close.map((c, i) => (Math.abs(c - mum.open[i]) / mum.open[i] > 0.01 ? "rgba(255,235,59,0.08)" : null)));

    // plotshape: kesişimlerde üçgen
    ciz.sekil(ta.crossover(mum.close, e), { ad: "Yukarı kesişim", sekil: "ucgenYukari", konum: "alt", renk: "#089981", yazi: "AL" });
    ciz.sekil(ta.crossunder(mum.close, e), { ad: "Aşağı kesişim", sekil: "ucgenAsagi", konum: "ust", renk: "#F23645", yazi: "SAT" });

    // label.new + line.new: pivot tepeleri ve dipleri, son iki tepe arasına çizgi
    const ph = ta.pivothigh(mum.high, g.pivot, g.pivot), pl = ta.pivotlow(mum.low, g.pivot, g.pivot), tepeler = [];
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(ph[i])) { tepeler.push({ i: i - g.pivot, fiyat: ph[i] }); ciz.etiket({ i: i - g.pivot, fiyat: ph[i], yazi: "T", renk: "#F23645", stil: "asagi", boyut: 10 }); }
      if (!Number.isNaN(pl[i])) ciz.etiket({ i: i - g.pivot, fiyat: pl[i], yazi: "D", renk: "#089981", stil: "yukari", boyut: 10 });
    }
    if (tepeler.length >= 2) { const [a, b] = tepeler.slice(-2); ciz.cizgiNesnesi({ x1: a.i, y1: a.fiyat, x2: b.i, y2: b.fiyat, renk: "#FF9800", kalinlik: 2, uzat: "sag", cizgiStil: "kesik" }); }

    // box.new: son 30 çubuğun aralığı
    if (n > 30) {
      const s = mum.high.slice(-30), l = mum.low.slice(-30);
      ciz.kutu({ sol: n - 30, sag: n - 1, ust: Math.max(...s), alt: Math.min(...l), renk: "#2962FF", dolgu: "rgba(41,98,255,0.06)", yazi: "Son 30 çubuk", yaziRenk: "#5b9cf6", yaziHiza: "sol" });
    }

    // polyline.new: son 5 tepeyi birleştir
    if (tepeler.length >= 3) ciz.cokluCizgi(tepeler.slice(-5), { renk: "rgba(255,152,0,0.6)", kalinlik: 1 });

    // request.security: başka sembolün verisi, bu grafiğin çubuklarına hizalı
    let karsiDegisim = NaN;
    if (g.karsi) { try { const o = await veri.sembol(g.karsi); const c = o.close.filter(x => !Number.isNaN(x)); karsiDegisim = (c.at(-1) / c.at(-25) - 1) * 100; } catch {} }

    // table.new: bilgi tablosu
    if (g.tablo) {
      const deg = (mum.close.at(-1) / mum.close.at(-25) - 1) * 100, r = ta.rsi(mum.close, 14).at(-1);
      ciz.tablo({ konum: "sagUst", hucreler: [
        [{ yazi: "Bilgi", renk: "#787B86" }, { yazi: sembol.ad, renk: "#d1d4dc" }],
        ["Son fiyat", bicim(mum.close.at(-1))],
        ["Son 24 çubuk", { yazi: deg.toFixed(2) + "%", renk: deg >= 0 ? "#089981" : "#F23645" }],
        [g.karsi || "-", { yazi: Number.isNaN(karsiDegisim) ? "—" : karsiDegisim.toFixed(2) + "%", renk: karsiDegisim >= 0 ? "#089981" : "#F23645" }],
        ["RSI 14", { yazi: r.toFixed(1), renk: r > 70 ? "#F23645" : r < 30 ? "#089981" : "#d1d4dc" }],
      ] });
    }

    // Serbest çizim: ekrandaki en yüksek fiyatın üstüne yazı (her kaydırmada yeniden hesaplanır)
    ciz.serbest((ctx, y) => {
      let enY = -Infinity, k = 0;
      for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) if (mum.high[i] > enY) { enY = mum.high[i]; k = i; }
      ctx.fillStyle = "#FFEB3B"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("▼ görünür tepe " + bicim(enY), y.x(k), y.y(enY) - 22);
    });

    // alertcondition: ayar penceresinin Alarmlar sekmesinden açılır
    ciz.alarm(ta.crossover(mum.close, e), "Fiyat EMA'yı yukarı kesti");
    ciz.alarm(ta.crossunder(mum.close, e), "Fiyat EMA'yı aşağı kesti");
  },
};
