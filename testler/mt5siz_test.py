"""MT5 olmadan çalışma testi. Çalıştır:  python -I testler/mt5siz_test.py

MetaTrader5 paketi yokken ve terminale bağlanılamazken MT5 kaynağı takılmadan "yok" durumuna geçmeli;
mum istekleri beklemeden boş dönmeli, sunucu yalnızca Binance ile açılabilmeli. Gerçek MT5'e dokunmaz.
"""
import os, subprocess, sys, time
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
basarili = basarisiz = 0


def kontrol(ad, kosul, ayrinti=""):
    global basarili, basarisiz
    if kosul:
        basarili += 1
    else:
        basarisiz += 1
        print(f"  ✗ {ad} {ayrinti}")


ALT = r'''
import sys, time, json
sys.path.insert(0, "sunucu")
import mt5_kaynak as k
sonuc = {"paket": k.PAKET}
if sys.argv[1] == "terminal":  # paket var ama terminale bağlanılamıyor gibi
    k.mt5 = k._PaketYok(); k.PAKET = True
# Gerçek terminale asla dokunma: süreç listesi boş, terminal başlatma sahte (bu test MT5'i gizli açıyordu)
k.mt5_pencere.surecler = lambda: []
k.mt5_pencere.gizli_baslat = lambda *a, **kw: None
m = k.MT5(["EURUSD"])
b = time.time(); sonuc["baglan"] = m.baglan(); sonuc["neden"] = m.neden
sonuc["mumlar"] = m.mumlar("EURUSD", "1h", None, 10); sonuc["sure"] = time.time() - b
b = time.time(); sonuc["tickler"] = m.tickler(); sonuc["katalog"] = m.katalog(); sonuc["ozellik"] = m.sembol_ozellik("EURUSD")
sonuc["kur"] = m.kur("EUR", "USD"); sonuc["sure2"] = time.time() - b
print(json.dumps(sonuc))
'''


def calistir(kip, ortam):
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", ALT, kip], cwd=KOK, capture_output=True, text=True, encoding="utf-8", env={**os.environ, **ortam}, timeout=60)
    import json
    son = [x for x in r.stdout.splitlines() if x.startswith("{")]
    return json.loads(son[-1]) if son else {"hata": r.stdout + r.stderr}


def test_paket_yok():
    s = calistir("paket", {"GRAFIK_MT5_YOK": "1"})
    kontrol("paket yok sayılır", s.get("paket") is False, s)
    kontrol("bağlanmaz, neden 'paket'", s.get("baglan") is False and s.get("neden") == "paket", s)
    kontrol("mum isteği beklemeden boş döner", s.get("mumlar") is None and s.get("sure", 9) < 0.5, s)
    kontrol("tick, katalog, özellik, kur boş ve hızlı", s.get("tickler") == [] and s.get("ozellik") is None and s.get("kur") is None and s.get("sure2", 9) < 0.5, s)


def test_terminal_yok():
    s = calistir("terminal", {})
    kontrol("terminale bağlanamaz, neden 'terminal'", s.get("baglan") is False and s.get("neden") == "terminal", s)
    kontrol("mum isteği beklemeden boş döner (yeniden deneme 20 sn sonra)", s.get("mumlar") is None and s.get("sure", 9) < 3, s)
    kontrol("sonraki çağrılar hızlı", s.get("sure2", 9) < 0.5, s)


def test_sunucu_mt5siz_acilir():
    """Sunucu modülü paket yokken içe aktarılabilmeli (yalnızca kripto)."""
    kod = "import sys; sys.path.insert(0, 'sunucu'); import sunucu; print('TAMAM', sunucu.kaynak_mt5.neden, sunucu.mt5_yok_yazisi()[:20])"
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", kod], cwd=KOK, capture_output=True, text=True, encoding="utf-8", env={**os.environ, "GRAFIK_MT5_YOK": "1", "GRAFIK_PORT": "8799"}, timeout=60)
    kontrol("sunucu MetaTrader5 paketi olmadan içe aktarılır", "TAMAM" in r.stdout, r.stdout[-300:] + r.stderr[-500:])


def test_gecmisin_basi():
    """Geçmişin başından eski bir tarih istenince MT5 geçmişin İLK mumlarını verir (boş dönmez). Bunlar istenen tarihten
    sonradır ve atılmalı; yoksa grafik aynı mumu başa sonsuz kez ekler (aylık NAS100'de görülen düz mum dizisi)."""
    kod = r'''
import sys, json
sys.path.insert(0, "sunucu")
import mt5_kaynak as k
class Sahte(k._PaketYok):
    def copy_rates_from(self, kod, tf, tarih, n):  # geçmiş 2022'de başlıyor: ne istenirse istensin ilk iki mum
        return [{"time": 1656633600, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "tick_volume": 1},
                {"time": 1659312000, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "tick_volume": 1}]
k.mt5 = Sahte()
m = k.MT5([]); m._saglam = lambda: True
print(json.dumps({"eski": m.mumlar("X", "1M", 900000000, 10), "arada": len(m.mumlar("X", "1M", 1659000000, 10))}))
'''
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", kod], cwd=KOK, capture_output=True, text=True, encoding="utf-8", env={**os.environ, "GRAFIK_MT5_YOK": "1"}, timeout=60)
    import json
    son = [x for x in r.stdout.splitlines() if x.startswith("{")]
    s = json.loads(son[-1]) if son else {"hata": r.stdout + r.stderr}
    kontrol("geçmişin başından eskisi istenince boş liste", s.get("eski") == [], s)
    kontrol("istenen tarihten sonraki mumlar atılır, öncekiler kalır", s.get("arada") == 1, s)


