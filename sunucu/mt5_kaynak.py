"""MT5'ten okuma (yalnızca okuma, emir yok).

MT5 mum ve fiyat zamanlarını kurumun kendi sunucu saatiyle verir, gerçek saatle değil.
MetaQuotes-Demo'da sunucu saati = New York saati + 7 saat (forex günü NY 17:00'de biter), ama bu kurumdan kuruma
değişir. Bağlanınca kurumun saat düzeni geçmiş veriden kendiliğinden bulunur (saat_modeli_bul).
Bütün zamanlar dışarıya gerçek UTC milisaniye olarak verilir.
"""
import json, os, threading, time, datetime as dt
from pathlib import Path
from zoneinfo import ZoneInfo
import psutil

# MetaTrader5 paketi isteğe bağlı: yoksa (kurulmamış ya da GRAFIK_MT5_YOK=1) program yalnızca Binance ile çalışır.
# Yerine geçen nesne bağlantısı hiç kurulamayan bir terminal gibi davranır (her çağrı None döner).
class _PaketYok:
    def __getattr__(self, ad):
        if ad.startswith("TIMEFRAME_"):
            return 0
        return lambda *a, **k: None


try:
    if os.environ.get("GRAFIK_MT5_YOK") == "1":
        raise ImportError("GRAFIK_MT5_YOK=1")
    import MetaTrader5 as mt5
    PAKET = True
except ImportError:
    mt5 = _PaketYok()
    PAKET = False
from semboller import kod_bul, ad_dizini
import mt5_pencere

YOL_DOSYASI = Path(__file__).resolve().parent.parent / "veri" / "mt5.json"   # terminalin yeri (bir kez bulunur)
VARSAYILAN_YOL = r"C:\Program Files\MetaTrader 5\terminal64.exe"

NY = ZoneInfo("America/New_York")
UTC = dt.timezone.utc

TF = {"1m": mt5.TIMEFRAME_M1, "2m": mt5.TIMEFRAME_M2, "3m": mt5.TIMEFRAME_M3, "4m": mt5.TIMEFRAME_M4, "5m": mt5.TIMEFRAME_M5,
      "6m": mt5.TIMEFRAME_M6, "10m": mt5.TIMEFRAME_M10, "12m": mt5.TIMEFRAME_M12, "15m": mt5.TIMEFRAME_M15, "20m": mt5.TIMEFRAME_M20,
      "30m": mt5.TIMEFRAME_M30, "1h": mt5.TIMEFRAME_H1, "2h": mt5.TIMEFRAME_H2, "3h": mt5.TIMEFRAME_H3, "4h": mt5.TIMEFRAME_H4,
      "6h": mt5.TIMEFRAME_H6, "8h": mt5.TIMEFRAME_H8, "12h": mt5.TIMEFRAME_H12, "1d": mt5.TIMEFRAME_D1,
      "1w": mt5.TIMEFRAME_W1, "1M": mt5.TIMEFRAME_MN1}
TURLER = {"forex": "forex", "indexes": "endeks", "metals": "emtia", "nasdaq": "hisse", "crypto": "kripto",
          "energies": "emtia", "commodities": "emtia", "stocks": "hisse"}
EN_FAZLA = 99_999  # MT5'teki "grafikteki en fazla çubuk" ayarından bir eksik olmalı

# ---------- Sunucu saati ----------
# Sunucu saati = (bölgenin yerel saati) + fark. Kurumların çoğu "New York + 7" kullanır; bazıları sabit UTC+2/+3,
# bazıları Avrupa yaz saatine uyar. Eşitlikte listede öndeki seçilir.
ADAY_BOLGELER = ["America/New_York", "Europe/Athens", "Europe/London", "Europe/Berlin", "UTC"]
SAAT = {"bolge": NY, "fark": 7 * 3600, "aciklama": "New York + 7 saat (varsayılan, henüz denetlenmedi)"}


def srv2utc(ts):
    yerel = dt.datetime.fromtimestamp(int(ts) - SAAT["fark"], UTC).replace(tzinfo=None)
    return int(yerel.replace(tzinfo=SAAT["bolge"]).timestamp())


