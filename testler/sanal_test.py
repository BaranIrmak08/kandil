"""Sanal işlem motoru testleri. Çalıştır:  python -I testler/sanal_test.py

Gerçek piyasa gerekmez (yapay fiyat akışı). MT5 açıksa kâr hesabı MT5'in kendi order_calc_profit işleviyle de
karşılaştırılır (o işlev emir göndermez, yalnızca hesaplar). En sonda: kodda emir gönderen çağrı olmadığı denetlenir.
"""
import os, re, sys, tempfile
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KOK / "sunucu"))
from sanal import Motor, Hata, VARSAYILAN_MALIYET, sinif_bul, GUN  # noqa: E402

basarili = basarisiz = 0


def kontrol(ad, kosul, ayrinti=""):
    global basarili, basarisiz
    if kosul:
        basarili += 1
    else:
        basarisiz += 1
        print(f"  ✗ {ad} {ayrinti}")


def yakin(a, b, tol=1e-6):
    return a is not None and b is not None and abs(a - b) <= tol * max(1, abs(b))


def hata_verir(f):
    try:
        f()
    except Hata:
        return True
    return False


class Piyasa:
    def __init__(self):
        self.f, self.kurlar, self.t = {}, {}, 1_700_000_000_000

    def ayarla(self, s, b, a):
        self.f[s] = (b, a)

    def fiyat(self, s):
        return self.f.get(s)

    def kur(self, p, h):
        if (p, h) in self.kurlar:
            return self.kurlar[(p, h)]
        if (h, p) in self.kurlar:
            return 1 / self.kurlar[(h, p)]
        return None

    def simdi(self):
        self.t += 1000
        return self.t


EURUSD = {"kaynak": "mt5", "sinif": "forex", "hesapModu": 0, "sozlesme": 100000.0, "min": 0.01, "max": 100.0, "adim": 0.01, "tick": 0.00001, "nokta": 0.00001, "ondalik": 5, "karPara": "USD", "marjinPara": "EUR", "tabanPara": "EUR", "birim": "lot", "swapAl": -0.7, "swapSat": -1.0, "swapMod": 1, "ucluGun": 3}
USDJPY = {"kaynak": "mt5", "sinif": "forex", "hesapModu": 0, "sozlesme": 100000.0, "min": 0.01, "max": 100.0, "adim": 0.01, "tick": 0.001, "nokta": 0.001, "ondalik": 3, "karPara": "JPY", "birim": "lot"}
BTC_SPOT = {"kaynak": "binance", "sozlesme": 1.0, "min": 0.00001, "max": 9000.0, "adim": 0.00001, "tick": 0.01, "ondalik": 2, "karPara": "USDT", "birim": "BTC"}
BTC_VADELI = {**BTC_SPOT, "kaynak": "vadeli", "min": 0.001, "adim": 0.001, "tick": 0.1}


SIFIR = {s: {"komisyon": 0, "ekSpread": 0, "enAzSpread": 0} for s in VARSAYILAN_MALIYET}  # maliyetsiz hesap (saf dolum testleri)


def maliyet(**siniflar):
    """Maliyetsiz hesap + yalnızca verilen sınıfların verilen alanları."""
    return {k: {**v, **siniflar.get(k, {})} for k, v in SIFIR.items()}


def yeni_motor(yol=None):
    p = Piyasa()
    return Motor(yol or ":memory:", p), p


def test_hesap():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="Deneme", baslangic=5000, kaldirac=50, mod="netting")
    kontrol("hesap bakiyesi", h["bakiye"] == 5000.0)
    kontrol("hesap modu", h["mod"] == "netting")
    kontrol("boş ad reddedilir", hata_verir(lambda: m.hesap_olustur(ad="  ")))
    kontrol("negatif bakiye reddedilir", hata_verir(lambda: m.hesap_olustur(ad="x", baslangic=-1)))
    kontrol("yanlış mod reddedilir", hata_verir(lambda: m.hesap_olustur(ad="x", mod="karisik")))
    kontrol("varsayılan: prop firm forex komisyonu 2,5/lot/yön", h["maliyet"]["forex"] == {"komisyonTur": "lot", "komisyon": 2.5, "ekSpread": 0.0, "enAzSpread": 0.0, "kaldirac": 100.0, "kayma": 0.0}, h["maliyet"]["forex"])
    kontrol("varsayılan: endeks komisyonsuz, kripto %0,035 ve en az spread %0,02",
            h["maliyet"]["endeks"]["komisyon"] == 0 and h["maliyet"]["kripto"]["komisyonTur"] == "yuzde" and h["maliyet"]["kripto"]["komisyon"] == 0.035 and h["maliyet"]["kripto"]["enAzSpread"] == 0.02)
    m.hesap_guncelle(h["id"], {"maliyet": {"forex": {"komisyon": 3.5}}, "ad": "Yeni ad"})
    hh = m.hesaplar[h["id"]]
    kontrol("maliyet kısmen güncellenir, diğerleri yerinde", hh["maliyet"]["forex"]["komisyon"] == 3.5 and hh["maliyet"]["forex"]["komisyonTur"] == "lot" and hh["maliyet"]["kripto"]["komisyon"] == 0.035 and hh["ad"] == "Yeni ad")
    kontrol("negatif maliyet reddedilir", hata_verir(lambda: m.hesap_guncelle(h["id"], {"maliyet": {"forex": {"komisyon": -1}}})))
    kontrol("yanlış komisyon türü reddedilir", hata_verir(lambda: m.hesap_guncelle(h["id"], {"maliyet": {"forex": {"komisyonTur": "adet"}}})))
    kontrol("%5'ten büyük yüzde komisyon reddedilir", hata_verir(lambda: m.hesap_guncelle(h["id"], {"maliyet": {"kripto": {"komisyon": 7}}})))
    kontrol("sayı olmayan maliyet reddedilir", hata_verir(lambda: m.hesap_guncelle(h["id"], {"maliyet": {"metal": {"ekSpread": "abc"}}})))
    kontrol("reddedilen güncelleme eskisini bozmaz", m.hesaplar[h["id"]]["maliyet"]["forex"]["komisyon"] == 3.5)


def test_sinif_bul():
    kontrol("Binance → kripto", sinif_bul("binance", "kripto", "BTCUSDT") == "kripto" and sinif_bul("vadeli", None, "ETHUSDT.P") == "kripto")
    kontrol("forex", sinif_bul("mt5", "forex", "EURUSD") == "forex")
    kontrol("altın, gümüş → metal", sinif_bul("mt5", "emtia", "XAUUSD") == "metal" and sinif_bul("mt5", "emtia", "XAGUSD") == "metal")
    kontrol("petrol → enerji", sinif_bul("mt5", "emtia", "USOIL") == "enerji")
    kontrol("endeks, hisse, MT5 kripto", sinif_bul("mt5", "endeks", "NAS100") == "endeks" and sinif_bul("mt5", "hisse", "AAPL") == "hisse" and sinif_bul("mt5", "kripto", "BTCUSD") == "kripto")


def test_eski_hesap_cevrilir():
    yol = Path(tempfile.mkdtemp()) / "eski.db"
    import json, sqlite3
    db = sqlite3.connect(str(yol))
    db.executescript("CREATE TABLE hesap (id TEXT PRIMARY KEY, veri TEXT NOT NULL);")
    eski = {"id": "eski1", "ad": "Eski", "para": "USD", "baslangic": 10000.0, "bakiye": 9000.0, "kaldirac": 100, "mod": "hedging",
            "ekSpread": 5, "komisyonLot": 3.0, "spotYapici": 0.1, "spotAlici": 0.1, "vadeliYapici": 0.02, "vadeliAlici": 0.05, "olusturma": 1, "tur": "canli"}
    db.execute("INSERT INTO hesap VALUES (?, ?)", ("eski1", json.dumps(eski)))
    db.commit(); db.close()
    m, p = yeni_motor(yol)
    h = m.hesaplar["eski1"]
    kontrol("eski hesap açılır, bakiye korunur", h["bakiye"] == 9000.0)
    kontrol("eski lot komisyonu MT5 sınıflarına taşınır", h["maliyet"]["forex"]["komisyon"] == 3.0 and h["maliyet"]["metal"]["komisyon"] == 3.0)
    kontrol("eski alanlar atılır", "komisyonLot" not in h and "spotAlici" not in h)
    p.ayarla("EURUSD", 1.1, 1.1001)
    poz, _ = m.emir_ver("eski1", "EURUSD", EURUSD, "al", "piyasa", 1.0)
    kontrol("çevrilen hesapla işlem yapılır", yakin(h["bakiye"], 9000 - 3.0))
    m.kapat()


def test_piyasa_emri_ve_kar():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=maliyet(forex={"komisyon": 3.0}))
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    kontrol("alış ask'ten dolar", yakin(poz["giris"], 1.10010))
    kontrol("açılış komisyonu düşülür", yakin(m.hesaplar[h["id"]]["bakiye"], 10000 - 3.0))
    p.ayarla("EURUSD", 1.10110, 1.10120)
    oz = m.ozet(h["id"])
    kontrol("anlık K/Z bid'den: +100", yakin(oz["acikKar"], 100.0, 1e-4), oz)
    ol = m.pozisyon_kapat(poz["id"])
    isl = ol[0]["islem"]
    kontrol("kapanış bid'den", yakin(isl["cikis"], 1.10110))
    kontrol("kâr 100 USD", yakin(isl["kar"], 100.0, 1e-4), isl)
    kontrol("toplam komisyon 6", yakin(isl["komisyon"], 6.0))
    kontrol("net 94", yakin(isl["net"], 94.0, 1e-4))
    kontrol("bakiye 10094", yakin(m.hesaplar[h["id"]]["bakiye"], 10094.0, 1e-6), m.hesaplar[h["id"]]["bakiye"])
    kontrol("pozisyon kalmadı", not m.pozisyonlar)


def test_satis_ve_kur():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("USDJPY", 150.000, 150.010)
    kontrol("kur yokken marjin hesaplanamaz, emir reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "USDJPY", USDJPY, "sat", "piyasa", 0.5)))
    p.kurlar[("USD", "JPY")] = 150.005
    poz, _ = m.emir_ver(h["id"], "USDJPY", USDJPY, "sat", "piyasa", 0.5)
    kontrol("satış bid'den dolar", yakin(poz["giris"], 150.000))
    del p.kurlar[("USD", "JPY")]
    p.ayarla("USDJPY", 149.490, 149.500)
    kontrol("kur yokken K/Z hesaplanamaz", m.ozet(h["id"])["pozisyonlar"][poz["id"]]["kar"] is None)
    p.kurlar[("USD", "JPY")] = 149.495
    ol = m.pozisyon_kapat(poz["id"])
    beklenen = (150.000 - 149.500) * 0.5 * 100000 / 149.495  # JPY → USD
    kontrol("kısa kapanış ask'ten", yakin(ol[0]["islem"]["cikis"], 149.500))
    kontrol("JPY kârı USD'ye çevrilir", yakin(ol[0]["islem"]["kar"], beklenen, 1e-6), (ol[0]["islem"]["kar"], beklenen))


def test_limit_stop():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    kontrol("fiyatın üstünde limit alış reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.1005)))
    kontrol("fiyatın altında stop alış reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stop", 0.1, fiyat=1.0990)))
    kontrol("fiyatın altında limit satış reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "limit", 0.1, fiyat=1.0990)))
    la, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09900)
    sa, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stop", 0.1, fiyat=1.10100)
    ls, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "limit", 0.1, fiyat=1.10200)
    ss, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "stop", 0.1, fiyat=1.09800)
    kontrol("izlenen semboller", m.izlenen() == {"EURUSD"})
    p.ayarla("EURUSD", 1.09895, 1.09905)
    kontrol("limit alış ask 1.09905'te dolmaz", not m.fiyat_geldi("EURUSD") and la["id"] in m.emirler)
    p.ayarla("EURUSD", 1.09880, 1.09890)  # ask limitin altına boşlukla atladı
    ol = m.fiyat_geldi("EURUSD")
    kontrol("limit alış doldu", la["id"] not in m.emirler and len(m.pozisyonlar) == 1, ol)
    kontrol("boşlukta limit daha iyi fiyattan dolar", yakin(next(iter(m.pozisyonlar.values()))["giris"], 1.09890))
    p.ayarla("EURUSD", 1.09790, 1.09800)  # bid stop satışın altına
    m.fiyat_geldi("EURUSD")
    poz = [x for x in m.pozisyonlar.values() if x["yon"] == "sat"]
    kontrol("stop satış tetiklendi, bid'den dolar (kayma dahil)", poz and yakin(poz[0]["giris"], 1.09790))
    p.ayarla("EURUSD", 1.10150, 1.10160)  # ask stop alışı geçti
    m.fiyat_geldi("EURUSD")
    kontrol("stop alış tetiklendi, ask'ten dolar", sa["id"] not in m.emirler and any(yakin(x["giris"], 1.10160) for x in m.pozisyonlar.values()))
    p.ayarla("EURUSD", 1.10210, 1.10220)
    m.fiyat_geldi("EURUSD")
    kontrol("limit satış doldu", ls["id"] not in m.emirler)
    kontrol("hedging'de 4 ayrı pozisyon", len(m.pozisyonlar) == 4, len(m.pozisyonlar))
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.2, fiyat=1.1000)
    m.emir_degistir(e["id"], fiyat=1.0995)
    kontrol("emir fiyatı değişir", yakin(m.emirler[e["id"]]["fiyat"], 1.0995))
    m.emir_iptal(e["id"])
    kontrol("emir iptal edilir", e["id"] not in m.emirler)


