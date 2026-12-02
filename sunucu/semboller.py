"""Sembol kaydı: izleme listesi, bilinen sembol tanımları ve arama kataloğu."""
import json, os, re
from pathlib import Path

# İlk açılıştaki izleme listesi: (ekrandaki ad, kaynak, kaynaktaki kod, ondalık, açıklama, tür)
VARSAYILAN = [
    ("BTCUSDT", "binance", "BTCUSDT", 2, "Bitcoin / TetherUS", "kripto"),
    ("ETHUSDT", "binance", "ETHUSDT", 2, "Ethereum / TetherUS", "kripto"),
    ("SOLUSDT", "binance", "SOLUSDT", 2, "Solana / TetherUS", "kripto"),
    ("BNBUSDT", "binance", "BNBUSDT", 2, "BNB / TetherUS", "kripto"),
    ("XRPUSDT", "binance", "XRPUSDT", 4, "XRP / TetherUS", "kripto"),
    ("XAGUSD", "mt5", "XAGUSD", 3, "Gümüş / ABD Doları", "emtia"),
    ("XAUUSD", "mt5", "XAUUSD", 2, "Altın / ABD Doları", "emtia"),
    ("NAS100", "mt5", "USTEC", 1, "ABD Teknoloji 100 (CFD)", "endeks"),
    ("SP500", "mt5", "US500", 2, "ABD 500 (CFD)", "endeks"),
    ("US30", "mt5", "US30", 1, "ABD 30 (CFD)", "endeks"),
    ("GER40", "mt5", "DE40", 1, "Almanya 40 (CFD)", "endeks"),
    ("EURUSD", "mt5", "EURUSD", 5, "Euro / ABD Doları", "forex"),
    ("GBPUSD", "mt5", "GBPUSD", 5, "İngiliz Sterlini / ABD Doları", "forex"),
    ("USDJPY", "mt5", "USDJPY", 3, "ABD Doları / Japon Yeni", "forex"),
    ("AUDUSD", "mt5", "AUDUSD", 5, "Avustralya Doları / ABD Doları", "forex"),
    ("USDCAD", "mt5", "USDCAD", 5, "ABD Doları / Kanada Doları", "forex"),
    ("EURJPY", "mt5", "EURJPY", 3, "Euro / Japon Yeni", "forex"),
    ("EURGBP", "mt5", "EURGBP", 5, "Euro / İngiliz Sterlini", "forex"),
    ("GBPJPY", "mt5", "GBPJPY", 3, "İngiliz Sterlini / Japon Yeni", "forex"),
]
# Kurumlar aynı enstrümana farklı adlar veriyor. Anahtar programdaki standart ad (TradingView'da alışık olunan),
# liste kurumlarda görülen adlar. Kurum ekleri (.a, m, .cash, #...) ayrıca atılır, buraya yazmaya gerek yok.
ESDEGER = {
    "NAS100": ["USTEC", "US100", "NAS100", "NDX100", "USTECH", "USTECH100", "NQ100", "NASDAQ100", "USTEC100", "NAS100USD", "NDX"],
    "SP500": ["US500", "SPX500", "SP500", "USSPX500", "US500CASH", "SPX", "SPX500USD"],
    "US30": ["US30", "DJ30", "WS30", "DOW30", "USA30", "DJI30", "US30CASH", "US30USD", "DJI"],
    "GER40": ["DE40", "GER40", "DAX40", "DE30", "GER30", "DAX", "GER40CASH", "DE30EUR", "DE40EUR", "GER40EUR"],
    "UK100": ["UK100", "FTSE100", "GB100", "FTSE", "UK100GBP"],
    "JP225": ["JP225", "JPN225", "NIKKEI225", "NI225", "JAPAN225", "JP225USD"],
    "FRA40": ["FR40", "FRA40", "CAC40", "F40", "FR40EUR"],
    "EU50": ["EU50", "EUSTX50", "STOXX50", "ESTX50", "EU50EUR"],
    "HK50": ["HK50", "HSI50", "HK33", "HSI", "HK33HKD"],
    "AUS200": ["AUS200", "AU200", "ASX200", "AU200AUD"],
    "XAUUSD": ["XAUUSD", "GOLD"],
    "XAGUSD": ["XAGUSD", "SILVER"],
    "USOIL": ["USOIL", "XTIUSD", "WTI", "USOUSD", "WTIUSD", "CRUDEOIL", "WTICOUSD"],
    "UKOIL": ["UKOIL", "XBRUSD", "BRENT", "UKOUSD", "BRENTUSD", "BCOUSD"],
    "NATGAS": ["XNGUSD", "NATGAS", "NGAS", "NGUSD", "NATGASUSD"],
    "DXY": ["DXY", "USDX", "USDINDEX"],
}
_ESDEGER_TERS = {kod: ad for ad, kodlar in ESDEGER.items() for kod in kodlar}
# Ayraçtan sonra gelince atılan büyük harfli ekler (küçük harfli ekler her zaman atılır: .a, .pro, .cash...)
_BUYUK_EKLER = {"US", "NAS", "NASDAQ", "NYSE", "OQ", "N", "CASH", "SPOT", "PRO", "RAW", "ECN", "STD", "MINI", "M"}