def utc2srv(ts):
    b = dt.datetime.fromtimestamp(int(ts), SAAT["bolge"]).replace(tzinfo=None)
    return int(b.replace(tzinfo=UTC).timestamp()) + SAAT["fark"]


# Başka kurumların klasör adları (MetaQuotes dışı) ve hesap modu (trade_calc_mode): yalnızca MetaQuotes adları
# tanınınca "Indices", "Shares", "Cryptocurrencies" "diger" oluyor, sanal işlemde forex kaldıracı uygulanıyordu (L22, K29)
TUR_ANAHTARLARI = [("kripto", ("crypto",)), ("forex", ("forex", "fx", "currenc", "major", "minor", "exotic")), ("endeks", ("indic", "index", "cash")),
                   ("hisse", ("share", "stock", "equit", "nasdaq", "nyse", "cfd stock")),
                   ("emtia", ("metal", "gold", "silver", "energ", "oil", "commod", "spot"))]


def _tur(yol, mod=None):
    kok = str(yol or "").split("\\")[0].lower()
    if kok in TURLER:
        return TURLER[kok]
    tam = str(yol or "").lower()
    for tur, anahtarlar in TUR_ANAHTARLARI:
        if any(a in tam for a in anahtarlar):
            return tur
    # Hesap modu: 0/5 forex, 3 endeks CFD'si, 32+ borsa hissesi/vadelisi
    return {0: "forex", 5: "forex", 3: "endeks", 32: "hisse", 33: "endeks", 34: "endeks", 35: "hisse"}.get(mod, "diger")


def _fark_yazisi(sn):
    s = sn / 3600
    return f"{'+' if s >= 0 else '−'} {abs(s):g} saat"


def saat_modeli_bul(acilislar):
    """acilislar: forex piyasasının haftalık açılışındaki ilk mumların SUNUCU saati (sn).
    Forex her hafta Pazar 17:00 New York'ta açılır. Her aday bölge için "sunucu saati − açılışın o bölgedeki
    yerel saati" farkını hesaplar; her hafta aynı çıkan (en tutarlı) bölgeyi seçer.
    Döner: (bölge adı, fark sn, tutarlılık 0-1, hafta sayısı) ya da None."""
    acilis_anlari = []
    for s in acilislar:
        g = dt.datetime.fromtimestamp(s, UTC).date()
        en = None
        for d in range(-3, 4):
            gun = g + dt.timedelta(days=d)
            if gun.weekday() == 6:
                u = dt.datetime(gun.year, gun.month, gun.day, 17, tzinfo=NY).timestamp()
                if en is None or abs(s - u) < abs(s - en):
                    en = u
        if en is not None and abs(s - en) <= 15 * 3600:  # hafta içi tatil boşluklarını ele
            acilis_anlari.append((s, en))
    if len(acilis_anlari) < 6:
        return None
    sonuc = []
    for i, ad in enumerate(ADAY_BOLGELER):
        z = ZoneInfo(ad)
        sayac = {}
        for s, u in acilis_anlari:
            yerel = dt.datetime.fromtimestamp(u, z).replace(tzinfo=UTC).timestamp()
            fark = round((s - yerel) / 1800) * 1800
            sayac[fark] = sayac.get(fark, 0) + 1
        fark, adet = max(sayac.items(), key=lambda x: x[1])
        sonuc.append((adet, -i, ad, fark))
    adet, _, ad, fark = max(sonuc)
    oran = adet / len(acilis_anlari)
    return (ad, int(fark), oran, len(acilis_anlari)) if oran >= 0.6 else None


