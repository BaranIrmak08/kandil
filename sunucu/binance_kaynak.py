"""Binance'ten herkese açık veri (anahtar gerekmez). İki piyasa: spot ve vadeli (USDⓈ-M sürekli vadeli).

Mumlarda "ab": o mumda piyasa emriyle ALAN tarafın hacmi (taker buy). Satan taraf = v − ab, delta = 2·ab − v.
"""
import asyncio, json

PIYASA = {
    # Vadelide Binance akışları ayırdı: işlemler /market, emir defteri /public altında (eski adres işlem göndermiyor)
    "spot": {"rest": "https://api.binance.com/api/v3", "ws_islem": "wss://stream.binance.com:9443", "ws_kitap": "wss://stream.binance.com:9443"},
    "vadeli": {"rest": "https://fapi.binance.com/fapi/v1", "ws_islem": "wss://fstream.binance.com/market", "ws_kitap": "wss://fstream.binance.com/public"},
}


async def mumlar(oturum, kod, tf, bitis, n, piyasa="spot"):
    """bitis: bu UTC saniyeden ÖNCEKİ mumlar. 1000'den fazlası sayfa sayfa çekilir."""
    hepsi = []
    son = bitis * 1000 - 1 if bitis else None
    while len(hepsi) < n:
        p = {"symbol": kod, "interval": tf, "limit": min(1000, n - len(hepsi))}
        if son:
            p["endTime"] = son
        async with oturum.get(PIYASA[piyasa]["rest"] + "/klines", params=p) as r:
            if r.status != 200:
                print("Binance mum hatası:", r.status, await r.text(), flush=True)
                return None if not hepsi else hepsi
            veri = await r.json()
        if not veri:
            break
        parca = [{"t": x[0], "o": float(x[1]), "h": float(x[2]), "l": float(x[3]),
                  "c": float(x[4]), "v": float(x[5]), "ab": float(x[9])} for x in veri]
        hepsi = parca + hepsi
        son = parca[0]["t"] - 1
        if len(veri) < p["limit"]:
            break
    return hepsi


async def katalog(oturum, piyasa="spot"):
    """İşlem gören bütün semboller: (kod, açıklama, ondalık). Vadelide yalnızca sürekli (perpetual) sözleşmeler."""
    p = {"permissions": "SPOT"} if piyasa == "spot" else {}
    async with oturum.get(PIYASA[piyasa]["rest"] + "/exchangeInfo", params=p) as r:
        if r.status != 200:  # 418/429/451: boş liste sayılıp 1 saat önbelleğe giriyordu (L27)
            raise RuntimeError(f"Binance exchangeInfo HTTP {r.status}")
        v = await r.json()
    out = []
    for s in v.get("symbols", []):
        if s.get("status") != "TRADING" or (piyasa == "vadeli" and s.get("contractType") != "PERPETUAL"):
            continue
        tick = next((f["tickSize"] for f in s["filters"] if f["filterType"] == "PRICE_FILTER"), "0.01")
        tick = tick.rstrip("0")
        ondalik = len(tick.split(".")[1]) if "." in tick else 0
        ack = f'{s["baseAsset"]} / {s["quoteAsset"]}' + (" sürekli vadeli" if piyasa == "vadeli" else "")
        out.append((s["symbol"], ack, ondalik))
    return out


async def canli(oturum, kodlar, gonder, piyasa="spot"):
    """İşlemler (aggTrade) ve en iyi alış/satış (bookTicker) akışı. Koparsa yeniden bağlanır.
    aggTrade'deki "m" = alıcı yapıcı (maker) mı; değilse işlemi alıcı başlatmıştır (agresif alım)."""
    a = PIYASA[piyasa]
    islem = [f"{k.lower()}@aggTrade" for k in kodlar]
    kitap = [f"{k.lower()}@bookTicker" for k in kodlar]
    # Bağlantı başına akış sınırı var (vadeli 200, spot 1024) ve uzun adres reddedilebilir: akışlar 100'lük bağlantılara
    # bölünür; yoksa sınır aşılınca bağlantı sonsuz yeniden denemeye girip o piyasanın bütün fiyatları duruyordu (L24)
    parca = lambda liste: [liste[i:i + 100] for i in range(0, len(liste), 100)]
    if a["ws_islem"] == a["ws_kitap"]:
        isler = [(a["ws_islem"], p) for p in parca(islem + kitap)]
    else:
        isler = [(a["ws_islem"], p) for p in parca(islem)] + [(a["ws_kitap"], p) for p in parca(kitap)]
    await asyncio.gather(*[_akis(oturum, taban, p, gonder, piyasa) for taban, p in isler])


async def _akis(oturum, taban, akislar, gonder, piyasa):
    url = taban + "/stream?streams=" + "/".join(akislar)
    while True:
        try:
            async with oturum.ws_connect(url, heartbeat=30) as ws:
                print(f"Binance ({piyasa}) bağlandı", flush=True)
                async for msg in ws:
                    m = json.loads(msg.data)
                    d, akis = m["data"], m["stream"]
                    if akis.endswith("@aggTrade"):
                        gonder({"tip": "islem", "kod": d["s"], "p": float(d["p"]), "q": float(d["q"]), "t": d["T"], "alici": not d["m"]})
                    else:
                        gonder({"tip": "kitap", "kod": d["s"], "b": float(d["b"]), "a": float(d["a"])})
        except asyncio.CancelledError:
            raise
        except Exception as e:
            print(f"Binance ({piyasa}) bağlantısı koptu, 3 sn sonra yeniden:", e, flush=True)
        await asyncio.sleep(3)


_ozellik_onbellek = {}


async def sembol_ozellik(oturum, kod, piyasa="spot"):
    """Sanal işlem için: miktar adımı, en küçük miktar, fiyat adımı, kâr para birimi (yalnızca okuma)."""
    anahtar = (piyasa, kod)
    if anahtar in _ozellik_onbellek:
        return _ozellik_onbellek[anahtar]
    async with oturum.get(PIYASA[piyasa]["rest"] + "/exchangeInfo", params={"symbol": kod} if piyasa == "spot" else {}) as r:
        v = await r.json()
    s = next((x for x in v.get("symbols", []) if x["symbol"] == kod), None)
    if not s:
        return None
    f = {x["filterType"]: x for x in s["filters"]}
    lot = f.get("LOT_SIZE", {}); fiyat = f.get("PRICE_FILTER", {})
    tick = float(fiyat.get("tickSize", "0.01"))
    o = {"kaynak": "binance" if piyasa == "spot" else "vadeli", "kod": kod, "sozlesme": 1.0,
         "min": float(lot.get("minQty", "0")), "max": float(lot.get("maxQty", "0")) or None, "adim": float(lot.get("stepSize", "0")) or None,
         "tick": tick, "ondalik": max(0, -int(f"{tick:e}".split("e")[1])) if tick < 1 else 0,
         "karPara": s["quoteAsset"], "birim": s["baseAsset"]}
    _ozellik_onbellek[anahtar] = o
    return o