def cekirdek(isim):
    """Kurum ekini atar: '#AAPL'→'AAPL', 'EURUSDm'→'EURUSD', 'US100.cash'→'US100', 'AAPL.US'→'AAPL'.
    'BRK.B' gibi asıl adın parçası olan ekler kalır."""
    s = isim.lstrip("#_.!")
    m = re.match(r"^(.+?)([.\-_#+!])(.*)$", s)
    if m and (not m.group(3) or m.group(3).islower() or m.group(3).upper() in _BUYUK_EKLER):
        s = m.group(1)
    m = re.fullmatch(r"([A-Z0-9]{4,})([a-z]{1,3})", s)  # Exness tipi: EURUSDm, XAUUSDc
    if m:
        s = m.group(1)
    return s.upper()


def standart_ad(kod, hisse=False):
    """Kurumdaki kod → programdaki ad: 'US100.cash'→'NAS100', 'EURUSDm'→'EURUSD', 'GOLD'→'XAUUSD'.
    Hisse ve ETF'lerde eşdeğer adlar kullanılmaz: GOLD (Barrick), DAX (ETF), WTI (W&T) birer hisse adıdır."""
    c = cekirdek(kod)
    return c if hisse else _ESDEGER_TERS.get(c, c)


def _hisse_mi(isimler, kod):
    return isinstance(isimler, dict) and isimler.get(kod) == "hisse"


def _tercih(kod, ad):
    """Aynı enstrümanın birden fazla kodu varsa: adın kendisi, eki olmayan, eşdeğer listesinde önde olan, kısa olan."""
    c = cekirdek(kod)
    liste = ESDEGER.get(ad, [])
    return (kod.upper() != ad, c != kod.upper(), liste.index(c) if c in liste else 99, len(kod), kod)


def ad_dizini(isimler):
    """{standart ad: [kurumdaki kodlar]}. isimler bir küme ya da {kod: tür} sözlüğü olabilir."""
    d = {}
    for i in isimler:
        d.setdefault(standart_ad(i, _hisse_mi(isimler, i)), []).append(i)
    return d


def kod_bul(ad, isimler, dizin=None, hisse=False):
    """Standart ad ya da başka kurumdaki kod → bu kurumdaki kod (bulunamazsa None)."""
    if ad in isimler:
        return ad
    hedef = standart_ad(ad, hisse)
    adaylar = [x for x in (dizin or ad_dizini(isimler)).get(hedef, []) if _hisse_mi(isimler, x) == hisse or not isinstance(isimler, dict)]
    return min(adaylar, key=lambda x: _tercih(x, hedef)) if adaylar else None


def katalog_adlari(kodlar):
    """Kurumdaki kodlara ekranda görünecek ad verir. kodlar bir liste ya da {kod: tür} sözlüğü.
    Aynı ada düşen kodlardan tercihli olan standart adı alır, diğerleri kendi kodunu ad olarak kullanır."""
    secilen = {}
    for ad, liste in ad_dizini(kodlar).items():
        secilen[min(liste, key=lambda x: _tercih(x, ad))] = ad
    return {k: secilen.get(k, k) for k in kodlar}

ZAMAN_DILIMLERI = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "1w", "1M"]


def tanim(ad, kaynak, kod, ondalik, aciklama, tur):
    return {"ad": ad, "kaynak": kaynak, "kod": kod, "ondalik": ondalik, "aciklama": aciklama, "tur": tur}


# TradingView'daki bayrak renkleri (bir sembolün tek bayrağı olur)
BAYRAKLAR = {"kirmizi": ("Kırmızı", "#f23645"), "mavi": ("Mavi", "#2962ff"), "yesil": ("Yeşil", "#089981"),
             "turuncu": ("Turuncu", "#ff9800"), "mor": ("Mor", "#9c27b0"), "turkuaz": ("Turkuaz", "#00bcd4"),
             "pembe": ("Pembe", "#e91e63")}


