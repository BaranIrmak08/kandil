"""Sanal işlem (paper trading) motoru.

YALNIZCA SANAL: hiçbir yere emir göndermez. Bu dosya MT5'in ya da Binance'in emir gönderen hiçbir işlevini
içe aktarmaz ve çağırmaz (testler/sanal_test.py bunu denetler). Fiyatı, kuru ve saati dışarıdan alır:

    piyasa.fiyat(sembol) -> (bid, ask) ya da None
    piyasa.kur(para, hedef) -> 1 'para' kaç 'hedef' eder, ya da None
    piyasa.simdi() -> milisaniye

Dolum kuralları MT5'teki gibidir: alış ask'ten, satış bid'den dolar; uzun pozisyonun SL/TP'si bid'e, kısanınki ask'e bakar.
Limit emir boşlukla atlanırsa daha iyi fiyattan, stop emir daha kötü fiyattan dolar (gerçek piyasada da öyle).

Tekrar hesapları (tur "tekrar"): grafikteki tekrar oynatmanın mumlarıyla çalışır. Fiyatları ve saati kendilerinindir
(hesap["tekrar"]), canlı fiyat ve canlı saat onlara hiç dokunmaz; canlı hesaplar da tekrar mumlarından etkilenmez.
"""
import contextlib, datetime as dt, functools, json, math, sqlite3, time, uuid
from zoneinfo import ZoneInfo

TABLOLAR = """
CREATE TABLE IF NOT EXISTS hesap    (id TEXT PRIMARY KEY, veri TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS emir     (id TEXT PRIMARY KEY, hesap TEXT NOT NULL, veri TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pozisyon (id TEXT PRIMARY KEY, hesap TEXT NOT NULL, veri TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS islem    (id TEXT PRIMARY KEY, hesap TEXT NOT NULL, zaman INTEGER NOT NULL, veri TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hareket  (id TEXT PRIMARY KEY, hesap TEXT NOT NULL, zaman INTEGER NOT NULL, veri TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ayar     (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS varlik   (id TEXT PRIMARY KEY, hesap TEXT NOT NULL, zaman INTEGER NOT NULL, veri TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS varlik_hesap ON varlik(hesap, zaman);
CREATE INDEX IF NOT EXISTS islem_hesap ON islem(hesap, zaman);
CREATE INDEX IF NOT EXISTS hareket_hesap ON hareket(hesap, zaman);
"""

# Varlık sınıfı başına maliyetler. Varsayılanlar ortalama prop firm koşulları (Ara 2026 araştırması):
#   komisyon: her yön için; "lot" = lot başına hesap parası, "yuzde" = işlem tutarının %'si
#     forex/metal: gidiş-dönüş ~5 $/lot (FTMO 3-5 $, FundingPips 5 $, The5ers 4 $) → yön başına 2,5
#     endeks/enerji: 0 · kripto: yön başına ~%0,035 (FTMO %0,0325, FundingPips %0,04) · hisse: 0 (doğrulanmadı)
#   ekSpread: akıştaki gerçek spread'e eklenen puan (fiyatın en küçük adımı). MT5 akışı ham spread'e yakın → 0
#   enAzSpread: spread en az fiyatın bu %'si olur. Binance spread'i prop firm kripto CFD'lerinden çok dar → %0,02 (tahmin)
#   kaldirac: sınıf başına (FTMO 2-Step: forex 1:100, metal 1:30, endeks 1:50, kripto 1:3; enerji 1:10 ve hisse 1:3 tahmini)
#   kayma: piyasa, stop, zarar kes ve stop out dolumlarında aleyhe eklenen puan (varsayılan 0)
SINIFLAR = ["forex", "metal", "endeks", "enerji", "hisse", "kripto"]
VARSAYILAN_MALIYET = {
    "forex":  {"komisyonTur": "lot", "komisyon": 2.5, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 100.0, "kayma": 0.0},
    "metal":  {"komisyonTur": "lot", "komisyon": 2.5, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 30.0, "kayma": 0.0},
    "endeks": {"komisyonTur": "lot", "komisyon": 0.0, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 50.0, "kayma": 0.0},
    "enerji": {"komisyonTur": "lot", "komisyon": 0.0, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 10.0, "kayma": 0.0},
    "hisse":  {"komisyonTur": "yuzde", "komisyon": 0.0, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 3.0, "kayma": 0.0},
    "kripto": {"komisyonTur": "yuzde", "komisyon": 0.035, "ekSpread": 0.0, "enAzSpread": 0.02, "kaldirac": 3.0, "kayma": 0.0},
}
MALIYET_ALANLARI = ("komisyonTur", "komisyon", "ekSpread", "enAzSpread", "kaldirac", "kayma")
# Yeni hesabın varsayılanları (hepsi hesap ayarlarından değişir). marjinCagri / stopOut: marjin seviyesi yüzdesi.
VARSAYILAN_HESAP = {"ad": "Sanal hesap", "para": "USD", "baslangic": 10000.0, "mod": "hedging", "maliyet": None,
                    "marjinCagri": 100.0, "stopOut": 50.0, "swap": True, "telafiYolu": "kotumser"}
TELAFI_EN_FAZLA = 30 * 86400000  # çevrimdışı telafi en fazla 30 gün geriye (MT5'te 1 dakikalık mumlar ~30 gün)
GUN = 86400000
FONLAMA_ARALIK = 8 * 3600000  # Binance vadeli: 00:00, 08:00, 16:00 UTC
METALLER = ("XAU", "XAG", "XPT", "XPD", "GOLD", "SILVER", "PLATINUM", "PALLADIUM")


def sinif_bul(kaynak, tur, ad):
    """Sembolün maliyet sınıfı: tanımdaki türden ve addan."""
    if kaynak in ("binance", "vadeli") or tur == "kripto":
        return "kripto"
    if tur == "forex":
        return "forex"
    if tur == "endeks":
        return "endeks"
    if tur == "hisse":
        return "hisse"
    if tur == "emtia":
        return "metal" if str(ad).upper().startswith(METALLER) else "enerji"
    # Türü bilinmeyen: yalnızca altı harfli parite adı (EURUSD, USDJPY.r) forex; gerisi endeks gibi (1:50) sayılır (K29)
    import re
    if str(ad).upper().startswith(METALLER):
        return "metal"
    return "forex" if re.match(r"^[A-Z]{6}(\W|$|[a-z])", str(ad)) else "endeks"


def maliyet_tamamla(m):
    """Eksik sınıfları varsayılanla doldurur, değerleri doğrular."""
    sonuc = {}
    for sinif in SINIFLAR:
        v = {**VARSAYILAN_MALIYET[sinif], **((m or {}).get(sinif) or {})}
        if v["komisyonTur"] not in ("lot", "yuzde"):
            raise Hata("Komisyon türü 'lot' ya da 'yuzde' olmalı")
        try:
            for k in ("komisyon", "ekSpread", "enAzSpread", "kaldirac", "kayma"):
                v[k] = float(v[k])
        except (TypeError, ValueError):
            raise Hata("Maliyet alanlarında sayı olmalı")
        if any(v[k] < 0 for k in ("komisyon", "ekSpread", "enAzSpread", "kayma")):
            raise Hata("Maliyetler negatif olamaz")
        if v["komisyonTur"] == "yuzde" and v["komisyon"] > 5:
            raise Hata("Yüzde komisyon %5'ten büyük olamaz (yanlış birim girilmiş olabilir)")
        if not 0.1 <= v["kaldirac"] <= 3000:
            raise Hata("Kaldıraç 0,1 ile 3000 arasında olmalı")
        sonuc[sinif] = {k: v[k] for k in MALIYET_ALANLARI}
    return sonuc
SABIT_PARALAR = {"USD", "USDT", "USDC", "BUSD", "FDUSD"}  # birbirine 1:1 sayılır


def forex_kisayolu(hesap, spec):
    """USDJPY gibi: hesap parası paritenin ana tarafı, kâr karşı tarafta. K/Z o anki (çıkış) fiyatıyla çevrilir. Yalnızca
    forex hesap modunda (MT5 0/5; mod yoksa sınıf forex): JPY kârlı bir endeks CFD'sinde K/Z fiyata bölünüp katlarca
    küçük çıkıyordu (K22)."""
    mod = spec.get("hesapModu")
    forex = mod in (0, 5) if mod is not None else (spec.get("sinif") or "forex") == "forex"
    return forex and spec.get("marjinPara") == hesap["para"] and spec["karPara"] != hesap["para"]


def _hesap_baglaminda(nereden):
    """Genel işlevi, ilgili hesap bir tekrar hesabıysa onun saatinde ve kapsamında çalıştırır.
    nereden: 'hesap' (ilk bağımsız değişken hesap kimliği) ya da 'nesne' (emir / pozisyon / işlem kimliği)."""
    def sar(f):
        @functools.wraps(f)
        def calis(self, kimlik, *a, **k):
            hid = kimlik if nereden == "hesap" else self._nesnenin_hesabi(kimlik)
            with self._baglam(hid):
                return f(self, kimlik, *a, **k)
        return calis
    return sar


class Hata(Exception):
    """Kullanıcıya gösterilecek, Türkçe açıklamalı hata."""


class Eksik(Hata):
    """Kur ya da fiyat henüz yok (açılışın ilk saniyeleri, MT5 kopuk). Geçicidir: bekleyen emir iptal edilmez,
    sonraki fiyatta yeniden denenir (K2); o tikte yalnızca ilgili emir / pozisyon atlanır (K1, K3)."""


def sabit_mi(para):
    return para in SABIT_PARALAR


def kur_cifti(para, hedef):
    """Kur için gereken (para, hedef) çifti; USDT, USDC gibi sabit paralar USD sayılır (K15). 1:1 ise None."""
    para = "USD" if sabit_mi(para) else para
    hedef = "USD" if sabit_mi(hedef) else hedef
    return None if para == hedef else (para, hedef)


def _id():
    return uuid.uuid4().hex[:12]


def _yuvarla_adim(x, adim):
    if not adim:
        return x
    n = math.floor(x / adim + 1e-9)
    return round(n * adim, 10)


