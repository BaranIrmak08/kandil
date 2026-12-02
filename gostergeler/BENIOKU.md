# Gösterge yazma kılavuzu

Bir gösterge tek bir JavaScript dosyasıdır. Kendi göstergelerin `gostergeler/benim/` klasöründe durur. Bu dosyaları program içindeki editörle (üstte **</> Editör**) ya da istediğin bir metin editörüyle yazabilirsin. Hazır göstergelerin hepsi `gostergeler/hazir/` klasöründe. Hepsi aynı kuralla yazıldığı için hepsi örnek olarak okunabilir; editörde 📄 menüsünden açabilirsin.

Kod senin bilgisayarında, programın içinde çalışır ve gerçekten her şeyi yapabilir. Başkasından aldığın kodu çalıştırmadan önce ne yaptığına bak.

## En küçük gösterge

```js
export default {
  ad: "Benim ortalamam",
  kisa: "BO",
  panel: "ana",
  girdiler: { uzunluk: girdi.sayi(20, "Uzunluk") },
  hesap({ mum, g, ta, ciz }) {
    ciz.cizgi(ta.sma(mum.close, g.uzunluk), { ad: "Ortalama", renk: "#FF9800", kalinlik: 2 });
  },
};
```

**Kaydet** (Ctrl+S) dersen dosya `gostergeler/benim/` klasörüne yazılır. **▶ Grafiğe ekle** (Ctrl+Enter) dersen kaydedilir ve grafiğe eklenir; gösterge zaten grafikteyse yeni koda geçer.

## Tanım alanları

| Alan | Anlamı |
|---|---|
| `ad` | Ekleme penceresinde görünen ad (zorunlu) |
| `kisa` | Grafikteki gösterge satırında görünen kısa ad |
| `panel` | `"ana"`: mumların üstü (fiyat ölçeği) · `"alt"`: ayrı panel · `"ana_ayri"`: mumların altında kendi ölçeğiyle (hacim gibi) |
| `olcekYuzde` | `"ana_ayri"` için panelin alttan yüzde kaçını kullanacağı (varsayılan 22) |
| `hassasiyet` | Değerlerin ondalık sayısı: sayı ya da `"fiyat"` (sembolün ondalığı) |
| `min`, `max` | Alt panelde ölçeği sabitlemek için (örn. 0 ve 100) |
| `kategori` | Ekleme penceresindeki grup: `trend`, `osilator`, `volatilite`, `hacim` |
| `girdiler` | Ayar penceresinde görünen girdiler (aşağıda) |
| `hesap(b)` | Hesap ve çizim işlevi. `async` olabilir (başka sembol verisi için) |

## Girdiler (Pine: `input.*`)

| Yazılış | Pine karşılığı | Not |
|---|---|---|
| `girdi.sayi(14, "Uzunluk", { min: 1, max: 500 })` | `input.int` | Tam sayı |
| `girdi.ondalik(2.0, "Çarpan", { adim: 0.1 })` | `input.float` | Ondalıklı sayı |
| `girdi.secim("EMA", ["SMA", "EMA"], "Tür")` | `input.string(options)` | Seçenek `[değer, etiket]` çifti de olabilir |
| `girdi.onay(true, "Göster")` | `input.bool` | |
| `girdi.renk("#2962FF", "Renk")` | `input.color` | |
| `girdi.yazi("", "Not")` | `input.string` | |
| `girdi.kaynak("close")` | `input.source` | `g.kaynak` bir dizi olur (close, open, high, low, hl2, hlc3, ohlc4, hlcc4). Grafikteki başka bir göstergenin çizgisi de seçilebilir (göstergenin üstüne gösterge); o zaman o çizginin değerleri gelir |
| `girdi.zaman("", "Zaman dilimi")` | `input.timeframe` | `""` = grafikle aynı |
| `girdi.sembol("ETHUSDT", "Sembol")` | `input.symbol` | |

Ek seçenekler: `{ grup: "Başlık" }` girdileri ayar penceresinde başlık altında toplar, `{ ipucu: "açıklama" }` altına açıklama yazar.

## `hesap(b)` içindeki her şey

