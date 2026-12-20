"""Kendi kendini güncelleme: GitHub'daki son sürümü bulur, indirilen paketi kurar.

Akış (sunucu.py çağırır): son_surum_bilgisi() ile GitHub'a sorulur -> kullanıcı "Güncelle" derse zip indirilir ->
kur() paketi açar, sürümünü denetler, gerekiyorsa paketleri kurar, dosyaları değiştirir -> sunucu kendini yeniden başlatır.

Kullanıcının verisine dokunulmaz: veri/ (ayarlar, çizimler, alarmlar, sanal hesaplar) ve gostergeler/benim/ (kendi
göstergeleri). Üzerine yazılan her dosyanın eski hâli veri/guncelleme/yedek-<eski sürüm>/ içine kopyalanır; kurulum
yarıda kalırsa o ana kadar yazılanlar geri alınır. Git deposu olan bir klasör (geliştirme kopyası) güncellenmez.
"""
import io, os, re, shutil, subprocess, sys, zipfile
from pathlib import Path

from surum import SURUM, DEPO

# Deneme için (GRAFIK_GUNCELLEME_API): sahte "son sürüm" bilgisi yerel bir sunucudan gelir, paket de oradan iner.
_DENEME_API = os.environ.get("GRAFIK_GUNCELLEME_API")
API = _DENEME_API or f"https://api.github.com/repos/{DEPO}/releases/latest"
INDIRME_ONEKLERI = (f"https://github.com/{DEPO}/releases/download/",) + ((_DENEME_API.rsplit("/", 1)[0] + "/",) if _DENEME_API else ())
KORUNAN = ("veri/", "gostergeler/benim/")
EN_BUYUK_PAKET = 200 * 1024 * 1024


def surum_sayisi(s):
    """'v0.1.12' -> (0, 1, 12). Karşılaştırma metinle değil sayıyla (0.1.10 > 0.1.9)."""
    sayilar = [int(x) for x in re.findall(r"\d+", str(s or "").split("-")[0])[:3]]
    return tuple(sayilar + [0] * (3 - len(sayilar)))


def yeni_mi(son, mevcut=SURUM):
    return bool(son) and surum_sayisi(son) > surum_sayisi(mevcut)


def gelistirme_kopyasi(kok):
    return (Path(kok) / ".git").exists()


def surum_bilgisi(j):
    """GitHub'ın 'son sürüm' yanıtından gerekenler."""
    etiket = j.get("tag_name") or ""
    zip_url = next((a.get("browser_download_url") for a in j.get("assets") or [] if str(a.get("name", "")).lower().endswith(".zip")), None)
    return {"surum": etiket.lstrip("vV"), "ad": j.get("name") or etiket, "notlar": j.get("body") or "",
            "zip": zip_url, "sayfa": j.get("html_url"), "tarih": j.get("published_at")}


def indirme_izinli(url):
    return isinstance(url, str) and url.startswith(INDIRME_ONEKLERI)


def paketi_ac(zip_bayt, hedef):
    """Zip'i hedef klasöre açar ve Kandil'in kök klasörünü döndürür (zip'te 'Kandil/' önekiyle gelir)."""
    with zipfile.ZipFile(io.BytesIO(zip_bayt)) as z:
        for ad in z.namelist():
            p = Path(ad)
            if p.is_absolute() or ".." in p.parts or ":" in ad:
                raise ValueError(f"Paket içinde güvensiz dosya yolu: {ad}")
        z.extractall(hedef)
    for aday in [hedef, *[d for d in hedef.iterdir() if d.is_dir()]]:
        if (aday / "sunucu" / "sunucu.py").is_file() and (aday / "sunucu" / "surum.py").is_file():
            return aday
    raise ValueError("İndirilen paket Kandil'e benzemiyor (sunucu/sunucu.py bulunamadı).")


def paket_surumu(kok):
    m = re.search(r'^SURUM\s*=\s*"([^"]+)"', (kok / "sunucu" / "surum.py").read_text(encoding="utf-8"), re.M)
    return m.group(1) if m else None


def dosyalar(kok):
    """Kurulacak dosyaların göreli yolları (kullanıcının verisi ve önbellek dosyaları hariç)."""
    for p in sorted(kok.rglob("*")):
        if not p.is_file():
            continue
        g = p.relative_to(kok).as_posix()
        if g.startswith(KORUNAN) or g.startswith(".git") or "__pycache__/" in g:
            continue
        yield g


PROGRAM_KLASORLERI = ("sunucu/", "web/", "gostergeler/hazir/", "testler/")