class Motor:
    def __init__(self, yol, piyasa):
        self.piyasa = piyasa
        self.db = sqlite3.connect(str(yol), check_same_thread=False)
        self.db.executescript(TABLOLAR)
        self.hesaplar = {r[0]: self._eski_hesabi_cevir(json.loads(r[1])) for r in self.db.execute("SELECT id, veri FROM hesap")}
        self.emirler = {r[0]: json.loads(r[1]) for r in self.db.execute("SELECT id, veri FROM emir")}
        self.pozisyonlar = {r[0]: json.loads(r[1]) for r in self.db.execute("SELECT id, veri FROM pozisyon")}
        self._izlenen = None
        self._mc = set()  # marjin çağrısı uyarısı verilmiş hesaplar (seviye düzelince silinir)
        self._so_bekliyor = set()  # stop out seviyesinde ama kapatılacak canlı fiyatlı pozisyonu olmayan hesaplar (uyarıldı)
        # Çevrimdışı telafi: geçici fiyat ve zaman; telafi bitene kadar canlı fiyat işlenmez
        self._gecici, self._gecici_zaman, self._telafi = {}, None, False
        self._telafi_semboller = set()  # telafide mumu oynatılan semboller: fiyatları yalnızca mumlardan (K8)
        self._adimda = False             # telafi adımı işleniyor (adımlar arasında gelen canlı fiyat işlenmez)
        self._tikte = False              # telafi sürerken biriken canlı tikler oynatılıyor (tikleri_oynat)
        self._telafi_mum = None          # telafide işlenen mum: (başı, sonu, kapanış noktası mı)
        self._telafi_is = None           # parçalı telafinin kalan işi (K9)
        self.telafi_bekliyor = False
        self.telafi_bekleyen = set()     # akışı kesilip sonradan telafi edilecek semboller: canlı fiyatları işlenmez (K13)
        self.nabiz_donuk = False         # telafi yarıda kaldı: bir sonraki açılış aynı yerden yeniden denesin (K1)
        self._kapsam = None  # None: canlı hesaplar; hesap kimliği: yalnızca o tekrar hesabı

    @staticmethod
    def _eski_hesabi_cevir(h):
        """Aşama 1'in ilk sürümündeki hesap (tek ek spread, lot komisyonu, Binance oranları) → sınıf başına maliyet."""
        if h.get("maliyet"):
            h.pop("kaldirac", None)
            for k, v in (("marjinCagri", 100.0), ("stopOut", 50.0), ("swap", True)):
                h.setdefault(k, v)
            h["maliyet"] = maliyet_tamamla(h["maliyet"])
            return h
        m = {s: dict(v) for s, v in VARSAYILAN_MALIYET.items()}
        if "komisyonLot" in h:
            for s in ("forex", "metal", "endeks", "enerji"):
                m[s]["komisyon"] = float(h.get("komisyonLot", 0))
        for k in ("ekSpread", "komisyonLot", "spotYapici", "spotAlici", "vadeliYapici", "vadeliAlici", "kaldirac"):
            h.pop(k, None)
        for k, v in (("marjinCagri", 100.0), ("stopOut", 50.0), ("swap", True)):
            h.setdefault(k, v)
        h["maliyet"] = maliyet_tamamla(m)
        return h

    def _simdi(self):
        return self._gecici_zaman if self._gecici_zaman is not None else self.piyasa.simdi()

    # ---------- Tekrar hesapları: kapsam ve saat ----------
    @staticmethod
    def _tekrar_mi(h):
        return bool(h) and h.get("tur") == "tekrar"

    def _kapsamda(self, x):
        """Fiyat ve zaman işlenirken bu emir / pozisyon şu anki kapsamda mı (canlı ya da tek bir tekrar hesabı)?"""
        if self._kapsam is None:
            return not self._tekrar_mi(self.hesaplar.get(x["hesap"]))
        return x["hesap"] == self._kapsam

    def _nesnenin_hesabi(self, kimlik):
        x = self.emirler.get(kimlik) or self.pozisyonlar.get(kimlik)
        if x:
            return x["hesap"]
        r = self.db.execute("SELECT hesap FROM islem WHERE id=?", (kimlik,)).fetchone()
        if r:
            return r[0]
        r = self._pozisyonun_islemleri(kimlik)
        return r[0][1] if r else None

    def _pozisyonun_islemleri(self, poz_id):
        """Kapanmış bir pozisyonun işlem satırları (kısmi kapamalarda birden çok): [(id, hesap, zaman, veri)]."""
        q = self.db.execute("SELECT id, hesap, zaman, veri FROM islem WHERE veri LIKE ?", (f'%"pozisyon": "{poz_id}"%',))
        return [r for r in q if json.loads(r[3]).get("pozisyon") == poz_id]

    @contextlib.contextmanager
    def _baglam(self, hid):
        h = self.hesaplar.get(hid)
        if not self._tekrar_mi(h) or self._kapsam == hid:
            yield
            return
        eski = self._kapsam, self._gecici_zaman
        self._kapsam = hid
        self._gecici_zaman = (h.get("tekrar") or {}).get("zaman") or h["olusturma"]
        try:
            yield
        finally:
            self._kapsam, self._gecici_zaman = eski

    @staticmethod
    def _bos_tekrar():
        return {"zaman": None, "fiyat": {}, "spread": {}}

    # ---------- Nabız (en son canlı olunan an) ----------
    def nabiz(self, ms=None):
        """Sunucu açıkken birkaç saniyede bir: bir sonraki açılışta buradan bugüne telafi yapılır."""
        if self.telafi_bekliyor or self._telafi or self.nabiz_donuk:
            return
        self.db.execute("INSERT OR REPLACE INTO ayar (k, v) VALUES ('sonCanli', ?)", (str(int(ms or self._simdi())),))
        self.db.commit()

    def son_canli(self):
        r = self.db.execute("SELECT v FROM ayar WHERE k='sonCanli'").fetchone()
        return int(r[0]) if r else None

    # ---------- Kayıt ----------
    def _yaz(self, tablo, k, **ek):
        alanlar = ["id", "veri"] + list(ek)
        degerler = [k["id"], json.dumps(k, ensure_ascii=False)] + list(ek.values())
        self.db.execute(f"INSERT OR REPLACE INTO {tablo} ({','.join(alanlar)}) VALUES ({','.join('?' * len(alanlar))})", degerler)

    def _sil(self, tablo, kimlik):
        self.db.execute(f"DELETE FROM {tablo} WHERE id=?", (kimlik,))

    def _kaydet(self):
        self.db.commit()
        self._izlenen = None

    def _hareket(self, hesap, tur, tutar, aciklama, zaman):
        h = {"id": _id(), "tur": tur, "tutar": tutar, "aciklama": aciklama, "zaman": zaman, "bakiye": hesap["bakiye"]}
        self._yaz("hareket", h, hesap=hesap["id"], zaman=zaman)

    # ---------- Hesaplar ----------
    def hesap_olustur(self, **ayar):
        simdi = self._simdi()
        h = {**VARSAYILAN_HESAP, **{k: v for k, v in ayar.items() if k in VARSAYILAN_HESAP}}
        h = self._hesap_dogrula(h)
        tur = ayar.get("tur") or "canli"
        if tur not in ("canli", "tekrar"):
            raise Hata("Hesap türü 'canli' ya da 'tekrar' olmalı")
        h.update(id=_id(), bakiye=float(h["baslangic"]), olusturma=simdi, tur=tur)
        if tur == "tekrar":
            h["tekrar"] = self._bos_tekrar()
        self.hesaplar[h["id"]] = h
        self._yaz("hesap", h)
        self._hareket(h, "yatirma", h["bakiye"], "Hesap açıldı", simdi)
        self._kaydet()
        return h

    def _hesap_dogrula(self, h):
        if not str(h.get("ad", "")).strip():
            raise Hata("Hesap adı boş olamaz")
        try:
            h["baslangic"] = float(h["baslangic"])
            h["marjinCagri"] = float(h.get("marjinCagri", 100))
            h["stopOut"] = float(h.get("stopOut", 50))
        except (TypeError, ValueError):
            raise Hata("Hesap ayarlarında sayı olması gereken bir alan geçersiz")
        if not all(math.isfinite(h[k]) for k in ("baslangic", "marjinCagri", "stopOut")):
            raise Hata("Hesap ayarlarında sonsuz ya da tanımsız sayı olamaz")
        h.pop("kaldirac", None)
        h["swap"] = bool(h.get("swap", True))
        h["telafiYolu"] = h.get("telafiYolu") or "kotumser"
        if h["telafiYolu"] not in ("kotumser", "mum"):
            raise Hata("Telafi yolu 'kotumser' ya da 'mum' olmalı")
        h["maliyet"] = maliyet_tamamla(h.get("maliyet"))
        if h["baslangic"] <= 0:
            raise Hata("Başlangıç bakiyesi sıfırdan büyük olmalı")
        if not 0 <= h["stopOut"] <= h["marjinCagri"] <= 10000:
            raise Hata("Stop out, marjin çağrısından büyük olamaz (ikisi de marjin seviyesi yüzdesi)")
        if h["mod"] not in ("hedging", "netting"):
            raise Hata("Pozisyon modu hedging ya da netting olmalı")
        h["para"] = str(h["para"]).upper().strip() or "USD"
        return h

    def hesap_guncelle(self, kimlik, ayar):
        h = self._hesap(kimlik)
        yeni = {**h, **{k: v for k, v in ayar.items() if k in VARSAYILAN_HESAP and k != "baslangic"}}
        if yeni["mod"] != h["mod"] and self._acik_var(kimlik):
            raise Hata("Açık pozisyon ya da bekleyen emir varken pozisyon modu değiştirilemez")
        if yeni["para"] != h["para"] and self._acik_var(kimlik):
            raise Hata("Açık pozisyon ya da bekleyen emir varken para birimi değiştirilemez")
        yeni = self._hesap_dogrula(yeni)
        self.hesaplar[kimlik] = yeni
        self._yaz("hesap", yeni)
        self._kaydet()
        return yeni

    def hesap_sifirla(self, kimlik, baslangic=None):
        """Bütün emirler, pozisyonlar ve geçmiş silinir, bakiye başlangıca döner."""
        h = self._hesap(kimlik)
        if baslangic is not None:
            try:
                deger = float(baslangic)
            except (TypeError, ValueError):
                raise Hata("Başlangıç bakiyesi sayı olmalı")
            if not math.isfinite(deger) or deger <= 0:
                raise Hata("Başlangıç bakiyesi sıfırdan büyük bir sayı olmalı")
            self._hesap_dogrula({**h, "baslangic": deger})  # önce kopyada doğrula, sonra ata (K5)
            h["baslangic"] = deger
        for tablo in ("emir", "pozisyon", "islem", "hareket", "varlik"):
            self.db.execute(f"DELETE FROM {tablo} WHERE hesap=?", (kimlik,))
        self.emirler = {k: v for k, v in self.emirler.items() if v["hesap"] != kimlik}
        self.pozisyonlar = {k: v for k, v in self.pozisyonlar.items() if v["hesap"] != kimlik}
        h["bakiye"] = h["baslangic"]
        self._mc.discard(kimlik)
        if self._tekrar_mi(h):
            h["tekrar"] = self._bos_tekrar()
        simdi = self._simdi() if not self._tekrar_mi(h) else h["olusturma"]
        self._yaz("hesap", h)
        self._hareket(h, "yatirma", h["bakiye"], "Hesap sıfırlandı", simdi)
        self._kaydet()
        return h

    def hesap_gorselleri(self, kimlik):
        """Hesabın pozisyon ve işlemlerine bağlı görüntü dosyalarının adları (silme / sıfırlamada dosyaları da silmek için)."""
        self._hesap(kimlik)
        dosyalar = set()
        for tablo in ("pozisyon", "islem"):
            for (v,) in self.db.execute(f"SELECT veri FROM {tablo} WHERE hesap=?", (kimlik,)):
                dosyalar.update(g["dosya"] for g in json.loads(v).get("gorseller") or [])
        return sorted(dosyalar)

    def hesap_sil(self, kimlik):
        self._hesap(kimlik)
        for tablo in ("emir", "pozisyon", "islem", "hareket", "varlik"):
            self.db.execute(f"DELETE FROM {tablo} WHERE hesap=?", (kimlik,))
        self._sil("hesap", kimlik)
        self.hesaplar.pop(kimlik, None)
        self.emirler = {k: v for k, v in self.emirler.items() if v["hesap"] != kimlik}
        self.pozisyonlar = {k: v for k, v in self.pozisyonlar.items() if v["hesap"] != kimlik}
        self._kaydet()

    def _hesap(self, kimlik):
        h = self.hesaplar.get(kimlik)
        if not h:
            raise Hata("Hesap bulunamadı")
        return h

    def _acik_var(self, kimlik):
        return any(x["hesap"] == kimlik for x in self.emirler.values()) or any(x["hesap"] == kimlik for x in self.pozisyonlar.values())

    # ---------- Fiyat, kur, maliyet ----------
    def maliyet(self, hesap, spec):
        """Hesabın bu sembolün sınıfı için maliyet ayarları."""
        sinif = spec.get("sinif") or sinif_bul(spec.get("kaynak"), None, "")
        return hesap["maliyet"].get(sinif) or VARSAYILAN_MALIYET[sinif]

    def fiyat(self, hesap, sembol, spec):
        """Hesabın maliyet ayarlarıyla (bid, ask): gerçek spread + ek puan, en az spread yüzdesinin altına inmez."""
        if self._tekrar_mi(hesap):
            f = hesap["tekrar"]["fiyat"].get(sembol)
        elif self._telafi and sembol in self._telafi_semboller:
            f = self._gecici.get(sembol)  # henüz mumu gelmemişse fiyat yok; bugünün canlı fiyatı geleceği gösterirdi (K8)
        else:
            f = self._gecici.get(sembol) or self.piyasa.fiyat(sembol)
        if not f or f[0] is None or f[1] is None:
            return None
        return self._ayarla(hesap, spec, float(f[0]), float(f[1]))

    def _ayarla(self, hesap, spec, b, a):
        m = self.maliyet(hesap, spec)
        spread = (a - b) + m["ekSpread"] * (spec.get("tick") or 0)
        orta = (a + b) / 2
        spread = max(spread, orta * m["enAzSpread"] / 100)
        if spread <= a - b + 1e-15:
            return b, a
        # Genişletilen fiyatlar sembolün fiyat adımına oturur: bid aşağı, ask yukarı (gerçek kurumdaki gibi)
        t = spec.get("tick") or 0
        yb, ya = orta - spread / 2, orta + spread / 2
        if t:
            yb = round(math.floor(yb / t + 1e-9) * t, 10)
            ya = round(math.ceil(ya / t - 1e-9) * t, 10)
        return yb, ya

    def kur(self, para, hedef):
        cift = kur_cifti(para, hedef)
        if cift is None:
            return 1.0
        k = self._tekrar_kuru(*cift) if self._kapsam is not None else None
        k = k or self.piyasa.kur(*cift)
        if not k:
            raise Eksik(f"{para} → {hedef} kuru bulunamadı")
        return k

    def _tekrar_kuru(self, para, hedef):
        """Tekrar hesabında çapraz kur, tekrarın o anki kendi fiyatlarından (paritenin kendisi ya da tersi). 2021 tekrarı
        bugünün kuruyla çevrilmesin (K7). Bulunamazsa None (canlı kura düşülür)."""
        h = self.hesaplar.get(self._kapsam)
        for ad, f in ((h or {}).get("tekrar") or {}).get("fiyat", {}).items():
            if not f or not f[0] or not f[1]:
                continue
            u = str(ad).upper()
            if u.startswith(para + hedef):
                return (f[0] + f[1]) / 2
            if u.startswith(hedef + para):
                return 2 / (f[0] + f[1])
        return None

    def _komisyon(self, hesap, spec, miktar, fiyat, yapici=False):
        """Bir yönün (açılış ya da kapanış) komisyonu, hesap para biriminde. Prop firm'ler yapıcı/alıcı ayırmaz."""
        m = self.maliyet(hesap, spec)
        if not m["komisyon"]:
            return 0.0
        if m["komisyonTur"] == "lot":
            return round(m["komisyon"] * miktar, 6)
        tutar = miktar * spec["sozlesme"] * fiyat * m["komisyon"] / 100
        return round(tutar * self.kur(spec["karPara"], hesap["para"]), 6)

    def _kar(self, hesap, p, cikis, miktar):
        yon = 1 if p["yon"] == "al" else -1
        spec = p["spec"]
        ham = (cikis - p["giris"]) * yon * miktar * spec["sozlesme"]
        # USDJPY gibi paritede hesap parası ana taraf, kâr karşı tarafta: MT5 kapanış fiyatının kendisiyle çevirir
        if forex_kisayolu(hesap, spec) and cikis:
            return ham / cikis
        return ham * self.kur(spec["karPara"], hesap["para"])

    @_hesap_baglaminda("hesap")
    def birim_deger(self, hesap_id, sembol, spec):
        """Risk hesabı ve çizgilerdeki K/Z için: 1 lotta fiyat 1,0 değişince hesap parasıyla kâr/zarar ve
        lot başına bir yön komisyonu (o anki fiyattan). USDJPY tipi paritede çevirme o anki fiyatla yapılır."""
        hesap = self._hesap(hesap_id)
        f = self.fiyat(hesap, sembol, spec)
        if not f:
            raise Hata(f"{sembol} için {'tekrarda fiyat yok' if self._tekrar_mi(hesap) else 'canlı fiyat yok'}")
        orta = (f[0] + f[1]) / 2
        deger = self._birim(hesap, spec, orta)
        kaldirac = self.maliyet(hesap, spec)["kaldirac"]
        marjin = self._marjin(hesap, {"spec": spec, "sembol": sembol, "miktar": 1.0}, orta)
        # karTabanli: USDJPY gibi paritede K/Z çıkış fiyatıyla çevrilir: (çıkış − giriş) × sözleşme ÷ çıkış (P21)
        kar_tabanli = forex_kisayolu(hesap, spec)
        return {"deger": deger, "karTabanli": kar_tabanli, "sozlesme": spec["sozlesme"], "komisyonLot": self._komisyon(hesap, spec, 1.0, orta), "marjinLot": marjin, "kaldirac": kaldirac,
                "bid": f[0], "ask": f[1], "para": hesap["para"], "serbest": round(self._hesap_durumu(hesap)["serbest"], 2)}

    # ---------- Marjin ----------
    def _birim(self, hesap, spec, fiyat):
        """1 lotta 1,0 fiyat değişiminin hesap parası karşılığı (o fiyatta)."""
        if forex_kisayolu(hesap, spec) and fiyat:
            return spec["sozlesme"] / fiyat
        return spec["sozlesme"] * self.kur(spec["karPara"], hesap["para"])

    def _marjin(self, hesap, x, fiyat=None, miktar=None):
        """Bir pozisyonun (ya da açılacak miktarın) marjini, hesap parasıyla. Kaldıraç sınıf başına.
        Forex (MT5 hesap modu 0): lot × sözleşme ÷ kaldıraç, ana para biriminde → hesap parası (MT5 ile aynı).
        CFD ve kripto: işlem tutarı ÷ kaldıraç, kâr para biriminde → hesap parası."""
        spec = x["spec"]
        miktar = x["miktar"] if miktar is None else miktar
        if fiyat is None:
            f = self.fiyat(hesap, x["sembol"], spec)
            if not f:
                return None
            fiyat = (f[0] + f[1]) / 2
        kaldirac = self.maliyet(hesap, spec)["kaldirac"] or 1
        forex_modu = spec.get("hesapModu", 0 if (spec.get("sinif") or "forex") == "forex" and spec.get("kaynak") == "mt5" else 2) == 0
        if forex_modu and spec.get("marjinPara"):
            taban = miktar * spec["sozlesme"] / kaldirac
            try:
                k = self.kur(spec["marjinPara"], hesap["para"])
            except Hata:
                if spec["karPara"] != hesap["para"]:
                    raise
                k = fiyat  # EURUSD gibi: ana paranın hesap parası karşılığı paritenin kendisi
            return taban * k
        tutar = miktar * spec["sozlesme"] * fiyat / kaldirac
        if forex_kisayolu(hesap, spec):
            return tutar / fiyat
        return tutar * self.kur(spec["karPara"], hesap["para"])

    def _hesap_durumu(self, hesap, kayma=None, likidasyon=False):
        """Bakiye, açık K/Z (swap dahil), varlık, kullanılan ve serbest marjin, marjin seviyesi; pozisyon başına ayrıntı.
        kayma: (sembol, fark) verilirse o sembolün fiyatı 'fark' kadar kaydırılmış gibi hesaplanır (stop out fiyatı araması)."""
        acik, swap, kullanilan, ayrinti = 0.0, 0.0, 0.0, {}
        eksik = False
        for p in self.pozisyonlar.values():
            if p["hesap"] != hesap["id"]:
                continue
            d = {"kar": None, "fiyat": None, "swap": round(p.get("swap", 0.0), 2), "marjin": None, "likidasyon": None}
            f = self.fiyat(hesap, p["sembol"], p["spec"])
            if not f and p.get("sonFiyat") and not (self._telafi and p["sembol"] in self._telafi_semboller):
                # Fiyat şu an yok (hafta sonu, MT5 kopuk): son bilinen fiyatla sayılır. Yoksa fiyatsız pozisyonun marjini
                # sayılmıyor, serbest marjin büyük görünüyor ve bütün hesapta stop out kapanıyordu (K23)
                f = tuple(p["sonFiyat"])
                d["bayat"] = True
            if f and kayma and p["sembol"] == kayma[0]:
                f = (f[0] + kayma[1], f[1] + kayma[1])
            if f:
                cikis = f[0] if p["yon"] == "al" else f[1]
                d["fiyat"] = cikis
                try:
                    k = self._kar(hesap, p, cikis, p["miktar"])
                    d["kar"] = round(k, 2)
                    acik += k
                    m = self._marjin(hesap, p, (f[0] + f[1]) / 2)
                    d["marjin"] = round(m, 2)
                    kullanilan += m
                except Hata:
                    eksik = True
            else:
                eksik = True
            swap += p.get("swap", 0.0)
            ayrinti[p["id"]] = d
        varlik = hesap["bakiye"] + acik + swap
        seviye = varlik / kullanilan * 100 if kullanilan > 0 else None
        if likidasyon and kullanilan > 0 and not eksik:
            # Tahmini stop out fiyatı (sembol başına): diğer semboller sabitken bu sembolün fiyatı nereye giderse
            # hesabın marjin seviyesi stop out'a iner. O sembolün bütün pozisyonları ve marjinleri birlikte hesaplanır.
            for sembol in {self.pozisyonlar[pid]["sembol"] for pid in ayrinti}:
                lik = self._stop_out_fiyati(hesap, sembol)
                for pid, d in ayrinti.items():
                    if self.pozisyonlar[pid]["sembol"] == sembol and d["fiyat"] is not None:
                        d["likidasyon"] = None if lik is None else d["fiyat"] + lik
        return {"bakiye": hesap["bakiye"], "acikKar": acik, "swap": swap, "varlik": varlik, "kullanilan": kullanilan,
                "serbest": varlik - kullanilan, "seviye": seviye, "eksik": eksik, "pozisyonlar": ayrinti}

    def _stop_out_fiyati(self, hesap, sembol):
        """Sembolün fiyatı ne kadar kayarsa (fark) seviye stop out'a iner? İkiye bölmeyle; yoksa None."""
        so = hesap["stopOut"]
        def seviye(fark):
            d = self._hesap_durumu(hesap, kayma=(sembol, fark))
            return d["seviye"] if d["seviye"] is not None and not d["eksik"] else None
        s0 = seviye(0.0)
        if s0 is None or s0 <= so:
            return None
        f = self.fiyat(hesap, sembol, next(p["spec"] for p in self.pozisyonlar.values() if p["hesap"] == hesap["id"] and p["sembol"] == sembol))
        orta = (f[0] + f[1]) / 2
        for yon in (-1, 1):  # önce aşağı, sonra yukarı: hangisinde stop out varsa
            uc = -orta * 0.999 if yon < 0 else orta * 20
            su = seviye(uc)
            if su is None or su > so:
                continue
            a, b = 0.0, uc
            for _ in range(60):
                c = (a + b) / 2
                sc = seviye(c)
                if sc is not None and sc > so:
                    a = c
                else:
                    b = c
            return b
        return None

    def _marjin_yeter_mi(self, hesap, gereken):
        d = self._hesap_durumu(hesap)
        if gereken > d["serbest"] + 1e-9:
            raise Hata(f"Yetersiz marjin: gereken {gereken:.2f} {hesap['para']}, serbest {d['serbest']:.2f} {hesap['para']}")

    def _ek_marjin(self, hesap, e, fiyat):
        """Bu emir dolarsa ek marjin: hedging'de tamamı; netting'de ters pozisyonu aşan kısım."""
        miktar = e["miktar"]
        if hesap["mod"] == "netting":
            mevcut = next((p for p in self.pozisyonlar.values() if p["hesap"] == hesap["id"] and p["sembol"] == e["sembol"]), None)
            if mevcut and mevcut["yon"] != e["yon"]:
                miktar = max(0.0, miktar - mevcut["miktar"])
        if miktar <= 1e-12:
            return 0.0
        m = self._marjin(hesap, e, fiyat, miktar)
        if m is None:
            raise Eksik("Marjin hesaplanamadı (fiyat yok)")
        return m

    def _marjin_denetle(self, hesap):
        """Marjin çağrısı uyarısı ve stop out: seviye stop out'a inince en çok zarardaki pozisyon kapanır (tekrar tekrar)."""
        olaylar = []
        for _ in range(100):
            d = self._hesap_durumu(hesap)
            if d["seviye"] is None or d["eksik"]:
                self._mc.discard(hesap["id"])
                return olaylar
            if d["seviye"] <= hesap["stopOut"]:
                # Aday yalnızca şu an fiyatı olan pozisyonlardan: bayat fiyatlı (hafta sonu, MT5 kopuk) pozisyon kapatılamaz.
                # Önceden en çok zarardaki bayat pozisyon seçilip fiyat None olunca her saniye çöküyordu (Y1, 20 Ara incelemesi)
                aday = min((pid for pid, x in d["pozisyonlar"].items() if x["kar"] is not None and not x.get("bayat")),
                           key=lambda pid: d["pozisyonlar"][pid]["kar"], default=None)
                p = self.pozisyonlar.get(aday) if aday else None
                f = p and self.fiyat(hesap, p["sembol"], p["spec"])
                if not f:
                    # Kapatılabilecek pozisyon yok: fiyat gelince yeniden denenir; kullanıcı bir kez uyarılır
                    if hesap["id"] not in self._so_bekliyor:
                        self._so_bekliyor.add(hesap["id"])
                        olaylar.append({"tip": "marjinCagrisi", "hesap": hesap["id"], "mesaj": f"⚠ Stop out seviyesi (%{d['seviye']:.1f}) ama zarardaki pozisyonların fiyatı şu an yok (piyasa kapalı ya da bağlantı kopuk); fiyat gelince kapatılacak"})
                    return olaylar
                cikis = self._kaymali(hesap, p["spec"], f[0] if p["yon"] == "al" else f[1], "sat" if p["yon"] == "al" else "al")
                self._so_bekliyor.discard(hesap["id"])
                olaylar += self._kapat(hesap, p, cikis, p["miktar"], "stop out", yapici=False)
                olaylar[-1]["mesaj"] = f"⚠ Stop out (marjin seviyesi %{d['seviye']:.1f}): " + olaylar[-1]["mesaj"]
                continue
            self._so_bekliyor.discard(hesap["id"])
            if d["seviye"] <= hesap["marjinCagri"]:
                if hesap["id"] not in self._mc:
                    self._mc.add(hesap["id"])
                    olaylar.append({"tip": "marjinCagrisi", "hesap": hesap["id"], "mesaj": f"⚠ Marjin çağrısı: {hesap['ad']} marjin seviyesi %{d['seviye']:.1f} (stop out %{hesap['stopOut']:g})"})
            else:
                self._mc.discard(hesap["id"])
            return olaylar
        return olaylar

    def _kaymali(self, hesap, spec, fiyat, yon):
        """Kayma: alışta yukarı, satışta aşağı (aleyhe) kayma puanı kadar."""
        k = self.maliyet(hesap, spec).get("kayma", 0) * (spec.get("tick") or 0)
        if not k:
            return fiyat
        return round(fiyat + k if yon == "al" else fiyat - k, 10)

    # ---------- Emir verme ----------
    @_hesap_baglaminda("hesap")
    def emir_ver(self, hesap_id, sembol, spec, yon, tur, miktar, fiyat=None, sl=None, tp=None, notu="", etiket="",
                 limit_fiyat=None, sure="gtc", bitis=None, takip=None, tplar=None):
        """tur: 'piyasa', 'limit', 'stop', 'stoplimit'. sure: 'gtc' (iptal edilene kadar), 'gun' (gün sonu), 'tarih' (bitis ms).
        takip: {'mesafe', 'baslama'} takip eden stop. tplar: [{'fiyat', 'oran'}] kademeli kâr al (ilk miktarın %'si).
        Döner: (emir ya da pozisyon, olaylar)."""
        hesap = self._hesap(hesap_id)
        if yon not in ("al", "sat"):
            raise Hata("Yön 'al' ya da 'sat' olmalı")
        if tur not in ("piyasa", "limit", "stop", "stoplimit"):
            raise Hata("Emir türü piyasa, limit, stop ya da stop-limit olmalı")
        miktar = self._miktar_dogrula(spec, miktar)
        f = self.fiyat(hesap, sembol, spec)
        if not f and self._tekrar_mi(hesap):
            raise Hata(f"{sembol} bu tekrar hesabında henüz oynatılmadı: önce grafikte bu sembolün tekrarını başlat")
        if not f:
            raise Hata(f"{sembol} için canlı fiyat yok (piyasa kapalı ya da bağlantı yok)")
        bid, ask = f
        sl, tp = self._sayi_ya_none(sl), self._sayi_ya_none(tp)
        simdi = self._simdi()
        takip = self._takip_dogrula(spec, takip)
        ortak = {"hesap": hesap_id, "sembol": sembol, "spec": spec, "yon": yon, "miktar": miktar, "sl": sl, "tp": tp,
                 "not": (notu or "").strip(), "etiket": (etiket or "").strip(), "takip": takip}
        if tur == "piyasa":
            giris = self._kaymali(hesap, spec, ask if yon == "al" else bid, yon)
            self._sl_tp_dogrula(yon, giris, sl, tp, bid, ask)
            ortak["tplar"] = self._tplar_dogrula(yon, giris, tplar, tp, bid if yon == "al" else ask)
            e = {**ortak, "id": _id(), "tur": "piyasa", "zaman": simdi}
            self._marjin_yeter_mi(hesap, self._ek_marjin(hesap, e, (bid + ask) / 2))
            olaylar = self._doldur(hesap, e, giris, yapici=False)
            olaylar += self._marjin_denetle(hesap)
            self._kaydet()
            return next((o.get("pozisyon") for o in reversed(olaylar) if o.get("tip") == "doldu"), None), olaylar
        fiyat = self._sayi_ya_none(fiyat)
        if fiyat is None or fiyat <= 0:
            raise Hata("Limit, stop ve stop-limit emirlerinde fiyat gerekli")
        fiyat = self._fiyat_yuvarla(spec, fiyat)
        self._bekleyen_fiyat_dogrula(tur, yon, fiyat, bid, ask)
        e = {**ortak, "id": _id(), "tur": tur, "fiyat": fiyat, "zaman": simdi}
        if tur == "stoplimit":
            lf = self._sayi_ya_none(limit_fiyat)
            if lf is None:
                raise Hata("Stop-limit emirde limit fiyatı gerekli")
            lf = self._fiyat_yuvarla(spec, lf)
            if (lf > fiyat if yon == "al" else lf < fiyat):
                raise Hata(f"Stop-limit {'alışta limit fiyatı stop fiyatının altında' if yon == 'al' else 'satışta limit fiyatı stop fiyatının üstünde'} ya da eşit olmalı (MT5 kuralı)")
            e["limitFiyat"] = lf
        giris_ref = e.get("limitFiyat", fiyat)
        self._sl_tp_dogrula(yon, giris_ref, sl, tp)
        e["tplar"] = self._tplar_dogrula(yon, giris_ref, tplar, tp, giris_ref)
        e["sure"], e["bitis"] = self._sure(sure, bitis, simdi)
        self.emirler[e["id"]] = e
        self._yaz("emir", e, hesap=hesap_id)
        self._kaydet()
        return e, [{"tip": "emir", "hesap": hesap_id, "mesaj": f"{self._ad(e)} bekleyen emir kondu"}]

    @staticmethod
    def _bekleyen_fiyat_dogrula(tur, yon, fiyat, bid, ask):
        referans = ask if yon == "al" else bid
        isim = "alış" if yon == "al" else "satış"
        if tur == "limit" and (fiyat >= referans if yon == "al" else fiyat <= referans):
            raise Hata(f"Limit {isim} fiyatı şu anki {isim} fiyatının {'altında' if yon == 'al' else 'üstünde'} olmalı ({referans}). Hemen işlem için piyasa emri kullan")
        if tur in ("stop", "stoplimit") and (fiyat <= referans if yon == "al" else fiyat >= referans):
            raise Hata(f"{'Stop-limit' if tur == 'stoplimit' else 'Stop'} {isim} fiyatı şu anki fiyatın {'üstünde' if yon == 'al' else 'altında'} olmalı ({referans})")

    def _sure(self, sure, bitis, simdi):
        sure = sure or "gtc"
        if sure == "gtc":
            return "gtc", None
        if sure == "gun":
            gs = getattr(self.piyasa, "gun_sonu", None)
            b = gs(simdi) if gs else None
            return "gun", b or (simdi // GUN + 1) * GUN
        if sure == "tarih":
            try:
                b = int(bitis)
            except (TypeError, ValueError):
                raise Hata("Bitiş tarihi geçersiz")
            if b <= simdi:
                raise Hata("Bitiş tarihi gelecekte olmalı")
            return "tarih", b
        raise Hata("Süre 'gtc', 'gun' ya da 'tarih' olmalı")

    def _takip_dogrula(self, spec, takip):
        if not takip:
            return None
        try:
            mesafe = float(takip.get("mesafe"))
        except (TypeError, ValueError, AttributeError):
            raise Hata("Takip eden stop mesafesi sayı olmalı")
        if mesafe <= 0:
            raise Hata("Takip eden stop mesafesi sıfırdan büyük olmalı")
        bas = self._sayi_ya_none(takip.get("baslama"))
        return {"mesafe": mesafe, "baslama": self._fiyat_yuvarla(spec, bas) if bas else None}

    def _tplar_dogrula(self, yon, giris, tplar, tp, ref):
        """Kademeli kâr al: kâr tarafında, oranı 0'dan büyük, toplam %100'ü aşmaz; ana kâr al'dan önce gelir."""
        if not tplar:
            return []
        sonuc, toplam = [], 0.0
        for t in tplar:
            fy = self._sayi_ya_none(t.get("fiyat"))
            try:
                oran = float(t.get("oran"))
            except (TypeError, ValueError):
                raise Hata("Kademeli kâr al oranı sayı olmalı")
            if fy is None:
                continue
            if oran <= 0 or oran > 100:
                raise Hata("Kademeli kâr al oranı %0 ile %100 arasında olmalı")
            if (fy <= ref if yon == "al" else fy >= ref):
                raise Hata(f"Kademeli kâr al ({fy}) fiyatın kâr tarafında olmalı")
            if tp is not None and (fy >= tp if yon == "al" else fy <= tp):
                raise Hata("Kademeli kâr al seviyeleri ana kâr al'dan önce gelmeli")
            toplam += oran
            sonuc.append({"fiyat": fy, "oran": oran})
        if toplam > 100 + 1e-9:
            raise Hata("Kademeli kâr al oranlarının toplamı %100'ü aşamaz")
        return sorted(sonuc, key=lambda t: t["fiyat"], reverse=(yon == "sat"))

    @staticmethod
    def _sayi_ya_none(x):
        if x is None or x == "":
            return None
        try:
            x = float(x)
        except (TypeError, ValueError):
            raise Hata("Fiyat alanlarında sayı olmalı")
        return x if x > 0 else None

    @staticmethod
    def _fiyat_yuvarla(spec, x):
        t = spec.get("tick")
        return round(round(x / t) * t, 10) if t else x

    def _miktar_dogrula(self, spec, miktar):
        try:
            miktar = float(miktar)
        except (TypeError, ValueError):
            raise Hata("Miktar sayı olmalı")
        m = _yuvarla_adim(miktar, spec.get("adim"))
        birim = "lot" if spec["kaynak"] == "mt5" else spec.get("birim", "adet")
        if m <= 0 or m + 1e-12 < spec.get("min", 0):
            raise Hata(f"Miktar en az {spec.get('min')} {birim} olmalı")
        if spec.get("max") and m > spec["max"] + 1e-12:
            raise Hata(f"Miktar en fazla {spec['max']} {birim} olabilir")
        return m

    @staticmethod
    def _sl_tp_dogrula(yon, giris, sl, tp, bid=None, ask=None):
        # Piyasa emrinde SL/TP, pozisyonun kapanacağı tarafla (uzunda bid, kısada ask) karşılaştırılır
        ref = (bid if yon == "al" else ask) if bid is not None else giris
        if yon == "al":
            if sl is not None and sl >= ref:
                raise Hata(f"Alışta zarar kes ({sl}) fiyatın ({ref}) altında olmalı")
            if tp is not None and tp <= ref:
                raise Hata(f"Alışta kâr al ({tp}) fiyatın ({ref}) üstünde olmalı")
        else:
            if sl is not None and sl <= ref:
                raise Hata(f"Satışta zarar kes ({sl}) fiyatın ({ref}) üstünde olmalı")
            if tp is not None and tp >= ref:
                raise Hata(f"Satışta kâr al ({tp}) fiyatın ({ref}) altında olmalı")

    def _ad(self, x):
        birim = "lot" if x["spec"]["kaynak"] == "mt5" else x["spec"].get("birim", "")
        tur = {"piyasa": "", "limit": " limit", "stop": " stop", "stoplimit": " stop-limit"}.get(x.get("tur", ""), "")
        return f"{x['sembol']} {'alış' if x['yon'] == 'al' else 'satış'}{tur} {x['miktar']:g} {birim}".rstrip()

    # ---------- Dolum ve kapanış ----------
    def _doldur(self, hesap, e, fiyat, yapici):
        """Emri fiyattan doldur: hedging'de yeni pozisyon; netting'de mevcut pozisyona ekle, azalt ya da çevir."""
        simdi = self._simdi()
        olaylar = []
        kalan = e["miktar"]
        if hesap["mod"] == "netting":
            mevcut = next((p for p in self.pozisyonlar.values() if p["hesap"] == hesap["id"] and p["sembol"] == e["sembol"]), None)
            if mevcut and mevcut["yon"] != e["yon"]:
                kapat = min(kalan, mevcut["miktar"])
                olaylar += self._kapat(hesap, mevcut, fiyat, kapat, "ters işlem", yapici)
                kalan = round(kalan - kapat, 10)
                if kalan <= 1e-12:
                    return olaylar + [{"tip": "doldu", "hesap": hesap["id"], "mesaj": f"{self._ad(e)} doldu: {fiyat}", "pozisyon": None}]
            elif mevcut:  # aynı yön: ortalama fiyatla büyüt
                kom = self._komisyon(hesap, e["spec"], kalan, fiyat, yapici)
                toplam = mevcut["miktar"] + kalan
                mevcut["giris"] = (mevcut["giris"] * mevcut["miktar"] + fiyat * kalan) / toplam
                mevcut["miktar"] = round(toplam, 10)
                mevcut["ilkMiktar"] = round(mevcut.get("ilkMiktar", mevcut["miktar"] - kalan) + kalan, 10)
                mevcut["komisyonAcik"] = mevcut.get("komisyonAcik", 0) + kom
                for k in ("sl", "tp", "takip"):
                    if e.get(k) is not None:
                        mevcut[k] = e[k]
                if e.get("tplar"):
                    mevcut["tplar"] = e["tplar"]
                mevcut.pop("ilkRisk", None)
                self._ilk_risk(hesap, mevcut)
                self._bakiye(hesap, -kom, "komisyon", f"{self._ad(e)} komisyonu", simdi)
                self._yaz("pozisyon", mevcut, hesap=hesap["id"])
                return olaylar + [{"tip": "doldu", "hesap": hesap["id"], "mesaj": f"{self._ad(e)} doldu: {fiyat}, pozisyon büyüdü", "pozisyon": mevcut}]
        kom = self._komisyon(hesap, e["spec"], kalan, fiyat, yapici)
        gun = getattr(self.piyasa, "sunucu_gunu", None)
        p = {"id": _id(), "hesap": hesap["id"], "sembol": e["sembol"], "spec": e["spec"], "yon": e["yon"], "miktar": kalan, "ilkMiktar": kalan,
             "giris": fiyat, "acilis": simdi, "sl": e.get("sl"), "tp": e.get("tp"), "komisyonAcik": kom, "swap": 0.0,
             "swapGunu": gun(simdi) if gun else None, "sonFonlama": simdi, "takip": e.get("takip"), "tplar": list(e.get("tplar") or []),
             "not": e.get("not", ""), "etiket": e.get("etiket", ""), "emirTuru": e.get("tur", "piyasa")}
        if self._adimda:
            p["cevrimdisi"] = True
        self.pozisyonlar[p["id"]] = p
        if p.get("takip"):  # takip eden stop açılışta hemen çalışır (başlama seviyesi yoksa ilk zarar kes konur)
            f = self.fiyat(hesap, p["sembol"], p["spec"])
            if f:
                self._takip_guncelle(p, f[0] if p["yon"] == "al" else f[1])
        self._ilk_risk(hesap, p)  # takibin koyduğu ilk zarar kes de ilk risk sayılır (K25)
        self._yaz("pozisyon", p, hesap=hesap["id"])
        self._bakiye(hesap, -kom, "komisyon", f"{self._ad(p)} komisyonu", simdi)
        return olaylar + [{"tip": "doldu", "hesap": hesap["id"], "mesaj": f"{self._ad(p)} açıldı: {fiyat}", "pozisyon": p}]

    def _ilk_risk(self, hesap, p):
        """Pozisyonun ilk riski (zarar kes ilk konduğunda, hesap parasıyla); R = net ÷ risk. Sonradan zarar kes
        değişse de ilk risk kalır (başa baş, takip eden stop R'yi bozmasın)."""
        if p.get("ilkRisk") or p.get("sl") is None:
            return
        # Sonradan eklenen zarar kes girişte ya da kâr tarafındaysa ilk risk yazılmaz; yoksa R şişiyordu (K25)
        if (p["sl"] >= p["giris"]) if p["yon"] == "al" else (p["sl"] <= p["giris"]):
            return
        try:
            r = abs(p["giris"] - p["sl"]) * p.get("ilkMiktar", p["miktar"]) * self._birim(hesap, p["spec"], p["giris"])
        except Hata:
            return
        if r > 0:
            p["ilkRisk"] = round(r, 6)

    def _bakiye(self, hesap, tutar, tur, aciklama, zaman):
        if not tutar:
            return
        hesap["bakiye"] = round(hesap["bakiye"] + tutar, 8)
        self._yaz("hesap", hesap)
        self._hareket(hesap, tur, tutar, aciklama, zaman)

    def _kapat(self, hesap, p, fiyat, miktar, neden, yapici):
        simdi = self._simdi()
        miktar = min(miktar, p["miktar"])
        oran = miktar / p["miktar"]
        kar = self._kar(hesap, p, fiyat, miktar)
        kom_acik = p.get("komisyonAcik", 0) * oran
        kom_kapanis = self._komisyon(hesap, p["spec"], miktar, fiyat, yapici)
        swap = p.get("swap", 0.0) * oran
        islem = {"id": _id(), "pozisyon": p["id"], "sembol": p["sembol"], "spec": p["spec"], "yon": p["yon"], "miktar": miktar,
                 "giris": p["giris"], "cikis": fiyat, "acilis": p["acilis"], "kapanis": simdi, "kar": round(kar, 6),
                 "komisyon": round(kom_acik + kom_kapanis, 6), "swap": round(swap, 6), "net": round(kar - kom_acik - kom_kapanis + swap, 6),
                 "neden": neden, "sl": p.get("sl"), "tp": p.get("tp"), "not": p.get("not", ""), "etiket": p.get("etiket", "")}
        if self._adimda:
            islem["cevrimdisi"] = True
        if p.get("ilkRisk"):
            pay = p["ilkRisk"] * miktar / (p.get("ilkMiktar") or p["miktar"])
            islem["risk"] = round(pay, 6)
            islem["R"] = round(islem["net"] / pay, 4) if pay > 0 else None
        if p.get("gorseller"):
            islem["gorseller"] = list(p["gorseller"])
        self._yaz("islem", islem, hesap=hesap["id"], zaman=simdi)
        ad = self._ad({**p, "miktar": miktar})
        self._bakiye(hesap, kar, "kar", f"{ad} kapandı ({neden})", simdi)
        self._bakiye(hesap, -kom_kapanis, "komisyon", f"{ad} kapanış komisyonu", simdi)
        self._bakiye(hesap, swap, "swap", f"{ad} swap/fonlama", simdi)
        kalan = round(p["miktar"] - miktar, 10)
        if kalan <= 1e-12:
            self.pozisyonlar.pop(p["id"], None)
            self._sil("pozisyon", p["id"])
        else:
            p["miktar"] = kalan
            p["komisyonAcik"] = p.get("komisyonAcik", 0) - kom_acik
            p["swap"] = p.get("swap", 0.0) - swap
            self._yaz("pozisyon", p, hesap=hesap["id"])
        isim = {"sl": "zarar kes", "tp": "kâr al", "takip": "takip eden stop"}.get(neden, neden.replace("tp", "kâr al ") if neden.startswith("tp") else neden)
        return [{"tip": "kapandi", "hesap": hesap["id"], "neden": neden, "islem": islem,
                 "mesaj": f"{ad} kapandı ({isim}): {fiyat} · {'+' if islem['net'] >= 0 else ''}{islem['net']:.2f} {hesap['para']}"}]

    # ---------- Değiştirme, iptal, kapatma ----------
    @_hesap_baglaminda("nesne")
    def emir_degistir(self, kimlik, fiyat=None, sl="", tp="", limit_fiyat=None, takip="", tplar="", sure=None, bitis=None):
        e = self.emirler.get(kimlik)
        if not e:
            raise Hata("Emir bulunamadı (dolmuş ya da iptal edilmiş olabilir)")
        hesap = self._hesap(e["hesap"])
        yeni = dict(e)
        if fiyat is not None:
            yeni["fiyat"] = self._fiyat_yuvarla(e["spec"], self._sayi_ya_none(fiyat) or e["fiyat"])
        if limit_fiyat is not None and e["tur"] == "stoplimit":
            yeni["limitFiyat"] = self._fiyat_yuvarla(e["spec"], self._sayi_ya_none(limit_fiyat) or e["limitFiyat"])
        if sl != "": yeni["sl"] = self._sayi_ya_none(sl)
        if tp != "": yeni["tp"] = self._sayi_ya_none(tp)
        if takip != "": yeni["takip"] = self._takip_dogrula(e["spec"], takip)
        f = self.fiyat(hesap, e["sembol"], e["spec"])
        if f and fiyat is not None:
            try:
                self._bekleyen_fiyat_dogrula(e["tur"], e["yon"], yeni["fiyat"], *f)
            except Hata:
                raise Hata("Bu fiyatla emir hemen dolardı; fiyat şu anki fiyatın doğru tarafında olmalı")
        if yeni["tur"] == "stoplimit" and (yeni["limitFiyat"] > yeni["fiyat"] if yeni["yon"] == "al" else yeni["limitFiyat"] < yeni["fiyat"]):
            raise Hata("Stop-limit emirde limit fiyatı stop fiyatını aşamaz (MT5 kuralı)")
        giris_ref = yeni.get("limitFiyat", yeni["fiyat"])
        self._sl_tp_dogrula(yeni["yon"], giris_ref, yeni["sl"], yeni["tp"])
        yeni["tplar"] = self._tplar_dogrula(yeni["yon"], giris_ref, yeni.get("tplar") if tplar == "" else tplar, yeni["tp"], giris_ref)
        if sure is not None:
            yeni["sure"], yeni["bitis"] = self._sure(sure, bitis, self._simdi())
        self.emirler[kimlik] = yeni
        self._yaz("emir", yeni, hesap=yeni["hesap"])
        self._kaydet()
        return yeni

    @_hesap_baglaminda("nesne")
    def emir_iptal(self, kimlik):
        e = self.emirler.pop(kimlik, None)
        if not e:
            raise Hata("Emir bulunamadı (dolmuş ya da iptal edilmiş olabilir)")
        self._sil("emir", kimlik)
        self._kaydet()
        return [{"tip": "iptal", "hesap": e["hesap"], "mesaj": f"{self._ad(e)} emri iptal edildi"}]

    @_hesap_baglaminda("nesne")
    def pozisyon_degistir(self, kimlik, sl="", tp="", takip="", tplar=""):
        p = self.pozisyonlar.get(kimlik)
        if not p:
            raise Hata("Pozisyon bulunamadı (kapanmış olabilir)")
        hesap = self._hesap(p["hesap"])
        yeni_sl = p.get("sl") if sl == "" else self._sayi_ya_none(sl)
        yeni_tp = p.get("tp") if tp == "" else self._sayi_ya_none(tp)
        f = self.fiyat(hesap, p["sembol"], p["spec"])
        if f:
            self._sl_tp_dogrula(p["yon"], None, yeni_sl, yeni_tp, *f)
            ref = f[0] if p["yon"] == "al" else f[1]
        else:
            ref = p["giris"]
        yeni_tplar = p.get("tplar") or [] if tplar == "" else self._tplar_dogrula(p["yon"], p["giris"], tplar, yeni_tp, ref)
        yeni_takip = p.get("takip") if takip == "" else self._takip_dogrula(p["spec"], takip)
        p["sl"], p["tp"], p["tplar"], p["takip"] = yeni_sl, yeni_tp, yeni_tplar, yeni_takip
        self._ilk_risk(hesap, p)
        if takip != "" and yeni_takip is None:
            p.pop("takipEtkin", None)
        self._yaz("pozisyon", p, hesap=p["hesap"])
        self._kaydet()
        return p

    @_hesap_baglaminda("nesne")
    def pozisyon_kapat(self, kimlik, miktar=None, neden="elle"):
        p = self.pozisyonlar.get(kimlik)
        if not p:
            raise Hata("Pozisyon bulunamadı (kapanmış olabilir)")
        hesap = self._hesap(p["hesap"])
        f = self.fiyat(hesap, p["sembol"], p["spec"])
        if not f:
            raise Hata(f"{p['sembol']} için canlı fiyat yok, pozisyon şu an kapatılamaz")
        m = p["miktar"] if miktar in (None, "") else self._miktar_dogrula(p["spec"], miktar)
        if m > p["miktar"] + 1e-12:
            raise Hata("Kapatılacak miktar pozisyondan büyük")
        cikis = self._kaymali(hesap, p["spec"], f[0] if p["yon"] == "al" else f[1], "sat" if p["yon"] == "al" else "al")
        olaylar = self._kapat(hesap, p, cikis, m, neden, yapici=False)
        olaylar += self._marjin_denetle(hesap)
        self._kaydet()
        return olaylar

    @_hesap_baglaminda("nesne")
    def pozisyon_basabas(self, kimlik, ofset=0.0):
        """Zarar kesi girişe çek (isteğe bağlı birkaç puan kâr tarafına)."""
        p = self.pozisyonlar.get(kimlik)
        if not p:
            raise Hata("Pozisyon bulunamadı (kapanmış olabilir)")
        try:
            ofset = float(ofset or 0)
        except (TypeError, ValueError):
            raise Hata("Başa baş farkı sayı olmalı")
        yon = 1 if p["yon"] == "al" else -1
        sl = self._fiyat_yuvarla(p["spec"], p["giris"] + yon * ofset * (p["spec"].get("tick") or 0))
        try:
            return self.pozisyon_degistir(kimlik, sl=sl)
        except Hata:
            raise Hata("Fiyat başa baş için girişin yeterince ötesinde değil (zarar kes şu anki fiyatın zarar tarafında olmalı)")

    @_hesap_baglaminda("nesne")
    def pozisyon_cevir(self, kimlik):
        """Pozisyonu kapatıp aynı büyüklükte tersini piyasa emriyle aç."""
        p = self.pozisyonlar.get(kimlik)
        if not p:
            raise Hata("Pozisyon bulunamadı (kapanmış olabilir)")
        bilgi = (p["hesap"], p["sembol"], p["spec"], "sat" if p["yon"] == "al" else "al", p["miktar"], p.get("not", ""), p.get("etiket", ""))
        hesap = self._hesap(p["hesap"])
        f = self.fiyat(hesap, p["sembol"], p["spec"])
        if not f:
            raise Hata(f"{p['sembol']} için canlı fiyat yok, pozisyon şu an çevrilemez")
        # Kapandıktan sonra ters emre marjin yetecek mi? Yetmezse pozisyon yarıda kapanıp kalmasın (K10)
        orta = (f[0] + f[1]) / 2
        d = self._hesap_durumu(hesap)
        mevcut = d["pozisyonlar"].get(p["id"], {}).get("marjin") or 0.0
        gereken = self._marjin(hesap, {"spec": p["spec"], "sembol": p["sembol"], "miktar": p["miktar"]}, orta)
        kom = self._komisyon(hesap, p["spec"], p["miktar"], orta)
        if gereken is not None and gereken > d["serbest"] + mevcut - kom + 1e-9:
            raise Hata(f"Ters çevirmeye marjin yetmiyor: gereken {gereken:.2f} {hesap['para']}, kapanıştan sonra serbest {d['serbest'] + mevcut - kom:.2f}. Pozisyon kapatılmadı")
        olaylar = self.pozisyon_kapat(kimlik, neden="ters çevir")
        _, ol2 = self.emir_ver(bilgi[0], bilgi[1], bilgi[2], bilgi[3], "piyasa", bilgi[4], notu=bilgi[5], etiket=bilgi[6])
        return olaylar + ol2

    @_hesap_baglaminda("hesap")
    def hepsini_kapat(self, hesap_id, sembol=None):
        self._hesap(hesap_id)
        olaylar = []
        for p in [p for p in self.pozisyonlar.values() if p["hesap"] == hesap_id and (sembol is None or p["sembol"] == sembol)]:
            try:
                olaylar += self.pozisyon_kapat(p["id"])
            except Hata as e:
                olaylar.append({"tip": "hata", "hesap": hesap_id, "mesaj": f"{p['sembol']}: {e}"})
        return olaylar

    # ---------- Fiyat geldiğinde ----------
    def izlenen(self):
        """Açık emri ya da pozisyonu olan semboller (canlı izlemede kalmalı)."""
        if self._izlenen is None:
            canli = lambda x: not self._tekrar_mi(self.hesaplar.get(x["hesap"]))
            self._izlenen = {x["sembol"] for x in self.emirler.values() if canli(x)} | {x["sembol"] for x in self.pozisyonlar.values() if canli(x)}
        return self._izlenen

    def fiyat_geldi(self, sembol, surekli=None):
        """surekli: (önceki ham bid, ask). Verilirse fiyat oradan buraya kesintisiz geçmiştir (telafide mum içi yol):
        aradaki seviyeler (limit, stop, zarar kes, kâr al) tam seviyelerinden dolar. Verilmezse boşluk kuralı geçerli.
        Kur ya da fiyat eksikliği (Eksik) yalnızca o emri / pozisyonu o tikte atlatır; diğerleri ve öbür hesaplar işlenir (K1, K3)."""
        if self._kapsam is None and not (self._adimda or self._tikte) and (self.telafi_bekliyor or sembol in self.telafi_bekleyen or sembol not in self.izlenen()):
            return []
        olaylar, hesaplar = [], set()
        simdi = self._simdi()
        gecmis_an = self._gecici_zaman is not None  # telafi ya da tekrar: yol noktaları geçmiş zamanlı
        # Mum içi yolun zamanları uydurma (0/20/40/59 sn): bu mumun içinde konan emre ya da açılan pozisyona mumun
        # yalnızca kapanışı uygulanır. Yoksa düşen mumda 40. saniyeye konan dip, gerçekte 10. saniyede olsa da
        # 30. saniyede açılan pozisyonu kapatıyordu (O5). Telafide bu mumda açılan pozisyonlar (cevrimdisi) hariç.
        mum = self._telafi_mum if self._adimda else None
        ayni_mumda = lambda an: mum is not None and not mum[2] and mum[0] <= an < mum[1]
        for e in [e for e in self.emirler.values() if e["sembol"] == sembol and self._kapsamda(e)]:
            if e["id"] not in self.emirler:
                continue
            # Mum yolunun emir konmadan önceki noktaları o emri doldurmaz (K12)
            if gecmis_an and e.get("zaman") and (simdi < e["zaman"] or ayni_mumda(e["zaman"])):
                continue
            # Süresi dolmuş emir dolmaz; zaman_gecti iptal eder (K28)
            if e.get("bitis") and simdi >= e["bitis"]:
                continue
            hesap = self.hesaplar.get(e["hesap"])
            try:
                olaylar += self._emir_isle(hesap, e, sembol, surekli, hesaplar)
            except Eksik:
                continue  # kur / fiyat yok: emir bekler, sonraki fiyatta yeniden denenir (K2)
        for p in [p for p in self.pozisyonlar.values() if p["sembol"] == sembol and self._kapsamda(p)]:
            if p["id"] not in self.pozisyonlar:
                continue
            if gecmis_an and (simdi < p["acilis"] or (ayni_mumda(p["acilis"]) and not p.get("cevrimdisi"))):
                continue  # pozisyon açılmadan önceki yol noktası onu kapatamaz (K12, O5)
            hesap = self.hesaplar.get(p["hesap"])
            try:
                olaylar += self._pozisyon_isle(hesap, p, sembol, surekli, hesaplar)
            except Eksik:
                continue
        for hid in hesaplar:
            if hid in self.hesaplar and not self._telafi_bekleyen_hesap(hid):
                try:
                    olaylar += self._marjin_denetle(self.hesaplar[hid])
                except Eksik:
                    pass
        self._kaydet()  # olay olmasa da (ör. takip eden stop, son fiyat) yazılanlar kalıcı olsun; hata yarıda bırakmasın (K3)
        return olaylar

    def _emir_isle(self, hesap, e, sembol, surekli, hesaplar):
        f = hesap and self.fiyat(hesap, sembol, e["spec"])
        if not f:
            return []
        bid, ask = f
        al = e["yon"] == "al"
        ref = ask if al else bid
        onceki = self._ayarla(hesap, e["spec"], *surekli) if surekli else None
        oref = None if onceki is None else (onceki[1] if al else onceki[0])
        if e["tur"] == "limit":
            tetik = ref <= e["fiyat"] if al else ref >= e["fiyat"]
        else:
            tetik = ref >= e["fiyat"] if al else ref <= e["fiyat"]
        if not tetik:
            return []
        if e["tur"] == "stoplimit":  # stop tetiklendi: aynı emir limit emre dönüşür (MT5'teki gibi)
            e["tur"], e["fiyat"] = "limit", e.pop("limitFiyat")
            e["tetiklendi"] = self._simdi()
            self._yaz("emir", e, hesap=e["hesap"])
            return [{"tip": "emir", "hesap": e["hesap"], "mesaj": f"{self._ad(e)} stop tetiklendi, limit emir kondu: {e['fiyat']}"}]
        # Limit: boşlukla atlanmışsa daha iyi olan anlık fiyat; stop: anlık fiyat + kayma (daha kötü olabilir).
        # Fiyat seviyenin üstünden kesintisiz geçtiyse (telafi) tam seviyeden.
        gecti = oref is not None and ((oref > e["fiyat"]) if (al == (e["tur"] == "limit")) else (oref < e["fiyat"]))
        if e["tur"] == "limit":
            dolum = e["fiyat"] if gecti else (min(ref, e["fiyat"]) if al else max(ref, e["fiyat"]))
        else:
            dolum = self._kaymali(hesap, e["spec"], e["fiyat"] if gecti else ref, e["yon"])
        try:
            self._marjin_yeter_mi(hesap, self._ek_marjin(hesap, e, (bid + ask) / 2))
        except Eksik:
            raise
        except Hata as h:  # yalnızca gerçek "yetersiz marjin" emri iptal eder (K2)
            self.emirler.pop(e["id"], None)
            self._sil("emir", e["id"])
            return [{"tip": "iptal", "hesap": e["hesap"], "mesaj": f"{self._ad(e)} dolamadı ve iptal edildi: {h}"}]
        olaylar = self._doldur(hesap, e, dolum, yapici=e["tur"] == "limit")
        # Dolum ve kayıt ancak hesaplama başarılı olunca: emir ancak şimdi silinir
        self.emirler.pop(e["id"], None)
        self._sil("emir", e["id"])
        hesaplar.add(hesap["id"])
        return olaylar

    def _pozisyon_isle(self, hesap, p, sembol, surekli, hesaplar):
        f = hesap and self.fiyat(hesap, sembol, p["spec"])
        if not f:
            return []
        p["sonFiyat"] = [f[0], f[1]]  # fiyat sonradan kesilirse (hafta sonu, MT5 kopuk) marjin bununla sayılır (K23)
        hesaplar.add(hesap["id"])
        olaylar = []
        uzun = p["yon"] == "al"
        cikis = f[0] if uzun else f[1]
        oc = None
        if surekli:
            o2 = self._ayarla(hesap, p["spec"], *surekli)
            oc = o2[0] if uzun else o2[1]
        # Kesintisiz geçişte seviyeden: önceki fiyat seviyenin öbür tarafındaysa çıkış seviyenin kendisi
        sev = lambda lvl, kar_yonu: lvl if oc is not None and ((oc < lvl) if (uzun == kar_yonu) else (oc > lvl)) else cikis
        onceki_sl = p.get("sl")
        self._takip_guncelle(p, cikis)
        if p.get("sl") is not None and (cikis <= p["sl"] if uzun else cikis >= p["sl"]):
            neden = "takip" if p.get("takipEtkin") else "sl"
            cik = sev(p["sl"], False) if p.get("sl") == onceki_sl else cikis
            return self._kapat(hesap, p, self._kaymali(hesap, p["spec"], cik, "sat" if uzun else "al"), p["miktar"], neden, yapici=False)
        for t in list(p.get("tplar") or []):
            if not (cikis >= t["fiyat"] if uzun else cikis <= t["fiyat"]):
                break
            spec = p["spec"]
            toplam_oran = p.get("tpVurulanOran", 0.0) + sum(x["oran"] for x in p.get("tplar") or [])
            son_kademe = len(p["tplar"]) == 1
            if son_kademe and toplam_oran >= 100 - 1e-9:
                pay = p["miktar"]  # toplam %100: aşağı yuvarlamadan kalan son lot da kapanır (K26)
            else:
                pay = _yuvarla_adim(p.get("ilkMiktar", p["miktar"]) * t["oran"] / 100, spec.get("adim"))
                pay = max(pay, spec.get("min", 0))
            sira = p.get("tpSayac", 0) + 1  # vurulan kademe sırası: günlükte "Kâr al 2" doğru yazılsın (K24)
            # Önce kapat, kademe ancak kapanış olunca listeden çıkar: kur eksikken (Eksik) kademe kapanmadan siliniyordu (O3)
            try:
                olaylar += self._kapat(hesap, p, sev(t["fiyat"], True), min(pay, p["miktar"]), f"tp{sira}", yapici=True)
            except Eksik:
                if olaylar:
                    return olaylar  # önceki kademeler kapandı; bu kademe sonraki fiyatta yeniden denenir
                raise
            if p["id"] not in self.pozisyonlar:
                return olaylar
            p["tplar"] = [x for x in p["tplar"] if x is not t]
            p["tpSayac"] = sira
            p["tpVurulanOran"] = p.get("tpVurulanOran", 0.0) + t["oran"]
            self._yaz("pozisyon", p, hesap=hesap["id"])
        if p.get("tp") is not None and (cikis >= p["tp"] if uzun else cikis <= p["tp"]):
            olaylar += self._kapat(hesap, p, sev(p["tp"], True), p["miktar"], "tp", yapici=True)
        return olaylar

    def _takip_guncelle(self, p, cikis):
        """Takip eden stop: başlama seviyesi (varsa) geçilince zarar kes, fiyatın 'mesafe' gerisinden lehe doğru çekilir."""
        t = p.get("takip")
        if not t:
            return
        uzun = p["yon"] == "al"
        if not p.get("takipEtkin"):
            bas = t.get("baslama")
            if bas is not None and not (cikis >= bas if uzun else cikis <= bas):
                return
            p["takipEtkin"] = True
        yeni = self._fiyat_yuvarla(p["spec"], cikis - t["mesafe"] if uzun else cikis + t["mesafe"])
        sl = p.get("sl")
        if sl is None or (yeni > sl if uzun else yeni < sl):
            p["sl"] = yeni
            self._yaz("pozisyon", p, hesap=p["hesap"])

    # ---------- Çevrimdışı telafi ----------
    def telafi_araligi(self, simdi=None):
        """Telafi gerekiyor mu? (başlangıç ms, semboller) ya da None. Başlangıç en fazla 30 gün geride."""
        son = self.son_canli()
        if son is None or not self.izlenen():
            return None
        simdi = simdi or self.piyasa.simdi()
        if simdi - son < 90000:
            return None
        return max(son, simdi - TELAFI_EN_FAZLA), sorted(self.izlenen())

    def _mum_yolu(self, sembol, m):
        """Mum içi yol: yükselen mumda O→L→H→C, düşende O→H→L→C. Hesap 'kötümser' ise ve bir pozisyonun hem zarar
        kesi hem kâr alı bu mumun aralığındaysa, önce zarar kes tarafı."""
        o, h, l, c = m["o"], m["h"], m["l"], m["c"]
        yol = [o, l, h, c] if c >= o else [o, h, l, c]
        sp = m.get("s") or 0
        for p in self.pozisyonlar.values():
            if p["sembol"] != sembol or p.get("sl") is None or not self._kapsamda(p):
                continue
            hesap = self.hesaplar.get(p["hesap"])
            if not hesap or hesap.get("telafiYolu", "kotumser") != "kotumser":
                continue
            karlar = [x for x in [p.get("tp")] + [t["fiyat"] for t in p.get("tplar") or []] if x is not None]
            # Çakışma, dolumda kullanılan fiyatla aranır (ham bid/ask + hesabın ek spread'i); yoksa yalnızca spread
            # yüzünden zarar kese değen mumda kötümser modda bile önce kâr al doluyordu (K30)
            fiyat_ = lambda x: self._ayarla(hesap, p["spec"], *self._ham(p["spec"], x, sp))
            if p["yon"] == "al":
                if fiyat_(l)[0] <= p["sl"] and any(fiyat_(h)[0] >= k for k in karlar):
                    return [o, l, h, c]
            elif fiyat_(h)[1] >= p["sl"] and any(fiyat_(l)[1] <= k for k in karlar):
                return [o, h, l, c]
        return yol

    def _ham(self, spec, fiyat, spread):
        """Mum fiyatından ham (bid, ask): MT5 mumu bid'dir; Binance mumu işlem fiyatıdır (ortaya yakın)."""
        sp = spread or 0.0
        if spec.get("kaynak") == "mt5":
            return fiyat, fiyat + sp
        return fiyat - sp / 2, fiyat + sp / 2

    def telafi(self, mumlar, bas=None):
        """Kapalı kalınan süreyi 1 dakikalık mumlarla baştan oynat. mumlar: {sembol: [{t, o, h, l, c, s}]} (t: UTC ms,
        s: spread fiyat birimiyle). Bütün semboller zaman sırasıyla işlenir; süre, swap, fonlama, marjin de o anki zamanla.
        bas: verilirse bundan önceki mumlar oynatılmaz, yalnızca sembolün başlangıç fiyatını verir (K8)."""
        self.telafi_basla(mumlar, bas)
        while not self.telafi_adim(10 ** 9):
            pass
        return self.telafi_bitir()

    def telafi_basla(self, mumlar, bas=None):
        """Parçalı telafi (K9): sunucu her adımdan sonra başka işlere (pencere, istekler) zaman tanır."""
        ozellik = {}
        for x in list(self.pozisyonlar.values()) + list(self.emirler.values()):
            if self._kapsamda(x):
                ozellik.setdefault(x["sembol"], x["spec"])
        self._telafi = True
        self._telafi_semboller = {s for s in mumlar if s in ozellik}
        self._gecici, self._gecici_zaman = {}, None
        sira = []
        for sembol in self._telafi_semboller:
            for m in sorted(mumlar[sembol], key=lambda m: m["t"]):
                if bas is not None and m["t"] < bas:
                    self._gecici[sembol] = self._ham(ozellik[sembol], m["c"], m.get("s"))  # telafiden önceki son fiyat
                else:
                    sira.append((m["t"], sembol, m))
        sira.sort(key=lambda x: (x[0], x[1]))
        self._telafi_is = {"sira": sira, "i": 0, "ozellik": ozellik, "olaylar": []}

    def telafi_adim(self, en_cok=600):
        """En çok 'en_cok' mum işler. Bitti mi döner."""
        isler = self._telafi_is
        if not isler:
            return True
        sira, ozellik = isler["sira"], isler["ozellik"]
        son = min(isler["i"] + en_cok, len(sira))
        self._adimda = True
        eski_zaman = self._gecici_zaman
        try:
            for t, sembol, m in sira[isler["i"]:son]:
                spec = ozellik[sembol]
                yol = self._mum_yolu(sembol, m)
                onceki = None
                for k, fy in enumerate(yol):
                    self._gecici_zaman = t + (0, 20000, 40000, 59000)[k]
                    self._telafi_mum = (t, t + 60000, k == len(yol) - 1)
                    ham = self._ham(spec, fy, m.get("s"))
                    self._gecici[sembol] = ham
                    if k == 0:
                        isler["olaylar"] += self.zaman_gecti()
                    isler["olaylar"] += self.fiyat_geldi(sembol, surekli=onceki)
                    onceki = ham
        finally:
            self._adimda = False
            self._telafi_mum = None
            self._gecici_zaman = eski_zaman  # adımlar arasında canlı işler (öbür semboller) bugünün saatiyle çalışır
        isler["i"] = son
        return son >= len(sira)

    def tikleri_oynat(self, tikler):
        """Telafi sürerken işlenmeyen canlı fiyatlar (O4, K11): telafi bittikten sonra geliş sırası ve geliş anlarıyla.
        tikler: [(t ms, sembol, ham bid, ham ask)]. Olaylar canlı sayılır (çevrimdışı işareti yok). Döner: olaylar."""
        olaylar = []
        if not tikler:
            return olaylar
        eski = self._gecici, self._gecici_zaman, self._telafi, self._telafi_semboller
        self._tikte, self._telafi = True, True
        self._telafi_semboller = {s for _, s, _, _ in tikler}
        self._gecici = {}
        try:
            son_sn = None
            for t, s, b, a in sorted(tikler, key=lambda x: x[0]):
                self._gecici_zaman = int(t)
                self._gecici[s] = (b, a)
                if son_sn != t // 1000:  # süreler, swap, marjin: saniyede bir (canlıdaki gibi)
                    son_sn = t // 1000
                    olaylar += self.zaman_gecti()
                olaylar += self.fiyat_geldi(s)
        finally:
            self._tikte = False
            self._gecici, self._gecici_zaman, self._telafi, self._telafi_semboller = eski
        return olaylar

    def _telafi_bekleyen_hesap(self, hid):
        """Canlı işlemde: hesabın akışı kesilip telafi bekleyen sembolde pozisyonu var mı? O hesapta marjin denetimi,
        telafi bitene kadar ertelenir; yoksa bayat ya da geçmiş fiyatla bugünkü fiyat karışıp stop out olabiliyordu."""
        if not self.telafi_bekleyen or self._kapsam is not None or self._adimda or self._tikte:
            return False
        return any(p["hesap"] == hid and p["sembol"] in self.telafi_bekleyen for p in self.pozisyonlar.values())

    def telafi_son_an(self):
        """Telafide işlenen son mumun açılışı (ms) ya da None."""
        isler = self._telafi_is
        return isler["sira"][isler["i"] - 1][0] if isler and isler["i"] else None

    def telafi_bitir(self):
        olaylar = (self._telafi_is or {}).get("olaylar", [])
        self._telafi, self._telafi_is, self._telafi_semboller = False, None, set()
        self._gecici, self._gecici_zaman = {}, None
        for o in olaylar:
            o["cevrimdisi"] = True
            if o.get("mesaj"):
                o["mesaj"] = "(çevrimdışıyken) " + o["mesaj"]
        self._kaydet()
        return olaylar

    # ---------- Tekrar oynatma ----------
    def tekrar_mumlar(self, hesap_id, sembol, spec, mumlar, sure, spread=None):
        """Tekrar hesabına grafikteki tekrarın mumlarını ver. mumlar: [{t, o, h, l, c}] (t: mumun açılışı, UTC ms),
        sure: mumun süresi (ms). Mum içi yol ve dolum kuralları çevrimdışı telafidekiyle aynıdır; yol noktaları mumun
        0, 1/3, 2/3 ve sonuna (son saniye) yerleşir. Hesabın saatinden eski ya da aynı mumlar atlanır (zaman geri gitmez).
        spread: ham spread (fiyat birimi); sembol bu hesapta ilk kez görülünce sabitlenir. Döner: olaylar."""
        hesap = self._hesap(hesap_id)
        if not self._tekrar_mi(hesap):
            raise Hata("Bu hesap tekrar hesabı değil")
        sure = int(sure)
        if sure < 1000:
            raise Hata("Mum süresi geçersiz")
        tk = hesap.setdefault("tekrar", self._bos_tekrar())
        if sembol not in tk["spread"]:
            tk["spread"][sembol] = max(float(spread or 0), 0.0)
        sp = tk["spread"][sembol]
        payi_f = lambda s: (0, s // 3, 2 * s // 3, max(s - 1000, 2 * s // 3))
        ilk_t = None if tk["zaman"] is not None else min((int(m["t"]) for m in mumlar), default=None)
        olaylar, atlanan = [], 0
        eski = self._kapsam, self._gecici_zaman
        self._kapsam = hesap_id
        try:
            sirali = sorted(mumlar, key=lambda x: x["t"])
            for j, m in enumerate(sirali):
                t = int(m["t"])
                # Mum başına süre (aylık/haftalık mumlar eşit değil); partideki sonraki mumun açılışını geçemez (P3)
                s = int(m.get("d") or sure)
                if j + 1 < len(sirali):
                    s = min(s, int(sirali[j + 1]["t"]) - t)
                s = max(s, 1000)
                payi = payi_f(s)
                if tk["zaman"] is not None and t <= tk["zaman"]:
                    atlanan += 1  # hesabın saati ileride (aynı tekrar hesabını iki grafik oynatıyor): uyarı için sayılır (K16)
                    continue
                mm = {"o": float(m["o"]), "h": float(m["h"]), "l": float(m["l"]), "c": float(m["c"]), "s": sp}
                yol = self._mum_yolu(sembol, mm)
                onceki = None
                for k, fy in enumerate(yol):
                    self._gecici_zaman = tk["zaman"] = t + payi[k]
                    ham = self._ham(spec, fy, sp)
                    tk["fiyat"][sembol] = list(ham)
                    if k == 0:
                        olaylar += self.zaman_gecti()
                    olaylar += self.fiyat_geldi(sembol, surekli=onceki)
                    onceki = ham
                if any(x["hesap"] == hesap_id for x in self.pozisyonlar.values()):
                    self._varlik_kaydi(hesap, tk["zaman"])  # varlık eğrisi tekrar saatiyle
        finally:
            self._kapsam, self._gecici_zaman = eski
        if ilk_t is not None:
            # Hesap gerçek saatle açıldı (ya da sıfırlandı); tekrar geçmişte oynuyor. Açılış bakiyesi kaydı tekrarın
            # ilk anından hemen önceye alınır, yoksa bakiye eğrisinde sona düşer ve sahte bir düşüş görünür.
            for kim, veri in self.db.execute("SELECT id, veri FROM hareket WHERE hesap=? AND zaman>=?", (hesap_id, ilk_t)).fetchall():
                v = json.loads(veri)
                if v.get("tur") == "yatirma":
                    v["zaman"] = ilk_t - 1
                    self.db.execute("UPDATE hareket SET zaman=?, veri=? WHERE id=?", (ilk_t - 1, json.dumps(v, ensure_ascii=False), kim))
        self._yaz("hesap", hesap)
        self._kaydet()
        for o in olaylar:
            o["tekrar"] = True
        self.son_atlanan = atlanan
        return olaylar

    # ---------- Zaman geçtikçe: süresi dolan emirler, swap, fonlama, marjin ----------
    def zaman_gecti(self):
        if self._kapsam is None and self.telafi_bekliyor and not (self._adimda or self._tikte):
            return []
        simdi = self._simdi()
        olaylar, degisen = [], set()
        # Akışı kesilip telafi bekleyen semboller (uyku, MT5 kopukluğu): emir süreleri ve swap telafiyle birlikte, o anın
        # saatiyle işlenir. Önceden uyanınca bugünün saatiyle iptal edilen emir, telafide artık dolamıyordu (O2)
        bekleyen = self.telafi_bekleyen if (self._kapsam is None and not (self._adimda or self._tikte)) else set()
        for e in [e for e in self.emirler.values() if e.get("bitis") and simdi >= e["bitis"] and self._kapsamda(e) and e["sembol"] not in bekleyen]:
            self.emirler.pop(e["id"], None)
            self._sil("emir", e["id"])
            olaylar.append({"tip": "suresi doldu", "hesap": e["hesap"], "mesaj": f"{self._ad(e)} emrinin süresi doldu, iptal edildi"})
        gun_f = getattr(self.piyasa, "sunucu_gunu", None)
        fon_f = getattr(self.piyasa, "fonlama", None)
        for p in list(self.pozisyonlar.values()):
            hesap = self.hesaplar.get(p["hesap"])
            if not hesap or not self._kapsamda(p) or p["sembol"] in bekleyen:
                continue
            # Swap kapalıyken de sayaçlar ilerler (tutar eklenmez); yoksa açılınca kapalı geçen bütün geceler bir anda kesiliyordu (K19)
            swap_acik = hesap.get("swap", True)
            spec = p["spec"]
            tutar = 0.0
            eski = (p.get("swapGunu"), p.get("sonFonlama"))
            try:
                if spec.get("kaynak") == "mt5" and gun_f:
                    bugun = gun_f(simdi)
                    if bugun is not None:
                        if p.get("swapGunu") is None:
                            p["swapGunu"] = bugun
                        while p["swapGunu"] < bugun:
                            gece = p["swapGunu"]  # bu günün gecesi (sonraki gün 00:00'da işlenir)
                            if swap_acik:
                                tutar += self._swap_gecesi(hesap, p, gece)
                            p["swapGunu"] = gece + 1
                elif spec.get("kaynak") == "vadeli" and fon_f:
                    oran = fon_f(p["sembol"])
                    # Aralık sembol başına (Binance'te 4 ya da 1 saatlik sözleşmeler var; sabit 8 saat eksik alıyordu, K20)
                    ara_f = getattr(self.piyasa, "fonlama_araligi", None)
                    aralik = (ara_f(p["sembol"]) if ara_f else None) or FONLAMA_ARALIK
                    son = p.get("sonFonlama") or p["acilis"]
                    sinir = (son // aralik + 1) * aralik
                    while sinir <= simdi:
                        if swap_acik:
                            f = self.fiyat(hesap, p["sembol"], spec)
                            if oran is None or not f:
                                break  # oran ya da fiyat yok: dönem atlanmaz, gelince alınır (K4)
                            orta = (f[0] + f[1]) / 2
                            ham = -(1 if p["yon"] == "al" else -1) * p["miktar"] * spec["sozlesme"] * orta * oran
                            tutar += ham * self.kur(spec["karPara"], hesap["para"])
                        p["sonFonlama"] = sinir
                        sinir += aralik
            except Hata:
                p["swapGunu"], p["sonFonlama"] = eski  # yarım kalan gece bir sonraki denemede baştan
                continue
            if tutar:
                p["swap"] = round(p.get("swap", 0.0) + tutar, 8)
                degisen.add(hesap["id"])
                olaylar.append({"tip": "swap", "hesap": hesap["id"], "mesaj": ""})
            if tutar or eski != (p.get("swapGunu"), p.get("sonFonlama")):
                self._yaz("pozisyon", p, hesap=p["hesap"])  # yalnızca değiştiyse: uzun telafide her dakika her pozisyonu yazmak yavaştı (K9)
        for hid in {p["hesap"] for p in self.pozisyonlar.values() if self._kapsamda(p)}:
            if hid in self.hesaplar and not self._telafi_bekleyen_hesap(hid):
                try:
                    olaylar += self._marjin_denetle(self.hesaplar[hid])
                except Eksik:
                    pass
        if olaylar or degisen:
            self._kaydet()
        return olaylar

    def _swap_gecesi(self, hesap, p, gece):
        """Bir gecenin swap'ı (hesap parasıyla). Hafta sonu geceleri yok; üçlü günde 3 katı (MT5 kuralı)."""
        spec = p["spec"]
        haftagunu = (gece + 4) % 7  # 0 = pazar
        if haftagunu in (0, 6):
            return 0.0
        kat = 3 if haftagunu == spec.get("ucluGun", 3) else 1
        deger = spec.get("swapAl" if p["yon"] == "al" else "swapSat") or 0.0
        mod = spec.get("swapMod", 1)
        miktar = p["miktar"]
        if not deger or mod == 0:
            return 0.0
        if mod == 1:  # puan
            ham, para = deger * (spec.get("nokta") or spec.get("tick") or 0) * spec["sozlesme"] * miktar, spec["karPara"]
        elif mod == 2:  # ana para biriminde, lot başına
            ham, para = deger * miktar, spec.get("tabanPara") or spec.get("marjinPara") or spec["karPara"]
        elif mod == 3:  # marjin para biriminde, lot başına
            ham, para = deger * miktar, spec.get("marjinPara") or spec["karPara"]
        elif mod == 4:  # hesap para biriminde, lot başına
            ham, para = deger * miktar, hesap["para"]
        elif mod in (5, 6):  # yıllık faiz (%), 360 gün
            f = self.fiyat(hesap, p["sembol"], spec)
            fy = p["giris"] if mod == 6 or not f else (f[0] + f[1]) / 2
            ham, para = miktar * spec["sozlesme"] * fy * deger / 100 / 360, spec["karPara"]
        else:
            return 0.0
        if para == hesap["para"]:
            return ham * kat
        if para == spec["karPara"] and forex_kisayolu(hesap, spec):
            f = self.fiyat(hesap, p["sembol"], spec)
            if f:
                return ham / ((f[0] + f[1]) / 2) * kat
        return ham * self.kur(para, hesap["para"]) * kat

    # ---------- Raporlama: varlık eğrisi, istatistik, günlük ----------
    def varlik_kaydet(self, esik=0.0005, en_gec=15 * 60000):
        """Açık pozisyonu olan hesapların varlığını kaydet (eğri için): son kayıttan %0,05 değiştiyse ya da 15 dk geçtiyse."""
        simdi = self._simdi()
        for hid in {p["hesap"] for p in self.pozisyonlar.values()}:
            h = self.hesaplar.get(hid)
            if h and not self._tekrar_mi(h):  # tekrar hesapları kendi mumlarında kaydedilir (tekrar_mumlar)
                self._varlik_kaydi(h, simdi, esik, en_gec)
        self.db.commit()

    def _varlik_kaydi(self, h, simdi, esik=0.0005, en_gec=15 * 60000):
        d = self._hesap_durumu(h)
        if d["eksik"]:
            return
        son = self.db.execute("SELECT zaman, veri FROM varlik WHERE hesap=? ORDER BY zaman DESC LIMIT 1", (h["id"],)).fetchone()
        if son:
            sv = json.loads(son[1])["varlik"]
            if abs(d["varlik"] - sv) < abs(sv) * esik and simdi - son[0] < en_gec:
                return
        self._yaz("varlik", {"id": _id(), "zaman": simdi, "varlik": round(d["varlik"], 2), "bakiye": round(d["bakiye"], 2)}, hesap=h["id"], zaman=simdi)

    def gecmis(self, hesap_id, limit=None):
        self._hesap(hesap_id)
        q = "SELECT veri FROM islem WHERE hesap=? ORDER BY zaman DESC" + (" LIMIT ?" if limit else "")
        return [json.loads(r[0]) for r in self.db.execute(q, (hesap_id, limit) if limit else (hesap_id,))]

    def islem_guncelle(self, kimlik, notu=None, etiket=None):
        """Günlük: kapanmış işleme sonradan not ve etiket (boş bırakılabilir)."""
        r = self.db.execute("SELECT hesap, zaman, veri FROM islem WHERE id=?", (kimlik,)).fetchone()
        if not r:
            raise Hata("İşlem bulunamadı")
        i = json.loads(r[2])
        if notu is not None: i["not"] = str(notu).strip()
        if etiket is not None: i["etiket"] = str(etiket).strip()
        self._yaz("islem", i, hesap=r[0], zaman=r[1])
        self.db.commit()
        return i

    @_hesap_baglaminda("nesne")
    def gorsel_ekle(self, kimlik, tur, dosya):
        """Günlük: pozisyona ya da kapanmış işleme grafik görüntüsü (açılış / kapanış / elle). Aynı türden ikincisi eklenmez (elle hariç).
        Pozisyon görüntü gelmeden kapandıysa (tekrarda hızlı oynatma) görüntü o pozisyonun işlemlerine eklenir."""
        g = {"tur": tur, "dosya": dosya, "zaman": self._simdi()}
        p = self.pozisyonlar.get(kimlik)
        if p:
            lst = p.setdefault("gorseller", [])
            if tur != "elle" and any(x["tur"] == tur for x in lst):
                return None
            lst.append(g)
            self._yaz("pozisyon", p, hesap=p["hesap"])
            self.db.commit()
            return g
        satirlar = self.db.execute("SELECT id, hesap, zaman, veri FROM islem WHERE id=?", (kimlik,)).fetchall() or self._pozisyonun_islemleri(kimlik)
        if not satirlar:
            raise Hata("Pozisyon ya da işlem bulunamadı")
        eklendi = False
        for _, hesap, zaman, veri in satirlar:
            i = json.loads(veri)
            lst = i.setdefault("gorseller", [])
            if tur != "elle" and any(x["tur"] == tur for x in lst):
                continue
            lst.append(g)
            self._yaz("islem", i, hesap=hesap, zaman=zaman)
            eklendi = True
        self.db.commit()
        return g if eklendi else None

    @_hesap_baglaminda("hesap")
    def istatistik(self, hesap_id, tz="UTC", etiket=None, sembol=None):
        """Kapanmış işlemlerin istatistiği. Kısmi kapamalar pozisyon başına tek işlem sayılır. tz: haftanın günü ve
        seans kırılımı için saat dilimi (IANA adı)."""
        h = self._hesap(hesap_id)
        try:
            bolge = ZoneInfo(tz)
        except Exception:
            bolge = ZoneInfo("UTC")
        parcalar = list(reversed(self.gecmis(hesap_id)))
        islemler = {}
        for i in parcalar:
            x = islemler.get(i["pozisyon"])
            if not x:
                x = islemler[i["pozisyon"]] = {"pozisyon": i["pozisyon"], "sembol": i["sembol"], "yon": i["yon"], "acilis": i["acilis"], "kapanis": i["kapanis"],
                                               "net": 0.0, "komisyon": 0.0, "swap": 0.0, "miktar": 0.0, "risk": 0.0, "etiket": i.get("etiket", ""), "parca": 0}
            x["net"] += i["net"]; x["komisyon"] += i["komisyon"]; x["swap"] += i.get("swap", 0.0); x["miktar"] += i["miktar"]
            x["risk"] += i.get("risk") or 0.0; x["kapanis"] = max(x["kapanis"], i["kapanis"]); x["parca"] += 1
            if i.get("etiket"): x["etiket"] = i["etiket"]
        liste = sorted(islemler.values(), key=lambda x: x["kapanis"])
        if etiket is not None:
            liste = [x for x in liste if (x["etiket"] or "") == etiket]
        if sembol:
            liste = [x for x in liste if x["sembol"] == sembol]
        for x in liste:
            x["R"] = x["net"] / x["risk"] if x["risk"] > 0 else None

        def ozet(xs):
            n = len(xs)
            kaz = [x for x in xs if x["net"] > 0]; kay = [x for x in xs if x["net"] < 0]
            brut_k = sum(x["net"] for x in kaz); brut_z = sum(x["net"] for x in kay)
            rler = [x["R"] for x in xs if x["R"] is not None]
            return {"n": n, "kazanan": len(kaz), "kaybeden": len(kay), "basabas": n - len(kaz) - len(kay),
                    "kazanmaOrani": len(kaz) / n * 100 if n else None, "net": sum(x["net"] for x in xs),
                    "brutKar": brut_k, "brutZarar": brut_z, "karFaktoru": (brut_k / -brut_z) if brut_z < 0 else None,  # kayıp yoksa tanımsız (arayüz ∞ gösterir)
                    "ortKazanc": brut_k / len(kaz) if kaz else None, "ortKayip": brut_z / len(kay) if kay else None,
                    "enBuyukKazanc": max((x["net"] for x in xs), default=None), "enBuyukKayip": min((x["net"] for x in xs), default=None),
                    "beklenen": sum(x["net"] for x in xs) / n if n else None, "ortR": sum(rler) / len(rler) if rler else None,
                    "toplamR": sum(rler) if rler else None, "rSayisi": len(rler)}

        genel = ozet(liste)
        seri_k = seri_z = en_k = en_z = 0
        for x in liste:
            if x["net"] > 0: seri_k += 1; seri_z = 0
            elif x["net"] < 0: seri_z += 1; seri_k = 0
            else: seri_k = seri_z = 0
            en_k = max(en_k, seri_k); en_z = max(en_z, seri_z)
        sure = lambda xs: sum(x["kapanis"] - x["acilis"] for x in xs) / len(xs) if xs else None
        genel.update(enUzunKazancSerisi=en_k, enUzunKayipSerisi=en_z, ortSure=sure(liste),
                     ortKazancSure=sure([x for x in liste if x["net"] > 0]), ortKayipSure=sure([x for x in liste if x["net"] < 0]),
                     komisyon=sum(x["komisyon"] for x in liste), swap=sum(x["swap"] for x in liste))

        # Bakiye ve varlık eğrisi (son sıfırlamadan bu yana), en büyük düşüş varlık eğrisinden
        bakiye = [(r[0], json.loads(r[1])["bakiye"]) for r in self.db.execute("SELECT zaman, veri FROM hareket WHERE hesap=? ORDER BY zaman", (hesap_id,))]
        varlik = [(r[0], json.loads(r[1])["varlik"]) for r in self.db.execute("SELECT zaman, veri FROM varlik WHERE hesap=? ORDER BY zaman", (hesap_id,))]
        if not self._telafi and any(p["hesap"] == hesap_id for p in self.pozisyonlar.values()):
            d = self._hesap_durumu(h)
            if not d["eksik"]:
                varlik.append((self._simdi(), d["varlik"]))
        # Açık pozisyon varken bakiye varlık değildir (açık K/Z eksik): o anlardaki bakiye noktaları düşüşe katılmaz.
        # Yoksa varlık 10.800 iken kesilen 2,5 $ komisyon 10.000'lik bakiye noktası yüzünden 800 $ düşüş görünüyordu (K27)
        import bisect
        araliklar = [(i["acilis"], i["kapanis"]) for i in parcalar] + [(p["acilis"], float("inf")) for p in self.pozisyonlar.values() if p["hesap"] == hesap_id]
        baslar = sorted(a for a, _ in araliklar); bitisler = sorted(b for _, b in araliklar)
        acik_mi = lambda t: bisect.bisect_left(baslar, t) - bisect.bisect_right(bitisler, t) > 0
        # Hiç varlık kaydı yoksa (eğri yalnızca bakiyeden) bakiye noktalarının hepsi kullanılır
        egri = sorted([(t, v, "b") for t, v in bakiye if not (varlik and acik_mi(t))] + [(t, v, "v") for t, v in varlik])
        tepe, tepe_t, dd = None, None, {"para": 0.0, "yuzde": 0.0, "bas": None, "son": None}
        for t, v, _ in egri:
            if tepe is None or v > tepe:
                tepe, tepe_t = v, t
            elif tepe - v > dd["para"]:
                dd = {"para": tepe - v, "yuzde": (tepe - v) / tepe * 100 if tepe else 0.0, "bas": tepe_t, "son": t}
        genel["enBuyukDusus"] = dd
        genel["getiri"] = (h["bakiye"] - h["baslangic"]) / h["baslangic"] * 100

        # Kırılımlar
        def kirilim(anahtar):
            gruplar = {}
            for x in liste:
                for k in anahtar(x):
                    gruplar.setdefault(k, []).append(x)
            return [{"ad": k, **ozet(v)} for k, v in sorted(gruplar.items(), key=lambda kv: -len(kv[1]))]
        gunler = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]
        gun = lambda x: [gunler[dt.datetime.fromtimestamp(x["acilis"] / 1000, bolge).weekday()]]
        return {
            "genel": genel,
            "islemler": liste,
            "egri": {"bakiye": bakiye, "varlik": varlik, "baslangic": h["baslangic"]},
            "kirilim": {
                "sembol": kirilim(lambda x: [x["sembol"]]),
                "yon": kirilim(lambda x: ["Alış" if x["yon"] == "al" else "Satış"]),
                "etiket": kirilim(lambda x: [x["etiket"] or "(etiketsiz)"]),
                "gun": sorted(kirilim(gun), key=lambda g: gunler.index(g["ad"])),
                "seans": kirilim(lambda x: [seans_adi(x["acilis"])]),
            },
        }

    # ---------- Durum ----------
    @_hesap_baglaminda("hesap")
    def ozet(self, hesap_id):
        """Hesabın anlık özeti: bakiye, varlık, açık K/Z, swap, marjin, seviye; pozisyon başına K/Z, swap, marjin, likidasyon."""
        h = self._hesap(hesap_id)
        d = self._hesap_durumu(h, likidasyon=True)
        r2 = lambda x: None if x is None else round(x, 2)
        return {"hesap": hesap_id, "bakiye": r2(d["bakiye"]), "acikKar": r2(d["acikKar"]), "swap": r2(d["swap"]), "varlik": r2(d["varlik"]),
                "marjin": r2(d["kullanilan"]), "serbest": r2(d["serbest"]), "seviye": r2(d["seviye"]), "pozisyonlar": d["pozisyonlar"]}

    def durum(self, hesap_id, gecmis_sayisi=500):
        h = self._hesap(hesap_id)
        gecmis = [json.loads(r[0]) for r in self.db.execute("SELECT veri FROM islem WHERE hesap=? ORDER BY zaman DESC LIMIT ?", (hesap_id, gecmis_sayisi))]
        return {
            "hesap": h,
            "ozet": self.ozet(hesap_id),
            "pozisyonlar": sorted((p for p in self.pozisyonlar.values() if p["hesap"] == hesap_id), key=lambda p: p["acilis"]),
            "emirler": sorted((e for e in self.emirler.values() if e["hesap"] == hesap_id), key=lambda e: e["zaman"]),
            "gecmis": gecmis,
        }

    def hesap_listesi(self):
        return sorted(self.hesaplar.values(), key=lambda h: h["olusturma"])

    def kapat(self):
        try:
            self.db.close()
        except Exception:
            pass


SEANSLAR = [("Asya", "Asia/Tokyo", 9, 18), ("Londra", "Europe/London", 8, 17), ("New York", "America/New_York", 8, 17)]


def seans_adi(ms):
    """Açılış anının seansı (seans kutuları göstergesindeki varsayılanlarla): çakışmada 'Londra + New York'."""
    ad = []
    for isim, tz, bas, bit in SEANSLAR:
        yerel = dt.datetime.fromtimestamp(ms / 1000, ZoneInfo(tz))
        if yerel.weekday() < 5 and bas <= yerel.hour < bit:
            ad.append(isim)
    return " + ".join(ad) if ad else "Seans dışı"


def simdi_ms():
    return int(time.time() * 1000)