def test_sl_tp():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    kontrol("alışta SL fiyatın üstünde reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.1005)))
    kontrol("alışta TP fiyatın altında reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, tp=1.0990)))
    u, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.0990, tp=1.1020)
    k, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.1, sl=1.1020, tp=1.0990)
    p.ayarla("EURUSD", 1.10190, 1.10199)  # bid uzun TP'nin (1.1020) altında, ask kısa SL'nin (1.1020) altında
    kontrol("henüz kapanmaz", not m.fiyat_geldi("EURUSD"))
    p.ayarla("EURUSD", 1.10200, 1.10210)  # bid uzun TP'ye, ask kısa SL'ye değdi
    ol = m.fiyat_geldi("EURUSD")
    nedenler = sorted(o["neden"] for o in ol if o["tip"] == "kapandi")
    kontrol("uzun TP, kısa SL ile kapandı", nedenler == ["sl", "tp"], nedenler)
    kontrol("uzun TP bid'den", any(o["neden"] == "tp" and yakin(o["islem"]["cikis"], 1.10200) for o in ol))
    kontrol("kısa SL ask'ten", any(o["neden"] == "sl" and yakin(o["islem"]["cikis"], 1.10210) for o in ol))
    kontrol("pozisyon kalmadı (OCO)", not m.pozisyonlar)
    # Boşluklu SL: fiyat SL'nin altına atlar → daha kötü fiyattan kapanır
    p.ayarla("EURUSD", 1.10000, 1.10010)
    u, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.0990)
    p.ayarla("EURUSD", 1.09800, 1.09810)
    ol = m.fiyat_geldi("EURUSD")
    kontrol("boşluklu SL kötü fiyattan", yakin(ol[0]["islem"]["cikis"], 1.09800))
    # Bekleyen emirden gelen SL/TP pozisyona geçer ve aynı fiyat değişiminde de denetlenir
    p.ayarla("EURUSD", 1.10000, 1.10010)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.0995, sl=1.0985, tp=1.1010)
    p.ayarla("EURUSD", 1.09940, 1.09950)
    m.fiyat_geldi("EURUSD")
    poz = next(iter(m.pozisyonlar.values()))
    kontrol("SL/TP pozisyona geçti", poz["sl"] == 1.0985 and poz["tp"] == 1.1010)
    m.pozisyon_degistir(poz["id"], sl=1.0990, tp="")
    kontrol("SL değişti, TP aynı kaldı", m.pozisyonlar[poz["id"]]["sl"] == 1.0990 and m.pozisyonlar[poz["id"]]["tp"] == 1.1010)
    kontrol("yanlış taraftaki SL reddedilir", hata_verir(lambda: m.pozisyon_degistir(poz["id"], sl=1.1000)))
    m.pozisyon_degistir(poz["id"], sl=None, tp=None)
    kontrol("SL ve TP kaldırılır", m.pozisyonlar[poz["id"]]["sl"] is None and m.pozisyonlar[poz["id"]]["tp"] is None)


def test_netting():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="N", mod="netting", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.ayarla("EURUSD", 1.10100, 1.10110)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    kontrol("netting: tek pozisyon", len(m.pozisyonlar) == 1)
    poz = next(iter(m.pozisyonlar.values()))
    kontrol("ortalama giriş", yakin(poz["giris"], 1.10060) and yakin(poz["miktar"], 2.0), poz)
    p.ayarla("EURUSD", 1.10200, 1.10210)
    ol = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.5)[1]
    kontrol("ters işlem azaltır", yakin(next(iter(m.pozisyonlar.values()))["miktar"], 1.5))
    kontrol("azaltılan kısmın kârı", yakin(ol[0]["islem"]["kar"], (1.10200 - 1.10060) * 0.5 * 100000, 1e-6), ol[0]["islem"]["kar"])
    m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 2.0)
    poz = next(iter(m.pozisyonlar.values()))
    kontrol("pozisyon döner: 0.5 lot satış", len(m.pozisyonlar) == 1 and poz["yon"] == "sat" and yakin(poz["miktar"], 0.5), poz)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.5)
    kontrol("eşit ters işlem kapatır", not m.pozisyonlar)


def test_kripto_komisyon_ve_spread():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="K")  # varsayılan: kripto %0,035 komisyon, en az spread %0,02
    p.ayarla("BTCUSDT", 60000.0, 60000.01)
    poz, _ = m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.1)
    orta = 60000.005
    import math as _m
    beklenen_ask = _m.ceil((orta + orta * 0.0002 / 2) / 0.01) * 0.01
    kontrol("en az spread: ask = orta + %0,01, fiyat adımına yukarı", yakin(poz["giris"], beklenen_ask, 1e-12), poz["giris"])
    kontrol("dolum fiyatı fiyat adımında", abs(poz["giris"] * 100 - round(poz["giris"] * 100)) < 1e-6, poz["giris"])
    kontrol("kripto yüzde komisyonu %0,035", yakin(10000 - m.hesaplar[h["id"]]["bakiye"], 0.1 * poz["giris"] * 0.00035, 1e-6), 10000 - m.hesaplar[h["id"]]["bakiye"])
    oz = m.ozet(h["id"])["pozisyonlar"][poz["id"]]
    kontrol("anlık fiyat en az spread'li bid, adıma aşağı", yakin(oz["fiyat"], _m.floor((orta - orta * 0.0002 / 2) / 0.01) * 0.01, 1e-12), oz["fiyat"])
    kontrol("miktar adıma yuvarlanır", hata_verir(lambda: m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.000001)))
    # Gerçek spread en az spread'den genişse gerçek spread kalır
    p.ayarla("BTCUSDT", 60000.0, 60030.0)
    poz2, _ = m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.1)
    kontrol("geniş gerçek spread olduğu gibi", yakin(poz2["giris"], 60030.0))
    # Vadeli de kripto sınıfı; yapıcı/alıcı ayrımı yok, limit dolumunda da aynı oran
    m2, p2 = yeni_motor()
    h2 = m2.hesap_olustur(ad="V", maliyet=maliyet(kripto={"komisyonTur": "yuzde", "komisyon": 0.04}))
    p2.ayarla("BTCUSDT.P", 60000.0, 60000.1)
    m2.emir_ver(h2["id"], "BTCUSDT.P", BTC_VADELI, "sat", "limit", 0.01, fiyat=61000.0)
    p2.ayarla("BTCUSDT.P", 61000.0, 61000.1)
    m2.fiyat_geldi("BTCUSDT.P")
    kontrol("vadeli limit dolumunda %0,04", yakin(10000 - m2.hesaplar[h2["id"]]["bakiye"], 0.01 * 61000.0 * 0.0004, 1e-9), 10000 - m2.hesaplar[h2["id"]]["bakiye"])
    # Ek spread sınıfa göre: forex'e 10 puan, endekse dokunmaz
    m3, p3 = yeni_motor()
    h3 = m3.hesap_olustur(ad="S", maliyet=maliyet(forex={"ekSpread": 10}))
    p3.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m3.emir_ver(h3["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    kontrol("forex ek spread (10 puan): alışa yarısı eklenir", yakin(poz["giris"], 1.10015), poz["giris"])
    NAS = {"kaynak": "mt5", "sinif": "endeks", "sozlesme": 1.0, "min": 0.1, "adim": 0.1, "tick": 0.1, "ondalik": 1, "karPara": "USD"}
    p3.ayarla("NAS100", 21000.0, 21001.0)
    poz, _ = m3.emir_ver(h3["id"], "NAS100", NAS, "al", "piyasa", 1.0)
    kontrol("endekse forex ek spread'i uygulanmaz", yakin(poz["giris"], 21001.0))
    # Metal: lot komisyonu (varsayılan 2,5/yön); endeks komisyonsuz
    m4, p4 = yeni_motor()
    h4 = m4.hesap_olustur(ad="M")
    XAU = {"kaynak": "mt5", "sinif": "metal", "sozlesme": 100.0, "min": 0.01, "adim": 0.01, "tick": 0.01, "ondalik": 2, "karPara": "USD"}
    p4.ayarla("XAUUSD", 3600.0, 3600.2)
    m4.emir_ver(h4["id"], "XAUUSD", XAU, "al", "piyasa", 0.2)
    kontrol("metal komisyonu 0,2 lot × 2,5", yakin(10000 - m4.hesaplar[h4["id"]]["bakiye"], 0.5))
    p4.ayarla("NAS100", 21000.0, 21001.0)
    m4.emir_ver(h4["id"], "NAS100", NAS, "al", "piyasa", 1.0)
    kontrol("endeks komisyonsuz", yakin(10000 - m4.hesaplar[h4["id"]]["bakiye"], 0.5))


def test_kismi_kapama_ve_kalicilik():
    yol = Path(tempfile.mkdtemp()) / "sanal.db"
    m, p = yeni_motor(yol)
    h = m.hesap_olustur(ad="Kalıcı", maliyet=maliyet(forex={"komisyon": 2}))
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, sl=1.0950, notu="deneme", etiket="CRT")
    m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "limit", 0.3, fiyat=1.1050)
    p.ayarla("EURUSD", 1.10100, 1.10110)
    ol = m.pozisyon_kapat(poz["id"], 0.4)
    kontrol("kısmi kapama kalan", yakin(m.pozisyonlar[poz["id"]]["miktar"], 0.6))
    kontrol("kısmi kapamada açılış komisyonunun payı", yakin(ol[0]["islem"]["komisyon"], 0.4 * 2 + 0.4 * 2))
    bakiye = m.hesaplar[h["id"]]["bakiye"]
    m.kapat()
    m2, p2 = yeni_motor(yol)
    kontrol("yeniden açılınca hesap", h["id"] in m2.hesaplar and yakin(m2.hesaplar[h["id"]]["bakiye"], bakiye))
    kontrol("yeniden açılınca pozisyon ve not", m2.pozisyonlar[poz["id"]]["etiket"] == "CRT" and yakin(m2.pozisyonlar[poz["id"]]["miktar"], 0.6))
    kontrol("yeniden açılınca bekleyen emir", len(m2.emirler) == 1)
    kontrol("geçmişte işlem", len(m2.durum(h["id"])["gecmis"]) == 1)
    m2.hesap_sifirla(h["id"])
    kontrol("sıfırlama", not m2.pozisyonlar and not m2.emirler and m2.hesaplar[h["id"]]["bakiye"] == 10000 and not m2.durum(h["id"])["gecmis"])
    m2.hesap_sil(h["id"])
    kontrol("silme", h["id"] not in m2.hesaplar)
    m2.kapat()


def test_birim_deger():
    """Risk hesaplayıcının dayandığı değer: 1 lotta 1,0 fiyat değişimi kaç hesap parası, lot başına komisyon."""
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="R")
    p.ayarla("EURUSD", 1.10000, 1.10010)
    d = m.birim_deger(h["id"], "EURUSD", EURUSD)
    kontrol("EURUSD: 1,0 fiyat = 100.000 USD/lot", yakin(d["deger"], 100000.0))
    kontrol("EURUSD lot başına komisyon 2,5", yakin(d["komisyonLot"], 2.5))
    # Risk: SL 20 pip (0.0020), 1 lot kaybı = 0.0020 × 100000 = 200 USD → risk 100 USD için 0,5 lot
    kontrol("20 pip × 1 lot = 200 USD", yakin(0.0020 * d["deger"], 200.0))
    p.ayarla("USDJPY", 150.000, 150.010)
    uj = {**USDJPY, "marjinPara": "USD"}
    d = m.birim_deger(h["id"], "USDJPY", uj)
    kontrol("USDJPY: 100.000 / fiyat", yakin(d["deger"], 100000 / 150.005, 1e-9), d["deger"])
    p.ayarla("BTCUSDT", 60000.0, 60000.01)
    d = m.birim_deger(h["id"], "BTCUSDT", BTC_SPOT)
    kontrol("BTC: 1 adet = 1 USD/1,0 fiyat", yakin(d["deger"], 1.0))
    kontrol("BTC komisyonu %0,035 × orta fiyat", yakin(d["komisyonLot"], 0.00035 * (d["bid"] + d["ask"]) / 2, 1e-6))
    kontrol("fiyat yokken hata", hata_verir(lambda: m.birim_deger(h["id"], "YOK", EURUSD)))
    # Motorun gerçek K/Z'si ile tutarlı mı: 1 lot EURUSD, giriş → +0.0050
    m2, p2 = yeni_motor()
    h2 = m2.hesap_olustur(ad="R2", maliyet=SIFIR)
    p2.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m2.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    dg = m2.birim_deger(h2["id"], "EURUSD", EURUSD)["deger"]
    kontrol("birim değer × fark = motorun K/Z'si", yakin(m2._kar(h2, poz, poz["giris"] + 0.0050, 1.0), 0.0050 * dg))


def test_risk_formulu_motorla_ayni():
    """Arayüzdeki risk formülü (web/js/sanal.js riskMiktari/lotSonucu) motorun gerçek sonucunu tutuyor mu?
    Miktar formülle bulunur, pozisyon açılıp zarar keste kapanır: net kayıp = risk (bir lot adımı içinde)."""
    import math as _m
    def formul(dg, tur, yon, giris, sl, risk, adim):
        orta = (dg["bid"] + dg["ask"]) / 2
        kom = lambda f: dg["komisyonLot"] if tur == "lot" else dg["komisyonLot"] * f / orta
        kayip_lot = -((sl - giris) * (1 if yon == "al" else -1) * dg["deger"] - kom(giris) - kom(sl))
        return _m.floor(risk / kayip_lot / adim + 1e-9) * adim, kayip_lot
    for ad, spec, b, a, yon, sl_uzak in [("EURUSD", EURUSD, 1.10000, 1.10010, "al", 0.0025), ("BTCUSDT", BTC_SPOT, 60000.0, 60000.01, "sat", 450.0)]:
        m, p = yeni_motor()
        h = m.hesap_olustur(ad="Risk")  # varsayılan prop firm maliyetleri (forex lot, kripto yüzde + en az spread)
        p.ayarla(ad, b, a)
        dg = m.birim_deger(h["id"], ad, spec)
        f = m.fiyat(h, ad, spec)
        giris = f[1] if yon == "al" else f[0]
        sl = giris - sl_uzak if yon == "al" else giris + sl_uzak
        risk = 100.0
        miktar, kayip_lot = formul(dg, h["maliyet"]["forex" if ad == "EURUSD" else "kripto"]["komisyonTur"], yon, giris, sl, risk, spec["adim"])
        poz, _ = m.emir_ver(h["id"], ad, spec, yon, "piyasa", miktar, sl=sl)
        kontrol(f"{ad}: giriş formüldekiyle aynı", yakin(poz["giris"], giris))
        # Fiyatı tam zarar kese getir: uzunda bid = sl, kısada ask = sl (hesabın spread'i uygulanmadan önceki ham fiyat)
        ek = (f[1] - f[0]) - (a - b)
        if yon == "al":
            p.ayarla(ad, sl + ek / 2, sl + ek / 2 + (a - b))
        else:
            p.ayarla(ad, sl - ek / 2 - (a - b), sl - ek / 2)
        ol = m.fiyat_geldi(ad)
        isl = next((o["islem"] for o in ol if o["tip"] == "kapandi"), None)
        kontrol(f"{ad}: zarar keste kapandı", isl is not None and isl["neden"] == "sl", ol)
        if isl:
            gercek = -isl["net"]
            tur = h["maliyet"]["forex" if ad == "EURUSD" else "kripto"]["komisyonTur"]
            # Formül, motorun gerçek çıkış fiyatında (tetiklemede bir fiyat adımı kayma olabilir) aynı sonucu vermeli
            _, kayip_cikista = formul(dg, tur, yon, giris, isl["cikis"], risk, spec["adim"])
            kontrol(f"{ad}: formül = motor (gerçek çıkışta, {gercek:.4f})", yakin(gercek, miktar * kayip_cikista, 1e-5), (gercek, miktar * kayip_cikista))
            kontrol(f"{ad}: zarar kesin tam fiyatında kayıp riski aşmaz ve bir adımdan fazla altında kalmaz",
                    miktar * kayip_lot <= risk + 1e-9 and risk - miktar * kayip_lot <= spec["adim"] * kayip_lot + 1e-9, (miktar * kayip_lot, risk))