class Kayit:
    """veri/semboller.json:
    {"listeler": [{"id", "ad", "semboller": [ad, ...]}], "secili": liste id ya da "b:<renk>",
     "bayraklar": {renk: [ad, ...]}, "tanimlar": {ad: tanım}}
    Eski biçim ({"liste": [...]}) okununca tek listeye çevrilir."""

    def __init__(self, dosya: Path):
        self.dosya = dosya
        self.tanimlar = {s[0]: tanim(*s) for s in VARSAYILAN}
        self.listeler = [{"id": "1", "ad": "İzleme listesi", "semboller": [s[0] for s in VARSAYILAN]}]
        self.secili = "1"
        self.bayraklar = {}
        try:
            v = json.loads(dosya.read_text(encoding="utf-8"))
            self.tanimlar.update(v.get("tanimlar", {}))
            if v.get("listeler"):
                self.listeler = v["listeler"]
                self.secili = v.get("secili", self.listeler[0]["id"])
                self.bayraklar = {r: l for r, l in v.get("bayraklar", {}).items() if r in BAYRAKLAR}
            elif "liste" in v:
                self.listeler[0]["semboller"] = v["liste"]
        except (FileNotFoundError, json.JSONDecodeError):
            pass
        for l in self.listeler:
            l["semboller"] = [a for a in dict.fromkeys(l["semboller"]) if a in self.tanimlar]
        for r in self.bayraklar:
            self.bayraklar[r] = [a for a in dict.fromkeys(self.bayraklar[r]) if a in self.tanimlar]
        if not self._gecerli(self.secili):
            self.secili = self.listeler[0]["id"]

    # ----- gösterilen liste -----
    def _gecerli(self, kimlik):
        return (kimlik.startswith("b:") and kimlik[2:] in BAYRAKLAR) or any(l["id"] == kimlik for l in self.listeler)

    def _liste(self, kimlik):
        return next((l for l in self.listeler if l["id"] == kimlik), None)

    @property
    def liste(self):
        """Ekrandaki listenin sembolleri (canlı fiyatı izlenen)."""
        if self.secili.startswith("b:"):
            return list(self.bayraklar.get(self.secili[2:], []))
        return list(self._liste(self.secili)["semboller"])

    @liste.setter
    def liste(self, adlar):
        adlar = [a for a in dict.fromkeys(adlar) if a in self.tanimlar]
        if self.secili.startswith("b:"):
            renk = self.secili[2:]
            for a in set(self.bayraklar.get(renk, [])) - set(adlar):
                self.bayrak(a, None)
            for a in adlar:
                if self.bayrak_rengi(a) != renk:
                    self.bayrak(a, renk)
            self.bayraklar[renk] = adlar
        else:
            self._liste(self.secili)["semboller"] = adlar

    # ----- listeler -----
    def liste_yeni(self, ad, semboller=()):
        kimlik = str(max([int(l["id"]) for l in self.listeler if l["id"].isdigit()] + [0]) + 1)
        self.listeler.append({"id": kimlik, "ad": (ad or "Yeni liste").strip()[:60], "semboller": [a for a in dict.fromkeys(semboller) if a in self.tanimlar]})
        self.secili = kimlik
        return kimlik

    def liste_adlandir(self, kimlik, ad):
        l = self._liste(kimlik)
        if l and ad.strip():
            l["ad"] = ad.strip()[:60]

    def liste_sil(self, kimlik):
        if len(self.listeler) > 1 and self._liste(kimlik):
            self.listeler = [l for l in self.listeler if l["id"] != kimlik]
            if self.secili == kimlik:
                self.secili = self.listeler[0]["id"]

    def liste_sec(self, kimlik):
        if self._gecerli(kimlik):
            self.secili = kimlik

    # ----- bayraklar -----
    def bayrak_rengi(self, ad):
        return next((r for r, l in self.bayraklar.items() if ad in l), None)

    def bayrak(self, ad, renk):
        """Sembole bayrak koy (renk) ya da kaldır (None). Bir sembolün tek bayrağı olur."""
        for l in self.bayraklar.values():
            if ad in l:
                l.remove(ad)
        if renk in BAYRAKLAR and ad in self.tanimlar:
            self.bayraklar.setdefault(renk, []).append(ad)

    def paket(self):
        """İstemciye giden liste bilgisi."""
        return {"listeler": [{"id": l["id"], "ad": l["ad"], "n": len(l["semboller"])} for l in self.listeler],
                "secili": self.secili,
                "bayraklar": {a: r for r, l in self.bayraklar.items() for a in l},
                "bayrak_renkleri": [{"id": r, "ad": ad, "renk": renk, "n": len(self.bayraklar.get(r, []))} for r, (ad, renk) in BAYRAKLAR.items()]}

    def kaydet(self):
        self.dosya.parent.mkdir(exist_ok=True)
        gecici = self.dosya.with_suffix(".tmp")
        gecici.write_text(json.dumps({"listeler": self.listeler, "secili": self.secili, "bayraklar": self.bayraklar, "tanimlar": self.tanimlar},
                                     ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(gecici, self.dosya)

    def ekle(self, t):
        if t["ad"] not in self.tanimlar:
            self.tanimlar[t["ad"]] = t
            self.kaydet()
        return self.tanimlar[t["ad"]]