class MT5:
    """Bütün çağrılar tek iş parçacığından yapılmalı (sunucu bunu sağlar).

    Terminal yönetimi: MT5 kapalıysa Kandil onu pencere göstermeden açar ("bizim" terminal) ve Kandil penceresi
    kapanınca (uyu) ya da sunucu kapanınca düzgünce kapatır. MT5'i sen açtıysan Kandil ona hiç dokunmaz.
    Gizliyken MT5 simgesine tıklarsan pencere görünür olur ve terminal artık senindir: Kandil onu kapatmaz."""

    def __init__(self, kodlar):
        self.kodlar = list(kodlar)
        self.bagli = False
        self.uyku = False            # Kandil penceresi kapalı: MT5'e bağlanma, terminali açma
        self.bizim = None            # Kandil'in gizli açtığı terminalin süreç kimliği
        self._saat_sunucusu = None   # saat düzeninin bulunduğu hesap sunucusu
        self._isimler = (None, {})
        self._izleyici = None
        self.neden = None            # bağlı değilse neden: "paket" (MetaTrader5 paketi yok) ya da "terminal"
        self.baslatabilir = True     # terminali Kandil başlatabilir mi: yalnızca açılışta ve pencere yeniden açılınca.
                                     # Bağlandıktan sonra terminal kapanırsa (kullanıcı kapattı) yeniden AÇILMAZ.
        self._sonraki = 0.0          # başarısız bağlantıdan sonra bir sonraki deneme zamanı (sürekli denemesin)

    # ---------- Terminal yönetimi ----------
    def _kayitli_yol(self):
        try:
            y = json.loads(YOL_DOSYASI.read_text(encoding="utf-8")).get("yol")
            if y and os.path.exists(y):
                return y
        except (OSError, ValueError):
            pass
        return None

    def _yol(self, calisan):
        # Birden çok terminal açıkken önce kayıtlı yoldaki: süreç numarasına göre seçilen kurum açılıştan açılışa
        # değişiyor, liste kodları her seferinde başka kuruma göre yeniden yazılıyordu (L25)
        kayitli = self._kayitli_yol()
        if calisan:
            return next((y for _, y in calisan if mt5_pencere.ayni_yol(y, kayitli)), calisan[0][1])
        return kayitli or (VARSAYILAN_YOL if os.path.exists(VARSAYILAN_YOL) else None)

    def _yolu_kaydet(self):
        try:
            t = mt5.terminal_info()
            y = os.path.join(t.path, "terminal64.exe") if t else None
            if y and os.path.exists(y):
                YOL_DOSYASI.parent.mkdir(exist_ok=True)
                YOL_DOSYASI.write_text(json.dumps({"yol": y}, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    def _sahiplen(self, pid, neden):
        self.bizim = pid
        try:
            self._bizim_yol = psutil.Process(pid).exe()  # yeniden başlayan ya da "aç" isteği yapan süreç bununla tanınır
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            self._bizim_yol = None
        print(f"MT5 {neden} (gizli, süreç {pid}); Kandil kapanınca o da kapanacak", flush=True)
        if not (self._izleyici and self._izleyici.is_alive()):
            self._izleyici = threading.Thread(target=self._izle, daemon=True)
            self._izleyici.start()

    def _izle(self):
        """Gizli terminali izler. Kullanıcı MT5'i açmaya çalışırsa (ikinci kopya ~0,7 sn yaşar) pencereyi gösterir
        ve terminali kullanıcıya bırakır. MT5 kendini güncelleyip yeniden başlarsa yenisini gizler."""
        while self.bizim:
            try:
                pid = self.bizim
                if not psutil.pid_exists(pid):
                    # Kapandı (güncelleme ya da çökme): birkaç saniye içinde yenisi açılırsa onu da gizle. Yalnızca aynı
                    # exe'den ve ölümden SONRA başlayan süreç: yoksa kullanıcının kendi açtığı MT5 sahipleniliyordu (L8)
                    olum, son = time.time() - 1, time.time() + 15
                    yeni = None
                    while time.time() < son and not yeni:
                        time.sleep(0.5)
                        yeni = next((p for p, y in mt5_pencere.surecler() if mt5_pencere.ayni_yol(y, getattr(self, "_bizim_yol", None)) and mt5_pencere.baslangic(p) >= olum), None)
                    if yeni and not self.uyku:
                        time.sleep(2)
                        w = mt5_pencere.ana_pencere(yeni)
                        if w and w[3]:
                            mt5_pencere.u32.ShowWindow(w[0], mt5_pencere.SW_HIDE)
                        self.bizim = yeni
                        print(f"MT5 yeniden başladı (güncelleme?), yeni terminal de gizlendi (süreç {yeni})", flush=True)
                    else:
                        self.bizim = None
                    continue
                if mt5_pencere.gizli_mi(pid) is False:  # None: pencere yok (güncelleniyor), bilinmiyor (L20)
                    print("MT5 penceresi görünür oldu: terminal artık senin, Kandil kapatmayacak", flush=True)
                    self.bizim = None
                    break
                if any(p != pid and mt5_pencere.ayni_yol(y, getattr(self, "_bizim_yol", None)) for p, y in mt5_pencere.surecler()):  # başka kurumun MT5'i sayılmaz (L18)
                    # Biri MT5'i açmaya çalıştı: ikinci kopya kapanır, sonra pencereyi göster
                    time.sleep(1.5)
                    if psutil.pid_exists(pid):
                        mt5_pencere.goster(pid)
                        print("MT5'i açmak istedin: gizli pencere gösterildi, terminal artık senin", flush=True)
                        self.bizim = None
                        break
            except Exception as e:
                print("MT5 izleme hatası:", e, flush=True)
            time.sleep(0.25)

    def uyu(self):
        """Kandil penceresi kapandı: bağlantıyı bırak, Kandil'in açtığı (hâlâ gizli) terminali kapat."""
        self.uyku = True
        self._birak()

    def uyan(self):
        if self.uyku:
            self.uyku = False
            self.baslatabilir, self._sonraki = True, 0.0  # pencere yeniden açıldı: terminal gerekirse (gizli) açılabilir
            print("Kandil penceresi açıldı: MT5'e bağlanılıyor", flush=True)
            return self.baglan()
        return self.bagli

    def _birak(self):
        try:
            mt5.shutdown()
        except Exception:
            pass
        self.bagli = False
        pid, self.bizim = self.bizim, None
        if pid and psutil.pid_exists(pid):
            if mt5_pencere.gizli_mi(pid) is not False:  # pencere yoksa da (açılıyor) bizimdir, kapatılır (L20)
                ok = mt5_pencere.kapat(pid)
                print("Kandil'in açtığı MT5 kapatıldı" if ok else "MT5 kapanmadı, açık bırakıldı", flush=True)
            else:
                print("MT5 penceresi görünür: açık bırakıldı", flush=True)

    def isimler(self):
        """Kurumdaki bütün sembol kodları {kod: tür} (hesap sunucusu değişmedikçe önbellekten)."""
        if not self._saglam():
            return set()
        hesap = getattr(mt5.account_info(), "server", None)
        if self._isimler[0] != hesap or not self._isimler[1]:
            self._isimler = (hesap, {s.name: _tur(s.path, getattr(s, "trade_calc_mode", None)) for s in mt5.symbols_get() or []})
        return self._isimler[1]

    def saati_bul(self):
        """Kurumun saat düzenini bulur: önce geçmiş veriden (haftalık açılışlar), olmazsa canlı fiyattan."""
        hesap = getattr(mt5.account_info(), "server", None)
        if hesap is None or hesap == self._saat_sunucusu:
            return
        isimler = self.isimler()
        dizin = ad_dizini(isimler)
        model = None
        for ad in ("EURUSD", "GBPUSD", "USDJPY", "AUDUSD"):
            kod = kod_bul(ad, isimler, dizin)
            if not kod:
                continue
            mt5.symbol_select(kod, True)
            r = None
            for deneme in range(5):
                r = mt5.copy_rates_from_pos(kod, mt5.TIMEFRAME_H1, 0, 15000)
                if r is not None and len(r) > 500:
                    break
                time.sleep(0.4)
            if r is None or len(r) < 500:
                continue
            zaman = [int(x) for x in r["time"]]
            acilislar = [b for a, b in zip(zaman, zaman[1:]) if b - a > 30 * 3600]
            model = saat_modeli_bul(acilislar)
            if model:
                break
        canli = self._canli_fark()
        if model:
            ad, fark, oran, hafta = model
            bolge = "New York" if ad == "America/New_York" else ad
            SAAT.update(bolge=ZoneInfo(ad), fark=fark,
                        aciklama=f"{bolge} saati {_fark_yazisi(fark)} ({hafta} haftanın %{oran * 100:.0f}'i tutarlı)")
            simdi = int(time.time())
            if canli is not None and canli != utc2srv(simdi) - simdi:
                print(f"UYARI: MT5 saat düzeni canlı fiyatla uyuşmuyor (canlı fark UTC {_fark_yazisi(canli)})", flush=True)
        elif canli is not None:
            SAAT.update(bolge=UTC, fark=canli, aciklama=f"UTC {_fark_yazisi(canli)} (canlı fiyattan; yaz saati bilinmiyor)")
        else:
            print("MT5 saat düzeni bulunamadı, varsayılan kullanılıyor:", SAAT["aciklama"], flush=True)
            return
        self._saat_sunucusu = hesap
        print(f"MT5 sunucu saati ({hesap}): {SAAT['aciklama']}", flush=True)

    def _canli_fark(self):
        """Piyasa açıksa en taze fiyatın zamanından "sunucu saati − UTC" farkı (yarım saate yuvarlı), yoksa None."""
        kodlar = list(self.kodlar)
        btc = kod_bul("BTCUSD", self._isimler[1])
        if btc:
            mt5.symbol_select(btc, True)
            kodlar.append(btc)
        en = max((getattr(mt5.symbol_info_tick(k), "time", 0) or 0 for k in kodlar), default=0)
        if not en:
            return None
        fark = en - time.time()
        yuvarlak = round(fark / 1800) * 1800
        if abs(fark - yuvarlak) < 120 and -12 * 3600 <= yuvarlak <= 14 * 3600:
            return int(yuvarlak)
        return None

    def kodlari_ayarla(self, kodlar):
        yeni = [k for k in kodlar if k not in self.kodlar]
        self.kodlar = list(kodlar)
        if self.bagli:
            for k in yeni:
                mt5.symbol_select(k, True)

    def katalog(self):
        """Kurumdaki bütün semboller: (kod, açıklama, ondalık, tür)."""
        if not self._saglam():
            return []
        out = []
        for s in mt5.symbols_get() or []:
            out.append((s.name, s.description, s.digits, _tur(s.path, getattr(s, "trade_calc_mode", None))))
        return out

    # ---------- Sanal işlem için (yalnızca okuma) ----------
    def sembol_ozellik(self, kod):
        """Sanal işlem motorunun ihtiyaç duyduğu sözleşme bilgileri."""
        if not self._saglam():
            return None
        s = mt5.symbol_info(kod)
        if not s:
            return None
        mt5.symbol_select(kod, True)
        return {"kaynak": "mt5", "kod": kod, "sozlesme": float(s.trade_contract_size), "min": float(s.volume_min), "max": float(s.volume_max),
                "adim": float(s.volume_step), "tick": float(s.trade_tick_size or 10 ** -s.digits), "ondalik": int(s.digits),
                "karPara": s.currency_profit, "marjinPara": s.currency_margin, "tabanPara": s.currency_base, "birim": "lot",
                "hesapModu": int(s.trade_calc_mode), "nokta": float(s.point), "spread": float(s.spread) * float(s.point),
                "swapAl": float(s.swap_long), "swapSat": float(s.swap_short), "swapMod": int(s.swap_mode), "ucluGun": int(s.swap_rollover3days)}

    def m1_mumlar(self, kod, bas_utc_s):
        """Çevrimdışı telafi için: bas_utc_s'den bugüne 1 dakikalık mumlar, spread fiyat birimiyle (en fazla 30 gün)."""
        if not self._saglam():
            return None
        n = min(int((time.time() - bas_utc_s) / 60) + 5, 43200)
        mt5.symbol_select(kod, True)
        r = mt5.copy_rates_from_pos(kod, mt5.TIMEFRAME_M1, 0, n)
        bilgi = mt5.symbol_info(kod)
        if r is None or bilgi is None:
            return None
        nokta = float(bilgi.point)
        out = []
        for x in r:
            t = srv2utc(int(x["time"]))
            if t >= bas_utc_s - 60:
                out.append({"t": t * 1000, "o": float(x["open"]), "h": float(x["high"]), "l": float(x["low"]), "c": float(x["close"]), "s": float(x["spread"]) * nokta})
        return out

    def kur(self, para, hedef):
        """1 'para' kaç 'hedef' eder (orta fiyattan). Doğrudan parite yoksa USD üzerinden."""
        if para == hedef:
            return 1.0
        if not self._saglam():
            return None
        isimler = self.isimler()
        dizin = ad_dizini(isimler)

        def orta(ad):
            kod = ad if ad in isimler else kod_bul(ad, isimler, dizin)
            if not kod:
                return None
            mt5.symbol_select(kod, True)
            t = mt5.symbol_info_tick(kod)
            return (t.bid + t.ask) / 2 if t and t.bid and t.ask else None

        d = orta(para + hedef)
        if d:
            return d
        t = orta(hedef + para)
        if t:
            return 1 / t
        if "USD" not in (para, hedef):
            a, b = self.kur(para, "USD"), self.kur("USD", hedef)
            return a * b if a and b else None
        return None

    def sembol_bilgisi(self, kod):
        if not self._saglam():
            return None
        s = mt5.symbol_info(kod)
        return (s.name, s.description, s.digits) if s else None

    def baglan(self):
        if self.uyku:
            self.bagli = False
            return False
        if not PAKET:
            if self.neden != "paket":
                print("MetaTrader5 Python paketi yok: forex/endeks/emtia verisi kapalı, kripto (Binance) çalışır", flush=True)
            self.bagli, self.neden = False, "paket"
            return False
        if time.time() < self._sonraki:  # az önce bağlanamadı: hemen yeniden deneme
            return False
        if not self.baslatabilir and not mt5_pencere.surecler():
            # Terminal kapatılmış: kullanıcının kararı. Yeniden AÇILMAZ; MT5'i kendisi açarsa (2 sn'de bir bakılır) ona bağlanılır.
            if self.bagli or self.neden != "kapali":
                print("MT5 kapatıldı: Kandil onu yeniden açmayacak (MT5'i kendin açarsan ya da Kandil'i yeniden açarsan bağlanır)", flush=True)
            self.bagli, self.neden, self._sonraki = False, "kapali", time.time() + 2
            return False
        try:
            mt5.shutdown()
        except Exception:
            pass
        calisan = mt5_pencere.surecler()
        yol = self._yol(calisan)
        if not self.bizim:
            # Önceki oturumdan (çökme, kapanmayan terminal) kalan GİZLİ terminal kullanıcının değildir: sahiplenilir ki
            # Kandil kapanınca kapansın; yoksa görünmez hâlde sürekli çalışıyordu (L15)
            for p, y in calisan:
                if mt5_pencere.ayni_yol(y, yol) and mt5_pencere.gizli_mi(p) is True:
                    self._sahiplen(p, "önceki oturumdan kalmış, sahiplenildi")
                    break
        if not calisan and yol:
            pid = mt5_pencere.gizli_baslat(yol)
            if pid:
                self._sahiplen(pid, "açıldı")
        onceki = {p for p, _ in calisan} | ({self.bizim} if self.bizim else set())
        self.bagli = bool(mt5.initialize(path=yol, timeout=60000) if yol else mt5.initialize())
        # MetaTrader5 kütüphanesi terminali bulamazsa (ör. kapanmakta olana bağlanırken) kendisi, GÖRÜNÜR açar.
        # Bizim başlatmadığımız yeni bir terminal belirdiyse: izin varsa gizle ve sahiplen, yoksa hemen kapat.
        yeniler = [p for p, _ in mt5_pencere.surecler() if p not in onceki]
        if yeniler and not self.baslatabilir:
            try:
                mt5.shutdown()
            except Exception:
                pass
            for p in yeniler:
                mt5_pencere.kapat(p)
            print("MT5 kapatılmıştı; kütüphanenin yeniden açtığı terminal kapatıldı (Kandil MT5'i yeniden açmaz)", flush=True)
            self.bagli, self.neden, self._sonraki = False, "kapali", time.time() + 2
            return False
        if self.bagli and yeniler and not self.bizim:
            w = mt5_pencere.ana_pencere(yeniler[0])
            if w:
                mt5_pencere.u32.ShowWindow(w[0], mt5_pencere.SW_HIDE)
                self._sahiplen(yeniler[0], "açıldı")
        if self.bagli:
            self.neden, self._sonraki = None, 0.0
            self.baslatabilir = False  # bundan sonra terminal kapanırsa yeniden açılmaz
            self._yolu_kaydet()
            for k in self.kodlar:
                mt5.symbol_select(k, True)
            try:
                self.saati_bul()
            except Exception as e:
                print("MT5 saat düzeni bulunurken hata:", e, flush=True)
        else:
            if self.neden != "terminal":
                print("MT5 açılamadı (kurulu ve bir hesapla giriş yapılmış mı?):", mt5.last_error(), flush=True)
            self.neden, self._sonraki = "terminal", time.time() + 20
        return self.bagli

    def _saglam(self):
        """Terminal kapandıysa ya da bağlantı koptuysa yeniden bağlan (Kandil penceresi kapalıyken bağlanmaz)."""
        if self.uyku:
            return False
        t = mt5.terminal_info() if self.bagli else None
        if t is None:
            if self.bagli and not self.baslatabilir:
                # Bağlantı az önce koptu: terminal büyük olasılıkla kapanıyor. Süreci birkaç saniye daha yaşar; o arada
                # bağlanmaya çalışmak kütüphanenin yeni (görünür) bir terminal açmasına yol açar. Kapanmasını bekle.
                self.bagli, self._sonraki = False, time.time() + 6
                return False
            return self.baglan()
        return True

    def tickler(self):
        if not self._saglam():
            return []
        out = []
        for k in self.kodlar:
            tk = mt5.symbol_info_tick(k)
            if tk and tk.time_msc:
                t = srv2utc(tk.time_msc // 1000) * 1000 + tk.time_msc % 1000
                out.append((k, tk.bid, tk.ask, t))
        return out

    def mumlar(self, kod, tf, bitis, n):
        """bitis: bu UTC saniyeden ÖNCEKİ mumlar; None ise en yeniler."""
        n = min(n, EN_FAZLA)
        for deneme in range(4):
            if not self._saglam():
                if self.neden:  # paket ya da terminal yok: beklemek boşuna
                    return None
                time.sleep(0.5)
                continue
            if bitis:
                tarih = dt.datetime.fromtimestamp(utc2srv(bitis) - 1, UTC)
                r = mt5.copy_rates_from(kod, TF[tf], tarih, n)
            else:
                r = mt5.copy_rates_from_pos(kod, TF[tf], 0, n)
            if r is not None:
                out = [{"t": srv2utc(x["time"]) * 1000, "o": float(x["open"]), "h": float(x["high"]),
                        "l": float(x["low"]), "c": float(x["close"]), "v": int(x["tick_volume"])} for x in r]
                # Geçmişin başından da eski bir tarih istenince MT5 boş dönmez, geçmişin İLK mumlarını verir.
                # Onlar istenen tarihten sonradır: atılır (yoksa grafik aynı mumları başa tekrar tekrar ekler).
                return [m for m in out if m["t"] < bitis * 1000] if bitis else out
            # Geçmiş henüz indiriliyor olabilir ya da bağlantı kopmuş olabilir
            hata = mt5.last_error()
            print(f"MT5 mum alınamadı ({kod} {tf}, deneme {deneme + 1}):", hata, flush=True)
            if hata[0] in (-10004, -10003):  # IPC kopmuş
                self.bagli = False
            time.sleep(0.3 * (deneme + 1))
        return None

    def onceki_kapanis(self, kod):
        r = self.mumlar(kod, "1d", None, 2)
        return r[-2]["c"] if r and len(r) == 2 else None

    def acil_kapat(self):
        """MT5 kuyruğu meşgulken kapanış: kütüphaneye dokunmadan, yalnızca Kandil'in gizli terminaline WM_CLOSE (L5)."""
        pid, self.bizim = self.bizim, None
        self.uyku = True
        if pid and psutil.pid_exists(pid) and mt5_pencere.gizli_mi(pid) is not False:
            ok = mt5_pencere.kapat(pid)
            print("Kandil'in açtığı MT5 (kuyruk meşgulken) kapatıldı" if ok else "MT5 kapanmadı", flush=True)

    def kapat(self):
        """Sunucu kapanıyor: bağlantıyı bırak, Kandil'in açtığı gizli terminali kapat."""
        self.uyku = True
        self._birak()