def test_kapatilan_terminal_yeniden_acilmaz():
    """Kullanıcı MT5'i kapatırsa Kandil onu yeniden başlatmamalı (2 Ara'da görülen: kapattıkça 2 sn sonra açılıyordu).
    Terminal yalnızca açılışta ve pencere yeniden açılınca (uyan) başlatılabilir; kullanıcı kendisi açarsa ona bağlanılır."""
    kod = r'''
import sys, json
sys.path.insert(0, "sunucu")
import mt5_kaynak as k
kayit = {"initialize": 0, "baslat": 0, "kapatilan": []}
kutuphane_acar = [False]
class Sahte(k._PaketYok):
    def initialize(self, *a, **kw):
        kayit["initialize"] += 1
        if kutuphane_acar[0]:  # kütüphane, kapanmakta olan terminal yerine kendisi yenisini (görünür) açıyor
            surec[0] = surec[0] + [(444, "C:/MT5/terminal64.exe")]
        return True
    def terminal_info(self):
        return None
k.mt5 = Sahte(); k.PAKET = True
surec = [[(111, "C:/MT5/terminal64.exe")]]
k.mt5_pencere.surecler = lambda: surec[0]
k.mt5_pencere.gizli_baslat = lambda yol, bekle=30: kayit.__setitem__("baslat", kayit["baslat"] + 1) or 222
k.mt5_pencere.kapat = lambda pid: kayit["kapatilan"].append(pid) or True
k.mt5_pencere.ana_pencere = lambda pid: None
m = k.MT5([]); m.saati_bul = lambda: None; m._yolu_kaydet = lambda: None
s = {"ilk": m.baglan(), "baslatabilir_sonra": m.baslatabilir}
surec[0] = []                       # kullanıcı MT5'i kapattı
s["kapaninca"] = m._saglam(); s["bekliyor"] = m._sonraki > 0 and m.neden is None   # kopunca önce birkaç sn beklenir
m._sonraki = 0; s["kapaninca2"] = m._saglam(); s["neden"] = m.neden; s["baslat"] = kayit["baslat"]; s["init"] = kayit["initialize"]
m._sonraki = 0; s["tekrar"] = m._saglam(); s["baslat2"] = kayit["baslat"]
surec[0] = [(333, "C:/MT5/terminal64.exe")]   # kullanıcı MT5'i kendisi açtı
m._sonraki = 0; s["kullanici_acinca"] = m._saglam(); s["baslat3"] = kayit["baslat"]
# Bağlıyken terminal kapanıyor ama süreç hâlâ listede; o anda bağlanılırsa kütüphane yenisini açar → hemen kapatılmalı
m.bagli = False; m._sonraki = 0; kutuphane_acar[0] = True
s["kutuphane"] = m.baglan(); s["kapatilan"] = kayit["kapatilan"]; s["neden2"] = m.neden; kutuphane_acar[0] = False
m.uyku = True; surec[0] = []; s["uyan"] = m.uyan(); s["baslat4"] = kayit["baslat"]   # pencere yeniden açıldı
print(json.dumps(s))
'''
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", kod], cwd=KOK, capture_output=True, text=True, encoding="utf-8", env={**os.environ, "GRAFIK_MT5_YOK": "1"}, timeout=60)
    import json
    son = [x for x in r.stdout.splitlines() if x.startswith("{")]
    s = json.loads(son[-1]) if son else {"hata": r.stdout + r.stderr}
    kontrol("açılışta bağlanır, sonra başlatma izni kalkar", s.get("ilk") is True and s.get("baslatabilir_sonra") is False, s)
    kontrol("bağlantı kopunca önce beklenir (kapanan süreç geçsin)", s.get("kapaninca") is False and s.get("bekliyor") is True, s)
    kontrol("kullanıcı kapatınca yeniden başlatılmaz, neden 'kapali'", s.get("kapaninca2") is False and s.get("neden") == "kapali" and s.get("baslat") == 0 and s.get("init") == 1, s)
    kontrol("sonraki denemelerde de başlatılmaz", s.get("tekrar") is False and s.get("baslat2") == 0, s)
    kontrol("kullanıcı MT5'i açınca ona bağlanır (başlatmadan)", s.get("kullanici_acinca") is True and s.get("baslat3") == 0, s)
    kontrol("kütüphanenin kendiliğinden açtığı terminal hemen kapatılır", s.get("kutuphane") is False and s.get("kapatilan") == [444] and s.get("neden2") == "kapali", s)
    kontrol("pencere yeniden açılınca (uyan) terminal gizli başlatılabilir", s.get("uyan") is True and s.get("baslat4") == 1, s)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for ad, f in list(globals().items()):
        if ad.startswith("test_") and callable(f):
            print(ad)
            f()
    print(f"\n{basarili} başarılı, {basarisiz} başarısız")
    sys.exit(1 if basarisiz else 0)