def dosyalari_degistir(yeni, kok, yedek):
    """yeni klasörün dosyalarını kok'a yazar. Var olanın eski hâli yedek'e kopyalanır; bir hata olursa o ana kadar
    yazılanlar geri alınır ve hata yükseltilir. Yeni sürümde olmayan program dosyaları (adı değişen hazır gösterge,
    kaldırılmış modül) yedeğe taşınır (L17). (değişen, eklenen) sayısını döndürür."""
    degisen, eklenen, kaldirilan = [], [], []
    yeniler = set(dosyalar(yeni))
    try:
        for g in dosyalar(kok):
            if g.startswith(PROGRAM_KLASORLERI) and g not in yeniler:
                (yedek / g).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(kok / g, yedek / g)
                (kok / g).unlink()
                kaldirilan.append(g)
        for g in dosyalar(yeni):
            hedef = kok / g
            if hedef.exists():
                (yedek / g).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(hedef, yedek / g)
                degisen.append(g)
            else:
                eklenen.append(g)
            hedef.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(yeni / g, hedef)
    except Exception as hata:
        geri_alinamayan = []  # yutulmuyor: kullanıcıya hangi dosyaların karışık kaldığı ve yedeğin yeri söylenir (L19)
        for g in degisen + kaldirilan:
            try:
                shutil.copyfile(yedek / g, kok / g)
            except Exception:
                geri_alinamayan.append(g)
        for g in eklenen:
            try:
                (kok / g).unlink(missing_ok=True)
            except Exception:
                geri_alinamayan.append(g)
        if geri_alinamayan:
            raise RuntimeError(f"{hata}. Geri alınamayan dosyalar: {', '.join(geri_alinamayan[:10])}"
                               f"{' …' if len(geri_alinamayan) > 10 else ''}. Eski dosyaların yedeği: {yedek}") from hata
        raise
    return len(degisen), len(eklenen)


def paketleri_kur(requirements, gunluk=print):
    """Yeni sürüm yeni bir Python paketi istiyorsa kurar (dosyalara dokunmadan önce; başarısızsa güncelleme durur)."""
    python = Path(sys.executable)
    if python.name.lower() == "pythonw.exe" and (python.parent / "python.exe").exists():
        python = python.parent / "python.exe"
    gunluk("Python paketleri kuruluyor:", requirements)
    calis = lambda dosya: subprocess.run([str(python), "-m", "pip", "install", "-r", str(dosya)], capture_output=True, text=True,
                                         timeout=900, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    s = calis(requirements)
    if s.returncode != 0:
        # MetaTrader5 isteğe bağlı: bu Python için tekerleği yoksa (ARM64, çok yeni sürüm) pip hiçbir paketi kurmuyordu.
        # MT5 satırı olmadan yeniden denenir; program yalnızca Binance ile çalışır (L3)
        satirlar = requirements.read_text(encoding="utf-8").splitlines()
        cekirdek = [x for x in satirlar if not x.strip().lower().startswith("metatrader5")]
        if len(cekirdek) != len(satirlar):
            gecici = requirements.with_name("requirements-cekirdek.txt")
            gecici.write_text("\n".join(cekirdek) + "\n", encoding="utf-8")
            s2 = calis(gecici)
            gecici.unlink(missing_ok=True)
            if s2.returncode == 0:
                gunluk("MetaTrader5 paketi kurulamadı (bu Python için yok olabilir); öteki paketler kuruldu, MT5 verisi kapalı kalır")
                return
        raise RuntimeError("Python paketleri kurulamadı:\n" + (s.stderr or s.stdout or "")[-1500:])


def kur(zip_bayt, kok, beklenen, gunluk=print):
    """İndirilen paketi kurar. Hata olursa kurulu program olduğu gibi kalır."""
    kok = Path(kok)
    if gelistirme_kopyasi(kok):
        raise ValueError("Bu klasör bir git deposu (geliştirme kopyası); güncellemeyi git ile yap.")
    is_klasoru = kok / "veri" / "guncelleme"
    acik = is_klasoru / "acik"
    shutil.rmtree(acik, ignore_errors=True)
    acik.mkdir(parents=True)
    try:
        yeni = paketi_ac(zip_bayt, acik)
        surum = paket_surumu(yeni)
        if surum != beklenen:
            raise ValueError(f"İndirilen paketin sürümü {surum}, beklenen {beklenen}. Güncelleme yapılmadı.")
        eski_req, yeni_req = kok / "requirements.txt", yeni / "requirements.txt"
        if yeni_req.exists() and (not eski_req.exists() or eski_req.read_bytes() != yeni_req.read_bytes()):
            paketleri_kur(yeni_req, gunluk)
        yedek = is_klasoru / f"yedek-{SURUM}"
        shutil.rmtree(yedek, ignore_errors=True)
        degisen, eklenen = dosyalari_degistir(yeni, kok, yedek)
        gunluk(f"Güncellendi: {SURUM} -> {surum} ({degisen} dosya değişti, {eklenen} yeni). Eski dosyalar: {yedek}")
        return {"surum": surum, "degisen": degisen, "eklenen": eklenen}
    finally:
        shutil.rmtree(acik, ignore_errors=True)
