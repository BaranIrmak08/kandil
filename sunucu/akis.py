"""Order flow için işlem akışı (footprint ve mum içi hacim profili).

YALNIZCA BELLEKTE: diske hiçbir şey yazılmaz. Bir grafikte footprint ya da mum içi profil açılınca o sembolün
işlemleri (aggTrade) Binance'ten canlı alınır, istenen saat kadar geçmiş bir kez indirilir. 90 saniye kimse
sormazsa akış kapanır ve bellek boşalır. En fazla 12 saat ya da 6 milyon işlem tutulur.

Her işlem: kimlik, zaman (ms), fiyat, miktar, alıcı mı başlattı (agresif alım = 1, agresif satım = 0).
"""
import asyncio, json, time
import numpy as np
from binance_kaynak import PIYASA

EN_COK_SAAT = 12
EN_COK_ISLEM = 6_000_000
BOS_KAPAT = 90          # sn: kimse sormazsa akışı kapat
AYNI_ANDA = 6           # geçmiş indirirken eşzamanlı istek
AGIRLIK_SINIRI = {"spot": 4500, "vadeli": 1800}  # dakikalık istek ağırlığı (Binance sınırı 6000 / 2400)


class Akis:
    def __init__(self, oturum, piyasa, kod):
        self.oturum, self.piyasa, self.kod = oturum, piyasa, kod
        self.eski = [np.empty(0, np.int64), np.empty(0, np.int64), np.empty(0), np.empty(0), np.empty(0, np.int8)]
        self.yeni = []            # canlı işlemler (kimlik, t, p, q, alıcı) — sık sık eskiye katılır
        self.gecmis_parcalar = []  # indirilen geçmiş parçaları (diziler)
        self.sinir = None         # bu kimlikten küçükler geçmişten, büyük-eşitler canlıdan gelir
        self.hedef_bas = None     # istenen en eski zaman (ms)
        self.en_eski = None
        self.yukleniyor = False
        self.ilerleme = 0.0
        self.hata = None
        self.canli_bagli = False
        self.son_kimlik = None    # canlı akıştan alınan son işlem kimliği: bağlantı kopunca boşluk buradan doldurulur
        self.son_erisim = time.time()
        self._hazir = asyncio.Event()
        self._gecmis_gorev = None
        self.gorev = asyncio.create_task(self._canli())

    # ---------- Canlı akış ----------
    async def _canli(self):
        url = f'{PIYASA[self.piyasa]["ws_islem"]}/ws/{self.kod.lower()}@aggTrade'
        while True:
            try:
                async with self.oturum.ws_connect(url, heartbeat=30) as ws:
                    self.canli_bagli = True
                    self.hata = None  # yeniden bağlandı: eski hata kalmasın
                    if self.son_kimlik is not None:
                        # Kopukken (Binance 24 saatte bir keser, ağ, uyku) gelen işlemler REST'ten doldurulur (L12)
                        asyncio.create_task(self._bosluk_doldur(self.son_kimlik + 1))
                    if self.sinir is None:
                        # Bağlandıktan SONRA son işlem kimliğini al: aradaki işlemler zaten canlı akıştan gelir
                        son = await self._getir({"symbol": self.kod, "limit": 1})
                        self.sinir = (son[0]["a"] + 1) if son else 0
                        self._hazir.set()
                    async for msg in ws:
                        d = json.loads(msg.data)
                        if d.get("e") == "aggTrade" and d["a"] >= self.sinir:
                            self.yeni.append((d["a"], d["T"], float(d["p"]), float(d["q"]), 0 if d["m"] else 1))
                            self.son_kimlik = d["a"]
            except asyncio.CancelledError:
                raise
            except Exception as e:
                self.hata = f"canlı akış: {e}"
            self.canli_bagli = False
            await asyncio.sleep(3)

    async def _bosluk_doldur(self, bas):
        """bas kimliğinden ileri, canlı akışın yeniden başladığı yere kadar işlemleri indirir (en çok 200 istek)."""
        try:
            for _ in range(200):
                v = await self._getir({"symbol": self.kod, "fromId": bas, "limit": 1000})
                if not v:
                    return
                self.gecmis_parcalar.append([np.array([x["a"] for x in v], np.int64), np.array([x["T"] for x in v], np.int64),
                                             np.array([float(x["p"]) for x in v]), np.array([float(x["q"]) for x in v]),
                                             np.array([0 if x["m"] else 1 for x in v], np.int8)])
                bas = v[-1]["a"] + 1
                canli_ilk = min((x[0] for x in self.yeni), default=None)
                if len(v) < 1000 or (canli_ilk is not None and bas >= canli_ilk):
                    return  # canlı akışa ulaşıldı (tekrar edenleri _birlestir atar)
        except Exception as e:
            self.hata = f"kopukluk doldurulamadı: {e}"

    # ---------- Geçmiş ----------
    async def _getir(self, params):
        async with self.oturum.get(PIYASA[self.piyasa]["rest"] + "/aggTrades", params=params) as r:
            agirlik = int(r.headers.get("X-MBX-USED-WEIGHT-1M") or r.headers.get("x-mbx-used-weight-1m") or 0)
            if r.status in (418, 429):
                raise RuntimeError("Binance istek sınırı aşıldı, biraz bekleniyor")
            if r.status != 200:
                raise RuntimeError(f"Binance {r.status}: {(await r.text())[:120]}")
            veri = await r.json()
        if agirlik > AGIRLIK_SINIRI[self.piyasa]:
            await asyncio.sleep(60 - time.time() % 60 + 1)  # dakikalık sınır yenilenene kadar bekle
        return veri

    def gecmis_iste(self, saat):
        saat = max(0.0, min(float(saat), EN_COK_SAAT))
        hedef = int((time.time() - saat * 3600) * 1000)
        if self.hedef_bas is None or hedef < self.hedef_bas - 60_000:
            self.hedef_bas = hedef
            if saat > 0 and not (self._gecmis_gorev and not self._gecmis_gorev.done()):
                self.yukleniyor = True  # hemen: ilk cevap "yükleniyor" desin ki tarayıcı geçmişi sonra tekrar istesin
                self._gecmis_gorev = asyncio.create_task(self._gecmis())

    async def _gecmis(self):
        self.yukleniyor, self.hata = True, None
        try:
            await asyncio.wait_for(self._hazir.wait(), 20)
            # Elimizdeki en eski işlemin kimliğinden geriye doğru indir (daha önce indirilenler tekrar inmez)
            ust = min([self.sinir] + ([int(self.eski[0].min())] if len(self.eski[0]) else []) + [int(p[0].min()) for p in self.gecmis_parcalar])
            simdi = time.time() * 1000
            while ust > 0:
                hedef = self.hedef_bas
                idler = [ust - 1000 * (j + 1) for j in range(AYNI_ANDA)]
                sonuclar = await asyncio.gather(*[self._getir({"symbol": self.kod, "fromId": max(0, i), "limit": 1000}) for i in idler])
                en_eski = None
                for i, v in zip(idler, sonuclar):
                    v = [x for x in v if x["a"] < ust and x["a"] >= max(0, i)]
                    if not v:
                        continue
                    self.gecmis_parcalar.append([np.array([x["a"] for x in v], np.int64), np.array([x["T"] for x in v], np.int64),
                                                 np.array([float(x["p"]) for x in v]), np.array([float(x["q"]) for x in v]),
                                                 np.array([0 if x["m"] else 1 for x in v], np.int8)])
                    t0 = v[0]["T"]
                    en_eski = t0 if en_eski is None else min(en_eski, t0)
                ust = max(0, idler[-1])
                if en_eski is None:
                    break
                self.en_eski = en_eski if self.en_eski is None else min(self.en_eski, en_eski)
                self.ilerleme = min(1.0, (simdi - self.en_eski) / max(1, simdi - hedef))
                if self.en_eski <= hedef or self._sayi() > EN_COK_ISLEM:
                    break
            self.ilerleme = 1.0
        except Exception as e:
            self.hata = f"geçmiş indirilemedi: {e}"
            self.hedef_bas = None  # sonraki istekte yeniden denensin; tarayıcı "tam alındı" sanmasın (L13)
        finally:
            self.yukleniyor = False

    # ---------- Bellek ----------
    def _sayi(self):
        return len(self.eski[0]) + len(self.yeni) + sum(len(p[0]) for p in self.gecmis_parcalar)

    def _birlestir(self):
        parcalar = [self.eski] + self.gecmis_parcalar
        self.gecmis_parcalar = []
        if self.yeni:
            y = self.yeni; self.yeni = []
            parcalar.append([np.array([x[k] for x in y], dt) for k, dt in enumerate((np.int64, np.int64, float, float, np.int8))])
        if len(parcalar) == 1:
            return
        birlesik = [np.concatenate([p[k] for p in parcalar]) for k in range(5)]
        sira = np.argsort(birlesik[0], kind="stable")
        birlesik = [d[sira] for d in birlesik]
        tekil = np.ones(len(birlesik[0]), bool); tekil[1:] = birlesik[0][1:] != birlesik[0][:-1]
        birlesik = [d[tekil] for d in birlesik]
        # Sınırlar: 12 saatten eski ve 6 milyondan fazlası atılır
        alt = int((time.time() - EN_COK_SAAT * 3600) * 1000)
        tut = birlesik[1] >= alt
        if tut.sum() > EN_COK_ISLEM:
            tut[: len(tut) - EN_COK_ISLEM] = False
        self.eski = [d[tut] for d in birlesik]
        if len(self.eski[1]):
            self.en_eski = int(self.eski[1].min())

    # ---------- Sorgu ----------
    def ozet(self, tf_ms, adim, bas):
        """bas'tan (ms) itibaren her mumun her fiyat seviyesindeki agresif alım ve satım hacmi."""
        self.son_erisim = time.time()
        self._birlestir()
        _, t, p, q, a = self.eski
        if bas:
            i = int(np.searchsorted(t, bas)) if len(t) and np.all(t[1:] >= t[:-1]) else None
            if i is not None:
                t, p, q, a = t[i:], p[i:], q[i:], a[i:]
            else:
                m = t >= bas; t, p, q, a = t[m], p[m], q[m], a[m]
        if not len(t):
            return []
        cubuk = (t // tf_ms) * tf_ms
        seviye = np.floor(p / adim + 1e-9).astype(np.int64)
        smin = int(seviye.min()); sk = seviye - smin; L = int(sk.max()) + 1
        cu, ci = np.unique(cubuk, return_inverse=True)
        u, ters = np.unique(ci.astype(np.int64) * L + sk, return_inverse=True)
        qa = q * a
        alis = np.bincount(ters, weights=qa); satis = np.bincount(ters, weights=q - qa)
        sira = u // L; lv = (u % L) + smin
        out, onceki = [], -1
        for k in range(len(u)):
            if sira[k] != onceki:
                onceki = sira[k]; out.append({"t": int(cu[sira[k]]), "s": []})
            out[-1]["s"].append([round(float(lv[k]) * adim, 10), round(float(alis[k]), 6), round(float(satis[k]), 6)])
        return out

    def durum(self):
        return {"yukleniyor": self.yukleniyor, "ilerleme": round(self.ilerleme, 3), "en_eski": self.en_eski,
                "canli": self.canli_bagli, "hata": self.hata, "islem": self._sayi()}

    def kapat(self):
        self.gorev.cancel()
        if self._gecmis_gorev:
            self._gecmis_gorev.cancel()


class AkisYoneticisi:
    def __init__(self):
        self.akislar = {}

    def al(self, oturum, piyasa, kod, saat):
        anahtar = (piyasa, kod)
        a = self.akislar.get(anahtar)
        if a is None:
            a = self.akislar[anahtar] = Akis(oturum, piyasa, kod)
            print(f"Order flow akışı açıldı: {piyasa} {kod}", flush=True)
        a.son_erisim = time.time()
        a.gecmis_iste(saat)
        return a

    async def temizlik(self):
        while True:
            await asyncio.sleep(30)
            for anahtar, a in list(self.akislar.items()):
                if time.time() - a.son_erisim > BOS_KAPAT:
                    a.kapat(); del self.akislar[anahtar]
                    print(f"Order flow akışı kapandı (kullanılmıyor): {anahtar[0]} {anahtar[1]}", flush=True)

    def hepsini_kapat(self):
        for a in self.akislar.values():
            a.kapat()
        self.akislar.clear()