# ======================= Aşama 3: marjin, stop out, swap, fonlama, kayma, gelişmiş emirler =======================
SALI = 20424 * GUN  # bir salı 00:00 (haftanın günü: (20424 + 4) % 7 = 2 → salı; 1970-01-01 perşembe)
XAU = {"kaynak": "mt5", "sinif": "metal", "hesapModu": 4, "sozlesme": 100.0, "min": 0.01, "adim": 0.01, "tick": 0.01, "nokta": 0.01, "ondalik": 2,
       "karPara": "USD", "marjinPara": "USD", "swapAl": -12.6, "swapSat": -4.6, "swapMod": 1, "ucluGun": 3}
DE40 = {"kaynak": "mt5", "sinif": "endeks", "hesapModu": 2, "sozlesme": 1.0, "min": 0.1, "adim": 0.1, "tick": 0.1, "nokta": 0.01, "ondalik": 1,
        "karPara": "EUR", "marjinPara": "EUR", "swapAl": -0.7, "swapSat": -1.12, "swapMod": 3, "ucluGun": 5}


def test_marjin():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="M", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    oz = m.ozet(h["id"])
    kontrol("EURUSD 1 lot 1:100 marjin = 1000 EUR × orta fiyat", yakin(oz["marjin"], 1000 * 1.10005, 1e-6), oz["marjin"])
    kontrol("serbest = varlık − marjin", yakin(oz["serbest"], oz["varlik"] - oz["marjin"], 1e-6))
    kontrol("marjin seviyesi = varlık / marjin", yakin(oz["seviye"], oz["varlik"] / oz["marjin"] * 100, 1e-4))
    p.ayarla("USDJPY", 150.000, 150.010)
    uj = {**USDJPY, "marjinPara": "USD"}
    m.emir_ver(h["id"], "USDJPY", uj, "al", "piyasa", 1.0)
    kontrol("USDJPY 1 lot 1:100 = 1000 USD (ana para hesap parası)", yakin(m._marjin(h, {"spec": uj, "sembol": "USDJPY", "miktar": 1.0}, 150.005), 1000.0))
    p.ayarla("XAUUSD", 3600.0, 3600.2)
    kontrol("XAUUSD 0,1 lot 1:30 = 100 × 0,1 × fiyat / 30", yakin(m._marjin(h, {"spec": XAU, "sembol": "XAUUSD", "miktar": 0.1}, 3600.1), 0.1 * 100 * 3600.1 / 30))
    p.ayarla("BTCUSDT", 60000.0, 60000.0)
    kontrol("BTC 0,1 1:3 = 2000", yakin(m._marjin(h, {"spec": BTC_SPOT, "sembol": "BTCUSDT", "miktar": 0.1}, 60000.0), 2000.0))
    m.hesap_guncelle(h["id"], {"maliyet": {**h["maliyet"], "forex": {**h["maliyet"]["forex"], "kaldirac": 30}}})
    kontrol("kaldıraç değişince marjin değişir (1:30)", yakin(m._marjin(m.hesaplar[h["id"]], {"spec": EURUSD, "sembol": "EURUSD", "miktar": 1.0}, 1.1), 100000 / 30 * 1.1, 1e-6))
    # Yetersiz marjin
    m2, p2 = yeni_motor()
    h2 = m2.hesap_olustur(ad="Küçük", baslangic=1000, maliyet=SIFIR)
    p2.ayarla("EURUSD", 1.10000, 1.10010)
    kontrol("1000 USD hesapta 1 lot (1100 marjin) reddedilir", hata_verir(lambda: m2.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)))
    m2.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "piyasa", 0.5)
    h3 = m2.hesap_olustur(ad="Net", baslangic=1000, mod="netting", maliyet=SIFIR)
    m2.emir_ver(h3["id"], "EURUSD", EURUSD, "al", "piyasa", 0.8)
    m2.emir_ver(h3["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.8)
    kontrol("netting'de ters işlem (azaltma) marjin istemez", not [x for x in m2.pozisyonlar.values() if x["hesap"] == h3["id"]])
    # Bekleyen emir dolum anında marjin yetmezse iptal
    m2.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "limit", 0.5, fiyat=1.0990)
    p2.ayarla("EURUSD", 1.09890, 1.09900)
    ol = m2.fiyat_geldi("EURUSD")
    kontrol("marjin yetmeyen bekleyen emir dolum anında iptal", any(o["tip"] == "iptal" and "marjin" in o["mesaj"] for o in ol) and not m2.emirler, ol)


def test_stop_out():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="SO", baslangic=1000, maliyet=SIFIR)  # marjin çağrısı %100, stop out %50
    p.ayarla("EURUSD", 1.10000, 1.10000)
    u, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.5)          # marjin 550
    k, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.1)          # marjin 110
    oz = m.ozet(h["id"])
    lik = oz["pozisyonlar"][u["id"]]["likidasyon"]
    kontrol("tahmini stop out fiyatı uzunun altında", lik is not None and lik < 1.1, lik)
    # Marjin çağrısı: varlık ≤ marjin (seviye ≤ %100) → bir kez uyarı
    p.ayarla("EURUSD", 1.09060, 1.09060)   # uzun −470, kısa +94 → varlık 624, marjin ≈ 654 → %95
    ol = m.fiyat_geldi("EURUSD")
    kontrol("marjin çağrısı uyarısı", any(o["tip"] == "marjinCagrisi" for o in ol), [o["tip"] for o in ol])
    kontrol("uyarı tekrar etmez", not [o for o in m.fiyat_geldi("EURUSD") if o["tip"] == "marjinCagrisi"])
    # Stop out: seviye ≤ %50 → en çok zarardaki (uzun) kapanır
    p.ayarla("EURUSD", lik - 0.0001, lik - 0.0001)
    ol = m.fiyat_geldi("EURUSD")
    so = [o for o in ol if o["tip"] == "kapandi" and o["neden"] == "stop out"]
    kontrol("stop out tahmini fiyatın hemen ötesinde tetiklenir", bool(so), [o.get("neden") for o in ol])
    kontrol("stop out en çok zarardaki pozisyonu kapatır", so and so[0]["islem"]["pozisyon"] == u["id"])
    kontrol("kısa pozisyon açık kalır", k["id"] in m.pozisyonlar)
    oz = m.ozet(h["id"])
    kontrol("stop out sonrası seviye stop out'un üstünde", oz["seviye"] is None or oz["seviye"] > 50, oz["seviye"])


def test_kayma():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="K", maliyet=maliyet(forex={"kayma": 3}))
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.0990, tp=1.1020)
    kontrol("piyasa alışı ask + 3 puan", yakin(poz["giris"], 1.10013), poz["giris"])
    p.ayarla("EURUSD", 1.09890, 1.09900)
    ol = m.fiyat_geldi("EURUSD")
    kontrol("zarar kes bid − 3 puan", yakin(ol[0]["islem"]["cikis"], 1.09887), ol[0]["islem"]["cikis"])
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, tp=1.1020)
    p.ayarla("EURUSD", 1.10200, 1.10210)
    ol = m.fiyat_geldi("EURUSD")
    kontrol("kâr al kaymasız (limit gibi)", yakin(ol[0]["islem"]["cikis"], 1.10200))
    p.ayarla("EURUSD", 1.10000, 1.10010)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.0995)
    p.ayarla("EURUSD", 1.09940, 1.09950)
    m.fiyat_geldi("EURUSD")
    kontrol("limit dolumu kaymasız", any(yakin(x["giris"], 1.0995) for x in m.pozisyonlar.values()))


def test_stoplimit_ve_sure():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="SL", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    kontrol("alış stop-limitte limit > stop reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stoplimit", 0.1, fiyat=1.1010, limit_fiyat=1.1015)))
    kontrol("limit fiyatsız stop-limit reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stoplimit", 0.1, fiyat=1.1010)))
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stoplimit", 0.1, fiyat=1.1010, limit_fiyat=1.1005)
    p.ayarla("EURUSD", 1.10100, 1.10110)
    ol = m.fiyat_geldi("EURUSD")
    kontrol("stop tetiklenince limit emre dönüşür", m.emirler[e["id"]]["tur"] == "limit" and yakin(m.emirler[e["id"]]["fiyat"], 1.1005) and not m.pozisyonlar, ol)
    p.ayarla("EURUSD", 1.10040, 1.10050)
    m.fiyat_geldi("EURUSD")
    kontrol("limit fiyatına gelince dolar", e["id"] not in m.emirler and len(m.pozisyonlar) == 1)
    # Süreler
    p.t = SALI + 10 * 3600000
    g, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.0900, sure="gun")
    kontrol("gün sonu emrinin bitişi sunucu gününün sonu", g["bitis"] == SALI + GUN, g["bitis"])
    t, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.0900, sure="tarih", bitis=SALI + 12 * 3600000)
    kontrol("geçmiş tarihli emir reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09, sure="tarih", bitis=SALI)))
    p.t = SALI + 12 * 3600000 + 5
    ol = m.zaman_gecti()
    kontrol("tarihli emrin süresi dolar", t["id"] not in m.emirler and g["id"] in m.emirler and any(o["tip"] == "suresi doldu" for o in ol))
    p.t = SALI + GUN + 1
    m.zaman_gecti()
    kontrol("gün sonu emri ertesi gün iptal", g["id"] not in m.emirler)


def test_takip_eden_stop():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="T", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.0950, takip={"mesafe": 0.0010})
    p.ayarla("EURUSD", 1.10100, 1.10110); m.fiyat_geldi("EURUSD")
    kontrol("zarar kes fiyatın 10 pip gerisine çekilir", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.1000), m.pozisyonlar[poz["id"]]["sl"])
    p.ayarla("EURUSD", 1.10500, 1.10510); m.fiyat_geldi("EURUSD")
    kontrol("fiyat yükseldikçe yükselir", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.1040))
    p.ayarla("EURUSD", 1.10450, 1.10460); m.fiyat_geldi("EURUSD")
    kontrol("fiyat düşünce geri gitmez", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.1040))
    p.ayarla("EURUSD", 1.10400, 1.10410)
    ol = m.fiyat_geldi("EURUSD")
    kontrol("takip eden stopla kapanır", ol and ol[0]["neden"] == "takip" and yakin(ol[0]["islem"]["cikis"], 1.1040), ol)
    # Başlama seviyesi
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.1, sl=1.1050, takip={"mesafe": 0.0010, "baslama": 1.0980})
    p.ayarla("EURUSD", 1.09900, 1.09910); m.fiyat_geldi("EURUSD")
    kontrol("başlama seviyesine gelmeden çekilmez", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.1050))
    p.ayarla("EURUSD", 1.09700, 1.09710); m.fiyat_geldi("EURUSD")
    kontrol("kısada başlama geçilince ask + mesafe", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.0981), m.pozisyonlar[poz["id"]]["sl"])
    kontrol("negatif mesafe reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, takip={"mesafe": -1})))
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, takip={"mesafe": 0.0020})
    kontrol("zarar kessiz takip: açılışta bid − mesafe zarar kes konur", yakin(poz["sl"], 1.0980), poz["sl"])


def test_kademeli_tp():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="TP", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    kontrol("toplam %100'ü aşan kademe reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, tplar=[{"fiyat": 1.102, "oran": 60}, {"fiyat": 1.104, "oran": 50}])))
    kontrol("zarar tarafındaki kademe reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, tplar=[{"fiyat": 1.099, "oran": 50}])))
    kontrol("ana kâr al'ın ötesindeki kademe reddedilir", hata_verir(lambda: m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, tp=1.103, tplar=[{"fiyat": 1.104, "oran": 50}])))
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, tp=1.1060, tplar=[{"fiyat": 1.1040, "oran": 30}, {"fiyat": 1.1020, "oran": 50}])
    p.ayarla("EURUSD", 1.10200, 1.10210); ol = m.fiyat_geldi("EURUSD")
    kontrol("TP1'de %50 kapanır", yakin(m.pozisyonlar[poz["id"]]["miktar"], 0.5) and ol[0]["neden"] == "tp1", ol)
    p.ayarla("EURUSD", 1.10400, 1.10410); m.fiyat_geldi("EURUSD")
    kontrol("TP2'de ilk miktarın %30'u", yakin(m.pozisyonlar[poz["id"]]["miktar"], 0.2))
    p.ayarla("EURUSD", 1.10600, 1.10610); m.fiyat_geldi("EURUSD")
    kontrol("ana kâr al kalanı kapatır", poz["id"] not in m.pozisyonlar)
    g = m.durum(h["id"])["gecmis"]
    kontrol("geçmişte 3 kısmi işlem", sorted(round(i["miktar"], 2) for i in g) == [0.2, 0.3, 0.5], [i["miktar"] for i in g])
    # Bir fiyat sıçramasıyla iki kademe birden
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 1.0, tplar=[{"fiyat": 1.0980, "oran": 50}, {"fiyat": 1.0960, "oran": 50}])
    p.ayarla("EURUSD", 1.09500, 1.09510); m.fiyat_geldi("EURUSD")
    kontrol("tek sıçramada iki kademe (kısa)", poz["id"] not in m.pozisyonlar)


def test_basabas_cevir_hepsini_kapat():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="B", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10010)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.3)
    kontrol("fiyat girişin ötesinde değilken başa baş reddedilir", hata_verir(lambda: m.pozisyon_basabas(poz["id"])))
    p.ayarla("EURUSD", 1.10100, 1.10110)
    m.pozisyon_basabas(poz["id"], ofset=2)
    kontrol("başa baş: SL = giriş + 2 puan", yakin(m.pozisyonlar[poz["id"]]["sl"], 1.10012), m.pozisyonlar[poz["id"]]["sl"])
    ol = m.pozisyon_cevir(poz["id"])
    yeni = [x for x in m.pozisyonlar.values()]
    kontrol("ters çevir: eski kapanır, aynı büyüklükte satış açılır", poz["id"] not in m.pozisyonlar and len(yeni) == 1 and yeni[0]["yon"] == "sat" and yakin(yeni[0]["miktar"], 0.3), ol)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    p.ayarla("BTCUSDT", 60000.0, 60000.0)
    m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.01)
    m.hepsini_kapat(h["id"], "EURUSD")
    kontrol("sembolde hepsini kapat", not [x for x in m.pozisyonlar.values() if x["sembol"] == "EURUSD"] and [x for x in m.pozisyonlar.values() if x["sembol"] == "BTCUSDT"])
    m.hepsini_kapat(h["id"])
    kontrol("hesapta hepsini kapat", not m.pozisyonlar)


