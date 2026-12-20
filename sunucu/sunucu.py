"""Kandil programının sunucusu: MT5 + Binance verisini tarayıcıya verir, ayarları ve listeyi saklar.

Çalıştır:  python -I -u sunucu/sunucu.py   ->  http://localhost:8765
Yalnızca okuma yapar, hiçbir yere emir göndermez.
"""
import asyncio, base64, json, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
# python -I kullanıcı site-packages klasörünü de kapatır. Microsoft Store ve "tüm kullanıcılar" Python'unda pip paketleri
# oraya kurduğu için aiohttp bulunamıyor, program hiç açılmıyordu (L1). Betik klasörü ve ortam değişkenleri yine yok sayılır.
import site
try:
    _kullanici = site.getusersitepackages()
    if _kullanici and os.path.isdir(_kullanici) and _kullanici not in sys.path:
        site.addsitedir(_kullanici)
except Exception:
    pass
from aiohttp import web, ClientSession, ClientTimeout, WSMsgType
from semboller import Kayit, ZAMAN_DILIMLERI, tanim, kod_bul, ad_dizini, katalog_adlari, standart_ad
from dosya import json_oku, json_yaz
from mt5_kaynak import MT5, SAAT, utc2srv, srv2utc
import binance_kaynak as binance
from akis import AkisYoneticisi
import sanal
import guncelleyici
from surum import SURUM

PIYASA_ADI = {"binance": "spot", "vadeli": "vadeli"}  # bizim kaynak adı -> Binance piyasası

KOK = Path(__file__).resolve().parent.parent
WEB = KOK / "web"
VERI = KOK / "veri"
VERI.mkdir(exist_ok=True)  # temiz kurulumda yok (git'e girmez); veritabanı ve ayarlar burada
DURUM_DOSYASI = VERI / "durum.json"
GOSTERGE = KOK / "gostergeler"
GORSEL = VERI / "sanal_goruntuler"  # günlük için grafik görüntüleri (git'e girmez)
GOSTERGE_ADI = re.compile(r"^benim/[\w\-çğıöşüÇĞİÖŞÜ ]{1,80}\.(js|pine)$")
PORT = int(os.environ.get("GRAFIK_PORT", 8765))

kayit = Kayit(VERI / "semboller.json")
# Okunamayan ayar dosyaları için kullanıcıya gösterilecek uyarılar (/api/durum ile bir kez gönderilir)
DOSYA_UYARILARI = [kayit.uyari] if kayit.uyari else []
HAVUZ = ThreadPoolExecutor(max_workers=1)  # MT5 çağrıları tek iş parçacığında, sırayla
kaynak_mt5 = MT5([])

durum = {}            # ad -> {"p","b","a","t","onceki"}
degisen = {}          # ad -> o aradaki hacim
degisen_ab = {}       # ad -> o aradaki agresif alım hacmi (yalnızca Binance)
akislar = AkisYoneticisi()  # order flow (footprint) işlem akışları, yalnızca bellekte
istemciler = {}       # ws -> izlediği ek semboller
bos_kalma = {"zaman": time.time()}  # açık Kandil penceresi kalmadığı an (MT5'i uyutmak için)
UYKU_BEKLEME = int(os.environ.get("GRAFIK_UYKU_SN", 60))  # sn: son pencere kapandıktan sonra MT5 bu kadar bekleyip kapanır (F5 için pay)
aktif = set()         # canlı izlenen semboller (liste + açık grafikler)
katalog_onbellek = {"zaman": 0, "veri": []}
arka_gorevler = {}  # binance akışı gibi yeniden başlatılan görevler
mt5_ilk = {"bitti": False}  # açılıştaki ilk MT5 bağlantısı (arka planda) tamamlandı mı
UYG = {}  # aiohttp uygulaması (fiyat kancasından görev başlatmak için)


# ---------- Sanal işlem (paper trading): yalnızca sanal, hiçbir yere emir gitmez ----------
kur_onbellek = {}     # (para, hedef) -> kur; arka planda MT5'ten tazelenir
fonlama_onbellek = {}  # vadeli sembol adı -> son fonlama oranı (Binance premiumIndex)
fonlama_araliklari = {}  # Binance vadeli kodu -> fonlama aralığı (ms); listede olmayan 8 saat (fundingInfo)
ozellik_onbellek = {}  # sembol adı -> (zaman, sözleşme bilgisi)


BAYAT_MS = 10 * 60000  # bu kadar eski fiyatla sanal emir dolmaz (hafta sonu, MT5 kopuk)


