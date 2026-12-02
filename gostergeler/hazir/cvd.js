// Kümülatif hacim deltası (CVD): deltaların toplamı. Fiyat yükselirken CVD düşüyorsa yükselişi agresif alım
// itmiyor demektir (uyumsuzluk). Seçilen dönemin başında sıfırlanır (TradingView'daki "sabitleme dönemi").
// Veri Binance'in mum verisindeki "taker buy" hacminden gelir: bütün geçmişte çalışır, ek indirme yok.
export default {
  ad: "Kümülatif delta (CVD)", kisa: "CVD", panel: "alt", kategori: "akis", hassasiyet: 2,
  girdiler: {
    sifirla: girdi.secim("gun", [["gun", "Her gün"], ["hafta", "Her hafta"], ["ay", "Her ay"], ["hic", "Hiç (görünen geçmişin başından)"]], "Sıfırlama"),
    stil: girdi.secim("mum", [["mum", "Mum"], ["cizgi", "Çizgi"]], "Stil"),
    yukari: girdi.renk("#089981", "Yükselen renk"),
    asagi: girdi.renk("#f23645", "Düşen renk"),
  },
  hesap({ g, mum, ciz, seans }) {
    if (!mum.alim.some(x => !Number.isNaN(x))) throw new Error("Bu sembolde alıcı/satıcı ayrımı yok: CVD yalnızca Binance spot ve vadeli sembollerinde çalışır.");
    const acilis = new Array(mum.n), kapanis = new Array(mum.n);
    let top = 0;
    for (let i = 0; i < mum.n; i++) {
      if (g.sifirla !== "hic" && seans[g.sifirla][i]) top = 0;
      const d = Number.isNaN(mum.delta[i]) ? 0 : mum.delta[i];
      acilis[i] = top; top += d; kapanis[i] = top;
    }
    if (g.stil === "cizgi") {
      ciz.cizgi(kapanis, { ad: "CVD", renk: kapanis.map((x, i) => (x >= acilis[i] ? g.yukari : g.asagi)), kalinlik: 2 });
      return;
    }
    // Mum: açılış = dönem içindeki önceki toplam, kapanış = bu mumdan sonraki toplam
    ciz.cizgi(kapanis, { ad: "CVD", renk: "rgba(0,0,0,0)", gorunmez: false });
    ciz.serbest((ctx, y) => {
      const w = Math.max(1, Math.min(y.cubuk.bar * 0.7, y.cubuk.bar - 1));
      for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) {
        const x = y.x(i), y1 = y.y(acilis[i]), y2 = y.y(kapanis[i]);
        ctx.fillStyle = kapanis[i] >= acilis[i] ? g.yukari : g.asagi;
        ctx.fillRect(Math.round(x - w / 2), Math.min(y1, y2), Math.round(w), Math.max(1, Math.abs(y2 - y1)));
      }
    });
    ciz.yatay(0, { ad: "Sıfır", renk: "rgba(120,123,134,0.5)", cizgiStil: "kesik" });
  },
};