class SwapPiyasa(Piyasa):
    def __init__(self):
        super().__init__(); self.fon = {}
    def simdi(self):
        return self.t
    def sunucu_gunu(self, ms):
        return ms // GUN
    def gun_sonu(self, ms):
        return (ms // GUN + 1) * GUN
    def fonlama(self, s):
        return self.fon.get(s)


def test_swap():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="Swap", maliyet=SIFIR)
    p.t = SALI + 10 * 3600000
    p.ayarla("EURUSD", 1.10000, 1.10010)
    u, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    k, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "piyasa", 2.0)
    p.t = SALI + 23 * 3600000; m.zaman_gecti()
    kontrol("gece yarısından önce swap yok", m.pozisyonlar[u["id"]]["swap"] == 0)
    p.t = SALI + GUN + 60000; m.zaman_gecti()
    kontrol("salı gecesi uzun: −0,7 puan × 1 lot = −0,70 USD", yakin(m.pozisyonlar[u["id"]]["swap"], -0.7), m.pozisyonlar[u["id"]]["swap"])
    kontrol("salı gecesi kısa 2 lot: −1,0 × 2 = −2,00 USD", yakin(m.pozisyonlar[k["id"]]["swap"], -2.0))
    p.t = SALI + 2 * GUN + 60000; m.zaman_gecti()
    kontrol("çarşamba gecesi üçlü: toplam −0,7 − 2,1 = −2,80", yakin(m.pozisyonlar[u["id"]]["swap"], -2.8))
    p.t = SALI + 6 * GUN + 60000; m.zaman_gecti()  # pazartesi 00:01: perşembe ve cuma geceleri işlendi, cumartesi-pazar yok
    kontrol("hafta sonu geceleri swap yok: toplam −4,20", yakin(m.pozisyonlar[u["id"]]["swap"], -4.2), m.pozisyonlar[u["id"]]["swap"])
    oz = m.ozet(h["id"])
    kontrol("varlık swap'ı içerir", yakin(oz["varlik"], round(oz["bakiye"] + oz["acikKar"] + oz["swap"], 2), 1e-6), oz)
    b0 = m.hesaplar[h["id"]]["bakiye"]
    ol = m.pozisyon_kapat(u["id"])
    kontrol("kapanışta swap işleme ve bakiyeye yazılır", yakin(ol[0]["islem"]["swap"], -4.2) and yakin(m.hesaplar[h["id"]]["bakiye"] - b0, ol[0]["islem"]["kar"] - 4.2, 1e-6))
    # Kısmi kapamada swap payı
    ol = m.pozisyon_kapat(k["id"], 1.0)
    kontrol("kısmi kapamada swap'ın yarısı", yakin(ol[0]["islem"]["swap"], m.pozisyonlar[k["id"]]["swap"]))
    # Swapsız hesap
    h2 = m.hesap_olustur(ad="Swapsız", maliyet=SIFIR, swap=False)
    p.t = SALI + 10 * 3600000
    s2, _ = m.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.t = SALI + 3 * GUN; m.zaman_gecti()
    kontrol("swapsız hesapta swap yok", m.pozisyonlar[s2["id"]]["swap"] == 0)
    # Marjin para birimli swap (DE40, EUR, üçlü gün cuma)
    p.kurlar[("EUR", "USD")] = 1.10
    h3 = m.hesap_olustur(ad="Endeks", maliyet=SIFIR)
    p.t = SALI + 10 * 3600000
    p.ayarla("DE40", 24000.0, 24001.0)
    d, _ = m.emir_ver(h3["id"], "DE40", DE40, "al", "piyasa", 1.0)
    p.t = SALI + 3 * GUN + 60000; m.zaman_gecti()  # cuma 00:01: salı, çarşamba, perşembe geceleri: 3 × −0,7 EUR
    kontrol("endeks swap'ı EUR → USD: 3 × −0,7 × 1,10", yakin(m.pozisyonlar[d["id"]]["swap"], -0.7 * 3 * 1.10), m.pozisyonlar[d["id"]]["swap"])
    p.t = SALI + 4 * GUN + 60000; m.zaman_gecti()  # cumartesi 00:01: cuma gecesi üçlü (endekste üçlü gün cuma)
    kontrol("endekste cuma gecesi üçlü", yakin(m.pozisyonlar[d["id"]]["swap"], -0.7 * 6 * 1.10), m.pozisyonlar[d["id"]]["swap"])


def test_fonlama():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="Fon", maliyet=SIFIR)
    p.t = SALI + 3600000  # 01:00 UTC
    p.ayarla("BTCUSDT.P", 60000.0, 60000.0)
    p.fon["BTCUSDT.P"] = 0.0001
    u, _ = m.emir_ver(h["id"], "BTCUSDT.P", BTC_VADELI, "al", "piyasa", 0.01)
    k, _ = m.emir_ver(h["id"], "BTCUSDT.P", BTC_VADELI, "sat", "piyasa", 0.02)
    p.t = SALI + 7 * 3600000; m.zaman_gecti()
    kontrol("08:00'den önce fonlama yok", m.pozisyonlar[u["id"]]["swap"] == 0)
    p.t = SALI + 8 * 3600000 + 1000; m.zaman_gecti()
    kontrol("uzun öder: −0,01 × 60000 × 0,0001 = −0,06", yakin(m.pozisyonlar[u["id"]]["swap"], -0.06), m.pozisyonlar[u["id"]]["swap"])
    kontrol("kısa alır: +0,12", yakin(m.pozisyonlar[k["id"]]["swap"], 0.12))
    p.t = SALI + 24 * 3600000 + 1000; m.zaman_gecti()
    kontrol("16:00 ve 00:00 da işlenir (toplam 3 kez)", yakin(m.pozisyonlar[u["id"]]["swap"], -0.18), m.pozisyonlar[u["id"]]["swap"])
    s = {**BTC_SPOT}
    p.ayarla("BTCUSDT", 60000.0, 60000.0)
    sp, _ = m.emir_ver(h["id"], "BTCUSDT", s, "al", "piyasa", 0.01)
    p.t = SALI + 48 * 3600000; m.zaman_gecti()
    kontrol("spotta fonlama ve swap yok", m.pozisyonlar[sp["id"]]["swap"] == 0)


def test_eski_hesap_asama3():
    import json, sqlite3
    yol = Path(tempfile.mkdtemp()) / "a2.db"
    db = sqlite3.connect(str(yol)); db.executescript("CREATE TABLE hesap (id TEXT PRIMARY KEY, veri TEXT NOT NULL);")
    eski = {"id": "a2", "ad": "Aşama 2", "para": "USD", "baslangic": 10000.0, "bakiye": 10000.0, "kaldirac": 100, "mod": "hedging", "olusturma": 1, "tur": "canli",
            "maliyet": {s: {"komisyonTur": "lot", "komisyon": 1.0, "ekSpread": 0.0, "enAzSpread": 0.0} for s in VARSAYILAN_MALIYET}}
    db.execute("INSERT INTO hesap VALUES (?, ?)", ("a2", json.dumps(eski))); db.commit(); db.close()
    m, p = yeni_motor(yol)
    h = m.hesaplar["a2"]
    kontrol("Aşama 2 hesabı: kaldıraç sınıflara, komisyon korunur", "kaldirac" not in h and h["maliyet"]["metal"]["kaldirac"] == 30.0 and h["maliyet"]["forex"]["komisyon"] == 1.0)
    kontrol("marjin çağrısı, stop out, swap varsayılanları", h["marjinCagri"] == 100 and h["stopOut"] == 50 and h["swap"] is True)
    kontrol("stop out marjin çağrısından büyük olamaz", hata_verir(lambda: m.hesap_guncelle("a2", {"stopOut": 120})))
    m.kapat()


# ======================= Aşama 4: çevrimdışı telafi (1 dakikalık mumlarla) =======================
def mum(t, o, h, l, c, s=0.0001):
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "s": s}


def telafi_motoru():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    return m, p


def test_telafi_seviyeden_dolum():
    m, p = telafi_motoru()
    h = m.hesap_olustur(ad="T", maliyet=SIFIR)
    T0 = SALI + 10 * 3600000
    p.t = T0
    p.ayarla("EURUSD", 1.10000, 1.10010)
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09900, sl=1.09700, tp=1.10300)
    m.nabiz(T0)
    mumlar = {"EURUSD": [
        mum(T0 + 60000, 1.10000, 1.10020, 1.09950, 1.09960),   # dolmaz (ask en az 1.09960)
        mum(T0 + 120000, 1.09960, 1.09980, 1.09850, 1.09870),  # düşen mum: O→H→L→C; L'de ask 1.09860 ≤ 1.09900 → limit seviyesinden
        mum(T0 + 180000, 1.09870, 1.10350, 1.09860, 1.10340),  # yükselen: O→L→H; H'de bid 1.10350 ≥ TP 1.10300 → TP seviyesinden
    ]}
    ol = m.telafi(mumlar)
    g = m.durum(h["id"])["gecmis"]
    kontrol("telafide limit doldu ve TP ile kapandı", e["id"] not in m.emirler and len(g) == 1 and g[0]["neden"] == "tp", (ol, g))
    if g:
        kontrol("limit tam seviyesinden (1.09900)", yakin(g[0]["giris"], 1.09900), g[0]["giris"])
        kontrol("TP tam seviyesinden (1.10300)", yakin(g[0]["cikis"], 1.10300), g[0]["cikis"])
        kontrol("açılış zamanı dolumun olduğu mum içinde", T0 + 120000 <= g[0]["acilis"] < T0 + 180000, g[0]["acilis"])
        kontrol("kapanış zamanı TP mumunun içinde", T0 + 180000 <= g[0]["kapanis"] < T0 + 240000)
        kontrol("işlem çevrimdışı işaretli", g[0].get("cevrimdisi") is True)
    kontrol("olaylar çevrimdışı işaretli", ol and all(o.get("cevrimdisi") for o in ol) and all(o["mesaj"].startswith("(çevrimdışıyken)") for o in ol if o.get("mesaj")))
    kontrol("telafiden sonra geçici fiyat ve zaman temizlendi", not m._gecici and m._gecici_zaman is None and not m._telafi)


def test_telafi_bosluk_ve_sl():
    m, p = telafi_motoru()
    h = m.hesap_olustur(ad="T", maliyet=SIFIR)
    T0 = SALI + 10 * 3600000
    p.t = T0
    p.ayarla("EURUSD", 1.10000, 1.10010)
    u, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09800)
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09500)
    ol = m.telafi({"EURUSD": [mum(T0 + 60000, 1.09400, 1.09450, 1.09350, 1.09420)]})  # boşlukla açılış: SL ve limitin ötesinde
    g = m.durum(h["id"])["gecmis"]
    kontrol("boşlukta zarar kes açılış fiyatından (kötü)", g and yakin(g[0]["cikis"], 1.09400), g)
    poz = [x for x in m.pozisyonlar.values()]
    kontrol("boşlukta limit açılıştaki daha iyi fiyattan (ask 1.09410)", poz and yakin(poz[0]["giris"], 1.09410), poz)
    # Kesintisiz geçişte zarar kes tam seviyeden
    m2, p2 = telafi_motoru()
    h2 = m2.hesap_olustur(ad="T2", maliyet=SIFIR)
    p2.t = T0; p2.ayarla("EURUSD", 1.10000, 1.10010)
    m2.emir_ver(h2["id"], "EURUSD", EURUSD, "sat", "piyasa", 0.1, sl=1.10200)
    m2.telafi({"EURUSD": [mum(T0 + 60000, 1.10000, 1.10300, 1.09990, 1.10250)]})
    g2 = m2.durum(h2["id"])["gecmis"]
    kontrol("kısada zarar kes tam seviyeden (ask 1.10200)", g2 and yakin(g2[0]["cikis"], 1.10200), g2)


def test_telafi_ayni_mumda_sl_tp():
    T0 = SALI + 10 * 3600000
    bar = mum(T0 + 60000, 1.10000, 1.10300, 1.09700, 1.10100)  # yükselen mum, hem SL (1.0980) hem TP (1.1020) aralıkta
    dus = mum(T0 + 60000, 1.10000, 1.10300, 1.09700, 1.09900)  # düşen mum
    for ad, yol, b, beklenen in [("kötümser, yükselen", "kotumser", bar, "sl"), ("kötümser, düşen", "kotumser", dus, "sl"),
                                  ("mum yönü, yükselen (O→L→H)", "mum", bar, "sl"), ("mum yönü, düşen (O→H→L)", "mum", dus, "tp")]:
        m, p = telafi_motoru()
        h = m.hesap_olustur(ad="T", maliyet=SIFIR, telafiYolu=yol)
        p.t = T0; p.ayarla("EURUSD", 1.10000, 1.10010)
        m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09800, tp=1.10200)
        m.telafi({"EURUSD": [b]})
        g = m.durum(h["id"])["gecmis"]
        kontrol(f"aynı mumda SL ve TP, {ad}: {beklenen}", g and g[0]["neden"] == beklenen, g and g[0]["neden"])
    m, p = telafi_motoru()
    kontrol("yanlış telafi yolu reddedilir", hata_verir(lambda: m.hesap_olustur(ad="x", telafiYolu="iyimser")))