class SanalPiyasa:
    """Motorun fiyat, kur ve saat kaynağı: sunucunun canlı fiyatları."""
    def fiyat(self, ad):
        d = durum.get(ad)
        if not d:
            return None
        # Fiyatın yaşı: tik zamanı (MT5 ve Binance işlemi), yoksa alındığı an. Bayat fiyat yok sayılır; yoksa cumartesi
        # açılan piyasa emri cuma kapanışından doluyordu ve "piyasa kapalı" denetimi hiç tetiklenmiyordu (K14)
        yas = d.get("t") or d.get("z")
        if yas and time.time() * 1000 - yas > BAYAT_MS:
            return None
        if kayit.tanimlar.get(ad, {}).get("kaynak") == "mt5" and not kaynak_mt5.bagli:
            return None
        b, a = d.get("b") or d.get("p"), d.get("a") or d.get("p")
        return (b, a) if b and a else None

    def kur(self, para, hedef):
        return kur_onbellek.get((para, hedef))

    def simdi(self):
        return int(time.time() * 1000)

    # Kurumun (MT5) sunucu günü: swap gece yarısı bu saatle işlenir (MetaQuotes: New York + 7 = 00:00)
    def sunucu_gunu(self, ms):
        return utc2srv(ms // 1000) // 86400

    def gun_sonu(self, ms):
        return srv2utc((self.sunucu_gunu(ms) + 1) * 86400) * 1000

    def fonlama(self, ad):
        return fonlama_onbellek.get(ad)

    def fonlama_araligi(self, ad):
        t = kayit.tanimlar.get(ad)
        return fonlama_araliklari.get(t["kod"]) if t else None


motor = sanal.Motor(VERI / "sanal.db", SanalPiyasa())
# Sunucu kapalıyken geçen süre: telafi bitene kadar canlı fiyat ve emir değişikliği işlenmez
TELAFI = {"aralik": motor.telafi_araligi(), "ozet": None}
motor.telafi_bekliyor = TELAFI["aralik"] is not None


async def m5(f, *a):
    return await asyncio.get_running_loop().run_in_executor(HAVUZ, f, *a)


def guncelle(ad, hacim=0.0, alim=None, **alanlar):
    simdi = int(time.time() * 1000)
    durum.setdefault(ad, {}).update(alanlar, z=simdi)
    degisen[ad] = degisen.get(ad, 0.0) + hacim
    if alim is not None:
        degisen_ab[ad] = degisen_ab.get(ad, 0.0) + alim
    son = akis_son.get(ad)
    akis_son[ad] = simdi
    if ad in motor.izlenen():
        if akis_kesintisi(ad, son, simdi) or motor.telafi_bekliyor:
            # Akış kesilmişti (K13) ya da açılış telafisi sürüyor: önce aradaki süre telafi edilir. Bu fiyat kaybolmaz,
            # telafiden sonra geliş anıyla işlenir (O4)
            tik_ekle(ad, simdi)
            return
        try:
            olaylar = motor.fiyat_geldi(ad)
        except Exception as e:
            print("Sanal işlem motoru hatası:", ad, e, flush=True)
            olaylar = []
        if olaylar:
            sanal_yay(olaylar)


def sanal_yay(olaylar):
    yay({"tip": "sanal", "olaylar": olaylar})
    if UYG.get("app"):
        asyncio.ensure_future(aktifi_guncelle(UYG["app"]))  # dolan/kapanan sembol izlemeye girer ya da çıkar


def yay(mesaj):
    veri = json.dumps(mesaj, ensure_ascii=False)
    for ws in list(istemciler):
        if not ws.closed:
            asyncio.ensure_future(ws.send_str(veri))


def kod2adlar(kaynak, kod):
    """Bu kodu kullanan bütün aktif adlar (XAUUSD ve GOLD aynı koda düşebilir; fiyat ikisine de gitmeli, L26)."""
    return [ad for ad in sorted(aktif) if (t := kayit.tanimlar.get(ad)) and t["kaynak"] == kaynak and t["kod"] == kod]


def kod2ad(kaynak, kod):
    a = kod2adlar(kaynak, kod)
    return a[0] if a else None


# ---------- MT5 sembol kodlarını kuruma göre düzelt ----------
async def mt5_kodlarini_duzelt():
    """Kayıtlı MT5 sembollerinin kodu bu kurumda yoksa (başka kurum ya da hesap), aynı enstrümanın
    bu kurumdaki kodunu bulur: NAS100 → USTEC / US100.cash / NAS100m..."""
    isimler = await m5(kaynak_mt5.isimler)
    if not isimler:
        return
    dizin = ad_dizini(isimler)
    duzelen = []
    for ad, t in kayit.tanimlar.items():
        if t["kaynak"] == "mt5" and t["kod"] not in isimler:
            hisse = t.get("tur") == "hisse"
            yeni = kod_bul(ad, isimler, dizin, hisse) or kod_bul(t["kod"], isimler, dizin, hisse)
            if yeni:
                duzelen.append(f"{ad}: {t['kod']} → {yeni}")
                t["kod"] = yeni
    if duzelen:
        kayit.kaydet()
        katalog_onbellek["zaman"] = 0
        await m5(kaynak_mt5.kodlari_ayarla, [kayit.tanimlar[a]["kod"] for a in aktif if kayit.tanimlar[a]["kaynak"] == "mt5"])
        print("MT5 sembol kodları bu kuruma göre düzeltildi:", ", ".join(duzelen), flush=True)
    eksik = [ad for ad in kayit.liste if kayit.tanimlar[ad]["kaynak"] == "mt5" and kayit.tanimlar[ad]["kod"] not in isimler]
    if eksik:
        print("Bu kurumda bulunamayan semboller:", ", ".join(eksik), flush=True)


# ---------- Canlı izleme kümesi ----------
async def aktifi_guncelle(app):
    global aktif
    yeni = set(kayit.liste) | motor.izlenen()  # sanal emri/pozisyonu olanlar pencere kapalıyken de izlenir
    for ek in istemciler.values():
        yeni |= ek
    yeni = {a for a in yeni if a in kayit.tanimlar}
    if yeni == aktif:
        return
    eski = {ky: {kayit.tanimlar[a]["kod"] for a in aktif if kayit.tanimlar[a]["kaynak"] == ky} for ky in PIYASA_ADI}
    aktif = yeni
    await m5(kaynak_mt5.kodlari_ayarla, [kayit.tanimlar[a]["kod"] for a in aktif if kayit.tanimlar[a]["kaynak"] == "mt5"])
    for ky, piyasa in PIYASA_ADI.items():
        bn = {kayit.tanimlar[a]["kod"] for a in aktif if kayit.tanimlar[a]["kaynak"] == ky}
        if bn != eski[ky]:
            g = arka_gorevler.get(ky)
            if g:
                g.cancel()
            arka_gorevler[ky] = asyncio.create_task(binance.canli(app["oturum"], sorted(bn), binance_gelen(ky), piyasa)) if bn else None
    asyncio.create_task(onceki_kapanislar(app, [a for a in aktif if "onceki" not in durum.get(a, {})]))


async def yayin_dongusu():
    """Değişen fiyatları 100 ms'de bir toplu gönderir."""
    while True:
        await asyncio.sleep(0.1)
        if not degisen:
            continue
        paket = [{"s": a, "q": q, **({"qa": degisen_ab.get(a, 0.0)} if a in degisen_ab else {}), **{k: durum[a].get(k) for k in ("p", "b", "a", "t")}} for a, q in degisen.items()]
        degisen.clear(); degisen_ab.clear()
        yay({"tip": "fiyatlar", "veri": paket})


async def mt5_dongusu():
    son, onceki_bagli, onceki_neden = {}, None, None
    while True:
        try:
            for kod, bid, ask, t in await m5(kaynak_mt5.tickler):
                for ad in kod2adlar("mt5", kod):  # aynı koda düşen bütün adlar fiyat alır (L26)
                    if son.get(ad) != (t, bid, ask):
                        yeni = son.get(ad, (None,))[0] != t
                        son[ad] = (t, bid, ask)
                        guncelle(ad, 1.0 if yeni else 0.0, p=bid, b=bid, a=ask, t=t)
        except Exception as e:
            print("MT5 döngü hatası:", e, flush=True)
        if kaynak_mt5.bagli != onceki_bagli:
            if kaynak_mt5.bagli and onceki_bagli is False:  # yeniden bağlandı: hesap değişmiş olabilir
                try:
                    await mt5_kodlarini_duzelt()
                except Exception as e:
                    print("MT5 kod düzeltme hatası:", e, flush=True)
            onceki_bagli = kaynak_mt5.bagli
            yay(kaynak_mesaji())
        elif kaynak_mt5.neden != onceki_neden:  # bağlı değilken nedeni değişti (ör. "kapatıldı"): pencereler bilsin
            yay(kaynak_mesaji())
        onceki_neden = kaynak_mt5.neden
        await asyncio.sleep(0.2)


def binance_gelen(kaynak):
    def gelen(m):
        for ad in kod2adlar(kaynak, m["kod"]):  # (L26)
            if m["tip"] == "islem":
                guncelle(ad, m["q"], m["q"] if m["alici"] else 0.0, p=m["p"], t=m["t"])
            else:
                guncelle(ad, 0.0, b=m["b"], a=m["a"])
    return gelen


async def onceki_kapanislar(app, adlar):
    degisti = False
    for ad in adlar:
        t = kayit.tanimlar.get(ad)
        if not t:
            continue
        try:
            if t["kaynak"] == "mt5":
                o = await m5(kaynak_mt5.onceki_kapanis, t["kod"])
            else:
                r = await binance.mumlar(app["oturum"], t["kod"], "1d", None, 2, PIYASA_ADI[t["kaynak"]])
                o = r[-2]["c"] if r and len(r) == 2 else None
            if o is not None:
                durum.setdefault(ad, {})["onceki"] = o
                degisti = True
        except Exception as e:
            print("Önceki kapanış hatası", ad, e, flush=True)
    if degisti:
        yay({"tip": "onceki", "veri": {a: d.get("onceki") for a, d in durum.items()}})


async def onceki_dongusu(app):
    while True:
        await asyncio.sleep(300)
        try:  # MT5'te hesap değiştirildiyse saat düzenini ve kodları yeniden bul (değişmediyse hemen döner)
            if kaynak_mt5.bagli:
                await m5(kaynak_mt5.saati_bul)
                await mt5_kodlarini_duzelt()
        except Exception as e:
            print("MT5 hesap denetimi hatası:", e, flush=True)
        await onceki_kapanislar(app, list(aktif))


# ---------- Katalog (arama) ----------
async def katalog(app):
    if time.time() - katalog_onbellek["zaman"] < katalog_onbellek.get("sure", 3600) and katalog_onbellek["veri"]:
        return katalog_onbellek["veri"]
    liste, eksik = [], False
    try:
        ham = await m5(kaynak_mt5.katalog)
        adlar = katalog_adlari({x[0]: x[3] for x in ham})
        for kod, ack, ond, tur in ham:
            liste.append(tanim(adlar[kod], "mt5", kod, ond, ack, tur))
    except Exception as e:
        print("MT5 kataloğu alınamadı:", e, flush=True)
    if not liste and kaynak_mt5.neden != "paket":
        eksik = True  # MT5 geç bağlanıyor: katalog 1 saat MT5'siz kalmasın (L11)
    mt5_adlar = {x["ad"] for x in liste}
    try:
        for kod, ack, ond in await binance.katalog(app["oturum"]):
            ad = kod if kod not in mt5_adlar else kod + ".BN"
            liste.append(tanim(ad, "binance", kod, ond, ack, "kripto"))
    except Exception as e:
        print("Binance kataloğu alınamadı:", e, flush=True)
        eksik = True  # (L27)
    try:  # Vadeli: TradingView'daki gibi ".P" ekiyle (BTCUSDT.P)
        for kod, ack, ond in await binance.katalog(app["oturum"], "vadeli"):
            liste.append(tanim(kod + ".P", "vadeli", kod, ond, ack, "kripto"))
    except Exception as e:
        print("Binance vadeli kataloğu alınamadı:", e, flush=True)
        eksik = True
    katalog_onbellek.update(zaman=time.time(), veri=liste, sure=60 if eksik else 3600)  # eksikse 1 dk sonra yeniden
    return liste


def puan(t, q):
    ad, ack = t["ad"].upper(), t["aciklama"].upper()
    if ad == q: return 0
    if ad.startswith(q): return 1 + len(ad) / 100
    if q in ad: return 3 + len(ad) / 100
    if q in ack: return 5
    return None


async def api_ara(req):
    q = req.query.get("q", "").strip().upper().replace("/", "")
    tur = req.query.get("tur", "")
    liste = await katalog(req.app)
    sonuc = []
    for t in liste:
        if tur and t["tur"] != tur:
            continue
        p = puan(t, q) if q else (0 if t["ad"] in kayit.liste else 9)
        if p is not None:
            # "ADA" yazınca ADAUSDT, "EUR" yazınca EURUSD gibi ana pariteler öne gelsin; binlerce hisse arkada kalsın
            if t["kaynak"] in PIYASA_ADI:
                p += -0.6 if t["kod"] == q + "USDT" else (0 if t["kod"].endswith("USDT") else 0.5)
                if t["kaynak"] == "vadeli" and not q.endswith(".P"):
                    p += 0.3  # aynı adlı spot önce gelsin
            elif t["tur"] == "hisse":
                p += 0.4
            elif t["tur"] in ("forex", "emtia", "endeks"):
                p -= 0.2
            sonuc.append((p, t["ad"], t))
    sonuc.sort(key=lambda x: (x[0], x[1]))
    return web.json_response([{**t, "listede": t["ad"] in kayit.liste} for _, _, t in sonuc[:150]])


# ---------- HTTP ----------
def sembol_listesi():
    return [{**kayit.tanimlar[a], **durum.get(a, {})} for a in kayit.liste]


async def api_semboller(req):
    # tanimlar: listede olmayan ama grafikte ya da alarmda kullanılan sembollerin tanımı da gelsin (S1)
    return web.json_response({"semboller": sembol_listesi(), "tanimlar": kayit.tanimlar, **kayit.paket(), "zaman_dilimleri": ZAMAN_DILIMLERI, "mt5": kaynak_mt5.bagli, "mt5Neden": kaynak_mt5.neden, "mt5_saat": SAAT["aciklama"]})


async def liste_degisti(app):
    kayit.kaydet()
    await aktifi_guncelle(app)
    yay({"tip": "semboller", "semboller": sembol_listesi(), **kayit.paket()})


async def api_tanim(req):
    """Aramadan seçilen sembolü bilinenlere ekle (listeye değil). Tanımı döndür."""
    t = await req.json()
    if t.get("kaynak") not in ("mt5", "binance", "vadeli") or not t.get("kod"):
        return web.json_response({"hata": "geçersiz"}, status=400)
    t = kayit.ekle(tanim(t["ad"], t["kaynak"], t["kod"], int(t.get("ondalik", 2)), t.get("aciklama", ""), t.get("tur", "diger")))
    return web.json_response({**t, **durum.get(t["ad"], {})})


async def api_liste(req):
    """İzleme listesini (sırasıyla) değiştir."""
    v = await req.json()
    for t in v.get("yeni", []):
        kayit.ekle(tanim(t["ad"], t["kaynak"], t["kod"], int(t.get("ondalik", 2)), t.get("aciklama", ""), t.get("tur", "diger")))
    kayit.liste = v["liste"]
    await liste_degisti(req.app)
    return web.json_response({"tamam": True})


HISSE_BORSALARI = {"NASDAQ", "NYSE", "AMEX", "NYSEARCA", "BATS", "OTC", "CBOE"}
KRIPTO_BORSALARI = {"BINANCE", "BINANCEUS", "BYBIT", "OKX", "COINBASE", "KUCOIN", "BITGET", "MEXC", "GATEIO", "KRAKEN", "BITSTAMP", "BITFINEX", "CRYPTO", "HTX"}


async def sembol_coz(app, ham):
    """TradingView sembolü ('BINANCE:BTCUSDT', 'OANDA:XAUUSD', 'NASDAQ:AAPL', 'PEPPERSTONE:NAS100') → bizim tanım."""
    borsa, _, ad = ham.strip().upper().rpartition(":")
    if not ad:
        return None
    hisse, kripto = borsa in HISSE_BORSALARI, borsa in KRIPTO_BORSALARI
    liste = await katalog(app)
    if ad.endswith(".P"):  # sürekli vadeli: Binance vadelide varsa onu, yoksa spot'u kullan
        v = next((x for x in liste if x["kaynak"] == "vadeli" and x["ad"] == ad), None)
        if v:
            return kayit.ekle(v)
        ad = ad[:-2]
    tam = lambda x: x["ad"].upper() == ad or x["kod"].upper() == ad
    if kripto:
        # Kripto borsası: Binance'te ara; "...USD" çiftleri için çok daha hacimli USDT çiftini tercih et
        adaylar = [x for x in liste if x["kaynak"] == "binance" and x["kod"] == ad + "T"] if ad.endswith("USD") else []
        adaylar = adaylar or [x for x in liste if x["kaynak"] == "binance" and tam(x)]
    elif hisse:
        adaylar = [x for x in liste if x["tur"] == "hisse" and tam(x)]
    else:
        # Forex/endeks/emtia borsası (OANDA, FX, TVC, PEPPERSTONE...) ya da borsasız: önce hisse olmayanlar,
        # eşdeğer adlarla (TVC:GOLD → XAUUSD, OANDA:SPX500USD → SP500); bulunamazsa aynı adlı hisse (CFD hisseleri)
        sa = standart_ad(ad)
        adaylar = [x for x in liste if x["tur"] != "hisse" and (tam(x) or x["ad"].upper() == sa)]
        adaylar.sort(key=lambda x: (not tam(x), x["kaynak"] != "mt5"))
        adaylar = adaylar or [x for x in liste if tam(x)]
    if not adaylar:
        return None
    return kayit.ekle(adaylar[0])


async def api_listeler(req):
    """Listeler: yeni, adlandir, sil, sec, kopyala, ice_aktar."""
    v = await req.json()
    islem, kimlik = v.get("islem"), str(v.get("id", ""))
    cevap = {"tamam": True}
    if islem == "yeni":
        kayit.liste_yeni(v.get("ad", ""))
    elif islem == "adlandir":
        kayit.liste_adlandir(kimlik, v.get("ad", ""))
    elif islem == "sil":
        kayit.liste_sil(kimlik)
    elif islem == "sec":
        kayit.liste_sec(kimlik)
    elif islem == "ekle":  # başka bir listeye, o listeye geçmeden sembol ekle
        l, ad = kayit._liste(kimlik), v.get("ad")
        if l and ad in kayit.tanimlar and ad not in l["semboller"]:
            l["semboller"].append(ad)
    elif islem == "kopyala":
        l = kayit._liste(kimlik)
        if l:
            kayit.liste_yeni(l["ad"] + " (kopya)", l["semboller"])
    elif islem == "ice_aktar":
        # TradingView'dan dışa aktarılan liste: "BINANCE:BTCUSDT,OANDA:XAUUSD,###BÖLÜM,..."
        parcalar = [p.strip() for p in re.split(r"[,\s;]+", v.get("metin", "")) if p.strip() and not p.strip().startswith("#")]
        adlar, bulunamayan = [], []
        for p in parcalar[:1000]:
            t = await sembol_coz(req.app, p)
            (adlar.append(t["ad"]) if t else bulunamayan.append(p))
        kayit.liste_yeni(v.get("ad") or "İçe aktarılan liste", adlar)
        cevap.update(eklenen=len(dict.fromkeys(adlar)), bulunamayan=bulunamayan)
    else:
        return web.json_response({"hata": "bilinmeyen işlem"}, status=400)
    await liste_degisti(req.app)
    return web.json_response(cevap)


async def api_akis(req):
    """Order flow: her mumun her fiyat seviyesindeki agresif alım/satım hacmi (footprint, mum içi profil).
    ?s=ad&tf=15m&adim=5&bas=ms&saat=2  — işlemler yalnızca bellekte tutulur."""
    t = kayit.tanimlar.get(req.query.get("s"))
    if not t or t["kaynak"] not in PIYASA_ADI:
        return web.json_response({"hata": "Order flow yalnızca Binance (spot ve vadeli) sembollerinde var: MT5 alıcı/satıcı ayrımı vermiyor"}, status=400)
    tf = tf_coz(req.query.get("tf", "1m"))
    if not tf or tf[1] in ("w", "M"):
        return web.json_response({"hata": "Order flow için en fazla günlük zaman dilimi"}, status=400)
    tf_ms = tf[0] * BIRIM_MS[tf[1]]
    try:
        adim = float(req.query.get("adim", "0"))
        bas = int(req.query.get("bas") or 0)
        saat = float(req.query.get("saat", "2"))
    except ValueError:
        return web.json_response({"hata": "geçersiz değer"}, status=400)
    if adim <= 0:
        return web.json_response({"hata": "fiyat adımı sıfırdan büyük olmalı"}, status=400)
    a = akislar.al(req.app["oturum"], PIYASA_ADI[t["kaynak"]], t["kod"], saat)
    return web.json_response({"durum": a.durum(), "mumlar": a.ozet(tf_ms, adim, bas)})


async def api_bayrak(req):
    """{"ad": sembol, "renk": "kirmizi" | null}"""
    v = await req.json()
    kayit.bayrak(v.get("ad", ""), v.get("renk"))
    await liste_degisti(req.app)
    return web.json_response({"tamam": True})


BIRIM_MS = {"s": 1000, "m": 60_000, "h": 3_600_000, "d": 86_400_000, "w": 604_800_000, "M": 2_592_000_000}
YEREL_TF = {
    "binance": ["1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"],
    "vadeli": ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"],
    "mt5": ["1m", "2m", "3m", "4m", "5m", "6m", "10m", "12m", "15m", "20m", "30m", "1h", "2h", "3h", "4h", "6h", "8h", "12h", "1d", "1w", "1M"],
}


def tf_coz(tf):
    m = re.fullmatch(r"(\d+)([smhdwM])", tf or "")
    return (int(m.group(1)), m.group(2)) if m and int(m.group(1)) > 0 else None


def taban_sec(kaynak, tf):
    """Kaynağın vermediği zaman dilimi için birleştirilecek en büyük uygun taban."""
    n, b = tf_coz(tf)
    adaylar = [x for x in YEREL_TF[kaynak] if tf_coz(x)[1] == b and n % tf_coz(x)[0] == 0]
    if not adaylar and b in ("h",):
        adaylar = [x for x in YEREL_TF[kaynak] if tf_coz(x)[1] == "m" and (n * 60) % tf_coz(x)[0] == 0]
    if not adaylar and b in ("d", "w"):
        adaylar = ["1d"] if "1d" in YEREL_TF[kaynak] else []
    if not adaylar:
        return None
    return max(adaylar, key=lambda x: tf_coz(x)[0] * BIRIM_MS[tf_coz(x)[1]])


def grup_anahtari(t_ms, tf, kaynak):
    """Mumun birleştirilmiş çubuktaki grubu. Sabit çapa: gün ve hafta kurum gününe (MT5) ya da UTC gününe göre, ay
    takvim ayına göre. Önceden ay 1970'ten 30 günlük kovalardı (3M 19 Aralık'ta başlıyordu) ve 2G/2H istekteki ilk
    muma çapalanıp her yüklemede kayıyordu (L7)."""
    n, b = tf_coz(tf)
    sn = t_ms // 1000
    yerel = utc2srv(sn) if kaynak == "mt5" else sn  # MT5 günlük/aylık mumları kurum saatinde açılır
    if b == "M":
        d = time.gmtime(yerel + 3 * 86400)  # mum önceki ayın son günü açılmış olabilir: asıl ay
        return (d.tm_year * 12 + d.tm_mon - 1) // n
    gun = yerel // 86400
    if b == "d":
        return gun // n
    if b == "w":
        return ((gun + 3) // 7) // n  # 1970-01-01 perşembe: hafta pazartesi başlar
    return t_ms // (n * BIRIM_MS[b])


def birlestir(mumlar, tf, kaynak):
    out = []
    for m in mumlar:
        anahtar = grup_anahtari(m["t"], tf, kaynak)
        if out and out[-1][0] == anahtar:
            o = out[-1][1]
            o["h"] = max(o["h"], m["h"]); o["l"] = min(o["l"], m["l"]); o["c"] = m["c"]; o["v"] += m["v"]
            if "ab" in m:
                o["ab"] = o.get("ab", 0.0) + m["ab"]
        else:
            out.append((anahtar, {"t": m["t"], "o": m["o"], "h": m["h"], "l": m["l"], "c": m["c"], "v": m["v"], **({"ab": m["ab"]} if "ab" in m else {})}))
    return [x[1] for x in out]


async def kaynaktan(req, t, tf, bitis, n):
    if t["kaynak"] == "mt5":
        return await m5(kaynak_mt5.mumlar, t["kod"], tf, bitis, n)
    return await binance.mumlar(req.app["oturum"], t["kod"], tf, bitis, n, PIYASA_ADI[t["kaynak"]])


async def api_mumlar(req):
    ad, tf = req.query.get("s"), req.query.get("tf", "1h")
    t = kayit.tanimlar.get(ad)
    if not t and ad:
        # Kayıtlı olmayan sembol (örn. Pine kodundaki request.security): katalogda ada ya da koda göre bul, tanı
        aranan = ad.upper()
        bulunan = next((x for x in await katalog(req.app) if x["ad"].upper() == aranan), None) or next((x for x in await katalog(req.app) if x["kod"].upper() == aranan), None)
        if bulunan:
            # Takma adla (koda göre) kayıt yalnızca büyük harfli tek biçimde; "eThUsDt" gibi her harf varyasyonu
            # diske yeni tanım yazdırmasın (L10), kanonik adla kaydedilir.
            t = kayit.ekle({**bulunan, "ad": ad}) if bulunan["ad"] != ad and ad == aranan else kayit.ekle(bulunan)
    if not t or not tf_coz(tf):
        return web.json_response({"hata": "bilinmeyen sembol ya da zaman dilimi"}, status=400)
    try:  # bozuk sayı (ör. istemciden "NaN") 500 değil 400
        bitis = int(req.query["bitis"]) if req.query.get("bitis") else None
        n = max(1, min(int(req.query.get("n", 1000)), 5000))
    except ValueError:
        return web.json_response({"hata": "n ya da bitis sayı olmalı"}, status=400)
    if tf in YEREL_TF[t["kaynak"]]:
        veri = await kaynaktan(req, t, tf, bitis, n)
    else:
        if tf.endswith("s") and t["kaynak"] != "binance":
            return web.json_response({"hata": "Saniyelik grafikler yalnızca Binance spot'ta var (MT5 ve vadeli saniyelik veri vermiyor)"}, status=400)
        taban = taban_sec(t["kaynak"], tf)
        if not taban:
            return web.json_response({"hata": f"{tf} bu kaynakta üretilemiyor"}, status=400)
        tn, tb = tf_coz(tf); bn, bb = tf_coz(taban)
        tf_ms, taban_ms = tn * BIRIM_MS[tb], bn * BIRIM_MS[bb]
        kat = max(1, tf_ms // taban_ms)
        ham = await kaynaktan(req, t, taban, bitis, min(n * kat, 20000 if t["kaynak"] == "mt5" else 10000))
        veri = None if ham is None else birlestir(ham, tf, t["kaynak"])  # çubuk açılışı = gruptaki ilk mum
        # İlk grup yarım kalmış olabilir; atla
        if veri and len(veri) > 1:
            veri = veri[1:]
    if veri is None:
        if t["kaynak"] == "mt5" and kaynak_mt5.neden:
            return web.json_response({"hata": mt5_yok_yazisi(), "mt5Yok": True}, status=503)
        return web.json_response({"hata": "kaynak yanıt vermedi" + (" (MT5 açık mı?)" if t["kaynak"] == "mt5" else "")}, status=503)
    return web.json_response(veri)


async def api_saglik(req):
    """baslat.vbs'nin "sunucu açık mı" denetimi. /api/durum'u kullanmıyordu ki bozuk ayar dosyası uyarısı (bir kez
    gönderilir) pencere açılmadan tüketilmesin (O1)."""
    return web.json_response({"tamam": True, "surum": SURUM})


async def api_durum_al(req):
    veri, uyari = json_oku(DURUM_DOSYASI, {})
    if uyari:
        DOSYA_UYARILARI.append(uyari)
    if DOSYA_UYARILARI:
        veri = {**veri, "_uyarilar": DOSYA_UYARILARI[:]}
        DOSYA_UYARILARI.clear()
    return web.json_response(veri)


async def api_durum_yaz(req):
    yeni = await req.json()
    if not isinstance(yeni, dict):
        return web.json_response({"hata": "geçersiz durum"}, status=400)
    yeni.pop("_uyarilar", None)
    eski, uyari = json_oku(DURUM_DOSYASI, {})
    if uyari:
        DOSYA_UYARILARI.append(uyari)
    eski.update(yeni)
    json_yaz(DURUM_DOSYASI, eski)
    return web.json_response({"tamam": True})


# ---------- Gösterge dosyaları (gostergeler/hazir ve gostergeler/benim) ----------
def gosterge_yolu(yol, yazma=False):
    if not yol or ".." in yol or "\\" in yol:
        return None
    if yazma and not GOSTERGE_ADI.match(yol):
        return None
    p = (GOSTERGE / yol).resolve()
    return p if str(p).startswith(str(GOSTERGE.resolve())) and p.suffix in (".js", ".pine") else None


async def api_gostergeler(req):
    out = []
    for alt in ("hazir", "benim"):
        for p in sorted([*(GOSTERGE / alt).glob("*.js"), *(GOSTERGE / alt).glob("*.pine")]):
            out.append({"yol": f"{alt}/{p.name}", "degisim": int(p.stat().st_mtime * 1000)})
    return web.json_response(out)


async def api_gosterge_al(req):
    p = gosterge_yolu(req.query.get("yol"))
    if not p or not p.exists():
        return web.json_response({"hata": "dosya yok"}, status=404)
    return web.Response(text=p.read_text(encoding="utf-8"), content_type="text/plain", charset="utf-8")


async def api_gosterge_yaz(req):
    yol = req.query.get("yol", "")
    p = gosterge_yolu(yol, yazma=True)
    if not p:
        return web.json_response({"hata": "Dosya adı geçersiz. Yalnızca harf, rakam, - ve _ kullan; dosya benim/ klasörüne yazılır."}, status=400)
    metin = await req.text()
    p.parent.mkdir(parents=True, exist_ok=True)
    if p.exists():  # üzerine yazmadan önce yedek (S12); yükleyici yalnızca .js ve .pine okur
        p.with_name(p.name + ".bak").write_bytes(p.read_bytes())
    gecici = p.with_suffix(".tmp")
    gecici.write_text(metin, encoding="utf-8")
    os.replace(gecici, p)
    return web.json_response({"tamam": True, "yol": yol, "degisim": int(p.stat().st_mtime * 1000)})


async def api_gosterge_sil(req):
    yol = req.query.get("yol", "")
    p = gosterge_yolu(yol, yazma=True)
    if not p or not p.exists():
        return web.json_response({"hata": "dosya yok"}, status=404)
    cop = VERI / "silinen_gostergeler"
    cop.mkdir(parents=True, exist_ok=True)
    os.replace(p, cop / f"{int(time.time())}_{p.name}")  # kalıcı silme yok: veri/silinen_gostergeler'e taşınır
    return web.json_response({"tamam": True})


def kaynak_mesaji():
    return {"tip": "kaynak", "mt5": kaynak_mt5.bagli, "baglaniyor": not mt5_ilk["bitti"], "mt5Neden": kaynak_mt5.neden}


def mt5_yok_yazisi():
    if kaynak_mt5.neden == "kapali":
        return "Bu sembolün verisi MetaTrader 5'ten gelir. MT5 kapatıldı; Kandil onu kendiliğinden yeniden açmaz. MT5'i açınca ya da Kandil'i yeniden açınca veri gelir."
    if kaynak_mt5.neden == "paket":
        return "Bu sembolün verisi MetaTrader 5'ten gelir, ama MetaTrader5 Python paketi kurulu değil (python -m pip install MetaTrader5). Kripto sembolleri MT5 olmadan çalışır."
    return "Bu sembolün verisi MetaTrader 5'ten gelir. MT5 kurulu değil ya da bir hesapla (ücretsiz demo olabilir) giriş yapılmamış. Kurulum: README › MetaTrader 5. Kripto sembolleri MT5 olmadan çalışır."


async def ws_canli(req):
    ws = web.WebSocketResponse(heartbeat=30)
    await ws.prepare(req)
    istemciler[ws] = set()
    if kaynak_mt5.uyku:  # pencere yeniden açıldı: MT5'i (gerekirse gizli) aç ve bağlan
        asyncio.create_task(m5(kaynak_mt5.uyan))
    await ws.send_str(json.dumps(kaynak_mesaji()))
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            m = json.loads(msg.data)
            if m.get("tip") == "izle":
                istemciler[ws] = {a for a in m.get("semboller", []) if a in kayit.tanimlar}
                await aktifi_guncelle(req.app)
                # Yeni açılan sembolün son fiyatını hemen gönder
                paket = [{"s": a, "q": 0, **{k: durum[a].get(k) for k in ("p", "b", "a", "t")}} for a in istemciler[ws] if a in durum]
                if paket:
                    await ws.send_str(json.dumps({"tip": "fiyatlar", "veri": paket}))
                    await ws.send_str(json.dumps({"tip": "onceki", "veri": {a: d.get("onceki") for a, d in durum.items()}}))
    finally:
        istemciler.pop(ws, None)
        if not istemciler:
            bos_kalma["zaman"] = time.time()
        try:
            await aktifi_guncelle(req.app)  # kapanan pencerenin sembolleri akışta kalmasın (L28)
        except Exception as e:
            print("Abonelik güncellenemedi:", e, flush=True)
    return ws


def sanal_mt5_gerekli():
    """MT5 sembolünde açık sanal emir ya da pozisyon varsa terminal uyutulmaz (fiyat akmaya devam etmeli)."""
    return any(kayit.tanimlar.get(ad, {}).get("kaynak") == "mt5" for ad in motor.izlenen())


async def mt5_uyku_dongusu():
    """Açık Kandil penceresi kalmayınca MT5'i uyut: Kandil'in gizli açtığı terminal kapanır."""
    while True:
        await asyncio.sleep(min(10, max(1, UYKU_BEKLEME / 2)))
        if not istemciler and not kaynak_mt5.uyku and time.time() - bos_kalma["zaman"] > UYKU_BEKLEME and not sanal_mt5_gerekli():
            print("Kandil penceresi kapalı: MT5 uyutuluyor", flush=True)
            try:
                await m5(kaynak_mt5.uyu)
            except Exception as e:
                print("MT5 uyutma hatası:", e, flush=True)


# ---------- Sanal işlem API ----------
async def sanal_ozellik(app, ad):
    t = kayit.tanimlar.get(ad)
    if not t:
        raise sanal.Hata(f"{ad} bilinmeyen sembol")
    z, o = ozellik_onbellek.get(ad, (0, None))
    if o and time.time() - z < 3600:
        return o
    if t["kaynak"] == "mt5":
        o = await m5(kaynak_mt5.sembol_ozellik, t["kod"])
    else:
        o = await binance.sembol_ozellik(app["oturum"], t["kod"], PIYASA_ADI[t["kaynak"]])
    if not o:
        raise sanal.Hata(f"{ad} için sözleşme bilgisi alınamadı" + (" (MetaTrader 5 bağlı değil; bu sembolde sanal işlem için MT5 gerekli)" if t["kaynak"] == "mt5" else ""))
    o = {**o, "sinif": sanal.sinif_bul(t["kaynak"], t.get("tur"), ad)}  # maliyet sınıfı (forex, metal, endeks, enerji, hisse, kripto)
    ozellik_onbellek[ad] = (time.time(), o)
    return o


def gereken_kurlar(spec, hesap_para):
    """Motorun soracağı kur çiftleri (USDT, USDC... USD sayılır; 1:1 olanlar yok)."""
    return {c for c in (sanal.kur_cifti(spec.get(k), hesap_para) for k in ("karPara", "marjinPara", "tabanPara") if spec.get(k)) if c}


async def kur_hazirla(para, hedef):
    """Gerekli kur önbellekte yoksa MT5'ten hemen al (USD/USDT gibi sabitler ve aynı para gerekmez)."""
    if sanal.kur_cifti(para, hedef) is None or (para, hedef) in kur_onbellek:
        return
    k = await m5(kaynak_mt5.kur, para, hedef)
    if k:
        kur_onbellek[(para, hedef)] = k


async def kur_dongusu():
    """Açık pozisyon ve emirlerin ihtiyaç duyduğu kurları 10 sn'de bir tazele."""
    while True:
        await asyncio.sleep(10)
        gereken = set()
        for x in list(motor.pozisyonlar.values()) + list(motor.emirler.values()):
            h = motor.hesaplar.get(x["hesap"])
            if h:
                gereken |= gereken_kurlar(x["spec"], h["para"])
        for para, hedef in gereken:
            try:
                k = await m5(kaynak_mt5.kur, para, hedef)
                if k:
                    kur_onbellek[(para, hedef)] = k
            except Exception as e:
                print("Kur tazeleme hatası:", para, hedef, e, flush=True)


async def telafi_mumlari(app, bas, semboller, simdi, uyarilar):
    """bas'tan bugüne 1 dakikalık mumlar; her sembolde bas'tan önceki son mum da gelir (telafinin başlangıç fiyatı, K8)."""
    mumlar = {}
    bas_dk = bas // 60000 * 60000
    tohum = 3 * 86400000  # hafta sonu boşluğunda cuma kapanışına ulaşacak kadar geri
    for ad in semboller:
        t = kayit.tanimlar.get(ad)
        if not t:
            uyarilar.append(f"{ad} tanımı yok"); continue
        try:
            if t["kaynak"] == "mt5":
                liste = await m5(kaynak_mt5.m1_mumlar, t["kod"], (bas_dk - tohum) // 1000)
            else:
                n = min(int((simdi - bas_dk) / 60000) + 7, 43200)
                liste = await binance.mumlar(app["oturum"], t["kod"], "1m", None, n, PIYASA_ADI[t["kaynak"]])
                d = durum.get(ad, {})
                sp = (d["a"] - d["b"]) if d.get("a") and d.get("b") else 0.0
                liste = [{**x, "s": sp} for x in (liste or [])]
        except Exception as e:
            liste = None
            print("Telafi mumları alınamadı:", ad, e, flush=True)
        if not liste:
            uyarilar.append(f"{ad} için 1 dakikalık mumlar alınamadı"); continue
        once = [x for x in liste if x["t"] < bas_dk]
        mumlar[ad] = once[-1:] + [x for x in liste if x["t"] >= bas_dk and x["t"] + 60000 <= simdi]
    return mumlar, bas_dk


async def telafi_kurlari():
    """Telafiden önce açık pozisyon ve emirlerin kurları hazır olsun; kur döngüsü ilk kuru 10 sn sonra alıyordu (K1)."""
    for x in list(motor.pozisyonlar.values()) + list(motor.emirler.values()):
        h = motor.hesaplar.get(x["hesap"])
        if h:
            for para, hedef in gereken_kurlar(x["spec"], h["para"]):
                try:
                    await kur_hazirla(para, hedef)
                except Exception as e:
                    print("Telafi kuru alınamadı:", para, hedef, e, flush=True)


async def telafi_oynat(mumlar, bas):
    """Telafiyi parçalar hâlinde oynatır; aradaki await sunucunun donmasını önler (K9)."""
    motor.telafi_basla(mumlar, bas)
    try:
        while not motor.telafi_adim(600):
            await asyncio.sleep(0)
    finally:
        olaylar = motor.telafi_bitir()
    return olaylar


async def telafi_gorevi(app):
    """Açılışta: sunucu kapalıyken geçen süreyi 1 dakikalık mumlarla baştan oynat (emir, SL/TP, swap...).
    Telafi sürerken gelen canlı fiyatlar işlenmediği için, bitince aradaki dakikalar için kısa turlar atılır (K11)."""
    bas, semboller = TELAFI["aralik"]
    ilk = int(time.time() * 1000)
    uyarilar, olaylar, basarili = [], [], False
    try:
        if any(kayit.tanimlar.get(ad, {}).get("kaynak") == "mt5" for ad in semboller):
            for _ in range(120):  # MT5'in ilk bağlantısını bekle (en fazla 60 sn)
                if mt5_ilk["bitti"]:
                    break
                await asyncio.sleep(0.5)
        await telafi_kurlari()
        tur_bas = bas
        for tur in range(4):
            simdi = int(time.time() * 1000)
            mumlar, bas_dk = await telafi_mumlari(app, tur_bas, semboller, simdi, uyarilar if tur == 0 else [])
            olaylar += await telafi_oynat(mumlar, tur_bas)
            # Sonraki tur: bu turda işlenen son dakikadan bugüne (en çok 3 ek tur; kalan 2 dakikadan azsa bitti)
            son_mum = max((m[-1]["t"] for m in mumlar.values() if m), default=None)
            if son_mum is None:
                break
            tur_bas = max(tur_bas, son_mum + 60000)
            if int(time.time() * 1000) - tur_bas < 120000:
                break
        # Son oynatılan dakikadan bugüne: telafi sürerken kuyruğa giren canlı fiyatlar, geliş anlarıyla. Ek turlar yalnızca
        # 2 dakikadan uzun kalanı kapatıyordu; kısa telafide son dakikanın başından bugüne hiç işlenmiyordu (O4, K11).
        # Bundan sonra await yok: kuyruk boşalırken yeni fiyat gelip kaybolamaz.
        olaylar += motor.tikleri_oynat(tikleri_al(list(bekleyen_tikler), tur_bas))
        basarili = True
    except Exception as e:
        uyarilar.append(f"telafi hatası: {e}")
        print("Telafi hatası:", e, flush=True)
    finally:
        bekleyen_tikler.clear()
        motor.telafi_bekliyor = False
        if basarili:
            motor.nabiz()
        else:
            # Telafi yarıda kaldı: son canlı an ilerlemesin, bir sonraki açılış aynı yerden yeniden denesin (K1)
            motor.nabiz_donuk = True
    dakika = round((ilk - bas) / 60000)
    sure = f"{dakika} dakika" if dakika < 120 else f"{dakika / 60:.1f} saat".replace(".", ",") if dakika < 2880 else f"{dakika / 1440:.1f} gün".replace(".", ",")
    dolan = sum(1 for o in olaylar if o["tip"] == "doldu")
    kapanan = sum(1 for o in olaylar if o["tip"] == "kapandi")
    mesaj = (f"Sunucu kapalıyken {sure} geçti; 1 dakikalık mumlardan telafi edildi: "
             + (f"{dolan} emir doldu, {kapanan} pozisyon kapandı." if dolan or kapanan else "emir dolmadı, pozisyon kapanmadı.")
             + (" ⚠ " + "; ".join(uyarilar) if uyarilar else "")
             + ("" if basarili else " Telafi tamamlanamadı; program bir sonraki açılışta aynı yerden yeniden deneyecek."))
    TELAFI["ozet"] = {"zaman": ilk, "mesaj": mesaj, "dolan": dolan, "kapanan": kapanan, "uyarilar": uyarilar}
    print("Telafi:", mesaj, flush=True)
    sanal_yay(olaylar + [{"tip": "telafi", "hesap": None, "mesaj": mesaj}])


# Akışı kesilen sembolün telafisi (K13): PC uykudan uyandığında, MT5 kapatılıp açıldığında ya da kurum bağlantısı
# koptuğunda sembolün fiyatı bir süre gelmez. İlk yeni fiyat geldiğinde o fiyat hemen işlenmez; kesintinin başından
# bugüne 1 dakikalık mumlar oynatılır (aradaki SL/TP/emirler gerçek sırasıyla), sonra canlı akış sürer.
AKIS_KESINTI_MS = 120000
akis_son = {}            # sembol -> son fiyat değişiminin alındığı an (ms)
kesinti_kuyrugu = {}     # sembol -> kesintinin başı (ms)
KESINTI = {"gorev": None}


def akis_kesintisi(ad, son, simdi):
    """guncelle() çağırır: sembolün akışı uzun süre kesildiyse telafiye al ve bu fiyatı canlı işleme. True: işleme."""
    if ad in motor.telafi_bekleyen:
        return True  # telafisi zaten bekliyor ya da sürüyor (uyku algısı önce davranmış olabilir)
    if son is None or motor.telafi_bekliyor:
        return ad in motor.telafi_bekleyen
    # Kesintinin başı, sembolde bugün bekleyen en eski emir / pozisyondan önce olamaz (eski izleme dönemi sayılmaz)
    ilk = min([x.get("zaman") or 0 for x in motor.emirler.values() if x["sembol"] == ad]
              + [x["acilis"] for x in motor.pozisyonlar.values() if x["sembol"] == ad], default=simdi)
    son = max(son, ilk)
    if simdi - son < AKIS_KESINTI_MS:
        return ad in motor.telafi_bekleyen
    kesinti_kuyrugu.setdefault(ad, son)
    motor.telafi_bekleyen.add(ad)
    if not KESINTI["gorev"] or KESINTI["gorev"].done():
        KESINTI["gorev"] = asyncio.ensure_future(kesinti_telafisi())
    return True


# Telafi sürerken gelen canlı fiyatlar (O4, K11): telafi 1 dakikalık mumlarla yalnızca tamamlanmış dakikaları oynatabilir;
# son dakikadan bugüne olan kısım ve telafi sürerken gelen fiyatlar bu kuyruktan, geliş anlarıyla işlenir.
bekleyen_tikler = {}   # sembol -> [(ms, ham bid, ham ask)]
TIK_SINIRI = 50000     # sembol başına (yalnızca fiyatı değişen tikler tutulur)


def tik_ekle(ad, t):
    d = durum.get(ad) or {}
    b, a = d.get("b") or d.get("p"), d.get("a") or d.get("p")
    if not (b and a):
        return
    liste = bekleyen_tikler.setdefault(ad, [])
    if liste and liste[-1][1:] == (b, a):
        return
    if len(liste) >= TIK_SINIRI:
        del liste[: TIK_SINIRI // 10]  # çok uzun telafide en eskiler düşer (onlar zaten mumlarla oynatılır)
    liste.append((t, b, a))


def tikleri_al(semboller, bas):
    """Kuyruktan çıkar: bas (ms) ve sonrasındaki tikler [(t, sembol, bid, ask)]. Öncekiler mumlarla oynatıldı."""
    out = []
    for ad in list(semboller):
        for t, b, a in bekleyen_tikler.pop(ad, []):
            if bas is None or t >= bas:
                out.append((t, ad, b, a))
    return sorted(out, key=lambda x: x[0])


def uyku_algila(once_ms, simdi_ms):
    """Saniyelik döngü uzun süre çalışmadıysa (PC uyudu): izlenen bütün semboller, ilk fiyatları gelmeden telafiye
    alınır. Yoksa uyanınca bugünün saatiyle çalışan zaman_gecti, telafide dolacak süreli emirleri iptal ediyordu (O2)."""
    if motor.telafi_bekliyor:
        return
    for ad in list(motor.izlenen()):
        if ad not in motor.telafi_bekleyen:
            akis_kesintisi(ad, min(akis_son.get(ad, once_ms), once_ms), simdi_ms)


async def kesinti_telafisi():
    await asyncio.sleep(1)  # aynı anda kopan öbür semboller de gelsin (uykudan uyanma)
    while kesinti_kuyrugu:
        semboller = dict(kesinti_kuyrugu); kesinti_kuyrugu.clear()
        uyarilar, olaylar = [], []
        try:
            await telafi_kurlari()
            bas = min(semboller.values())
            simdi = int(time.time() * 1000)
            mumlar, _ = await telafi_mumlari(UYG["app"], bas, sorted(semboller), simdi, uyarilar)
            olaylar = await telafi_oynat(mumlar, bas)
            # Son oynatılan dakikadan sonrası kuyruktaki canlı fiyatlardan (await yok: arada fiyat kaybolmaz) (O4)
            son_mum = max((m[-1]["t"] + 60000 for m in mumlar.values() if m), default=bas)
            olaylar += motor.tikleri_oynat(tikleri_al(semboller, max(son_mum, bas)))
        except Exception as e:
            uyarilar.append(f"telafi hatası: {e}")
            print("Kesinti telafisi hatası:", e, flush=True)
        finally:
            tikleri_al(semboller, None)  # hata olduysa kalanlar atılır
            motor.telafi_bekleyen.difference_update(semboller)
        dakika = round((int(time.time() * 1000) - min(semboller.values())) / 60000)
        if olaylar or uyarilar:
            mesaj = (f"{', '.join(sorted(semboller))} fiyatı {dakika} dakika gelmedi (uyku ya da bağlantı kesintisi); aradaki süre 1 dakikalık mumlardan telafi edildi."
                     + (" ⚠ " + "; ".join(uyarilar) if uyarilar else ""))
            print("Kesinti telafisi:", mesaj, flush=True)
            sanal_yay(olaylar + [{"tip": "telafi", "hesap": None, "mesaj": mesaj}])
        # Telafi sürerken gelen son fiyatlar: şimdi bir kez canlı işlenir
        for ad in semboller:
            try:
                o = motor.fiyat_geldi(ad)
                if o:
                    sanal_yay(o)
            except Exception as e:
                print("Sanal işlem motoru hatası:", ad, e, flush=True)


async def sanal_zaman_dongusu():
    """Saniyede bir: süresi dolan emirler, swap (kurumun gece yarısı), fonlama (8 saatte bir), marjin denetimi.
    5 saniyede bir nabız: bir sonraki açılışta buradan bugüne telafi yapılır."""
    sayac, once = 0, time.time()
    while True:
        await asyncio.sleep(1)
        sayac += 1
        simdi_sn = time.time()
        if simdi_sn - once > AKIS_KESINTI_MS / 1000:  # döngü uzun süre çalışmadı: uyku (O2)
            try:
                uyku_algila(int(once * 1000), int(simdi_sn * 1000))
            except Exception as e:
                print("Uyku algısı hatası:", e, flush=True)
        once = simdi_sn
        if sayac % 5 == 0:
            try:
                motor.nabiz()
            except Exception as e:
                print("Nabız yazılamadı:", e, flush=True)
        if sayac % 60 == 0 and not motor.telafi_bekliyor:
            try:
                motor.varlik_kaydet()  # varlık eğrisi için (değiştiyse ya da 15 dk geçtiyse)
            except Exception as e:
                print("Varlık kaydı hatası:", e, flush=True)
        try:
            olaylar = motor.zaman_gecti()
        except Exception as e:
            print("Sanal işlem zaman hatası:", e, flush=True)
            continue
        if olaylar:
            sanal_yay(olaylar)


async def fonlama_dongusu(app):
    """Açık vadeli pozisyonların fonlama oranını dakikada bir Binance'ten al (yalnızca okuma)."""
    son_bilgi = 0
    while True:
        try:
            if time.time() - son_bilgi > 3600 and any(p["spec"].get("kaynak") == "vadeli" for p in motor.pozisyonlar.values()):
                # Aralığı 8 saatten farklı sözleşmeler (K20)
                async with app["oturum"].get(binance.PIYASA["vadeli"]["rest"] + "/fundingInfo") as r:
                    if r.status == 200:
                        for x in await r.json():
                            if x.get("fundingIntervalHours"):
                                fonlama_araliklari[x["symbol"]] = int(x["fundingIntervalHours"]) * 3600000
                        son_bilgi = time.time()
            for ad in {p["sembol"] for p in motor.pozisyonlar.values() if p["spec"].get("kaynak") == "vadeli"}:
                t = kayit.tanimlar.get(ad)
                if not t:
                    continue
                async with app["oturum"].get(binance.PIYASA["vadeli"]["rest"] + "/premiumIndex", params={"symbol": t["kod"]}) as r:
                    if r.status == 200:
                        v = await r.json()
                        fonlama_onbellek[ad] = float(v.get("lastFundingRate", 0) or 0)
        except Exception as e:
            print("Fonlama oranı alınamadı:", e, flush=True)
        await asyncio.sleep(60)


async def sanal_anlik_dongusu():
    """Açık pozisyonu olan hesapların anlık K/Z'sini yarım saniyede bir pencerelere gönder (değiştiyse)."""
    son = {}
    while True:
        await asyncio.sleep(0.5)
        if not istemciler:
            continue
        hesaplar = {p["hesap"] for p in motor.pozisyonlar.values()}
        ozetler = {}
        for h in hesaplar:
            try:
                ozetler[h] = motor.ozet(h)
            except Exception:
                pass
        for h in list(son):  # pozisyonu kalmayan hesabın son özeti bir kez daha (sıfırlanmış hâliyle) gider
            if h not in hesaplar and h in motor.hesaplar:
                ozetler[h] = motor.ozet(h)
                son.pop(h, None)
        degisen_ozet = {h: o for h, o in ozetler.items() if son.get(h) != o}
        if degisen_ozet:
            son.update(degisen_ozet)
            yay({"tip": "sanal_anlik", "ozetler": degisen_ozet})


def sanal_api(f):
    """Motor hatalarını (sanal.Hata) 400 + Türkçe mesaj olarak döndür."""
    async def sarmal(req):
        # Tekrar hesapları canlı telafiyle ilgisiz: tekrar mumları beklemeden işlenir (K17)
        if motor.telafi_bekliyor and req.method != "GET" and not req.path.startswith("/api/sanal/tekrar"):
            return web.json_response({"hata": "Sunucu kapalıyken geçen süre telafi ediliyor; birkaç saniye sonra tekrar dene"}, status=503)
        try:
            return await f(req)
        except sanal.Hata as e:
            return web.json_response({"hata": str(e)}, status=400)
    return sarmal


@sanal_api
async def api_sanal(req):
    return web.json_response({"hesaplar": motor.hesap_listesi(), "varsayilanMaliyet": sanal.VARSAYILAN_MALIYET,
                              "telafi": TELAFI["ozet"], "telafiSuruyor": motor.telafi_bekliyor})


@sanal_api
async def api_sanal_durum(req):
    return web.json_response(motor.durum(req.query["hesap"]))


@sanal_api
async def api_sanal_ozellik(req):
    o = await sanal_ozellik(req.app, req.query["s"])
    return web.json_response(o)


@sanal_api
async def api_sanal_deger(req):
    hesap = motor.hesaplar.get(req.query.get("hesap"))
    if not hesap:
        raise sanal.Hata("Hesap bulunamadı")
    spec = await sanal_ozellik(req.app, req.query["s"])
    for para, hedef in gereken_kurlar(spec, hesap["para"]):
        await kur_hazirla(para, hedef)
    return web.json_response(motor.birim_deger(hesap["id"], req.query["s"], spec))


@sanal_api
async def api_sanal_istatistik(req):
    q = req.query
    return web.json_response(motor.istatistik(q["hesap"], q.get("tz") or "UTC", q.get("etiket"), q.get("sembol") or None))


@sanal_api
async def api_sanal_gecmis(req):
    return web.json_response({"gecmis": motor.gecmis(req.query["hesap"])})


@sanal_api
async def api_sanal_islem(req):
    v = await req.json()
    i = motor.islem_guncelle(v["id"], v.get("not"), v.get("etiket"))
    yay({"tip": "sanal", "olaylar": [{"tip": "degisti", "hesap": None, "mesaj": ""}]})
    return web.json_response({"islem": i})


GORSEL_ID = re.compile(r"^[0-9a-f]{12}$")
GORSEL_DOSYA = re.compile(r"^[0-9a-f]{12}_(acilis|kapanis|elle)_\d+\.png$")


def gorselleri_sil(dosyalar):
    for d in dosyalar:
        if GORSEL_DOSYA.match(d):  # yalnızca bizim adlandırdığımız dosyalar
            try:
                (GORSEL / d).unlink(missing_ok=True)
            except OSError as e:
                print("Görüntü silinemedi:", d, e, flush=True)


@sanal_api
async def api_sanal_gorsel(req):
    """Günlük: pozisyona ya da işleme grafik görüntüsü (PNG, en fazla 6 MB). Aynı türden ikincisi yazılmaz (elle hariç)."""
    v = await req.json()
    kimlik, tur, veri = str(v.get("id", "")), v.get("tur"), str(v.get("png", ""))
    if not GORSEL_ID.match(kimlik) or tur not in ("acilis", "kapanis", "elle"):
        raise sanal.Hata("Geçersiz görüntü isteği")
    if not veri.startswith("data:image/png;base64,"):
        raise sanal.Hata("Görüntü PNG olmalı")
    ham = base64.b64decode(veri.split(",", 1)[1], validate=True)
    if len(ham) > 6 * 1024 * 1024:
        raise sanal.Hata("Görüntü çok büyük")
    dosya = f"{kimlik}_{tur}_{int(time.time() * 1000)}.png"
    g = motor.gorsel_ekle(kimlik, tur, dosya)
    if g:
        GORSEL.mkdir(parents=True, exist_ok=True)
        (GORSEL / dosya).write_bytes(ham)
        yay({"tip": "sanal", "olaylar": [{"tip": "degisti", "hesap": None, "mesaj": ""}]})
    return web.json_response({"gorsel": g})


@sanal_api
async def api_sanal_tekrar_mum(req):
    """Grafikteki tekrar oynatmanın mumları → tekrar hesabı. {hesap, sembol, sure (ms), mumlar: [{t, o, h, l, c}]}"""
    v = await req.json()
    hesap = motor.hesaplar.get(v.get("hesap"))
    if not hesap:
        raise sanal.Hata("Hesap bulunamadı")
    mumlar = v.get("mumlar") or []
    if not isinstance(mumlar, list) or len(mumlar) > 50000:
        raise sanal.Hata("Mum listesi geçersiz")
    try:
        mumlar = [{**{k: float(m[k]) for k in ("t", "o", "h", "l", "c")}, **({"d": float(m["d"])} if m.get("d") else {})} for m in mumlar]
    except (KeyError, TypeError, ValueError):
        raise sanal.Hata("Mum biçimi geçersiz")
    sembol = v.get("sembol")
    spec = await sanal_ozellik(req.app, sembol)
    for para, hedef in gereken_kurlar(spec, hesap["para"]):
        await kur_hazirla(para, hedef)
    spread = None
    if sembol not in (hesap.get("tekrar") or {}).get("spread", {}):
        # Geçmiş bid/ask yok: spread sembol bu hesapta ilk görüldüğünde sabitlenir (şu anki canlı spread, yoksa kurumun bildirdiği)
        f = motor.piyasa.fiyat(sembol)
        spread = (f[1] - f[0]) if f and f[1] > f[0] else (spec.get("spread") or 0)
    olaylar = motor.tekrar_mumlar(hesap["id"], sembol, spec, mumlar, v.get("sure") or 0, spread)
    if olaylar:
        yay({"tip": "sanal", "olaylar": olaylar})
    return web.json_response({"olaylar": len(olaylar), "tekrar": hesap.get("tekrar"), "ozet": motor.ozet(hesap["id"]),
                              "atlanan": getattr(motor, "son_atlanan", 0)})


@sanal_api
async def api_sanal_hesap(req):
    if req.method not in ("POST", "PUT", "DELETE"):  # GET/HEAD/OPTIONS silme dalına düşüyordu (L9)
        return web.json_response({"hata": "yöntem desteklenmiyor"}, status=405)
    v = await req.json() if req.can_read_body else {}
    if req.method == "POST":
        h = motor.hesap_olustur(**v)
    elif req.method == "PUT":
        h = motor.hesap_guncelle(v["id"], v)
    else:
        dosyalar = motor.hesap_gorselleri(req.query["id"])
        motor.hesap_sil(req.query["id"])
        gorselleri_sil(dosyalar)
        h = None
    yay({"tip": "sanal", "olaylar": [], "hesaplarDegisti": True})
    return web.json_response({"hesap": h, "hesaplar": motor.hesap_listesi()})


@sanal_api
async def api_sanal_sifirla(req):
    v = await req.json()
    dosyalar = motor.hesap_gorselleri(v["id"])
    h = motor.hesap_sifirla(v["id"], v.get("baslangic"))
    gorselleri_sil(dosyalar)
    sanal_yay([{"tip": "sifirlandi", "hesap": h["id"], "mesaj": f"{h['ad']} sıfırlandı"}])
    return web.json_response({"hesap": h})


@sanal_api
async def api_sanal_emir(req):
    if req.method not in ("POST", "PUT", "DELETE"):  # (L9)
        return web.json_response({"hata": "yöntem desteklenmiyor"}, status=405)
    if req.method == "POST":
        v = await req.json()
        hesap = motor.hesaplar.get(v.get("hesap"))
        if not hesap:
            raise sanal.Hata("Hesap bulunamadı")
        spec = await sanal_ozellik(req.app, v["sembol"])
        for para, hedef in gereken_kurlar(spec, hesap["para"]):
            await kur_hazirla(para, hedef)
        sonuc, olaylar = motor.emir_ver(v["hesap"], v["sembol"], spec, v["yon"], v["tur"], v["miktar"], v.get("fiyat"),
                                        v.get("sl"), v.get("tp"), v.get("not", ""), v.get("etiket", ""),
                                        limit_fiyat=v.get("limitFiyat"), sure=v.get("sure") or "gtc", bitis=v.get("bitis"),
                                        takip=v.get("takip"), tplar=v.get("tplar"))
    elif req.method == "PUT":
        v = await req.json()
        sonuc = motor.emir_degistir(v["id"], v.get("fiyat"), v.get("sl", ""), v.get("tp", ""), v.get("limitFiyat"),
                                    v.get("takip", ""), v.get("tplar", ""), v.get("sure"), v.get("bitis"))
        olaylar = [{"tip": "degisti", "hesap": sonuc["hesap"], "mesaj": ""}]
    else:
        olaylar = motor.emir_iptal(req.query["id"])
        sonuc = None
    sanal_yay(olaylar)
    return web.json_response({"sonuc": sonuc, "olaylar": olaylar})


@sanal_api
async def api_sanal_pozisyon(req):
    if req.method not in ("POST", "PUT"):  # (L9)
        return web.json_response({"hata": "yöntem desteklenmiyor"}, status=405)
    v = await req.json()
    if req.method == "PUT":
        sonuc = motor.pozisyon_degistir(v["id"], v.get("sl", ""), v.get("tp", ""), v.get("takip", ""), v.get("tplar", ""))
        olaylar = [{"tip": "degisti", "hesap": sonuc["hesap"], "mesaj": ""}]
    elif v.get("islem") == "basabas":
        sonuc = motor.pozisyon_basabas(v["id"], v.get("ofset", 0))
        olaylar = [{"tip": "degisti", "hesap": sonuc["hesap"], "mesaj": ""}]
    elif v.get("islem") == "cevir":
        olaylar = motor.pozisyon_cevir(v["id"])
        sonuc = None
    elif v.get("islem") == "hepsi":
        olaylar = motor.hepsini_kapat(v["hesap"], v.get("sembol"))
        sonuc = None
    else:  # kapat (miktar boşsa tamamı)
        olaylar = motor.pozisyon_kapat(v["id"], v.get("miktar"))
        sonuc = None
    sanal_yay(olaylar)
    return web.json_response({"sonuc": sonuc, "olaylar": olaylar})


async def api_kapat(req):
    """Başlatıcının 'kapat' komutu: sunucuyu düzgünce kapatır (yalnızca bu bilgisayardan)."""
    if guncelleme["suruyor"]:  # kurulum yarıda kesilip karışık dosya bırakmasın (L4)
        return web.json_response({"hata": "Güncelleme kuruluyor; bitince Kandil kendiliğinden yeniden başlayacak."}, status=409)
    await duzgun_kapat()
    return web.json_response({"tamam": True})


async def duzgun_kapat(sonra=None):
    """Önce Kandil'in gizli açtığı MT5 kapatılır (kullanıcının kendi açtığına dokunulmaz), sanal işlem kaydedilir,
    sonra süreç biter. sonra: çıkmadan hemen önce çalışacak iş (güncellemeden sonra yeni sunucuyu başlatmak gibi)."""
    try:
        await asyncio.wait_for(m5(kaynak_mt5.kapat), 30)
    except Exception as e:
        print("MT5 kapatılırken hata:", e, flush=True)
        # Kuyruk meşgulken kapat işi hiç çalışmamış olabilir: gizli terminal kuyruğu atlayarak kapatılır (L5)
        try:
            await asyncio.wait_for(asyncio.to_thread(kaynak_mt5.acil_kapat), 25)
        except Exception as e2:
            print("MT5 acil kapatma hatası:", e2, flush=True)
    try:
        motor.nabiz()  # son canlı an: bir sonraki açılışta buradan telafi
        motor.telafi_bekliyor = True  # kapanana kadar gelen fiyatlar işlenmesin (veritabanı kapanıyor)
        motor.kapat()
    except Exception as e:
        print("Sanal işlem kapatılırken hata:", e, flush=True)
    if sonra:
        try:
            sonra()
        except Exception as e:
            print("Kapanırken hata:", e, flush=True)
    asyncio.get_running_loop().call_later(0.3, lambda: os._exit(0))


# ---------- Güncelleme ----------
guncelleme = {"bilgi": None, "zaman": 0, "suruyor": False}


async def guncelleme_denetle(app, zorla=False):
    """GitHub'daki son sürüm (30 dk önbellekli). İnternet yoksa ya da GitHub yanıt vermezse hata döner, program etkilenmez."""
    yanit = {"mevcut": SURUM, "gelistirme": guncelleyici.gelistirme_kopyasi(KOK), "son": None, "var": False}
    if zorla or time.time() - guncelleme["zaman"] > 1800 or not guncelleme["bilgi"]:
        try:
            basliklar = {"Accept": "application/vnd.github+json", "User-Agent": "Kandil-guncelleyici"}
            async with app["oturum"].get(guncelleyici.API, headers=basliklar, timeout=ClientTimeout(total=10)) as r:
                if r.status != 200:
                    raise RuntimeError(f"GitHub yanıtı {r.status}")
                guncelleme["bilgi"] = guncelleyici.surum_bilgisi(await r.json(content_type=None))
                guncelleme["zaman"] = time.time()
        except Exception as e:
            yanit["hata"] = f"Son sürüm denetlenemedi: {e}"
            return yanit
    yanit["son"] = guncelleme["bilgi"]
    yanit["var"] = guncelleyici.yeni_mi(guncelleme["bilgi"]["surum"])
    return yanit


async def api_guncelleme(req):
    if req.query.get("yerel") == "1":  # yalnızca kurulu sürüm (internete gitmez)
        return web.json_response({"mevcut": SURUM, "gelistirme": guncelleyici.gelistirme_kopyasi(KOK)})
    return web.json_response(await guncelleme_denetle(req.app, req.query.get("zorla") == "1"))


def yeni_sunucuyu_baslat():
    """Güncellemeden sonra: aynı Python ile yeni sunucuyu arka planda başlat. Yeni sunucu bu süreç portu bırakana
    kadar bekler (GRAFIK_BEKLE) ve günlüğünü veri/sunucu.log'a yazar."""
    bayrak = (0x00000008 | 0x00000200) if os.name == "nt" else 0  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    VERI.mkdir(exist_ok=True)
    gunluk = open(VERI / "sunucu.log", "ab")  # yeni sürüm import'ta düşerse hata kaybolmasın (L16)
    subprocess.Popen([sys.executable, "-I", "-u", str(Path(__file__).resolve())], cwd=str(KOK), env={**os.environ, "GRAFIK_BEKLE": "1"},
                     stdin=subprocess.DEVNULL, stdout=gunluk, stderr=subprocess.STDOUT, creationflags=bayrak, close_fds=True)


async def api_guncelle(req):
    """Son sürümü indirip kurar, sonra sunucuyu yeniden başlatır. Pencere yeni sürüm yanıt verene kadar bekleyip yenilenir."""
    if guncelleme["suruyor"]:
        return web.json_response({"hata": "Güncelleme zaten sürüyor."}, status=409)
    guncelleme["suruyor"] = True  # GitHub isteğinden önce: iki pencereden aynı anda basılınca ikisi de kurmasın (L14)
    try:
        yanit = await guncellemeyi_kur(req)
    except Exception:
        guncelleme["suruyor"] = False
        raise
    if not yanit.get("tamam"):
        guncelleme["suruyor"] = False
        return web.json_response({k: v for k, v in yanit.items() if k != "durum"}, status=yanit.get("durum", 500))
    # Yanıt pencereye ulaşsın, sonra kapan ve yeni sürümle yeniden başla
    asyncio.get_running_loop().call_later(0.5, lambda: asyncio.ensure_future(duzgun_kapat(sonra=yeni_sunucuyu_baslat)))
    return web.json_response(yanit)


async def guncellemeyi_kur(req):
    bilgi = await guncelleme_denetle(req.app, zorla=True)
    if bilgi["gelistirme"]:
        return {"hata": "Bu klasör bir git deposu (geliştirme kopyası): güncellemeyi git ile yap.", "durum": 400}
    if bilgi.get("hata") or not bilgi["var"]:
        return {"hata": bilgi.get("hata") or f"Zaten en son sürüm kurulu ({SURUM}).", "durum": 400}
    son = bilgi["son"]
    if not guncelleyici.indirme_izinli(son.get("zip")):
        return {"hata": "Sürümde indirilecek paket bulunamadı.", "durum": 400}
    try:
        print(f"Güncelleme indiriliyor: {son['zip']}", flush=True)
        async with req.app["oturum"].get(son["zip"], headers={"User-Agent": "Kandil-guncelleyici"}, timeout=ClientTimeout(total=600)) as r:
            if r.status != 200:
                raise RuntimeError(f"İndirme başarısız (HTTP {r.status})")
            parcalar, boy = [], 0
            async for p in r.content.iter_chunked(1 << 16):
                boy += len(p)
                if boy > guncelleyici.EN_BUYUK_PAKET:
                    raise RuntimeError("Paket beklenenden çok büyük")
                parcalar.append(p)
        sonuc = await asyncio.get_running_loop().run_in_executor(None, guncelleyici.kur, b"".join(parcalar), KOK, son["surum"], lambda *a: print(*a, flush=True))
    except Exception as e:
        print("Güncelleme hatası:", e, flush=True)
        return {"hata": str(e), "durum": 500}
    return {"tamam": True, **sonuc}


async def ana_sayfa(req):
    return web.FileResponse(WEB / "index.html")


IZINLI_HOST = {f"localhost:{PORT}", f"127.0.0.1:{PORT}", f"[::1]:{PORT}"}


@web.middleware
async def yalniz_bu_sayfa(req, handler):
    """Başka bir web sitesi tarayıcı üzerinden bu yerel sunucuya istek atamasın (ör. /api/kapat, sanal emir, ayar yazma).
    Host denetimi DNS yeniden bağlama saldırısını, Origin denetimi siteler arası istekleri keser.
    Origin başlığı olmayan istekler (kapat.vbs, komut satırı) bu bilgisayardan gelir, serbesttir."""
    if req.headers.get("Host", "") not in IZINLI_HOST:
        return web.Response(status=403, text="Yasak: bu sunucu yalnızca kendi sayfasından kullanılır")
    origin = req.headers.get("Origin")
    if origin and origin.split("://", 1)[-1] not in IZINLI_HOST:
        return web.Response(status=403, text="Yasak: başka siteden istek")
    # GET de yan etki doğurabiliyor (sembol tanımı yazma, MT5 kuyruğu, güncelleme denetimi): başka bir sitenin
    # <img>/<script>/fetch ile attığı istekler Origin taşımayabilir, tarayıcının Sec-Fetch-Site başlığıyla kesilir (L10).
    # Başka siteden gelen bir bağlantıyla yalnızca sayfanın kendisi açılabilir (üst düzey gezinme, /api değil).
    site = req.headers.get("Sec-Fetch-Site", "")
    if site in ("cross-site", "same-site"):
        gezinme = req.headers.get("Sec-Fetch-Mode") == "navigate" and req.method == "GET" and not req.path.startswith("/api")
        if not gezinme:
            return web.Response(status=403, text="Yasak: başka siteden istek")
    return await handler(req)


# Ana sayfada yalnızca kendi dosyalarımızdan betik çalışır: bir Pine başlığına ya da çizim yazısına gizlenmiş
# <img onerror=...> gibi satır içi kod kaçış atlansa bile çalışmaz (R1, Q11). Pine işçisi ayrı bir belge olduğu için
# bu politika ona uygulanmaz (PineTS kendi içinde kod üretir).
CSP = "script-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"  # blob: editörün yazım denetimi için


@web.middleware
async def onbellek_yok(req, handler):
    yanit = await handler(req)
    if not req.path.startswith("/api"):
        yanit.headers["Cache-Control"] = "no-cache"
        if req.path == "/" or req.path.endswith((".html", ".htm", ".svg")):
            yanit.headers["Content-Security-Policy"] = CSP
    return yanit


async def mt5_hazirla(app):
    """Açılışta MT5'i arka planda aç ve bağlan. Terminalin soğuk açılışı ~10 sn sürer; sunucu ve
    pencere bunu beklemez (Binance hemen çalışır, MT5 istekleri bu bağlantı bitince sırayla yanıtlanır)."""
    try:
        await m5(kaynak_mt5._saglam)  # bağlı değilse bağlanır; başka bir istek önce bağladıysa hemen döner
    except Exception as e:
        print("MT5 bağlantı hatası:", e, flush=True)
    try:
        await mt5_kodlarini_duzelt()
    except Exception as e:
        print("MT5 kod düzeltme hatası:", e, flush=True)
    await m5(kaynak_mt5.kodlari_ayarla, [kayit.tanimlar[a]["kod"] for a in aktif if kayit.tanimlar[a]["kaynak"] == "mt5"])
    mt5_ilk["bitti"] = True
    app["gorevler"].append(asyncio.create_task(mt5_dongusu()))  # ilk turda bağlantı durumunu pencerelere yayar
    await onceki_kapanislar(app, [a for a in aktif if kayit.tanimlar[a]["kaynak"] == "mt5" and "onceki" not in durum.get(a, {})])


async def baslangic(app):
    app["oturum"] = ClientSession()
    UYG["app"] = app
    await aktifi_guncelle(app)
    app["gorevler"] = [asyncio.create_task(mt5_hazirla(app)), asyncio.create_task(onceki_dongusu(app)), asyncio.create_task(yayin_dongusu())]
    asyncio.create_task(katalog(app))
    app["gorevler"].append(asyncio.create_task(akislar.temizlik()))
    app["gorevler"].append(asyncio.create_task(mt5_uyku_dongusu()))
    app["gorevler"].append(asyncio.create_task(kur_dongusu()))
    app["gorevler"].append(asyncio.create_task(sanal_anlik_dongusu()))
    app["gorevler"].append(asyncio.create_task(sanal_zaman_dongusu()))
    app["gorevler"].append(asyncio.create_task(fonlama_dongusu(app)))
    if motor.telafi_bekliyor:
        app["gorevler"].append(asyncio.create_task(telafi_gorevi(app)))
    print(f"Hazır: http://localhost:{PORT}", flush=True)


async def bitis(app):
    for g in app["gorevler"] + list(arka_gorevler.values()):
        if g:
            g.cancel()
    akislar.hepsini_kapat()
    try:
        motor.nabiz()
    except Exception:
        pass
    motor.kapat()
    await app["oturum"].close()
    await m5(kaynak_mt5.kapat)


def uygulama():
    app = web.Application(middlewares=[yalniz_bu_sayfa, onbellek_yok], client_max_size=10 * 1024 * 1024)  # günlük görüntüleri için
    app.on_startup.append(baslangic)
    app.on_cleanup.append(bitis)
    app.router.add_get("/", ana_sayfa)
    app.router.add_get("/api/semboller", api_semboller)
    app.router.add_get("/api/ara", api_ara)
    app.router.add_post("/api/tanim", api_tanim)
    app.router.add_put("/api/liste", api_liste)
    app.router.add_post("/api/listeler", api_listeler)
    app.router.add_put("/api/bayrak", api_bayrak)
    app.router.add_get("/api/akis", api_akis)
    app.router.add_get("/api/mumlar", api_mumlar)
    app.router.add_get("/api/durum", api_durum_al)
    app.router.add_get("/api/saglik", api_saglik)
    app.router.add_put("/api/durum", api_durum_yaz)
    app.router.add_post("/api/kapat", api_kapat)
    app.router.add_get("/api/guncelleme", api_guncelleme)
    app.router.add_post("/api/guncelleme", api_guncelle)
    app.router.add_get("/api/gostergeler", api_gostergeler)
    app.router.add_get("/api/gosterge", api_gosterge_al)
    app.router.add_put("/api/gosterge", api_gosterge_yaz)
    app.router.add_delete("/api/gosterge", api_gosterge_sil)
    app.router.add_static("/gostergeler/", GOSTERGE)
    app.router.add_get("/api/sanal", api_sanal)
    app.router.add_get("/api/sanal/durum", api_sanal_durum)
    app.router.add_get("/api/sanal/ozellik", api_sanal_ozellik)
    app.router.add_get("/api/sanal/deger", api_sanal_deger)
    app.router.add_get("/api/sanal/istatistik", api_sanal_istatistik)
    app.router.add_post("/api/sanal/tekrar/mum", api_sanal_tekrar_mum)
    app.router.add_get("/api/sanal/gecmis", api_sanal_gecmis)
    app.router.add_put("/api/sanal/islem", api_sanal_islem)
    app.router.add_post("/api/sanal/gorsel", api_sanal_gorsel)
    GORSEL.mkdir(parents=True, exist_ok=True)
    app.router.add_static("/sanal_goruntuler/", GORSEL)
    app.router.add_route("*", "/api/sanal/hesap", api_sanal_hesap)
    app.router.add_post("/api/sanal/sifirla", api_sanal_sifirla)
    app.router.add_route("*", "/api/sanal/emir", api_sanal_emir)
    app.router.add_route("*", "/api/sanal/pozisyon", api_sanal_pozisyon)
    app.router.add_get("/ws", ws_canli)
    app.router.add_static("/", WEB)
    return app


def port_bos_mu(port):
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        s.close()


if __name__ == "__main__":
    if os.environ.pop("GRAFIK_BEKLE", None):
        # Güncellemeden sonra kendini yeniden başlatan sunucu: eski süreç portu bırakana kadar bekle, günlüğü dosyaya yaz
        for _ in range(150):
            if port_bos_mu(PORT):
                break
            time.sleep(0.2)
        try:
            sys.stdout = sys.stderr = open(VERI / "sunucu.log", "w", encoding="utf-8", buffering=1)
        except OSError:
            pass
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    # Kandil zaten açıksa ikinci sunucu hiçbir şeye (MT5 dahil) dokunmadan çıkar. aiohttp portu açılış işlerinden SONRA
    # bağladığı için bu denetim yapılmazsa ikinci kopya önce MT5'i açıp kapatır, ilk kopyayla çekişir.
    if not port_bos_mu(PORT):
        print(f"{PORT} portu kullanımda: Kandil zaten açık olabilir. Bu kopya kapanıyor.", flush=True)
        sys.exit(0)
    web.run_app(uygulama(), host="127.0.0.1", port=PORT, print=None)
