# Kandil kullanım kılavuzu

Kandil'in bütün özelliklerinin ayrıntılı anlatımı. Kurulum ve genel tanıtım için ana sayfadaki [README](../README.md)'ye bak.

**İçindekiler:** [Açma ve kapatma](#açma-ve-kapatma) · [Veri](#veri) · [Özellikler](#özellikler) · [Sanal işlem](#sanal-işlem-paper-trading) · [Klasörler](#klasörler) · [Bilinen sınırlar](#bilinen-sınırlar)

## Açma ve kapatma
- **Aç:** program klasöründeki `baslat.vbs` (çift tıkla; istersen masaüstüne kısayolunu koy). Sunucu arka planda açılır, sekmesiz bir pencere gelir (Chrome ya da Edge; ikisi de yoksa varsayılan tarayıcı).
- **Kapat:** Pencereyi kapatmak yeterli. Sunucuyu da durdurmak istersen `kapat.vbs`.
- **Elle çalıştırma:** `python -I -u sunucu/sunucu.py`, sonra tarayıcıda `http://localhost:8765`.
- **MetaTrader'ı Kandil yönetir:** MT5 kapalıysa Kandil onu **pencere göstermeden** açar. Son Kandil penceresi kapandıktan 60 saniye sonra (F5 için pay) onu düzgünce kapatır (çarpıya basmak gibi, zorla değil); pencereyi yeniden açınca birkaç saniyede gizli açılır. `kapat.vbs` de kapatır.
  - MT5'i **sen açtıysan** (Kandil'den önce) Kandil ona hiç dokunmaz, kapatmaz.
  - MT5 gizliyken masaüstündeki MT5 simgesine tıklarsan gizli pencere görünür olur ve terminal artık senindir: Kandil kapatmaz.
  - MT5 kendini güncelleyip yeniden başlarsa yenisi de gizlenir.
  - Terminalin yeri ilk bağlantıda `veri/mt5.json`'a yazılır. Açılamazsa forex, metal, endeks ve hisseler akmaz, kripto akmaya devam eder.

## Veri
| Kaynak | Ne verir | Not |
|---|---|---|
| Binance | Bütün spot pariteler, saniyelik grafik dahil | Anahtar gerekmez, gecikme ~0,15 sn |
| Binance vadeli | Sürekli vadeli (perpetual) sözleşmeler, TradingView'daki gibi `.P` ekiyle: `BTCUSDT.P` | Saniyelik grafik yok. Binance vadeli akışlarını `/market` (işlemler) ve `/public` (emir defteri) adreslerine ayırdı |
| MT5 (ör. MetaQuotes-Demo ya da kendi kurumun) | Forex, altın, gümüş, endeks CFD'leri, ~13.000 Nasdaq hissesi | Kurumun sunucu saati bağlanınca geçmiş veriden kendiliğinden bulunur (MetaQuotes-Demo: New York + 7 saat), gerçek saate çevrilerek gösterilir |

