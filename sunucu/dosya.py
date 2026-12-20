"""Ayar dosyalarını (durum.json, semboller.json) güvenli okuma ve yazma.

Okuma: BOM'lu UTF-8 de okunur. Dosya bozuksa sessizce boş sayılmaz (yoksa sonraki küçük kayıt bütün çizim, alarm ve
listeleri silerdi): bozuk dosya `<ad>.bozuk-<zaman>` adıyla kenara alınır, varsa son sağlam yedek (`<ad>.bak`) yüklenir
ve kullanıcıya gösterilecek bir uyarı döner.
Yazma: geçici dosyaya yazılır, diske zorlanır (fsync), eski sağlam dosya `.bak` olarak saklanır, sonra yer değiştirilir.
"""
import json, os, time
from pathlib import Path


def _coz(veri: bytes):
    try:
        metin = veri.decode("utf-8-sig")
    except UnicodeDecodeError:
        metin = veri.decode("cp1254")  # Not Defteri / PowerShell 5.1 ile ANSI (Türkçe Windows) kaydedilmiş dosya
    return json.loads(metin)


def json_oku(yol: Path, varsayilan=None):
    """(veri, uyari) döndürür. Dosya yoksa (varsayilan, None). uyari: kullanıcıya gösterilecek Türkçe ileti ya da None."""
    try:
        ham = yol.read_bytes()
    except FileNotFoundError:
        return varsayilan, None
    try:
        v = _coz(ham)
        if isinstance(v, dict):
            return v, None
    except (ValueError, UnicodeDecodeError):
        pass
    # Bozuk: kenara al (silme), sağlam yedeğe dön
    bozuk = yol.with_name(f"{yol.name}.bozuk-{time.strftime('%Y%m%d-%H%M%S')}")
    n = 2
    while bozuk.exists():  # aynı saniyede ikinci bozuk dosya öncekini ezmesin
        bozuk = yol.with_name(f"{yol.name}.bozuk-{time.strftime('%Y%m%d-%H%M%S')}-{n}"); n += 1
    try:
        os.replace(yol, bozuk)
    except OSError:
        bozuk = yol
    yedek = yol.with_name(yol.name + ".bak")
    try:
        v = _coz(yedek.read_bytes())
        if isinstance(v, dict):
            json_yaz(yol, v, yedekle=False)
            return v, f"{yol.name} okunamadı (bozuk). Son sağlam yedek yüklendi; bozuk dosya {bozuk.name} adıyla saklandı."
    except (OSError, ValueError, UnicodeDecodeError):
        pass
    return varsayilan, f"{yol.name} okunamadı (bozuk) ve sağlam yedek yok. Bozuk dosya {bozuk.name} adıyla saklandı; ayarlar baştan başlıyor."


def json_yaz(yol: Path, veri, yedekle=True, **dump):
    yol.parent.mkdir(parents=True, exist_ok=True)
    gecici = yol.with_name(yol.name + ".tmp")
    with open(gecici, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, **dump)
        f.flush()
        os.fsync(f.fileno())
    if yedekle and yol.exists():
        try:
            ham = yol.read_bytes()
            _coz(ham)  # yalnızca sağlam dosya yedeklenir; bozuk dosya sağlam yedeği ezmesin
            yol.with_name(yol.name + ".bak").write_bytes(ham)  # kopya: asıl dosya hiçbir an eksik kalmaz
        except (OSError, ValueError, UnicodeDecodeError):
            pass
    os.replace(gecici, yol)
