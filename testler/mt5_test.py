"""MT5 saat düzeni ve sembol adı eşleme testleri:  python -I testler/mt5_test.py

1) Uydurma kurumlar: dört farklı saat düzeni için haftalık açılışlar üretir, doğru düzenin bulunduğunu denetler.
2) Uydurma sembol listeleri: farklı kurumların adlandırmalarıyla standart adların doğru koda eşlendiğini denetler.
3) Gerçek MT5 (açıksa): bulunan saat düzeni, katalogdaki ad değişiklikleri, son mumların zamanı.
"""
import sys, datetime as dt, time
from pathlib import Path
from zoneinfo import ZoneInfo

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "sunucu"))
import mt5_kaynak as m
from semboller import kod_bul, standart_ad, katalog_adlari, cekirdek

UTC = dt.timezone.utc
NY = ZoneInfo("America/New_York")
hata = 0


def dene(ad, kosul, ayrinti=""):
    global hata
    hata += not kosul
    print(f"{'✓' if kosul else '✕'} {ad}{'  ' + str(ayrinti) if ayrinti else ''}")


# ---------- 1) Saat düzeni ----------
def acilislar(sunucu_saati):
    """2 yıl boyunca her Pazar 17:00 NY açılışının sunucu saati; 3 haftada tatil yüzünden geç açılış."""
    out = []
    gun = dt.date(2024, 11, 3)
    for i in range(104):
        u = dt.datetime(gun.year, gun.month, gun.day, 17, tzinfo=NY).timestamp()
        s = sunucu_saati(u)
        if i in (8, 60, 95):
            s += 86400  # Pazartesi açılan hafta
        out.append(int(s))
        gun += dt.timedelta(days=7)
    return out


def yerel(u, bolge, fark):
    return dt.datetime.fromtimestamp(u, ZoneInfo(bolge)).replace(tzinfo=UTC).timestamp() + fark


kurumlar = {
    "New York + 7 (MetaQuotes, çoğu kurum)": (lambda u: yerel(u, "America/New_York", 7 * 3600), ("America/New_York", 7 * 3600)),
    "Sabit UTC+2": (lambda u: u + 2 * 3600, ("UTC", 2 * 3600)),
    "Sabit UTC+0": (lambda u: u, ("UTC", 0)),
    "Avrupa yaz saatli (EET)": (lambda u: yerel(u, "Europe/Athens", 0), ("Europe/Athens", 0)),
}
for ad, (f, beklenen) in kurumlar.items():
    sonuc = m.saat_modeli_bul(acilislar(f))
    dene(f"Saat düzeni: {ad}", sonuc is not None and sonuc[:2] == beklenen, sonuc)

# srv2utc / utc2srv eski formülle (NY+7) aynı mı ve birbirinin tersi mi
m.SAAT.update(bolge=NY, fark=7 * 3600)
eski_s2u = lambda ts: int((dt.datetime.fromtimestamp(ts, UTC).replace(tzinfo=None) - dt.timedelta(hours=7)).replace(tzinfo=NY).timestamp())
ornekler = [int(dt.datetime(2026, a, g, s, tzinfo=UTC).timestamp()) for a, g, s in [(1, 5, 10), (3, 10, 3), (7, 1, 23), (11, 2, 12), (11, 29, 0)]]
dene("srv2utc eski NY+7 formülüyle aynı", all(m.srv2utc(t) == eski_s2u(t) for t in ornekler))
dene("utc2srv ∘ srv2utc = kendisi", all(m.utc2srv(m.srv2utc(t)) == t for t in ornekler))

# ---------- 2) Sembol adları ----------
kurum_listeleri = {
    "MetaQuotes-Demo": {"EURUSD", "XAUUSD", "USTEC", "US500", "DE40", "US30", "AAPL", "BRK.B"},
    "Exness tipi": {"EURUSDm", "XAUUSDm", "USTECm", "US500m", "DE30m", "AAPLm"},
    "FTMO tipi": {"EURUSD", "XAUUSD", "US100.cash", "US500.cash", "GER40.cash", "US30.cash", "AAPL"},
    "IC Markets tipi": {"EURUSD", "EURUSD.a", "XAUUSD", "USTEC", "US500", "DE40", "#AAPL"},
    "Hisse ekli": {"EURUSD.pro", "GOLD", "NAS100", "SPX500", "GER40", "AAPL.US", "BRK.B.US"},
}
beklenen = {
    "MetaQuotes-Demo": {"EURUSD": "EURUSD", "XAUUSD": "XAUUSD", "NAS100": "USTEC", "SP500": "US500", "GER40": "DE40", "AAPL": "AAPL", "BRK.B": "BRK.B"},
    "Exness tipi": {"EURUSD": "EURUSDm", "XAUUSD": "XAUUSDm", "NAS100": "USTECm", "SP500": "US500m", "GER40": "DE30m", "AAPL": "AAPLm"},
    "FTMO tipi": {"EURUSD": "EURUSD", "NAS100": "US100.cash", "SP500": "US500.cash", "GER40": "GER40.cash", "US30": "US30.cash"},
    "IC Markets tipi": {"EURUSD": "EURUSD", "NAS100": "USTEC", "AAPL": "#AAPL"},
    "Hisse ekli": {"EURUSD": "EURUSD.pro", "XAUUSD": "GOLD", "NAS100": "NAS100", "SP500": "SPX500", "AAPL": "AAPL.US"},
}
for kurum, isimler in kurum_listeleri.items():
    for ad, kod in beklenen[kurum].items():
        bulunan = kod_bul(ad, isimler)
        dene(f"{kurum}: {ad} → {kod}", bulunan == kod, "" if bulunan == kod else f"bulunan {bulunan}")