def test_telafi_takip_stoplimit_sure_swap():
    m, p = telafi_motoru()
    h = m.hesap_olustur(ad="T", maliyet=SIFIR)
    T0 = SALI + 21 * 3600000  # salı 21:00
    p.t = T0; p.ayarla("EURUSD", 1.10000, 1.10010)
    tk, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, takip={"mesafe": 0.0010})
    sl_e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "stoplimit", 0.1, fiyat=1.10100, limit_fiyat=1.10050)
    su, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "sat", "limit", 0.1, fiyat=1.10600, sure="tarih", bitis=T0 + 5 * 60000)
    mumlar = [
        mum(T0 + 60000, 1.10000, 1.10400, 1.09990, 1.10390),       # yükselir: takip 1.1030'a; stop-limit tetiklenir (ask ≥ 1.1010)
        mum(T0 + 120000, 1.10390, 1.10395, 1.10040, 1.10060),      # düşer: takip SL 1.1030 → kapanır; limit 1.1005 dolar
        mum(T0 + 10 * 60000, 1.10060, 1.10700, 1.10050, 1.10650),  # süresi dolmuş satış limiti dolmamalı
        mum(T0 + 3 * 3600000 + 60000, 1.10650, 1.10660, 1.10640, 1.10650),  # gece yarısını geçti (çarşamba 00:01)
    ]
    ol = m.telafi({"EURUSD": mumlar})
    g = m.durum(h["id"])["gecmis"]
    tk_k = [i for i in g if i["pozisyon"] == tk["id"]]
    kontrol("takip eden stop telafide çekildi ve seviyeden kapandı", tk_k and tk_k[0]["neden"] == "takip" and yakin(tk_k[0]["cikis"], 1.10300), tk_k)
    kontrol("stop-limit tetiklenip limit fiyatından doldu", sl_e["id"] not in m.emirler and any(yakin(x["giris"], 1.10050) for x in m.pozisyonlar.values()), [x["giris"] for x in m.pozisyonlar.values()])
    kontrol("süresi telafide dolan emir dolmadan iptal", su["id"] not in m.emirler and not any(x["yon"] == "sat" for x in m.pozisyonlar.values()) and any(o["tip"] == "suresi doldu" for o in ol))
    acik = [x for x in m.pozisyonlar.values()]
    kontrol("telafide gece yarısı geçince swap işlendi", acik and acik[0]["swap"] < 0, [x.get("swap") for x in acik])


def test_telafi_bekleme_ve_nabiz():
    yol = Path(tempfile.mkdtemp()) / "nabiz.db"
    p = SwapPiyasa(); m = Motor(yol, p)
    h = m.hesap_olustur(ad="N", maliyet=SIFIR)
    T0 = SALI + 10 * 3600000
    p.t = T0; p.ayarla("EURUSD", 1.10000, 1.10010)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09900)
    m.nabiz(T0)
    m.kapat()
    p2 = SwapPiyasa(); m2 = Motor(yol, p2)
    kontrol("nabız kalıcı", m2.son_canli() == T0)
    p2.t = T0 + 30 * 60000
    ar = m2.telafi_araligi()
    kontrol("30 dk sonra telafi gerekir", ar is not None and ar[0] == T0 and ar[1] == ["EURUSD"], ar)
    p2.t = T0 + 60000
    kontrol("90 sn'den kısa kesintide telafi gerekmez", m2.telafi_araligi() is None)
    p2.t = T0 + 40 * 86400000
    kontrol("en fazla 30 gün geriye", m2.telafi_araligi()[0] == p2.t - 30 * 86400000)
    m2.telafi_bekliyor = True
    p2.ayarla("EURUSD", 1.09800, 1.09810)
    kontrol("telafi beklerken canlı fiyat işlenmez", not m2.fiyat_geldi("EURUSD") and len(m2.pozisyonlar) == 1)
    kontrol("telafi beklerken zaman da işlenmez", m2.zaman_gecti() == [])
    m2.nabiz(p2.t)
    kontrol("telafi beklerken nabız yazılmaz", m2.son_canli() == T0)
    m2.telafi_bekliyor = False
    kontrol("telafi bitince canlı işlenir (SL)", m2.fiyat_geldi("EURUSD") and not m2.pozisyonlar)
    m2.kapat()


# ======================= Aşama 5: raporlama (istatistik, eğri, günlük) =======================
def test_istatistik():
    import json as _json
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="İst", maliyet=SIFIR)
    E = lambda yon, mik, sl=None, etk="": m.emir_ver(h["id"], "EURUSD", EURUSD, yon, "piyasa", mik, sl=sl, etiket=etk)[0]
    fiyat = lambda f: p.ayarla("EURUSD", f, f)  # spread yok: hesap kolay
    # 1) Salı 09:00 UTC (Londra) uzun 1 lot, SL 100 pip → risk 100, +200 → R 2
    p.t = SALI + 9 * 3600000; fiyat(1.10000); t1 = E("al", 1.0, sl=1.09900, etk="CRT")
    p.t += 3600000; fiyat(1.10200); m.pozisyon_kapat(t1["id"])
    # 2) Salı 14:00 UTC (Londra + New York) kısa 1 lot, SL 100 pip, −150 → R −1,5
    p.t = SALI + 14 * 3600000; fiyat(1.10000); t2 = E("sat", 1.0, sl=1.10100, etk="CRT")
    p.t += 1800000; fiyat(1.10150); m.pozisyon_kapat(t2["id"])
    # 3) Salı 02:00 UTC (Asya; New York saatiyle pazartesi 21:00) uzun 0,5 lot, SL yok, başa baş
    p.t = SALI + 2 * 3600000; fiyat(1.10000); t3 = E("al", 0.5)
    p.t = SALI + 15 * 3600000; m.pozisyon_kapat(t3["id"])
    # 4) Çarşamba 20:00 UTC (New York) uzun 1 lot SL 100 pip; yarısı +10 pip, yarısı −5 pip → +25, R 0,25 (tek işlem)
    p.t = SALI + GUN + 20 * 3600000; fiyat(1.10000); t4 = E("al", 1.0, sl=1.09900, etk="Breakout")
    p.t += 600000; fiyat(1.10100); m.pozisyon_kapat(t4["id"], 0.5)
    p.t += 600000; fiyat(1.09950); m.pozisyon_kapat(t4["id"])
    ist = m.istatistik(h["id"], tz="UTC")
    g = ist["genel"]
    kontrol("4 işlem (kısmi kapama tek sayılır)", g["n"] == 4, g["n"])
    kontrol("2 kazanan, 1 kaybeden, 1 başa baş", (g["kazanan"], g["kaybeden"], g["basabas"]) == (2, 1, 1))
    kontrol("kazanma oranı %50", yakin(g["kazanmaOrani"], 50.0))
    kontrol("net +75", yakin(g["net"], 75.0, 1e-6), g["net"])
    kontrol("brüt kâr 225, brüt zarar −150, kâr faktörü 1,5", yakin(g["brutKar"], 225.0, 1e-6) and yakin(g["brutZarar"], -150.0, 1e-6) and yakin(g["karFaktoru"], 1.5, 1e-6))
    kontrol("ortalama kazanç 112,5, ortalama kayıp −150", yakin(g["ortKazanc"], 112.5, 1e-6) and yakin(g["ortKayip"], -150.0, 1e-6))
    kontrol("en büyük kazanç 200, kayıp −150", yakin(g["enBuyukKazanc"], 200.0, 1e-6) and yakin(g["enBuyukKayip"], -150.0, 1e-6))
    kontrol("beklenen değer 18,75", yakin(g["beklenen"], 18.75, 1e-6))
    kontrol("R: 2, −1,5, 0,25 → ortalama 0,25, toplam 0,75 (3 işlem)", yakin(g["ortR"], 0.25, 1e-6) and yakin(g["toplamR"], 0.75, 1e-6) and g["rSayisi"] == 3, (g["ortR"], g["toplamR"]))
    kontrol("seriler: en uzun kazanç 1, kayıp 1", g["enUzunKazancSerisi"] == 1 and g["enUzunKayipSerisi"] == 1)
    kontrol("en büyük düşüş 150 (10200 → 10050, %1,47)", yakin(g["enBuyukDusus"]["para"], 150.0, 1e-6) and yakin(g["enBuyukDusus"]["yuzde"], 150 / 10200 * 100, 1e-6), g["enBuyukDusus"])
    kontrol("getiri %0,75", yakin(g["getiri"], 0.75, 1e-6))
    kontrol("ortalama süre", yakin(g["ortSure"], (3600000 + 1800000 + 13 * 3600000 + 1200000) / 4, 1e-9))
    et = {k["ad"]: k for k in ist["kirilim"]["etiket"]}
    kontrol("etiket kırılımı: CRT 2 işlem +50, Breakout +25, etiketsiz 0", et["CRT"]["n"] == 2 and yakin(et["CRT"]["net"], 50.0, 1e-6) and yakin(et["Breakout"]["net"], 25.0, 1e-6) and et["(etiketsiz)"]["n"] == 1)
    yon = {k["ad"]: k for k in ist["kirilim"]["yon"]}
    kontrol("yön kırılımı: alış 3, satış 1", yon["Alış"]["n"] == 3 and yon["Satış"]["n"] == 1)
    gun = [(k["ad"], k["n"]) for k in ist["kirilim"]["gun"]]
    kontrol("gün (UTC): salı 3, çarşamba 1", gun == [("Salı", 3), ("Çarşamba", 1)], gun)
    gun_ny = [(k["ad"], k["n"]) for k in m.istatistik(h["id"], tz="America/New_York")["kirilim"]["gun"]]
    kontrol("gün (New York): 02:00 UTC işlem pazartesiye düşer", gun_ny == [("Pazartesi", 1), ("Salı", 2), ("Çarşamba", 1)], gun_ny)
    se = {k["ad"]: k["n"] for k in ist["kirilim"]["seans"]}
    kontrol("seans: Asya, Londra, Londra + New York, New York birer", se == {"Asya": 1, "Londra": 1, "Londra + New York": 1, "New York": 1}, se)
    kontrol("etikete göre süzme", m.istatistik(h["id"], etiket="CRT")["genel"]["n"] == 2)
    kontrol("bakiye eğrisi: başlangıç + 4 değişim (başa baş işlem bakiyeyi değiştirmez)", [round(v, 2) for _, v in ist["egri"]["bakiye"]] == [10000, 10200, 10050, 10100, 10075], ist["egri"]["bakiye"])
    kontrol("JSON'a yazılabilir", bool(_json.dumps(ist)))
    t4i = [i for i in m.gecmis(h["id"]) if i["pozisyon"] == t4["id"]]
    kontrol("kısmi kapamada R payı: +50 → 1R'nin yarısı riskle +1,0R", any(yakin(i["R"], 1.0, 1e-6) for i in t4i), [i["R"] for i in t4i])
    # Kayıp yoksa kâr faktörü tanımsız (None), JSON'a yazılabilir
    m2, p2 = yeni_motor(); h2 = m2.hesap_olustur(ad="K", maliyet=SIFIR)
    p2.ayarla("EURUSD", 1.1, 1.1); x, _ = m2.emir_ver(h2["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    p2.ayarla("EURUSD", 1.101, 1.101); m2.pozisyon_kapat(x["id"])
    kontrol("kayıp yokken kâr faktörü None", m2.istatistik(h2["id"])["genel"]["karFaktoru"] is None and _json.dumps(m2.istatistik(h2["id"])))
    kontrol("işlemsiz hesapta istatistik hata vermez", m2.istatistik(m2.hesap_olustur(ad="Boş")["id"])["genel"]["n"] == 0)


def test_ilk_risk_ve_gunluk():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="G", maliyet=SIFIR)
    p.t = SALI; p.ayarla("EURUSD", 1.1, 1.1)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    kontrol("zarar kessiz pozisyonda risk yok", "ilkRisk" not in m.pozisyonlar[poz["id"]])
    m.pozisyon_degistir(poz["id"], sl=1.0980)
    kontrol("zarar kes sonradan konunca ilk risk 200", yakin(m.pozisyonlar[poz["id"]]["ilkRisk"], 200.0, 1e-6))
    p.ayarla("EURUSD", 1.102, 1.102); m.pozisyon_basabas(poz["id"])
    kontrol("başa baş ilk riski değiştirmez", yakin(m.pozisyonlar[poz["id"]]["ilkRisk"], 200.0, 1e-6))
    kontrol("açılış görseli eklenir", m.gorsel_ekle(poz["id"], "acilis", "a.png") is not None)
    kontrol("aynı türde ikinci görsel eklenmez", m.gorsel_ekle(poz["id"], "acilis", "b.png") is None)
    m.gorsel_ekle(poz["id"], "elle", "c.png"); m.gorsel_ekle(poz["id"], "elle", "d.png")
    ol = m.pozisyon_kapat(poz["id"])
    isl = ol[0]["islem"]
    kontrol("R = +200 / 200 = 1", yakin(isl["R"], 1.0, 1e-6))
    kontrol("pozisyonun görselleri işleme geçer", [g["dosya"] for g in isl["gorseller"]] == ["a.png", "c.png", "d.png"])
    m.gorsel_ekle(isl["id"], "kapanis", "k.png")
    i2 = m.islem_guncelle(isl["id"], notu="  Londra açılışında süpürme  ", etiket="CRT")
    kontrol("işleme sonradan not ve etiket", i2["not"] == "Londra açılışında süpürme" and i2["etiket"] == "CRT")
    g = m.gecmis(h["id"])[0]
    kontrol("günlük kalıcı: not, etiket, kapanış görseli", g["not"] == "Londra açılışında süpürme" and g["etiket"] == "CRT" and any(x["tur"] == "kapanis" for x in g["gorseller"]))
    kontrol("olmayan işleme not hata verir", hata_verir(lambda: m.islem_guncelle("yok", notu="x")))
    kontrol("istatistik güncel etiketi kullanır", m.istatistik(h["id"])["kirilim"]["etiket"][0]["ad"] == "CRT")
    p2, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1); m.gorsel_ekle(p2["id"], "acilis", "z.png")
    p3, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.2); m.pozisyon_kapat(p3["id"], 0.1); m.pozisyon_kapat(p3["id"])
    kontrol("kapanmış pozisyona gelen açılış görüntüsü işlemlerine eklenir (kısmi kapamada hepsine)", m.gorsel_ekle(p3["id"], "acilis", "y.png") is not None
            and all(any(g["dosya"] == "y.png" for g in i.get("gorseller", [])) for i in m.gecmis(h["id"]) if i["pozisyon"] == p3["id"]))
    kontrol("aynısı ikinci kez eklenmez", m.gorsel_ekle(p3["id"], "acilis", "y2.png") is None)
    kontrol("olmayan kimliğe görüntü hata verir", hata_verir(lambda: m.gorsel_ekle("000000000000", "acilis", "q.png")))
    kontrol("hesabın görüntü dosyaları (açık pozisyon dahil, tekrarsız)", m.hesap_gorselleri(h["id"]) == ["a.png", "c.png", "d.png", "k.png", "y.png", "z.png"], m.hesap_gorselleri(h["id"]))
    m.hesap_sifirla(h["id"])
    kontrol("sıfırlamadan sonra görüntü listesi boş", m.hesap_gorselleri(h["id"]) == [])


