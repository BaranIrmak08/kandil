<div align="center">

<img src="web/logo.svg" width="96" alt="Kandil logosu">

# Kandil

**Bilgisayarında çalışan, ücretsiz ve açık kaynak grafik, gösterge ve sanal işlem programı**

Kripto, forex, endeks, emtia ve hisse grafikleri · 40'tan fazla gösterge ve Pine Script · 60'tan fazla çizim aracı · gerçekçi sanal işlem · tekrar oynatma

[![Lisans: AGPL-3.0](https://img.shields.io/badge/lisans-AGPL--3.0-blue)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D6)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-3776AB)
![Veri: Binance ve MetaTrader 5](https://img.shields.io/badge/veri-Binance%20%C2%B7%20MetaTrader%205-F0B90B)
![Arayüz: Türkçe](https://img.shields.io/badge/aray%C3%BCz-T%C3%BCrk%C3%A7e-E30A17)

[Özellikler](#özellikler) · [Ekran görüntüleri](#ekran-görüntüleri) · [Kurulum](#kurulum) · [Sanal işlem](#sanal-işlem) · [SSS](#sık-sorulan-sorular) · [Kullanım kılavuzu](belgeler/kullanim.md)

</div>

<br>

![Kandil ana ekranı: BTCUSDT 4 saatlik grafik, EMA 21 ve 55, görünür aralık hacim profili, RSI ve izleme listesi](belgeler/gorseller/ana-ekran.png)

## Kandil nedir?

Kandil, TradingView tarzı bir grafik programıdır ama **tamamen senin bilgisayarında** çalışır. Hesap, abonelik ya da reklam yok. Ayarların, çizimlerin ve sanal hesapların kendi klasöründe durur.

- **Veri ücretsiz:** Kripto verisi Binance'in herkese açık servisinden gelir, anahtar gerekmez. Forex, endeks, emtia ve hisse verisi bilgisayarındaki MetaTrader 5'ten okunur (ücretsiz demo hesap yeter).
- **Sınırsız:** Gösterge, alarm, grafik ve çizim sayısında sınır yok. Saniye grafikleri ve özel zaman dilimleri (ör. 45 dakika, 2 gün) de ücretsiz.
- **Yalnızca okur:** Kandil hiçbir yere gerçek emir göndermez. Sanal işlem tamamen programın içindedir. Testler, kodda emir gönderen hiçbir çağrı olmadığını denetler.

## Özellikler

<table>
<tr>
<td width="50%" valign="top">

### 📈 Grafik
- Mum, içi boş mum, çubuk, çizgi, alan, Heikin Ashi
- Saniyeden aya her zaman dilimi, özel zaman dilimleri
- 8 grafiğe kadar düzenler; sembol, zaman ve artı imleci eşitleme
- Normal, logaritmik, yüzde ve ters ölçek

</td>
<td width="50%" valign="top">

### ✏️ Çizim araçları
- Trend, kanal, Fibonacci, Gann, çatallar, desenler (XABCD, omuz baş omuz, Elliott)
- Uzun / kısa pozisyon, fiyat ve tarih aralığı, çapalı VWAP, fırça, metin
- Şablonlar, mıknatıs, Shift ile 0°/45°/90°, Ctrl ile çoklu seçim, geri al

</td>
</tr>
<tr>
<td valign="top">

### 🧮 Göstergeler ve Pine Script
- 40'tan fazla hazır gösterge: EMA, Bollinger, VWAP, Supertrend, Ichimoku, RSI, MACD, seans kutuları, hacim profili…
- Order flow (kripto): delta, kümülatif delta, footprint
- TradingView'dan kopyalanan **Pine Script v5/v6** kodu çalışır
- Program içi editörle JavaScript ya da Pine ile kendi göstergeni yaz

</td>
<td valign="top">

### 💼 Sanal işlem
- Sınırsız hesap, hedging ya da netting
- Piyasa, limit, stop, stop-limit, takip eden stop, kademeli kâr al
- Spread, komisyon, kaldıraç, marjin, stop out, swap ve fonlama
- Program kapalıyken geçen süre açılışta telafi edilir
- İstatistik, sermaye eğrisi, işlem günlüğü, CSV

</td>
</tr>
<tr>
<td valign="top">

### ⏪ Tekrar oynatma
- Geçmişteki bir çubuktan başla, adım adım ya da 30× hızla oynat
- Göstergeler geleceği görmez
- Ayrı bir **tekrar hesabıyla** geçmişte işlem yap, stratejini dene

</td>
<td valign="top">

### 🔔 Alarm ve liste
- Fiyat ya da çizime bağlı alarmlar (kesişim, kanala giriş / çıkış)
- Birden fazla izleme listesi, renkli bayraklar
- TradingView izleme listesini içe aktarma

</td>
</tr>
</table>

## Ekran görüntüleri

**Dört grafik bir arada:** XAUUSD'de Asya, Londra ve New York seans kutuları, EURUSD'de Bollinger ve Fibonacci, ETHUSDT'de Supertrend ve MACD, NAS100'de Ichimoku.

![Dört grafikli düzen: XAUUSD seans kutuları, EURUSD Bollinger ve Fibonacci, ETHUSDT Supertrend ve MACD, NAS100 Ichimoku](belgeler/gorseller/coklu-grafik.png)

**Pine Script:** TradingView'dan kopyalanan kod olduğu gibi çalışır. `plot`, `fill`, `plotshape`, `barcolor`, `bgcolor`, `label`, `line`, `box`, `table` ve `request.security` desteklenir.

![Pine Script örneği: EMA, üst zaman dilimi kapanışı, AL/SAT işaretleri, kutu, eğilim çizgisi ve tablo](belgeler/gorseller/pine.png)

**Sanal işlem:** Pozisyon, bekleyen emir, zarar kes ve kâr al çizgileri grafikte durur. Her çizgide K/Z yazar, çizgiler sürüklenerek değişir. Alttaki panelde hesap özeti ve pozisyonlar görünür.

![Sanal işlem: BTCUSDT'de açık alış pozisyonu, bekleyen limit emir, zarar kes ve kâr al çizgileri, alt panelde pozisyon listesi](belgeler/gorseller/sanal-islem.png)

**Tekrar oynatmada işlem:** Geçmişe dön, işlemini aç, mum mum ilerle. Zarar kes ve kâr al, gerçek zamandaki kurallarla dolar.

![Tekrar oynatmada sanal işlem: alış açılıyor, mumlar ilerliyor, işlem kâr al seviyesinde kapanıyor](belgeler/gorseller/tekrar-islem.gif)

**İstatistik:** Kazanma oranı, kâr faktörü, R, en büyük düşüş ve sermaye eğrisi. Sembol, yön, etiket, gün ve seans kırılımları da var.

![Tekrar hesabının istatistikleri: 16 işlem, kazanma oranı, kâr faktörü, ortalama R, en büyük düşüş ve sermaye eğrisi](belgeler/gorseller/tekrar-istatistik.png)

## Nasıl çalışır?

```mermaid
flowchart LR
    B["Binance<br/>kripto, anahtarsız"] -- "canlı akış + geçmiş" --> S
    M["MetaTrader 5 terminali<br/>forex · endeks · emtia · hisse"] -- "yalnızca okuma" --> S
    S["Kandil sunucusu<br/>Python, yalnızca bu bilgisayarda"] <--> P["Kandil penceresi<br/>Chrome ya da Edge"]
    S --- V[("veri/<br/>ayarlar · çizimler · sanal hesaplar")]
    S --- E["Sanal işlem motoru<br/>pencere kapalıyken de çalışır"]
```

Sunucu yalnızca bu bilgisayardan erişilebilir (`127.0.0.1`). Başka web sitelerinden gelen istekleri reddeder. MetaTrader 5 kapalıysa Kandil onu pencere göstermeden açar, Kandil kapanınca da kapatır. MT5'i sen açtıysan ona dokunmaz.

## Kurulum

**Gerekenler:** Windows 10 ya da 11 ve Python 3.12 veya yenisi. MetaTrader 5 isteğe bağlıdır; olmazsa yalnızca kripto çalışır.

1. **Python'u kur:** [python.org](https://www.python.org/downloads/) adresinden indir. Kurulumun ilk ekranında **"Add Python to PATH"** kutusunu işaretle.
2. **Kandil'i indir:** Sağdaki **Releases** bölümünden en son sürümün `Kandil-….zip` dosyasını indir ve istediğin bir klasöre çıkar. (Geliştirme hâlindeki en yeni kod için: yeşil **Code** düğmesi › **Download ZIP**.)
3. **Paketleri kur:** Klasörün içinde adres çubuğuna `cmd` yazıp Enter'a bas, açılan pencerede şunu çalıştır:
   ```
   python -m pip install -r requirements.txt
   ```
4. **Aç:** `baslat.vbs` dosyasına çift tıkla. İstersen masaüstüne kısayolunu koy. Kapatmak için pencereyi kapatman yeterli; sunucuyu da durdurmak istersen `kapat.vbs`.

İlk açılışta kullanım koşulları ve sorumluluk reddi çıkar; okuyup kabul edince bir daha görünmez. Aynı anda `veri/` klasörü oluşur. Ayarların, çizimlerin, listelerin ve sanal hesapların orada durur. Yedek almak istersen bu klasörü kopyalaman yeter.

### Güncelleme

Kandil her açılışta GitHub'daki son sürüme bakar. Yeni sürüm varsa sürüm notlarıyla birlikte sorar:

- **Şimdi güncelle:** yeni sürüm indirilir, kurulur, Kandil kendini yeniden başlatır. Birkaç saniye sürer.
- **Sonra:** bir sonraki açılışta yine sorar.
- **Bu sürümü atla:** o sürüm bir daha sorulmaz. Daha yeni bir sürüm çıkınca yine sorar.

Güncelleme `veri/` klasörüne (ayarlar, çizimler, alarmlar, sanal hesaplar) ve `gostergeler/benim/` klasörüne (kendi göstergelerin) dokunmaz. Değişen dosyaların eski hâli `veri/guncelleme/` içinde saklanır. Elle denetlemek için: **Ayarlar › Güncelleme › Güncellemeleri denetle**. Program yalnızca GitHub'a "son sürüm hangisi" diye sorar, hiçbir bilgi göndermez.

0.1.1 ya da daha eski bir sürüm kullanıyorsan bu özellik sende yok: bir kereliğine yeni zip'i indirip `veri/` klasörünü yeni klasöre kopyala. Sonraki sürümler kendiliğinden gelir.

<details>
<summary><b>MetaTrader 5 kurulumu (forex, endeks, emtia ve hisse için, ~5 dakika)</b></summary>

<br>

1. [metatrader5.com](https://www.metatrader5.com/) adresinden MetaTrader 5'i indirip kur. Kendi kurumunun MT5'ini de kullanabilirsin.
2. MT5 ilk açıldığında **demo hesap** açmayı önerir. **MetaQuotes-Demo** sunucusunu seç ve formu doldur. Ücretsizdir, gerçek para yoktur.
3. Giriş yaptıktan sonra MT5'i kapatabilirsin. Kandil açılınca terminali kendisi, pencere göstermeden açar.
4. Kandil'in sağ üstünde **● Canlı** yazıyorsa bağlantı tamam. **MT5 yok: yalnızca kripto** yazıyorsa MT5 kurulu değil ya da giriş yapılmamış demektir.

- Kurumların sembol adları kendiliğinden eşlenir. Örneğin NAS100 = USTEC = US100.cash, XAUUSD = GOLD.
- Kurumun sunucu saati geçmiş veriden kendiliğinden bulunur. Bütün saatler seçtiğin saat dilimine çevrilerek gösterilir.
- Kandil MT5'e **hiçbir zaman emir göndermez**, yalnızca fiyat okur.

</details>

<details>
<summary><b>Sorun giderme</b></summary>

<br>

- **"Python bulunamadı" uyarısı:** Python'u kurarken "Add Python to PATH" işaretlenmemiş. Python'u yeniden kurup bu kutuyu işaretle.
- **"Sunucu açılamadı" uyarısı:** Çoğu zaman paketler eksiktir. 3. adımdaki komutu çalıştır. Ayrıntılı hata `veri/sunucu.log` dosyasında.
- **8765 portu başka bir programda kullanılıyor:** Kandil'i `GRAFIK_PORT` ortam değişkeniyle başka bir portta açabilirsin. Örnek: `set GRAFIK_PORT=8780 && python -I -u sunucu/sunucu.py`. Sonra tarayıcıda `http://localhost:8780` adresini aç.
- **Kripto grafikleri açılmıyor:** Binance bazı ülkelerden (ör. ABD) erişimi engelliyor. Türkiye'den çalışıyor.

</details>

## Sanal işlem

Alt çubuktaki **💼 Sanal işlem** ile açılır. Gerçek bir hesap gibi davranması için şunlar hesaba katılır:

| | |
|---|---|
| **Dolum** | Alış ask'ten, satış bid'den dolar (MT5 kuralı). Boşlukta limit emir daha iyi, stop emir daha kötü fiyattan dolar. |
| **Maliyetler** | Varlık sınıfına göre komisyon, ek spread, kayma ve kaldıraç. Varsayılanlar ortalama prop firm koşullarıdır, hepsi değiştirilebilir. |
| **Marjin** | Kullanılan ve serbest marjin, marjin çağrısı, stop out ve tahmini stop out fiyatı. MT5'in kendi hesabıyla karşılaştırılarak test edildi. |
| **Swap ve fonlama** | MT5 swap'ları kurumun gece yarısında işlenir, üçlü gün dahil. Binance vadelide 8 saatte bir fonlama. |
| **Kapalıyken** | Program ya da bilgisayar kapalıyken geçen süre (en fazla 30 gün) açılışta 1 dakikalık mumlarla baştan oynatılır. |
| **Raporlama** | İstatistik, sermaye eğrisi, işlem günlüğü (not, etiket, giriş ve çıkış anının grafik görüntüsü) ve Excel'de açılan CSV. |
| **Tekrar** | Tekrar oynatma için ayrı hesaplar. Canlı hesaplara karışmaz, kendi saati vardır. |

Ayrıntılar: [kullanım kılavuzu › Sanal işlem](belgeler/kullanim.md#sanal-işlem-paper-trading).

## Sık sorulan sorular

**MetaTrader 5 olmadan kullanabilir miyim?**
Evet. Kripto grafikleri, göstergeler, çizimler, alarmlar, tekrar oynatma ve kriptoda sanal işlem MT5 olmadan çalışır. Forex, endeks, emtia ve hisse için MT5 gerekir.

**Mac ya da Linux'ta çalışır mı?**
Şimdilik yalnızca Windows destekleniyor. MetaTrader 5'in Python paketi yalnızca Windows'ta çalışıyor, başlatma dosyaları da Windows için yazıldı.

**Gerçek hesabımda işlem yapar mı?**
Hayır. Kandil yalnızca fiyat okur. MT5'e ya da Binance'e hiçbir emir göndermez. Bunu testler de denetler.

**Verilerim nerede?**
Programın `veri/` klasöründe, yalnızca senin bilgisayarında. Kandil hiçbir yere veri göndermez. Yalnızca Binance'ten ve MT5'ten fiyat alır, açılışta da GitHub'a son sürümün hangisi olduğunu sorar.

**TradingView'daki Pine kodlarını çalıştırabilir miyim?**
Kodu açık olan çoğu göstergeyi kopyalayıp yapıştırabilirsin. Pine kodları [PineTS](https://github.com/LuxAlgo/PineTS) ile çalışır. Kodu gizli göstergeler hiçbir şekilde çalıştırılamaz.

**İngilizce arayüz var mı?**
Henüz yok. Arayüz şimdilik yalnızca Türkçe; İngilizce sonraki sürümlerde gelecek.

## Proje yapısı

```
sunucu/        Python sunucusu (aiohttp): veri kaynakları, sanal işlem motoru
web/           Arayüz (KLineChart, CodeMirror, PineTS: web/kutuphane/)
gostergeler/   Hazır göstergeler (hazir/), senin göstergelerin (benim/), kılavuz (BENIOKU.md)
testler/       Testler
belgeler/      Kullanım kılavuzu ve görseller
baslat.vbs     Kandil'i açar
kapat.vbs      Sunucuyu kapatır
```

**Testler:**

```
python -I testler/sanal_test.py     # sanal işlem motoru (MT5 açıksa MT5'in kendi hesaplarıyla da karşılaştırır)
python -I testler/mt5siz_test.py    # MT5 olmadan çalışma
python -I testler/calistir.py       # gösterge hesapları (sunucu açıkken, Node.js gerekir)
python -I testler/mt5_test.py       # MT5 saat ve sembol adları (MT5 gerekir)
```

Kendi göstergeni yazmak için: [gostergeler/BENIOKU.md](gostergeler/BENIOKU.md) ya da programda **</> Editör** › 📖 Kılavuz.

## Katkı

Hata bildirimi ve öneriler için **Issues** sekmesini kullan. Değişiklik önerilerin (pull request) de memnuniyetle karşılanır. Kod, yorumlar ve arayüz Türkçedir.

## Lisans

Kandil [GNU Affero Genel Kamu Lisansı v3.0](LICENSE) (AGPL-3.0) ile dağıtılır. Kullanabilir, değiştirebilir ve paylaşabilirsin. Değiştirip dağıtırsan ya da başkalarına sunarsan, kaynak kodunu da aynı lisansla açman gerekir. Kullanılan kütüphaneler ve lisansları: [UCUNCU-TARAF.md](UCUNCU-TARAF.md).

## Sorumluluk reddi

Kandil bir analiz ve eğitim aracıdır, **yatırım tavsiyesi değildir**. Veriler hatalı, eksik ya da gecikmeli olabilir. Sanal işlem sonuçları gerçek işlem sonuçlarını göstermez. Program olduğu gibi, hiçbir garanti verilmeden sunulur. Kullanımdan doğan her türlü sonuç kullanıcıya aittir.

TradingView, Pine Script, MetaTrader, MetaQuotes ve Binance, sahiplerinin markalarıdır. Kandil bu şirketlerin hiçbiriyle bağlantılı değildir; onlar tarafından desteklenmez ya da onaylanmaz.

<details>
<summary><b>English</b></summary>

<br>

**Kandil** is a free, open-source charting, indicator and paper-trading app that runs locally on your Windows PC. It shows crypto data from Binance's public API and forex, index, commodity and stock data from a local MetaTrader 5 terminal (a free demo account is enough). Features: 40+ indicators, Pine Script v5/v6 support via PineTS, 60+ drawing tools, multi-chart layouts, alerts, bar replay, and realistic paper trading with margin, swaps, statistics, a trade journal and replay trading. Kandil never sends real orders. The user interface is currently Turkish only; English is planned. License: AGPL-3.0.

</details>
