"""ta.js hesap kütüphanesinin testleri. Sunucu açıkken çalıştır:  python -I testler/calistir.py

1) ta_test.mjs: sonucu elle bilinen küçük örnekler (Node.js gerekir)
2) Gerçek veri (BTCUSDT 1 saat, 1000 çubuk) üzerinde ta.js ile ikinci_uygulama.py'yi karşılaştırır.
   ikinci_uygulama.py aynı fonksiyonları Pine'ın çubuk çubuk çalışma biçimiyle, ayrı olarak yazar.
"""
import json, os, shutil, subprocess, sys, tempfile, urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
KOK = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as g:
    g = Path(g)
    shutil.copy(KOK.parent / "web" / "js" / "ta.js", g / "ta.mjs")
    shutil.copy(KOK / "ta_test.mjs", g / "ta_test.mjs")
    port = os.environ.get("GRAFIK_PORT", "8765")  # deneme sunucusu için: GRAFIK_PORT=8766
    veri = urllib.request.urlopen(f"http://127.0.0.1:{port}/api/mumlar?s=BTCUSDT&tf=1h&n=1000").read()
    (g / "btc.json").write_bytes(veri)
    subprocess.run(["node", str(g / "ta_test.mjs"), str(g / "btc.json"), str(g / "js.json")], check=True)
    subprocess.run([sys.executable, "-I", str(KOK / "ikinci_uygulama.py"), str(g / "btc.json"), str(g / "py.json")], check=True)
    a, b = json.loads((g / "js.json").read_text()), json.loads((g / "py.json").read_text())
    kotu = 0
    for k in b:
        x, y = a[k], b[k]
        na_farki = sum(1 for p, q in zip(x, y) if (p is None) != (q is None))
        enb = max((abs(p - q) / max(1, abs(q)) for p, q in zip(x, y) if p is not None and q is not None), default=0)
        tamam = na_farki == 0 and enb < 1e-9
        kotu += not tamam
        print(f"{'✓' if tamam else '✕'} {k:11} na farkı {na_farki:3}  en büyük göreli fark {enb:.1e}")
    print("SONUÇ:", "hepsi aynı" if not kotu else f"{kotu} seride fark var")