def test_varlik_egrisi():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="V", maliyet=SIFIR)
    p.t = SALI; p.ayarla("EURUSD", 1.1, 1.1)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    m.varlik_kaydet()
    say = lambda: m.db.execute("SELECT COUNT(*) FROM varlik WHERE hesap=?", (h["id"],)).fetchone()[0]
    kontrol("ilk varlık kaydı", say() == 1)
    p.t += 60000; p.ayarla("EURUSD", 1.10001, 1.10001); m.varlik_kaydet()
    kontrol("küçük değişimde (%0,05 altı) kayıt yok", say() == 1)
    p.t += 60000; p.ayarla("EURUSD", 1.1010, 1.1010); m.varlik_kaydet()
    kontrol("büyük değişimde kayıt", say() == 2)
    p.t += 16 * 60000; m.varlik_kaydet()
    kontrol("15 dakika geçince değişmese de kayıt", say() == 3)
    eg = m.istatistik(h["id"])["egri"]["varlik"]
    kontrol("eğride son nokta anlık varlık", len(eg) == 4 and yakin(eg[-1][1], 10100.0, 1e-6), eg)
    m.hesap_sifirla(h["id"])
    kontrol("sıfırlamada varlık kayıtları silinir", say() == 0)


def test_mt5_karsilastirma():
    """MT5 açıksa: motorun K/Z'si MT5'in order_calc_profit sonucuyla aynı mı?"""
    try:
        import MetaTrader5 as mt5
        from mt5_kaynak import MT5
    except Exception:
        print("  (MT5 kütüphanesi yok, karşılaştırma atlandı)")
        return
    # mt5.initialize() kapalı terminali GÖRÜNÜR açar: yalnızca terminal zaten açıksa ya da istenirse bağlan
    import subprocess
    acik = "terminal64.exe" in subprocess.run(["tasklist", "/FI", "IMAGENAME eq terminal64.exe"],
                                              capture_output=True, text=True, errors="replace").stdout
    if not (acik or os.environ.get("GRAFIK_TEST_MT5") == "1"):
        print("  (MT5 kapalı; açmamak için karşılaştırma atlandı. Açtırmak için GRAFIK_TEST_MT5=1)")
        return
    if not mt5.initialize():
        print("  (MT5 açık değil, karşılaştırma atlandı)")
        return
    k = MT5([]); k.bagli = True
    sayac = 0
    for ad in ("EURUSD", "USDJPY", "XAUUSD", "GBPJPY", "EURGBP"):
        spec = k.sembol_ozellik(ad)
        if spec:
            spec["sinif"] = "metal" if ad.startswith("XAU") else "forex"
        t = mt5.symbol_info_tick(ad)
        if not spec or not t or not t.bid:
            continue
        piy = Piyasa()
        piy.kur = lambda a, b: k.kur(a, b)
        mot = Motor(":memory:", piy)
        h = mot.hesap_olustur(ad="M", maliyet=SIFIR, baslangic=1000000)
        giris, cikis = t.ask, t.ask + 200 * spec["tick"]
        piy.ayarla(ad, giris - spec["tick"], giris)
        poz, _ = mot.emir_ver(h["id"], ad, spec, "al", "piyasa", 1.0)
        bizim = mot._kar(h, poz, cikis, 1.0)
        mt5_kar = mt5.order_calc_profit(mt5.ORDER_TYPE_BUY, ad, 1.0, giris, cikis)
        kontrol(f"MT5 ile aynı K/Z: {ad}", yakin(bizim, mt5_kar, 5e-4), f"bizim={bizim:.4f} mt5={mt5_kar:.4f}")
        print(f"  {ad}: bizim {bizim:.4f}  MT5 {mt5_kar:.4f}")
        if spec.get("hesapModu") in (0, 4):  # forex ve kaldıraçlı CFD: MT5 hesabının kaldıracıyla (1:100) karşılaştır
            kald = mt5.account_info().leverage
            h["maliyet"][spec["sinif"]]["kaldirac"] = float(kald)
            bizim_m = mot._marjin(h, {"spec": spec, "sembol": ad, "miktar": 1.0}, giris)
            mt5_m = mt5.order_calc_margin(mt5.ORDER_TYPE_BUY, ad, 1.0, giris)
            kontrol(f"MT5 ile aynı marjin: {ad}", yakin(bizim_m, mt5_m, 2e-3), f"bizim={bizim_m:.4f} mt5={mt5_m:.4f}")
            print(f"  {ad} marjin 1:{kald}: bizim {bizim_m:.2f}  MT5 {mt5_m:.2f}")
        sayac += 1
    mt5.shutdown()
    print(f"  MT5 karşılaştırması: {sayac} sembol")


# ======================= Aşama 6: tekrar oynatmada işlem =======================
DK = 60000


def tekrar_hazir(t0, c=1.10000, telafiYolu="kotumser", **ek):
    """Telafi motoruyla aynı piyasa; bir canlı ve bir tekrar hesabı. Tekrar hesabının ilk mumu t0'dan bir dakika önce,
    kapanışı c (bid), spread 0,0001 → fiyat ve saat (t0 − 1 sn) canlı tarafla aynı olur."""
    m, p = telafi_motoru()
    canli = m.hesap_olustur(ad="Canlı", maliyet=SIFIR, telafiYolu=telafiYolu, **ek)
    tek = m.hesap_olustur(ad="Tekrar", maliyet=SIFIR, telafiYolu=telafiYolu, tur="tekrar", **ek)
    p.t = t0; p.ayarla("EURUSD", c, c + 0.0001)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 - DK, c, c, c, c)], DK, spread=0.0001)
    return m, p, canli, tek


def ozetle(m, hid):
    g = sorted(m.durum(hid)["gecmis"], key=lambda i: (i["kapanis"], i["giris"]))
    acik = sorted((round(x["giris"], 6), x.get("sl"), round(x.get("swap", 0), 6)) for x in m.pozisyonlar.values() if x["hesap"] == hid)
    return ([(i["neden"], round(i["giris"], 6), round(i["cikis"], 6), i["kapanis"], round(i["net"], 6)) for i in g], acik,
            sorted((e["tur"], e["fiyat"]) for e in m.emirler.values() if e["hesap"] == hid), round(m.hesaplar[hid]["bakiye"], 6))


def test_tekrar_telafiyle_ayni():
    """Plandaki ölçüt: aynı senaryo canlı motorla (telafi yolu) ve tekrar motoruyla aynı sonucu vermeli."""
    senaryolar = {
        "limit + TP seviyeden": (SALI + 10 * 3600000, [
            ("al", "limit", 0.1, dict(fiyat=1.09900, sl=1.09700, tp=1.10300))],
            [(DK, 1.10000, 1.10020, 1.09950, 1.09960), (2 * DK, 1.09960, 1.09980, 1.09850, 1.09870), (3 * DK, 1.09870, 1.10350, 1.09860, 1.10340)]),
        "boşlukta SL ve limit": (SALI + 10 * 3600000, [
            ("al", "piyasa", 0.1, dict(sl=1.09800)), ("al", "limit", 0.1, dict(fiyat=1.09500))],
            [(DK, 1.09400, 1.09450, 1.09350, 1.09420)]),
        "takip, stop-limit, süre, swap": (SALI + 21 * 3600000, [
            ("al", "piyasa", 0.1, dict(takip={"mesafe": 0.0010})), ("al", "stoplimit", 0.1, dict(fiyat=1.10100, limit_fiyat=1.10050)),
            ("sat", "limit", 0.1, dict(fiyat=1.10600, sure="tarih", bitis=SALI + 21 * 3600000 + 5 * DK))],
            [(DK, 1.10000, 1.10400, 1.09990, 1.10390), (2 * DK, 1.10390, 1.10395, 1.10040, 1.10060),
             (10 * DK, 1.10060, 1.10700, 1.10050, 1.10650), (3 * 3600000 + DK, 1.10650, 1.10660, 1.10640, 1.10650)]),
        "aynı mumda SL ve TP": (SALI + 10 * 3600000, [("al", "piyasa", 0.1, dict(sl=1.09800, tp=1.10200))],
            [(DK, 1.10000, 1.10300, 1.09700, 1.09900)]),
    }
    for ad, (t0, emirler, mumlar) in senaryolar.items():
        for yol in ("kotumser", "mum"):
            m, p, canli, tek = tekrar_hazir(t0, telafiYolu=yol)
            for yon, tur, mik, k in emirler:
                m.emir_ver(canli["id"], "EURUSD", EURUSD, yon, tur, mik, **k)
                m.emir_ver(tek["id"], "EURUSD", EURUSD, yon, tur, mik, **k)
            liste = [mum(t0 + dt_, o, h, l, c) for dt_, o, h, l, c in mumlar]
            m.telafi({"EURUSD": liste})
            ol = m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, liste, DK)
            a, b = ozetle(m, canli["id"]), ozetle(m, tek["id"])
            kontrol(f"tekrar = telafi ({ad}, {yol})", a == b and (a[0] or a[1]), (a, b))
            kontrol(f"tekrar olayları işaretli ({ad})", all(o.get("tekrar") and not o.get("cevrimdisi") for o in ol))


def test_tekrar_yalitim():
    t0 = SALI + 10 * 3600000
    m, p, canli, tek = tekrar_hazir(t0)
    ec, _ = m.emir_ver(canli["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09900)
    et, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09900)
    pt, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09950)
    kontrol("izlenen yalnızca canlı hesapların sembolleri", m.izlenen() == {"EURUSD"})
    m2, p2, c2, t2 = tekrar_hazir(t0)
    m2.tekrar_mumlar(t2["id"], "GBPUSD", EURUSD, [mum(t0, 1.3, 1.3, 1.3, 1.3)], DK, spread=0.0001)
    m2.emir_ver(t2["id"], "GBPUSD", EURUSD, "al", "limit", 0.1, fiyat=1.2)
    kontrol("tekrar hesabının sembolü canlı izlemeye girmez", "GBPUSD" not in m2.izlenen() and m2.telafi_araligi() is None)
    # Canlı fiyat düşer: canlı limit dolar, tekrar emri ve pozisyonu yerinde kalır
    p.ayarla("EURUSD", 1.09800, 1.09810); m.fiyat_geldi("EURUSD")
    kontrol("canlı fiyat canlı emri doldurur", ec["id"] not in m.emirler)
    kontrol("canlı fiyat tekrar emrini doldurmaz", et["id"] in m.emirler)
    kontrol("canlı fiyat tekrar pozisyonunun SL'sini tetiklemez", pt["id"] in m.pozisyonlar)
    # Canlı saat çok ileri gider: tekrar emrinin süresi canlı saate göre dolmaz, tekrar pozisyonuna canlı swap yazılmaz
    eb, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "sat", "limit", 0.1, fiyat=1.10500, sure="tarih", bitis=t0 + 10 * DK)
    p.t = t0 + 5 * GUN; m.zaman_gecti()
    kontrol("canlı saat tekrar emrinin süresini doldurmaz", eb["id"] in m.emirler)
    kontrol("canlı saat tekrar pozisyonuna swap yazmaz", m.pozisyonlar[pt["id"]].get("swap", 0) == 0)
    # Tekrar mumu: tekrar emri ve SL işlenir, canlı pozisyon (dolan limit) etkilenmez
    canli_poz = [x for x in m.pozisyonlar.values() if x["hesap"] == canli["id"]]
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0, 1.10000, 1.10010, 1.09850, 1.09870)], DK)
    kontrol("tekrar mumu tekrar emrini doldurur ve SL'yi kapatır", et["id"] not in m.emirler and pt["id"] not in m.pozisyonlar)
    kontrol("tekrar mumu canlı pozisyona dokunmaz", [x for x in m.pozisyonlar.values() if x["hesap"] == canli["id"]] == canli_poz)
    g = m.durum(tek["id"])["gecmis"]
    kontrol("tekrar işleminin zamanı tekrar saatinde (canlı saatte değil)", g and t0 <= g[0]["kapanis"] < t0 + DK, g and g[0]["kapanis"])
    kontrol("tekrar fiyatı canlı fiyattan bağımsız", m.fiyat(tek, "EURUSD", EURUSD) == (1.0987, 1.0988) and m.fiyat(canli, "EURUSD", EURUSD) == (1.098, 1.0981), (m.fiyat(tek, "EURUSD", EURUSD), m.fiyat(canli, "EURUSD", EURUSD)))
    m.varlik_kaydet()
    kontrol("canlı varlık kaydı tekrar hesabına canlı saatle yazmaz", m.db.execute("SELECT COUNT(*) FROM varlik WHERE hesap=? AND zaman>=?", (tek["id"], t0 + DK)).fetchone()[0] == 0)
    # Telafi tekrar hesabına dokunmaz
    m3, p3, c3, t3 = tekrar_hazir(t0)
    m3.emir_ver(c3["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09900)
    x3, _ = m3.emir_ver(t3["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09900)
    m3.telafi({"EURUSD": [mum(t0 + DK, 1.10000, 1.10010, 1.09800, 1.09850)]})
    kontrol("telafi canlı SL'yi kapatır, tekrar pozisyonunu kapatmaz", not any(x["hesap"] == c3["id"] for x in m3.pozisyonlar.values()) and x3["id"] in m3.pozisyonlar)


def test_tekrar_zaman_ve_hesap():
    t0 = SALI + 10 * 3600000
    m, p, canli, tek = tekrar_hazir(t0)
    kontrol("tekrar hesabı oluşturulur, türü saklanır", tek["tur"] == "tekrar" and canli["tur"] == "canli")
    kontrol("yanlış hesap türü reddedilir", hata_verir(lambda: m.hesap_olustur(ad="x", tur="baska")))
    kontrol("canlı hesaba tekrar mumu verilemez", hata_verir(lambda: m.tekrar_mumlar(canli["id"], "EURUSD", EURUSD, [mum(t0, 1, 1, 1, 1)], DK)))
    bos = m.hesap_olustur(ad="Boş tekrar", tur="tekrar", maliyet=SIFIR)
    kontrol("oynatılmamış sembolde emir anlaşılır hatayla reddedilir", hata_verir(lambda: m.emir_ver(bos["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)))
    try:
        m.emir_ver(bos["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    except Hata as h:
        kontrol("hata mesajı tekrarı söyler", "tekrar" in str(h), str(h))
    z = m.hesaplar[tek["id"]]["tekrar"]["zaman"]
    kontrol("hesap saati son mumun son saniyesi", z == t0 - DK + 59000, z)
    poz, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    kontrol("emir tekrar saatinde açılır", m.pozisyonlar[poz["id"]]["acilis"] == z)
    kontrol("dolum tekrar fiyatından (ask)", yakin(m.pozisyonlar[poz["id"]]["giris"], 1.10010))
    ol = m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 - DK, 2.0, 2.0, 2.0, 2.0), mum(t0 - 2 * DK, 2.0, 2.0, 2.0, 2.0)], DK)
    kontrol("saatten eski ya da aynı mum atlanır (zaman geri gitmez)", m.hesaplar[tek["id"]]["tekrar"]["zaman"] == z and m.fiyat(m.hesaplar[tek["id"]], "EURUSD", EURUSD)[0] == 1.1 and not ol)
    # Daha uzun zaman dilimi: 1 saatlik mumun yol noktaları 0, 20, 40, 59. dakika (sonun son saniyesi)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0, 1.10000, 1.10010, 1.09990, 1.10005)], 3600000)
    kontrol("1 saatlik mumda saat mumun son saniyesi", m.hesaplar[tek["id"]]["tekrar"]["zaman"] == t0 + 3600000 - 1000)
    # Gün sonu süreli emir ve swap tekrar saatinde
    eg, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "sat", "limit", 0.1, fiyat=1.11000, sure="gun")
    kontrol("gün sonu süresi tekrar gününe göre", eg["bitis"] == SALI + GUN, eg["bitis"])
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(SALI + GUN + DK, 1.10000, 1.10010, 1.09990, 1.10000)], DK)
    kontrol("tekrar gece yarısını geçince süreli emir düşer", eg["id"] not in m.emirler)
    kontrol("tekrar gece yarısını geçince swap yazılır", m.pozisyonlar[poz["id"]]["swap"] < 0, m.pozisyonlar[poz["id"]].get("swap"))
    # Spread sembol ilk görülünce sabitlenir; MT5 mumu bid
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(SALI + GUN + 2 * DK, 1.2, 1.2, 1.2, 1.2)], DK, spread=0.005)
    kontrol("spread ilk değerinde sabit kalır", m.fiyat(m.hesaplar[tek["id"]], "EURUSD", EURUSD) == (1.2, 1.2001))
    m.tekrar_mumlar(tek["id"], "BTCUSDT", BTC_SPOT, [mum(SALI + GUN + 3 * DK, 50000, 50000, 50000, 50000)], DK, spread=2.0)
    kontrol("Binance mumu ortadan: bid/ask ± spread/2", m.fiyat(m.hesaplar[tek["id"]], "BTCUSDT", BTC_SPOT) == (49999.0, 50001.0))
    # Kapatma, değiştirme ve istatistik tekrar saatinde
    m.pozisyon_kapat(poz["id"])
    g = m.durum(tek["id"])["gecmis"][0]
    kontrol("elle kapatma tekrar saatinde", g["kapanis"] == m.hesaplar[tek["id"]]["tekrar"]["zaman"])
    ist = m.istatistik(tek["id"])
    kontrol("tekrar hesabında istatistik", ist["genel"]["n"] == 1 and ist["egri"]["bakiye"][-1][0] == m.hesaplar[tek["id"]]["tekrar"]["zaman"], ist["egri"]["bakiye"][-1:])
    vz = [r[0] for r in m.db.execute("SELECT zaman FROM varlik WHERE hesap=? ORDER BY zaman", (tek["id"],))]
    kontrol("tekrarda varlık eğrisi tekrar saatiyle kaydedilir", vz and all(SALI <= z <= SALI + 2 * GUN for z in vz), vz)
    kontrol("bağlam işlem sonrası temizlenir", m._kapsam is None and m._gecici_zaman is None)
    # Sıfırlama: saat, fiyat ve spread de sıfırlanır
    m.hesap_sifirla(tek["id"])
    kontrol("sıfırlamada tekrar durumu boşalır", m.hesaplar[tek["id"]]["tekrar"] == {"zaman": None, "fiyat": {}, "spread": {}})
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 - 10 * DK, 1.1, 1.1, 1.1, 1.1)], DK, spread=0.0002)
    kontrol("sıfırlamadan sonra daha eski bir noktadan başlanabilir", m.hesaplar[tek["id"]]["tekrar"]["zaman"] == t0 - 10 * DK + 59000)