- Sembol adları kuruma göre kendiliğinden eşlenir: NAS100 = USTEC / US100.cash / USTECm, GER40 = DE40, XAUUSD = GOLD gibi. Kurum ekleri (.a, m, .cash, #) atılır. Başka kuruma ya da hesaba geçince izleme listesindeki kodlar kendiliğinden düzeltilir. Hisselerde eşdeğer ad kullanılmaz (GOLD = Barrick hissesi).
- MT5 geçmişi "Araçlar > Seçenekler > Grafikler > Grafikteki en fazla çubuk" ayarıyla sınırlı (100.000). Daha uzun 1 dakikalık geçmiş için bu ayarı büyütebilirsin.
- Kaynağın vermediği zaman dilimleri (45 dakika, 3 saat, 2 gün, 15 saniye...) küçük mumlar birleştirilerek üretilir.

## Özellikler
- **İzleme listesi:** canlı fiyat, değişim, yüzde; sürükleyerek sırala, ✕ ile çıkar, sağ tık menüsü, ＋ ile ekle.
- **Birden fazla liste:** listenin adına tıkla: listeler arasında geç, yeni liste oluştur, yeniden adlandır, kopyala, sil. Sağ tık menüsünden bir sembolü başka listeye, o listeye geçmeden ekle.
- **TradingView listesini içe aktarma:** TradingView'da "Listeyi dışa aktar" ile inen .txt'nin içeriğini yapıştır (`BINANCE:BTCUSDT,OANDA:XAUUSD,...`). Borsa önekine göre doğru kaynak seçilir (TVC:GOLD = altın, NYSE:GOLD = Barrick hissesi); bulunamayanlar listelenir.
- **Renkli bayraklar:** 7 renk (kırmızı, mavi, yeşil, turuncu, mor, turkuaz, pembe). Satırın solundaki bayrağa tıkla (son kullanılan renk) ya da sağ tıklayıp renk seç; Alt+Enter grafikteki sembolü bayraklar. Her renk kendi listesini oluşturur (liste menüsünde "Bayraklı listeler"); bir sembolün tek bayrağı olur.
- **Sembol arama:** grafikteyken bir harf yazman yeter. Kategoriler: kripto, forex, endeks, emtia, hisse.
- **Zaman dilimleri:** favoriler (☆ ile seç), saniye (kripto), özel zaman dilimi ekleme; rakam yazınca hızlı değiştirme (5 → 5 dakika, 4s → 4 saat, 1G, 1H, 1A, 15sn).
- **Grafik tipleri:** mum, içi boş mum, çubuk, çizgi, alan, Heikin Ashi. Ölçek: normal, logaritmik, yüzde, ters.
- **Çizim araçları (70'ten fazla):** trend, ışın, bilgi çizgisi, uzatılmış, trend açısı, yatay/dikey/çapraz çizgiler; paralel kanal, regresyon trendi, düz üst/alt, ayrık kanal; Andrews/Schiff çatalları; Fibonacci (düzeltme, uzatma, kanal, zaman bölgesi, trende dayalı zaman, yelpaze, daire, yay, kama, sarmal); Gann (kutu, yelpaze, kare); XABCD, Cypher, ABCD, üçgen, üç sürüş, omuz baş omuz, Elliott dalgaları; uzun/kısa pozisyon, tahmin, fiyat/tarih aralıkları, sabit aralıklı hacim profili, çapalı VWAP; dikdörtgen, döndürülmüş dikdörtgen, daire, elips, üçgen, yay, eğri, çift eğri, çoklu çizgi, yol, fırça, vurgulayıcı; metin, sabit metin, not, fiyat etiketi, fiyat notu, balon, işaret, bayrak, oklar.
- **Her çizim için:** seçince üstte küçük araç çubuğu, çift tıkla ayar penceresi (Stil, Metin, Koordinatlar, Görünürlük), araç başına birden fazla **şablon** ve "varsayılan olarak kaydet", kilitle, gizle, klonla, kopyala/yapıştır, öne/arkaya, mıknatıs (Ctrl basılı tutunca geçici mıknatıs), çizerken ya da noktayı sürüklerken Shift basılıysa çizgi 0°/45°/90° katlarına oturur, yarım çizimde sağ tık (ya da Esc) çizimi iptal eder, Ctrl + sol tıkla sürükleyerek çoklu seçim (kutunun içindeki çizimler; birlikte renk/kalınlık/stil, kilitle, Delete ile hepsini sil), çizim modunu koru, silgi, geri al/yinele, nesne ağacı. Çizimler sembol başına kaydedilir, aynı sembolü açan bütün grafiklerde görünür.
- **Göstergeler (38 hazır + 4 order flow + kendi yazdıkların):** Seans kutuları (Asya/Londra/New York; saat, ad, renk, kalınlık, saydamlık ayarlı), SMA, EMA, WMA, HMA, VWMA, ALMA, MA kesişimi, Bollinger, Keltner, Donchian, VWAP, Supertrend, Ichimoku, Parabolik SAR, Pivot noktaları, Hacim, VPVR, LSMA, RSI, MACD, Stokastik, Stokastik RSI, ATR, DMI/ADX, CCI, MFI, OBV, CMF, Williams %R, Momentum, ROC, AO, TRIX, TSI, CMO, standart sapma, BB genişliği, karşılaştırma. Hepsi `gostergeler/hazir/` içinde ayrı .js dosyası ve ortak `ta` kütüphanesini (Pine `ta.*` karşılıkları, `web/js/ta.js`) kullanır. **Göstergenin üstüne gösterge:** göstergenin ⋯ menüsünden "Bu göstergenin üstüne gösterge ekle" ya da ayarlardaki Kaynak listesinden başka bir göstergenin çizgisi (ör. RSI'ın üstüne SMA); Pine göstergeleri kaynak olabilir ama üstüne eklenemez.
- **Order flow (yalnızca Binance spot ve vadeli; göstergeler › Order flow, her biri ayrı açılıp kapanır):**
  - **Delta** ve **Kümülatif delta (CVD):** her mumda piyasa emriyle alanların hacmi eksi satanların. Binance mum verisindeki alıcı hacminden gelir: bütün geçmişte çalışır, ek indirme yok, canlıda anlık güncellenir.
  - **Footprint:** mumun her fiyat seviyesinde satış × alış hacmi, çapraz dengesizlikler (varsayılan %300), POC çerçevesi, mum altında delta ve hacim. Yakınlaştırınca sayılar (mum genişliği ~46 px ve üstü), uzaklaştırınca renkli ısı görünümü.
  - **Mum içi hacim profili:** her mumun üstünde seviye seviye hacim çubukları, POC ve %70 değer alanı.
  - Footprint ve profil için işlemler **yalnızca bellekte** tutulur, diske yazılmaz: açınca son 2 saatin (ayarlanabilir, en fazla 12) işlemleri bir kez indirilir, sonra canlı akar. 90 saniye kullanılmazsa akış kapanır, bellek boşalır. Daha eski mumlarda footprint boş kalır. BTC spot'ta 1 saat ≈ 60 bin işlem, birkaç saniye; vadelide ≈ 100 bin işlem, Binance sınırı yüzünden ≈ 20 saniye.
  - Doğrulama: tamamlanmış mumlarda footprint'in toplam ve alım hacmi Binance'in kendi mum hacmiyle birebir aynı.
- **Pine Script:** TradingView'dan kopyalanan Pine v5/v6 kodu yapıştırılıp çalıştırılabilir (PineTS, ayrı iş parçacığında). Girdilerden ayar penceresi oluşur, label/line/box/table dahil çizimler bizim grafikte gösterilir.
- **Kendi göstergeni yazma:** üstte **</> Editör** (renkli kod, Ctrl+S kaydet, Ctrl+Enter grafiğe ekle, hata satırı gösterimi). Dosyalar `gostergeler/benim/` klasörüne yazılır; klasöre elle konan dosyalar da yüklenir. Pine'daki plot, hline, fill, plotshape, barcolor, bgcolor, label, line, box, table, polyline, alertcondition, request.security karşılıkları ve tuvale serbest çizim var. Kılavuz: `gostergeler/BENIOKU.md` (editörde 📖). Örnek: hazır göstergelerdeki "Örnek: bütün çizim komutları".
- **Çoklu grafik:** 1, 2, 3, 4, 6, 8'li düzenler; sembol, zaman dilimi, artı imleci ve zaman eşitleme; düzenleri ad vererek kaydetme.
- **Alarmlar:** fiyat seviyesi (kesişim, yukarı/aşağı kesişim, büyüktür/küçüktür) ya da çizime bağlı (yatay çizgi, trend çizgisi, ışın, paralel kanal, dikdörtgene girme/çıkma). Ses, masaüstü bildirimi, günlük. Alarm çizgisi grafikte sürüklenerek değiştirilebilir. **Alarmlar pencere açıkken çalışır.**
- **Çubuk tekrar oynatma:** başlangıç çubuğunu seç, oynat/duraklat, adım adım ilerle, hız seç. Göstergeler geleceği görmez: başka zaman dilimi ya da sembol verisi (`request.security`, `veri.sembol`) de tekrar noktasında kesilir, o an oluşmakta olan üst zaman dilimi çubuğu o ana kadarki mumlardan kurulur. Tekrar oynatmada gösterge alarmları çalmaz.
- **Ayarlar:** mum renkleri, durum çizgisi, ölçekler, kanvas (arka plan düz/gradyan, ızgara, artı imleci, filigran, yazı boyutu, marjlar), saat dilimi, alarmlar; ayar şablonları.
- **Sağ tık menüsü:** grafikte boş yere sağ tıklayınca tıklanan fiyattan alarm ekle, yatay çizgi çiz, fiyatı kopyala; gösterge ekle, çizimleri/göstergeleri kaldır, ölçek (log, yüzde, ters), ayarlar, grafiği sıfırla. Çizimin üstüne sağ tıklayınca çizimin kendi menüsü açılır.
- **Diğer:** grafik resmini indir veya panoya kopyala, tam ekran, çubuk kapanışına geri sayım, klavye kısayolları (`?`).


## Sanal işlem (paper trading)

### Genel
Alt çubuktaki "💼 Sanal işlem" ile açılır. Tamamen sanaldır, MT5'e ya da Binance'e hiçbir emir gitmez (testler bunu denetler). İstediğin kadar hesap (bakiye, para birimi, kaldıraç, hedging ya da netting). Maliyetler varlık sınıfına göre (forex, metal, endeks, enerji, hisse, kripto): komisyon (lot başına ya da %), ek spread (puan), en az spread (%); varsayılanlar ortalama prop firm koşulları (forex/metal 2,5 $/lot/yön, endeks/enerji 0, kripto %0,035, kripto en az spread %0,02).

### Emirler ve risk
Piyasa, limit ve stop emirleri, zarar kes / kâr al, kısmi kapama; grafikteki SAT / AL kutularına tıklayınca emir penceresi açılır. Risk hesaplayıcı: miktar hesabın %'si ya da tutar olarak riskle verilebilir, lot zarar kes uzaklığından ve gidiş-dönüş komisyondan hesaplanır.

### Grafikte işlem
Grafikte pozisyon, bekleyen emir, zarar kes ve kâr al çizgileri (K/Z ve hesabın %'si yazar, sürüklenerek değişir, ✕ ile kapatılır; pozisyon çizgisini kâr yönüne sürükleyince kâr al, zarar yönüne sürükleyince zarar kes oluşur), kapanmış işlemlerin giriş/çıkış okları. Grafikte sağ tık: tıklanan fiyattan limit/stop emir. Uzun/Kısa pozisyon aracının çubuğunda "💼 Sanal emre çevir".

### Gerçekçilik
Sınıf başına kaldıraç (FTMO 2-Step: forex 1:100, metal 1:30, endeks 1:50, kripto 1:3) ve kayma; kullanılan/serbest marjin, marjin seviyesi, marjin çağrısı ve stop out (en çok zarardaki pozisyon kapanır), tahmini stop out fiyatı; MT5 swap'ları (puan, para birimi, faiz; üçlü gün, kurumun gece yarısında), Binance vadeli fonlaması; swapsız hesap. Emirler: stop-limit, süreli (gün sonu, tarih), takip eden stop, kademeli kâr al, başa baş, ters çevir, tümünü kapat. Marjin MT5'in order_calc_margin sonucuyla karşılaştırılarak test edildi.

### Program kapalıyken (çevrimdışı telafi)
Program ya da bilgisayar kapalıyken geçen süre (en fazla 30 gün) açılışta 1 dakikalık mumlarla baştan oynatılır (mum içi yol O→L→H→C / O→H→L→C, geçilen seviyeler tam seviyesinden, açılış boşluğunda açılıştan; aynı mumda SL ve TP için varsayılan önce SL); olanlar geçmişte "çevrimdışı" işaretli, açılışta özet bildirimi gelir. Dolumlar MT5 kuralıyla (alış ask'ten, satış bid'den; boşlukta limit daha iyi, stop daha kötü fiyattan). Motor sunucuda çalışır (`sunucu/sanal.py`, kayıt `veri/sanal.db`): emirler pencere kapalıyken de takip edilir, sanal emri olan semboller izlemede kalır, MT5 sembolünde açık sanal işlem varken terminal uyutulmaz. K/Z hesabı MT5'in `order_calc_profit` sonucuyla karşılaştırılarak test edildi (`testler/sanal_test.py`).

### İstatistik, günlük ve CSV
"İstatistik" sekmesinde kazanma oranı, kâr faktörü, ortalama kazanç/kayıp, beklenen değer, ortalama ve toplam R (risk, zarar kesin ilk konduğu andan), en büyük düşüş (para ve %), seriler, süreler; bakiye ve varlık eğrisi (en büyük düşüş bölgesi işaretli); sembole, yöne, etikete, haftanın gününe ve seansa göre kırılımlar (gün ve seans seçili saat dilimine göre), etikete ve sembole göre süzme. "Günlük" sekmesi: her işleme sonradan not ve etiket (isteğe bağlı), açılış ve kapanış anında grafiğin görüntüsü kendiliğinden (giriş, SL, TP ve çıkış çizgileri görüntüye işlenir; kapatılabilir) ya da "📷 Aktif grafiği ekle" ile elle; görüntüler `veri/sanal_goruntuler/` klasöründe, hesap silinince ya da sıfırlanınca onlar da silinir. "⬇ CSV": Excel'in Türkçe ayarına uygun (noktalı virgül, ondalık virgül, UTF-8 BOM).

### Tekrar oynatmada işlem
Hesap oluştururken Tür → Tekrar. Tekrar başlayınca en son kullanılan tekrar hesabı seçilir (çıkınca önceki hesaba dönülür); her ilerleyen mum sunucudaki aynı motora gider, mum içi yol ve dolum kuralları çevrimdışı telafidekiyle aynı (testte birebir aynı sonuç). Tekrar hesabının kendi saati ve fiyatı vardır, canlı hesaplara karışmaz; saat geri gitmez (daha eski bir başlangıçta sıfırla / yeni hesap / yalnızca izle sorulur). Spread sembol ilk oynatıldığında sabitlenir. Grafikte, emir penceresinde ve SAT/AL kutularında tekrar fiyatı görünür; istatistik ve günlük tekrar hesabına ayrı tutulur.

## Klasörler
- `sunucu/`: Python sunucusu (aiohttp). `mt5_kaynak.py`, `binance_kaynak.py`, `semboller.py`.
- `web/`: arayüz. Grafik kütüphanesi KLineChart 10.0.4 (Apache 2.0), editör CodeMirror 5 (MIT), Pine çalıştırıcısı PineTS 0.13.1 (AGPL-3.0); hepsi `web/kutuphane/` içinde.
- `gostergeler/`: hazır göstergeler (`hazir/`), senin göstergelerin (`benim/`, git'e girmez), kılavuz (`BENIOKU.md`).
- `testler/`: hesap kütüphanesinin testleri (`python -I testler/calistir.py`, sunucu açıkken; Node.js gerekir), MT5 saat ve sembol adı testleri (`python -I testler/mt5_test.py`, MT5 gerekir), sanal işlem motoru (`python -I testler/sanal_test.py`), MT5'siz çalışma (`python -I testler/mt5siz_test.py`).
- `veri/`: ayarlar, çizimler, alarmlar, izleme listesi (`durum.json`, `semboller.json`), sunucu günlüğü. Yedek almak istersen bu klasörü kopyala.

## Bilinen sınırlar
- Arayüz şimdilik yalnızca Türkçe.
- MT5 yalnızca Windows'ta çalışır. MT5 yoksa forex, endeks, emtia ve hisse grafikleri açılmaz; kripto çalışır.
- Pine Script kodları PineTS ile çalışır (`gostergeler/BENIOKU.md`, "Pine Script ile yazmak"). Bilinen PineTS hatası: blok içindeki `request.security`. PineTS AGPL-3.0 lisanslı; bu yüzden Kandil de AGPL-3.0 (bkz. `LICENSE`, `UCUNCU-TARAF.md`).
- Endeks fiyatları CFD fiyatıdır, kurumdan kuruma birkaç puan fark olabilir.
- Hafta sonu forex, metal ve endeksler kapalıdır (listede gri nokta).
- Veri için internet gerekir (Binance ve MT5 sunucusu).