dene("Başka kurumun koduyla arama: USTEC → US100.cash", kod_bul("USTEC", kurum_listeleri["FTMO tipi"]) == "US100.cash")
dene("Olmayan sembol → None", kod_bul("NZDCAD", kurum_listeleri["FTMO tipi"]) is None)
dene("BRK.B eki atılmaz", cekirdek("BRK.B") == "BRK.B", cekirdek("BRK.B"))
mq = {"GOLD": "hisse", "XAUUSD": "emtia", "DAX": "hisse", "DE40": "endeks", "WTI": "hisse", "AAPL": "hisse"}
dene("Hisse adı eşdeğer sayılmaz: GER40 → DE40 (DAX bir ETF)", kod_bul("GER40", mq) == "DE40", kod_bul("GER40", mq))
dene("Hisse adı eşdeğer sayılmaz: XAUUSD yoksa GOLD hissesine gitmez", kod_bul("XAUUSD", {"GOLD": "hisse"}) is None)
dene("Hisse adı eşdeğer sayılmaz: USOIL → WTI hissesine gitmez", kod_bul("USOIL", mq) is None)
dene("Barrick hissesi (GOLD) başka kurumda GOLD.US olarak bulunur", kod_bul("GOLD", {"XAUUSD": "emtia", "GOLD.US": "hisse"}, hisse=True) == "GOLD.US")
dene("Katalog adları: GOLD hissesi kendi adını korur", katalog_adlari(mq) == {k: k for k in mq} | {"DE40": "GER40"}, katalog_adlari(mq))
adlar = katalog_adlari(["EURUSD", "EURUSD.a", "USTEC"])
dene("Katalog: EURUSD.a kendi adını korur", adlar == {"EURUSD": "EURUSD", "EURUSD.a": "EURUSD.a", "USTEC": "NAS100"}, adlar)

# ---------- 3) Gerçek MT5 ----------
print("\n--- Gerçek MT5 ---")
import MetaTrader5 as mt5
k = m.MT5(["EURUSD", "XAUUSD", "USTEC"])
if not k.baglan():
    print("MT5 açılamadı, bu bölüm atlandı")
else:
    print("Bulunan saat düzeni:", m.SAAT["aciklama"])
    kayitli = {"NAS100": "USTEC", "SP500": "US500", "US30": "US30", "GER40": "DE40", "XAUUSD": "XAUUSD", "XAGUSD": "XAGUSD", "EURUSD": "EURUSD"}
    isim = k.isimler()
    dene("İzleme listesindeki MT5 sembolleri aynı koda eşleniyor", all(kod_bul(a, isim) == b for a, b in kayitli.items()), {a: kod_bul(a, isim) for a in kayitli})
    print("Canlı fiyattan fark:", None if k._canli_fark() is None else f"UTC {k._canli_fark() / 3600:+g} saat")
    dene("MetaQuotes-Demo için New York + 7 bulundu", str(m.SAAT["bolge"]) == "America/New_York" and m.SAAT["fark"] == 7 * 3600)
    katalog = [x[0] for x in k.katalog()]
    eski_takma = {"USTEC": "NAS100", "US500": "SP500", "DE40": "GER40"}
    yeni = katalog_adlari({x[0]: x[3] for x in k.katalog()})
    degisen = {kod: (eski_takma.get(kod, kod), yeni[kod]) for kod in katalog if eski_takma.get(kod, kod) != yeni[kod]}
    print(f"Katalog: {len(katalog)} sembol, eski adlandırmaya göre {len(degisen)} ad değişti")
    for kod, (e, y) in list(degisen.items())[:40]:
        print(f"   {kod}: {e} → {y}")
    son = k.mumlar("EURUSD", "1m", None, 1)
    if son:
        fark = time.time() - son[-1]["t"] / 1000
        print(f"EURUSD son 1 dk mum: {dt.datetime.fromtimestamp(son[-1]['t'] / 1000, UTC):%a %d %b %H:%M} UTC ({fark / 60:.0f} dk önce)")
    k.kapat()

print("\nSONUÇ:", "hepsi geçti" if not hata else f"{hata} test başarısız")
sys.exit(1 if hata else 0)