def test_tekrar_istatistik_zamani():
    """Tekrar hesabı bugün açılır ama işlemleri geçmiştedir: açılış bakiyesi eğrinin başında kalmalı, sahte düşüş olmamalı."""
    p = SwapPiyasa(); m = Motor(":memory:", p)
    t0 = SALI + 10 * 3600000
    p.t = t0 + 300 * GUN  # gerçek saat tekrar saatinden çok ileride
    tek = m.hesap_olustur(ad="Tekrar", tur="tekrar", maliyet=SIFIR)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0, 1.1, 1.1, 1.1, 1.1)], DK, spread=0.0001)
    m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, tp=1.1020)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 + DK, 1.1, 1.1030, 1.0995, 1.1025)], DK)
    ist = m.istatistik(tek["id"])
    b = ist["egri"]["bakiye"]
    kontrol("tekrarda açılış bakiyesi eğrinin başında", b[0][1] == 10000 and b[0][0] < t0 and b[-1][1] > 10000, b)
    kontrol("tekrarda kazançlı tek işlemde düşüş yok", ist["genel"]["enBuyukDusus"]["para"] == 0, ist["genel"]["enBuyukDusus"])
    m.hesap_sifirla(tek["id"])
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 - 5 * GUN, 1.1, 1.1, 1.1, 1.1)], DK, spread=0.0001)
    b2 = m.istatistik(tek["id"])["egri"]["bakiye"]
    kontrol("sıfırlamadan sonra da açılış kaydı tekrar saatine çekilir", len(b2) == 1 and b2[0][0] < t0 - 5 * GUN, b2)


def test_tekrar_kalicilik_ve_stop_out():
    yol = Path(tempfile.mkdtemp()) / "tekrar.db"
    p = SwapPiyasa(); m = Motor(yol, p)
    t0 = SALI + 10 * 3600000; p.t = t0
    tek = m.hesap_olustur(ad="Tekrar", tur="tekrar", baslangic=1000, maliyet=SIFIR)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0, 1.1, 1.1, 1.1, 1.1)], DK, spread=0.0001)
    m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "piyasa", 0.8)
    m.kapat()
    m2 = Motor(yol, SwapPiyasa())
    h2 = m2.hesaplar[tek["id"]]
    kontrol("tekrar saati ve fiyatı yeniden açılışta kalıcı", h2["tekrar"]["zaman"] == t0 + 59000 and h2["tekrar"]["fiyat"]["EURUSD"] == [1.1, 1.1001])
    kontrol("yeniden açılışta tekrar hesabı telafiye girmez", m2.telafi_araligi() is None)
    ol = m2.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 + DK, 1.1, 1.1, 1.090, 1.091)], DK)
    kontrol("tekrarda stop out (1000 $, 0,8 lot, 100 pip zarar)", any(o.get("tip") == "kapandi" and "Stop out" in o.get("mesaj", "") for o in ol), [o.get("mesaj") for o in ol])


# ---------- 20 Ara 2026 düzeltmeleri (inceleme-2026-12-07.md, M1): her test hatayı yeniden üretir ----------
EURGBP = {"kaynak": "mt5", "sinif": "forex", "hesapModu": 0, "sozlesme": 100000.0, "min": 0.01, "max": 100.0, "adim": 0.01, "tick": 0.00001, "nokta": 0.00001,
          "ondalik": 5, "karPara": "GBP", "marjinPara": "EUR", "tabanPara": "EUR", "birim": "lot"}


def test_d_k1_k3_kur_eksigi_digerlerini_durdurmaz():
    m, p = yeni_motor()
    a = m.hesap_olustur(ad="A", para="USD", maliyet=SIFIR)
    b = m.hesap_olustur(ad="B", para="GBP", maliyet=SIFIR)
    p.ayarla("EURGBP", 0.85000, 0.85000)
    p.kurlar[("GBP", "USD")] = 1.27; p.kurlar[("EUR", "USD")] = 1.08
    pa, _ = m.emir_ver(a["id"], "EURGBP", EURGBP, "al", "piyasa", 0.1, sl=0.84900)
    pb, _ = m.emir_ver(b["id"], "EURGBP", EURGBP, "al", "piyasa", 0.1, sl=0.84900)
    p.kurlar.clear()  # A'nın GBP → USD kuru artık yok
    p.ayarla("EURGBP", 0.84800, 0.84800)
    try:
        m.fiyat_geldi("EURGBP"); hata = None
    except Exception as e:
        hata = e
    kontrol("K3: kur eksikliği fiyat_geldi'yi düşürmez", hata is None, hata)
    kontrol("K3: B hesabının zarar kesi yine işler", pb["id"] not in m.pozisyonlar)
    kontrol("K1: A'nın pozisyonu kur gelene kadar bekler (kaybolmaz)", pa["id"] in m.pozisyonlar)
    p.kurlar[("GBP", "USD")] = 1.27; p.kurlar[("EUR", "USD")] = 1.08
    m.fiyat_geldi("EURGBP")
    kontrol("K1: kur gelince A da kapanır", pa["id"] not in m.pozisyonlar)


def test_d_k2_kur_yokken_emir_iptal_edilmez():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", para="USD", maliyet=SIFIR)
    p.ayarla("EURGBP", 0.85000, 0.85000)
    e, _ = m.emir_ver(h["id"], "EURGBP", EURGBP, "al", "limit", 0.1, fiyat=0.84900)
    p.ayarla("EURGBP", 0.84890, 0.84890)
    ol = m.fiyat_geldi("EURGBP")
    kontrol("K2: kur yokken tetiklenen limit emir silinmez", e["id"] in m.emirler, [o.get("mesaj") for o in ol])
    p.kurlar[("GBP", "USD")] = 1.27; p.kurlar[("EUR", "USD")] = 1.08
    m.fiyat_geldi("EURGBP")
    kontrol("K2: kur gelince emir dolar", e["id"] not in m.emirler and any(x["sembol"] == "EURGBP" for x in m.pozisyonlar.values()))


def test_d_k15_usd_disi_hesapta_kripto():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="EUR", para="EUR", maliyet=SIFIR)
    p.ayarla("BTCUSDT", 50000.0, 50000.0)
    p.kurlar[("EUR", "USD")] = 1.10
    try:
        poz, _ = m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.01); hata = None
    except Hata as e:
        poz, hata = None, e
    kontrol("K15: EUR hesapta BTCUSDT alışı açılır (USDT = USD, USD → EUR kuru)", poz is not None, hata)
    if poz:
        p.ayarla("BTCUSDT", 51000.0, 51000.0)
        kar = m.ozet(h["id"])["pozisyonlar"][poz["id"]]["kar"]
        kontrol("K15: 0,01 BTC × 1000 USDT = 10 USD = 9,09 EUR", yakin(kar, 10 / 1.10, 1e-3), kar)


def test_d_k8_telafide_canli_fiyat_kullanilmaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1)
    p.ayarla("EURUSD", 1.20000, 1.20000)  # "bugünün" fiyatı (gelecek)
    t0 = p.t + 10 * DK
    m.telafi_basla({"EURUSD": [mum(t0 - DK, 1.1, 1.1, 1.1, 1.1005), mum(t0, 1.1, 1.1, 1.1, 1.1)]}, bas=t0)
    f = m.fiyat(h, "EURUSD", EURUSD)
    m.telafi_adim(); m.telafi_bitir()
    kontrol("K8: telafinin başında fiyat, telafiden önceki son mumdan (canlıdan değil)", f is not None and yakin(f[0], 1.1005), f)


def test_d_k12_pozisyon_acilmadan_onceki_dip_kapatmaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    t0 = (p.t // DK + 1) * DK
    p.t = t0 + 30000
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09000)
    # Aynı dakikanın mumu: 20. saniyede (pozisyondan önce) dip 1.08
    m.telafi({"EURUSD": [mum(t0, 1.1, 1.1, 1.08, 1.1, 0.0)]})
    kontrol("K12: pozisyon açılmadan önceki dip zarar kesi tetiklemez", poz["id"] in m.pozisyonlar)


def test_d_k4_k19_fonlama_ve_swap_sayaclari():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="V", maliyet=SIFIR)
    sinir = SALI + 8 * 3600000
    p.t = sinir - 30000
    p.ayarla("BTCUSDT.P", 50000.0, 50000.0)
    poz, _ = m.emir_ver(h["id"], "BTCUSDT.P", BTC_VADELI, "al", "piyasa", 0.1)
    p.t = sinir + 1000; m.zaman_gecti()  # oran henüz yok
    kontrol("K4: oran yokken fonlama dönemi atlanmaz", m.pozisyonlar[poz["id"]]["sonFonlama"] < sinir)
    p.fon["BTCUSDT.P"] = 0.0001
    p.t = sinir + 60000; m.zaman_gecti()
    kontrol("K4: oran gelince o dönemin fonlaması alınır (−0,5 USD)", yakin(m.pozisyonlar[poz["id"]]["swap"], -0.5), m.pozisyonlar[poz["id"]]["swap"])
    s = m.hesap_olustur(ad="SwapKapali", maliyet=SIFIR, swap=False)
    p.t = SALI + 10 * 3600000
    p.ayarla("EURUSD", 1.10000, 1.10010)
    u, _ = m.emir_ver(s["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.t = SALI + 21 * GUN + 60000; m.zaman_gecti()
    m.hesap_guncelle(s["id"], {"swap": True})
    p.t += 1000; m.zaman_gecti()
    kontrol("K19: swap kapalıyken geçen 21 gece açılınca bir anda kesilmez", m.pozisyonlar[u["id"]]["swap"] == 0, m.pozisyonlar[u["id"]]["swap"])


def test_d_k5_sifirlamada_gecersiz_baslangic():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", baslangic=5000)
    for d in ("0", "-5", "abc", "nan", "inf"):
        kontrol(f"K5: '{d}' reddedilir", hata_verir(lambda: m.hesap_sifirla(h["id"], d)))
    kontrol("K5: reddedilen değer bellekte kalmaz", m.hesaplar[h["id"]]["baslangic"] == 5000.0)
    m.hesap_sifirla(h["id"], "7500")
    kontrol("K5: geçerli değer atanır", m.hesaplar[h["id"]]["bakiye"] == 7500.0)


def test_d_k10_ters_cevir_yarim_kalmaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", baslangic=1500, maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.ayarla("EURUSD", 1.09000, 1.09000)  # −1000: kapanınca varlık 500, ters 1 lot için 1090 gerekir
    kontrol("K10: marjin yetmiyorsa ters çevirme reddedilir", hata_verir(lambda: m.pozisyon_cevir(poz["id"])))
    kontrol("K10: reddedilince pozisyon kapanmaz", poz["id"] in m.pozisyonlar and m.hesaplar[h["id"]]["bakiye"] == 1500.0)


def test_d_k23_bayat_fiyatla_marjin():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    m.fiyat_geldi("EURUSD")
    p.f.pop("EURUSD")  # fiyat kesildi (hafta sonu, MT5 kopuk)
    d = m._hesap_durumu(h)
    kontrol("K23: fiyatı kesilen pozisyonun marjini son bilinen fiyatla sayılır", not d["eksik"] and d["kullanilan"] > 0 and d["seviye"] is not None, d)


def test_d_k24_k26_kademeli_kar_al():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.05, tplar=[{"fiyat": 1.10100, "oran": 50}, {"fiyat": 1.10200, "oran": 50}])
    p.ayarla("EURUSD", 1.10150, 1.10150); m.fiyat_geldi("EURUSD")
    p.ayarla("EURUSD", 1.10250, 1.10250); m.fiyat_geldi("EURUSD")
    kontrol("K26: %50 + %50 kademeden sonra 0,01 lot açık kalmaz", poz["id"] not in m.pozisyonlar, m.pozisyonlar.get(poz["id"], {}).get("miktar"))
    nedenler = sorted(i["neden"] for i in m.gecmis(h["id"]))
    kontrol("K24: kademeler günlükte tp1 ve tp2", nedenler == ["tp1", "tp2"], nedenler)


def test_d_k25_ilk_risk():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    t, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0, takip={"mesafe": 0.001})
    kontrol("K25: yalnız takip eden stopla açılan işlemin ilk riski var (100 USD)", yakin(m.pozisyonlar[t["id"]].get("ilkRisk"), 100.0, 1e-6), m.pozisyonlar[t["id"]].get("ilkRisk"))
    s, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.ayarla("EURUSD", 1.10500, 1.10500)
    m.pozisyon_degistir(s["id"], sl=1.10200)  # kâr tarafına sonradan konan zarar kes
    kontrol("K25: kâr tarafındaki sonradan zarar kes ilk risk sayılmaz", not m.pozisyonlar[s["id"]].get("ilkRisk"))