| Ad | İçerik |
|---|---|
| `b.mum` | `open, high, low, close, volume, time` dizileri, ayrıca `hl2, hlc3, ohlc4, hlcc4`. `mum.n` çubuk sayısı. Dizinin son elemanı en yeni çubuk. Order flow: `mum.alim` (piyasa emriyle alanların hacmi), `mum.satim`, `mum.delta` (alım − satım); yalnızca Binance'te dolu, MT5'te `NaN` |
| `b.g` | Girdilerin şu anki değerleri (`g.uzunluk`, `g.kaynak` ...) |
| `b.ta` | Teknik analiz fonksiyonları (aşağıda) |
| `b.ciz` | Çizim komutları (aşağıda) |
| `b.sembol` | `{ ad, kaynak ("mt5" / "binance" / "vadeli"), ondalik, tur, aciklama }` |
| `b.tf` | Zaman dilimi: `{ kod: "1h", ms: 3600000, etiket: "1s", ad: "1 saat" }` |
| `b.seans` | `seans.gun[i]`, `seans.hafta[i]`, `seans.ay[i]`: o çubukta yeni dönem başladı mı (MT5'te gün New York 17:00, kriptoda UTC 00:00) |
| `b.veri.sembol(ad, tf)` | Başka sembol ve zaman diliminin verisi, bu grafiğin çubuklarına hizalanmış (Pine: `request.security`). `await` ile kullanılır |
| `b.veri.akis({ adim, saat })` | Order flow (yalnızca Binance): `{ mumlar: Map(çubuk zamanı → [[fiyat, alım, satım], ...]), adim, durum, hata }`. `adim` fiyat seviyesi (0 = otomatik), `saat` indirilecek geçmiş (en fazla 12). `await` gerekmez: veri gelince grafik kendiliğinden yeniden çizilir. İşlemler yalnızca bellekte tutulur. Örnek: `hazir/footprint.js` |
| `b.renk` | `renk.saydam("#FF0000", 0.3)`, `renk.rgb(255, 0, 0, 0.5)`, `renk.gecis(deger, alt, ust, renk1, renk2)` |
| `b.bicim(v)` | Değeri fiyat biçiminde yazıya çevirir |

**Seriler:** Her seri, çubuk sayısı kadar sayıdan oluşan bir dizidir. Pine'daki `na` burada `NaN`dir. `NaN` ile yapılan karşılaştırmalar Pine'daki gibi `false` döner. Pine'daki `close[1]` (bir önceki çubuk) burada `mum.close[i - 1]` demektir.

## Çizim komutları (`ciz.*`)

| Komut | Pine karşılığı | Seçenekler |
|---|---|---|
| `ciz.cizgi(seri, {...})` | `plot` | `ad, renk, kalinlik, stil, cizgiStil, kayma, taban, goster, gorunmez, olcekDisi` |
| `ciz.yatay(deger, {...})` | `hline` | `ad, renk, kalinlik, cizgiStil` |
| `ciz.dolgu(a, b, renk, {...})` | `fill` | `a` ve `b`: `ciz.cizgi` ya da `ciz.yatay` sonucu, ya da sabit sayı |
| `ciz.sekil(kosul, {...})` | `plotshape` | `sekil, konum, renk, boyut, yazi, yaziRenk, fiyat, kayma` |
| `ciz.karakter(kosul, "★", {...})` | `plotchar` | `ciz.sekil` ile aynı |
| `ciz.ok(seri, {...})` | `plotarrow` | Pozitif değer yukarı ok, negatif aşağı ok |
| `ciz.arkaplan(renk)` | `bgcolor` | `renk` her çubuk için bir dizi olabilir (`null` = boya) |
| `ciz.mumRengi(renk)` | `barcolor` | Mumları yeniden boyar (yalnızca ana panel) |
| `ciz.etiket({...})` | `label.new` | `i` ya da `zaman`, `fiyat` (ya da `konum: "ust"/"alt"`), `yazi, renk, yaziRenk, stil, boyut, kalin` |
| `ciz.cizgiNesnesi({...})` | `line.new` | `x1, y1, x2, y2` (x: çubuk sırası; ya da `z1, z2`: zaman), `renk, kalinlik, cizgiStil, uzat` |
| `ciz.kutu({...})` | `box.new` | `sol, sag, ust, alt` (ya da `zSol, zSag`), `renk, dolgu, kalinlik, yazi, yaziRenk, yaziHiza, sagUzat` |
| `ciz.tablo({...})` | `table.new` | `konum`, `hucreler: [[...], [...]]` (hücre: yazı ya da `{ yazi, renk, arka, hiza }`), `arka, kenar, yaziBoyut` |
| `ciz.cokluCizgi(noktalar, {...})` | `polyline.new` | `noktalar: [{ i, fiyat }]` ya da `{ zaman, fiyat }`, `kapali, dolgu` |
| `ciz.serbest((ctx, y) => {...})` | — | Tuvale doğrudan çizim (aşağıda) |
| `ciz.alarm(kosul, "mesaj")` | `alertcondition` | Gösterge ayarlarının **Alarmlar** sekmesinden açılır |

**Renkler:** Her `renk` ya tek bir renk (`"#2962FF"`, `"rgba(41,98,255,0.5)"`) ya çubuk başına renk dizisi ya da `i => renk` işlevi olabilir. Pine'da renkleri koşula göre değiştirmenin karşılığı budur.

**Değer seçenekleri:**
- **`stil`** (çizgi tipi): `cizgi`, `cizgiKirik` (na'da kesilir), `adim`, `histogram`, `sutun`, `daire`, `arti`, `alan`, `alanKirik`.
- **`cizgiStil`** (çizgi deseni): `duz`, `kesik`, `noktali`.
- **`kayma`:** çizimi o kadar çubuk ileri (+) ya da geri (−) kaydırır (Pine: `offset`). İleri kaydırılan çizimler son çubuğun sağındaki boş alana da çizilir.
- **`sekil`:** `ucgenYukari`, `ucgenAsagi`, `daire`, `kare`, `elmas`, `carpi`, `arti`, `bayrak`, `okYukari`, `okAsagi`, `etiketYukari`, `etiketAsagi`.
- **`konum`** (şeklin yeri): `ust` (mumun üstü), `alt` (mumun altı), `fiyat` (`fiyat` seçeneğindeki değerde), `grafikUstu`, `grafikAlti`.
- **`boyut`:** `kucuk`, `normal`, `buyuk`, `cokBuyuk`.
- **Etiket `stil`:** `asagi` (etiket noktanın üstünde, ok aşağıda), `yukari`, `sol`, `sag`, `yok`.
- **Tablo `konum`:** `sagUst`, `sagAlt`, `solUst`, `solAlt`, `ortaUst`, `ortaAlt`, `orta`.

### Serbest çizim

`ciz.serbest((ctx, y) => { ... })` grafik her çizildiğinde çağrılır. `ctx` HTML tuval (canvas 2D) bağlamıdır.

`y` içindeki yardımcılar:

| Yardımcı | Ne verir |
|---|---|
| `y.x(i)` | çubuk sırasından piksel |
| `y.xZaman(t)` | zamandan piksel |
| `y.y(fiyat)` | fiyattan piksel |
| `y.fiyat(piksel)` | pikselden fiyat |
| `y.i(piksel)` | pikselden çubuk sırası |
| `y.genislik`, `y.yukseklik` | panel boyutu |
| `y.cubuk.bar` | çubuk genişliği |
| `y.gorunur.bas`, `y.gorunur.son` | ekrandaki ilk ve son çubuk |
| `y.mum` | mum verisi |

Örnek: görünür alandaki en yüksek fiyata yazı.

```js
ciz.serbest((ctx, y) => {
  let enY = -Infinity, k = 0;
  for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) if (y.mum.high[i] > enY) { enY = y.mum.high[i]; k = i; }
  ctx.fillStyle = "#FFEB3B"; ctx.font = "12px sans-serif"; ctx.textAlign = "center";
  ctx.fillText("Tepe " + enY, y.x(k), y.y(enY) - 8);
});
```

## Teknik analiz fonksiyonları (`ta.*`)

Hepsi Pine'daki aynı adlı fonksiyonun karşılığıdır ve ilk çubuklardaki `na` davranışı da Pine'daki gibidir. Bütün hazır göstergeler bu fonksiyonları kullanır.

| Grup | Fonksiyonlar |
|---|---|
| Ortalamalar | `sma(s,n)`, `ema(s,n)`, `rma(s,n)`, `wma(s,n)`, `hma(s,n)`, `vwma(s,hacim,n)`, `swma(s)`, `alma(s,n,ofset,sigma)`, `ort(tür,s,n,hacim)` (tür: "SMA", "EMA", "RMA", "WMA", "VWMA", "HMA") |
| Pencere | `highest(s,n)`, `lowest(s,n)`, `highestbars`, `lowestbars`, `toplam(s,n)` (= `math.sum`), `cum(s)`, `stdev(s,n)`, `variance`, `dev(s,n)`, `median`, `percentrank`, `correlation(a,b,n)`, `linreg(s,n,ofset)` |
| Değişim | `change(s,n)`, `mom(s,n)`, `roc(s,n)`, `rising(s,n)`, `falling(s,n)` |
| Fiyat | `tr(mum, naIsle)`, `atr(mum,n)` |
| Osilatörler | `rsi(s,n)`, `stoch(kaynak,yüksek,düşük,n)`, `cci(s,n)`, `mfi(s,hacim,n)`, `obv(kapanış,hacim)`, `wpr(mum,n)`, `cmo(s,n)`, `tsi(s,kısa,uzun)` |
| Bileşik | `macd(s,hızlı,yavaş,sinyal)` → `[macd, sinyal, histogram]`, `bb(s,n,çarpan)` → `[temel, üst, alt]`, `bbw`, `kc(mum,s,n,çarpan,trKullan)` → `[temel, üst, alt]`, `kcw`, `dmi(mum,diN,adxN)` → `[+DI, −DI, ADX]`, `sar(mum,başlangıç,artış,enFazla)`, `supertrend(mum,çarpan,atrN)` → `[değer, yön]` (yön −1 yükseliş), `vwap(kaynak,hacim,çapa,çarpan)` → `[vwap, üst, alt]` |
| Koşullar | `crossover(a,b)`, `crossunder(a,b)`, `cross(a,b)`, `barssince(koşul)`, `valuewhen(koşul,s,sıra)`, `pivothigh(s,sol,sağ)`, `pivotlow(s,sol,sağ)` |
| Yardımcılar | `na(v)`, `nz(s,yerine)`, `fixnan(s)`, `gecmis(s,n)` (= `s[n]`), `harita(f, ...seriler)`, `topla`, `cikar`, `carp`, `bol`, `ortalamaDeger` (= `math.avg`), `enBuyuk`, `enKucuk`, `mutlak`, `seri(n, i => ...)` |

`a`, `b` yerine sabit sayı da verilebilir: `ta.crossover(rsi, 30)`.

## Örnekler

**Koşula göre renk değiştiren ortalama:**
```js
hesap({ mum, ta, ciz }) {
  const e = ta.ema(mum.close, 50);
  ciz.cizgi(e, { ad: "EMA 50", kalinlik: 2, renk: e.map((v, i) => (v >= e[i - 1] ? "#089981" : "#F23645")) });
}
```

**Başka sembol (BTC'ye göre güç):**
```js
async hesap({ mum, ciz, veri }) {
  const btc = await veri.sembol("BTCUSDT");
  ciz.cizgi(mum.close.map((c, i) => c / btc.close[i]), { ad: "Oran" });
}
```

**Üst zaman diliminin kapanışı (Pine: `request.security(syminfo.tickerid, "1D", close)`):**
```js
async hesap({ ciz, veri, sembol }) {
  const gunluk = await veri.sembol(sembol.ad, "1d");
  ciz.cizgi(gunluk.close, { ad: "Günlük kapanış", stil: "adim" });
}
```

**Tablo:**
```js
ciz.tablo({ konum: "sagUst", hucreler: [["RSI", { yazi: r.at(-1).toFixed(1), renk: r.at(-1) > 70 ? "#F23645" : "#089981" }]] });
```

**Pivot noktalarına etiket:**
```js
const ph = ta.pivothigh(mum.high, 5, 5);
ph.forEach((v, i) => { if (!Number.isNaN(v)) ciz.etiket({ i: i - 5, fiyat: v, yazi: "T", renk: "#F23645" }); });
```

## Pine Script ile yazmak

TradingView'dan kopyaladığın Pine kodunu (v5 ve v6) doğrudan çalıştırabilirsin:
- Ekleme penceresinde **Pine Script yapıştır** düğmesine bas ya da editörde 📄 menüsünden **Yeni gösterge (Pine Script)** seç.
- Kodu yapıştırıp **▶ Grafiğe ekle**.
- Dosya `gostergeler/benim/` klasörüne `.pine` uzantısıyla kaydedilir. Klasöre elle konan `.pine` dosyaları da yüklenir.

Çalıştırıcı **PineTS** (LuxAlgo, AGPL-3.0). Hesap ayrı bir iş parçacığında yapılır, ağır kodlar grafiği dondurmaz. Yeni mum geldiğinde hemen, canlı fiyatta hesap süresine göre birkaç saniyede bir yeniden hesaplanır.

**Desteklenen:**
- Çizimler: `plot` (bütün stiller, renk, kalınlık, offset), `hline`, `fill`, `plotshape`, `plotchar`, `plotarrow`, `plotcandle`, `bgcolor`, `barcolor`, `label`, `line`, `box`, `table`, `polyline`, `linefill`.
- Dil: `var`, `varip`, `array`, `map`, `matrix`, kendi tipler (`type`), `method`, `enum`, `switch`, döngüler, `str.*`, `math.*`, `ta.*`, `time()` ve seanslar.
- Veri: `request.security` (üst ya da alt zaman dilimi, başka sembol), `request.security_lower_tf`.
- Girdiler: `input.*` tanımlarından ayar penceresi kendiliğinden oluşur, gruplar ve açıklamalar dahil.

**Sınırlar:**
- **`if` içinde `request.security`:** Bir bloğun (`if`, `for`, fonksiyon) içinde çağrılan `request.security`, PineTS'in bu sürümünde hata verebilir. Editör kaydederken uyarır. Çağrıyı en sola, bloğun dışına al; sonucu blok içinde kullanabilirsin. Pine'da anlam değişmez.
- **Alarmlar:** `alert()` TradingView'daki gibi yalnızca canlı mumda çalışır. `alertcondition` koşulları şimdilik alarm sistemine bağlanmıyor.
- **Stratejiler:** `strategy.*` hesaplanıyor ama işlemler grafikte gösterilmiyor.
- **Sembol adları:** `BINANCE:ETHUSDT` gibi önekler kaldırılır, sembol bizim sunucudan alınır. Sembol listede yoksa katalogdan bulunup kendiliğinden eklenir.
- **TradingView'la fark:** Hesaplar PineTS'in uygulamasıdır. Hazır fonksiyonlarda bizim `ta` kütüphanemizle birebir aynı sonucu veriyor, ama TradingView'ın kendisiyle karşılaştırılmadı.

Örnek: hazır göstergelerdeki **Örnek: Pine köprüsü** (`gostergeler/hazir/ornek-pine.pine`).

## Hatalar

- **Yazım hatası:** kaydederken editörün altında satır ve sütun numarasıyla görünür, hatalı satır kırmızı işaretlenir.
- **Çalışma hatası:** hesap sırasında oluşan hata, grafikteki gösterge satırında **⚠ hata** olarak görünür (üzerine gelince mesaj çıkar). Gösterge editörde açıksa editörün altına satır numarasıyla yazılır.
- Hata veren gösterge grafiği bozmaz; o an yalnızca o gösterge çizilmez.

## Pine'dan çevirirken

| Pine | Bizde |
|---|---|
| `close`, `high`, `open` | `mum.close`, `mum.high`, `mum.open` (dizi) |
| `close[1]` | `mum.close[i - 1]` ya da `ta.gecmis(mum.close, 1)` |
| `bar_index` | dizideki sıra `i` |
| `var x = 0` (çubuktan çubuğa taşınan değişken) | döngü dışında tanımlanan değişken: `let x = 0; for (let i = 0; i < mum.n; i++) { ... }` |
| `na`, `nz(x)` | `NaN`, `ta.nz(x)` |
| `a ? b : c` (seri) | `a.map((v, i) => v ? b[i] : c[i])` |
| `plot(x, color = c)` | `ciz.cizgi(x, { renk: c })` |
| `strategy.*` | Yok. Strateji testi bu programın kapsamı dışında |