def test_d_k27_dusus_bakiye_varlik_karismaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=maliyet(forex={"komisyon": 2.5}))
    p.ayarla("EURUSD", 1.10000, 1.10000)
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.ayarla("EURUSD", 1.10800, 1.10800)
    m.varlik_kaydet()
    m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)  # açık pozisyon varken 2,5 komisyon
    dd = m.istatistik(h["id"])["genel"]["enBuyukDusus"]["para"]
    kontrol("K27: komisyon yüzünden 800 $'lık sahte düşüş görünmez", dd < 10, dd)


def test_d_k28_suresi_dolan_emir_mum_icinde_dolmaz():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    t0 = SALI + 10 * 3600000; p.t = t0
    tek = m.hesap_olustur(ad="T", tur="tekrar", maliyet=SIFIR)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0, 1.1, 1.1, 1.1, 1.1)], DK, spread=0.0)
    e, _ = m.emir_ver(tek["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09500, sure="tarih", bitis=t0 + DK + 10000)
    m.tekrar_mumlar(tek["id"], "EURUSD", EURUSD, [mum(t0 + DK, 1.1, 1.1, 1.09, 1.1)], DK)
    kontrol("K28: süresi mumun içinde dolan emir sonradan dolmaz", not any(x["hesap"] == tek["id"] for x in m.pozisyonlar.values()))


def test_d_k30_kotumser_yol_spread():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("BTCUSDT", 1000.0, 1000.0)
    poz, _ = m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 1.0, sl=990.0, tp=1005.0)
    t = (p.t // DK + 1) * DK
    # Düşen mum: varsayılan yol O→H→L→C. Dip 990,5 ama bid = 990,5 − 1 (yarım spread) = 989,5: zarar kes de bu mumda
    m.telafi({"BTCUSDT": [mum(t, 1000.0, 1010.0, 990.5, 995.0, 2.0)]})
    nedenler = [i["neden"] for i in m.gecmis(h["id"])]
    kontrol("K30: kötümser modda spread'le değen zarar kes önce sayılır", nedenler == ["sl"], nedenler)


def test_d_k16_k7_tekrar():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    t0 = SALI + 10 * 3600000; p.t = t0
    tek = m.hesap_olustur(ad="T", tur="tekrar", maliyet=SIFIR)
    GBPUSD = {**EURUSD, "karPara": "USD", "marjinPara": "GBP", "tabanPara": "GBP"}
    m.tekrar_mumlar(tek["id"], "GBPUSD", GBPUSD, [mum(t0, 1.25, 1.25, 1.25, 1.25)], DK, spread=0.0)
    p.kurlar[("GBP", "USD")] = 1.40  # bugünün canlı kuru
    with m._baglam(tek["id"]):
        k = m.kur("GBP", "USD")
    kontrol("K7: tekrar hesabında kur tekrarın kendi fiyatından", yakin(k, 1.25), k)
    m.tekrar_mumlar(tek["id"], "GBPUSD", GBPUSD, [mum(t0 + 5 * DK, 1.25, 1.25, 1.25, 1.25)], DK)
    m.tekrar_mumlar(tek["id"], "EURGBP", EURGBP, [mum(t0 + 2 * DK, 0.85, 0.85, 0.85, 0.85), mum(t0 + 3 * DK, 0.85, 0.85, 0.85, 0.85)], DK, spread=0.0)
    kontrol("K16: geride kalan grafiğin atlanan mumları sayılır", m.son_atlanan == 2, m.son_atlanan)



def test_d_k22_k20_cfd_kisayolu_ve_fonlama_araligi():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    JP225 = {"kaynak": "mt5", "sinif": "endeks", "hesapModu": 2, "sozlesme": 1.0, "min": 0.1, "adim": 0.1, "tick": 1.0, "ondalik": 0, "karPara": "JPY", "marjinPara": "USD", "birim": "lot"}
    p.kurlar[("USD", "JPY")] = 150.0
    p.ayarla("JP225", 38000.0, 38000.0)
    poz, _ = m.emir_ver(h["id"], "JP225", JP225, "al", "piyasa", 1.0)
    p.ayarla("JP225", 38100.0, 38100.0)
    kar = m.ozet(h["id"])["pozisyonlar"][poz["id"]]["kar"]
    kontrol("K22: JPY kârlı endeks CFD'sinde 100 puan = 100 JPY = 0,67 USD (fiyata bölünmez)", yakin(kar, 100 / 150, 1e-2), kar)
    class Dort(SwapPiyasa):
        def fonlama_araligi(self, s): return 4 * 3600000
    q = Dort(); m2 = Motor(":memory:", q)
    h2 = m2.hesap_olustur(ad="V", maliyet=SIFIR)
    q.t = SALI + 4 * 3600000 - 30000; q.ayarla("BTCUSDT.P", 50000.0, 50000.0); q.fon["BTCUSDT.P"] = 0.0001
    v, _ = m2.emir_ver(h2["id"], "BTCUSDT.P", BTC_VADELI, "al", "piyasa", 0.1)
    q.t = SALI + 4 * 3600000 + 60000; m2.zaman_gecti()
    kontrol("K20: 4 saatlik sözleşmede 04:00 fonlaması alınır", yakin(m2.pozisyonlar[v["id"]]["swap"], -0.5), m2.pozisyonlar[v["id"]]["swap"])

# ---------- 20 Ara 2026 düzeltmelerinin incelemesi (inceleme-2026-12-20.md): Y1, O2–O5 ----------
def test_e_y1_bayat_pozisyonla_stop_out_cokmez():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", baslangic=5000, maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000); p.ayarla("BTCUSDT", 50000.0, 50000.0)
    eu, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    bt, _ = m.emir_ver(h["id"], "BTCUSDT", BTC_SPOT, "al", "piyasa", 0.05)
    p.ayarla("EURUSD", 1.07500, 1.07500); m.fiyat_geldi("EURUSD")   # cuma: −2500
    p.f.pop("EURUSD")                                                 # hafta sonu: bayat
    p.ayarla("BTCUSDT", 10000.0, 10000.0)                             # −2000: seviye stop out'un altında
    try:
        ol = m.fiyat_geldi("BTCUSDT") + m.zaman_gecti(); hata = None
    except Exception as e:
        ol, hata = [], e
    kontrol("Y1: bayat pozisyon en çok zarardayken stop out çökmez", hata is None, repr(hata))
    kontrol("Y1: stop out fiyatı olan pozisyonu kapatır (BTC)", bt["id"] not in m.pozisyonlar, [o.get("mesaj") for o in ol])
    kontrol("Y1: bayat pozisyon kapatılmaz", eu["id"] in m.pozisyonlar)


def test_e_y1_yalniz_bayat_pozisyon_uyari():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", baslangic=1200, maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    eu, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 1.0)
    p.ayarla("EURUSD", 1.09400, 1.09400); m.fiyat_geldi("EURUSD")   # −600: seviye ~%55
    p.f.pop("EURUSD"); m.hesaplar[h["id"]]["stopOut"] = 80.0          # bayat ve stop out'un altında
    try:
        ol = m.zaman_gecti(); hata = None
    except Exception as e:
        ol, hata = [], e
    kontrol("Y1: kapatılacak canlı pozisyon yoksa çökmez", hata is None, repr(hata))
    kontrol("Y1: bunun yerine uyarı verir, pozisyon açık kalır", eu["id"] in m.pozisyonlar and any(o["tip"] == "marjinCagrisi" for o in ol), ol)


def test_e_o3_kur_eksikken_kademe_kaybolmaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", para="USD", maliyet=SIFIR)
    p.ayarla("EURGBP", 0.85000, 0.85000)
    p.kurlar[("GBP", "USD")] = 1.27; p.kurlar[("EUR", "USD")] = 1.08
    poz, _ = m.emir_ver(h["id"], "EURGBP", EURGBP, "al", "piyasa", 0.10, tplar=[{"fiyat": 0.85100, "oran": 50}, {"fiyat": 0.85200, "oran": 50}])
    p.kurlar.clear()
    p.ayarla("EURGBP", 0.85150, 0.85150); m.fiyat_geldi("EURGBP")
    kontrol("O3: kur yokken kademe listeden düşmez", len(m.pozisyonlar[poz["id"]]["tplar"]) == 2, m.pozisyonlar[poz["id"]]["tplar"])
    p.kurlar[("GBP", "USD")] = 1.27; p.kurlar[("EUR", "USD")] = 1.08
    m.fiyat_geldi("EURGBP")
    pp = m.pozisyonlar.get(poz["id"]) or {}
    kontrol("O3: kur gelince 1. kademe kapanır (0,05 kalır)", yakin(pp.get("miktar"), 0.05) and len(pp.get("tplar", [])) == 1, pp.get("miktar"))
    kontrol("O3: günlükte tp1", [i["neden"] for i in m.gecmis(h["id"])] == ["tp1"])


def test_e_o5_ilk_mumun_dibi_kapatmaz():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    t0 = (p.t // DK + 1) * DK
    p.t = t0 + 30000
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09000)
    # Düşen mum: yol O→H→L→C, dip 40. saniyeye konuyor; pozisyon 30. saniyede açıldı, dip ne zaman oldu bilinmez
    m.telafi({"EURUSD": [mum(t0, 1.1010, 1.1010, 1.0800, 1.1000, 0.0)]})
    kontrol("O5: açıldığı dakikanın dibi pozisyonu kapatmaz", poz["id"] in m.pozisyonlar, [(i["neden"], i["cikis"]) for i in m.gecmis(h["id"])])
    m.telafi({"EURUSD": [mum(t0 + DK, 1.1000, 1.1000, 1.0850, 1.0900, 0.0)]})
    kontrol("O5: sonraki dakikanın dibi yine kapatır", poz["id"] not in m.pozisyonlar)


def test_e_o4_telafi_sirasindaki_tikler():
    m, p = yeni_motor()
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    p.ayarla("EURUSD", 1.10000, 1.10000)
    poz, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "piyasa", 0.1, sl=1.09000)
    t = p.t
    m.telafi_bekliyor = True
    kontrol("O4: telafi beklerken canlı fiyat işlenmez", not m.fiyat_geldi("EURUSD"))
    ol = m.tikleri_oynat([(t + 5000, "EURUSD", 1.0950, 1.0950), (t + 9000, "EURUSD", 1.0890, 1.0890), (t + 12000, "EURUSD", 1.1000, 1.1000)])
    m.telafi_bekliyor = False
    isl = m.gecmis(h["id"])
    kontrol("O4: telafi sürerken değip dönen zarar kes, kuyruktaki tiklerden kapanır", poz["id"] not in m.pozisyonlar and len(isl) == 1, ol)
    if isl:
        kontrol("O4: kapanış anı tikin geliş anı, çevrimdışı değil", isl[0]["kapanis"] == t + 9000 and not isl[0].get("cevrimdisi"), isl[0])
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09000)
    m.tikleri_oynat([(e["zaman"] - 1000, "EURUSD", 1.0850, 1.0850)])
    kontrol("O4: emirden önce gelen tik emri doldurmaz", e["id"] in m.emirler)


def test_e_o2_uykuda_suresi_dolan_emir_telafide_dolar():
    p = SwapPiyasa(); m = Motor(":memory:", p)
    h = m.hesap_olustur(ad="A", maliyet=SIFIR)
    t0 = SALI + 1 * 3600000; p.t = t0
    p.ayarla("EURUSD", 1.10000, 1.10000)
    e, _ = m.emir_ver(h["id"], "EURUSD", EURUSD, "al", "limit", 0.1, fiyat=1.09500, sure="tarih", bitis=t0 + 3 * 3600000)
    p.t = t0 + 7 * 3600000
    m.telafi_bekleyen.add("EURUSD")   # uyku algılandı, sembol telafi bekliyor
    m.zaman_gecti()
    kontrol("O2: telafi bekleyen sembolün emri canlı saatle iptal edilmez", e["id"] in m.emirler)
    mumlar = {"EURUSD": [mum(t0 + i * DK, 1.1, 1.1, 1.1, 1.1) for i in range(1, 60)] + [mum(t0 + 60 * DK, 1.1, 1.1, 1.0940, 1.0960)]}
    m.telafi(mumlar, bas=t0)
    m.telafi_bekleyen.discard("EURUSD")
    kontrol("O2: emir 02:00'de, süresi dolmadan dolar", any(x["hesap"] == h["id"] for x in m.pozisyonlar.values()))
    m.zaman_gecti()
    kontrol("O2: telafiden sonra süre denetimi yine çalışır", not any(x["hesap"] == h["id"] for x in m.emirler.values()))


def test_emir_gonderme_yok():
    """Sunucu kodunda emir gönderen hiçbir MT5 ya da Binance çağrısı olmamalı."""
    yasak = [r"order_send", r"\border_check\b", r"/api/v3/order", r"/fapi/v1/order", r"/sapi/", r"positions_close"]
    for f in (KOK / "sunucu").glob("*.py"):
        metin = f.read_text(encoding="utf-8")
        for y in yasak:
            kontrol(f"{f.name} içinde '{y}' yok", not re.search(y, metin))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for ad, f in list(globals().items()):
        if ad.startswith("test_") and callable(f):
            print(ad)
            f()
    print(f"\n{basarili} başarılı, {basarisiz} başarısız")
    sys.exit(1 if basarisiz else 0)
