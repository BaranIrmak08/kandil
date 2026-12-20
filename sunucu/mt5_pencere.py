"""MetaTrader 5 terminalini pencere göstermeden açma ve kapatma (Windows).

Yalnızca terminalin penceresiyle ilgilenir: gizler, gösterir, düzgünce kapatır (WM_CLOSE, kullanıcının
çarpıya basması gibi). Zorla sonlandırma YOK: kapanmazsa açık bırakılır.
"""
import ctypes, os, subprocess, time
from ctypes import wintypes
import psutil

u32 = ctypes.WinDLL("user32", use_last_error=True)
EnumWindows = u32.EnumWindows
EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
u32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
u32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
u32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
u32.GetWindow.restype = wintypes.HWND
SW_HIDE, SW_SHOW, SW_RESTORE = 0, 5, 9
WM_CLOSE = 0x0010
GW_OWNER = 4
ANA_SINIF = "MetaQuotes::MetaTrader::5.00"  # terminalin ana penceresi


def surecler():
    """Çalışan MT5 terminalleri: [(pid, exe yolu)]"""
    out = []
    for p in psutil.process_iter(["name", "exe"]):
        try:
            if (p.info["name"] or "").lower() == "terminal64.exe":
                out.append((p.pid, p.info["exe"]))
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    return out


def pencereler(pid):
    """Sürecin sahibi olmayan (en üst düzey) pencereleri: [(hwnd, sınıf, başlık, görünür mü)]"""
    out = []

    def f(hwnd, _):
        p = wintypes.DWORD()
        u32.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
        if p.value == pid and not u32.GetWindow(hwnd, GW_OWNER):
            s = ctypes.create_unicode_buffer(256); b = ctypes.create_unicode_buffer(256)
            u32.GetClassNameW(hwnd, s, 256); u32.GetWindowTextW(hwnd, b, 256)
            out.append((hwnd, s.value, b.value, bool(u32.IsWindowVisible(hwnd))))
        return True
    EnumWindows(EnumProc(f), 0)
    return out


def ana_pencere(pid):
    return next((w for w in pencereler(pid) if w[1] == ANA_SINIF), None)


def gizli_baslat(yol, bekle=30):
    """Terminali açar ve ana penceresini görünmeden gizler. Döner: pid ya da None."""
    si = subprocess.STARTUPINFO()
    si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    si.wShowWindow = SW_HIDE
    p = subprocess.Popen([yol], startupinfo=si, close_fds=True)
    son = time.time() + bekle
    while time.time() < son:
        w = ana_pencere(p.pid)
        if w:
            if w[3]:
                u32.ShowWindow(w[0], SW_HIDE)
            # Açılışta pencere bir kez daha gösterilebiliyor: kısa süre izle
            for _ in range(20):
                time.sleep(0.1)
                w = ana_pencere(p.pid)
                if w and w[3]:
                    u32.ShowWindow(w[0], SW_HIDE)
            return p.pid
        time.sleep(0.05)
    return p.pid if psutil.pid_exists(p.pid) else None


def gizli_mi(pid):
    """True: ana pencere var ve gizli; False: görünür; None: pencere yok (açılıyor, kendini güncelliyor) — bilinmiyor.
    Pencere yokken False dönmesi terminali "kullanıcı gösterdi" sanıp sahipsiz bırakıyordu (L20)."""
    w = ana_pencere(pid)
    return None if w is None else not w[3]


def ayni_yol(a, b):
    try:
        return bool(a and b) and os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))
    except (TypeError, ValueError):
        return False


def baslangic(pid):
    try:
        return psutil.Process(pid).create_time()
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return 0.0


def goster(pid):
    w = ana_pencere(pid)
    if w:
        u32.ShowWindow(w[0], SW_RESTORE)
        u32.SetForegroundWindow(w[0])
        return True
    return False


def kapat(pid, bekle=20):
    """Ana pencereye 'kapat' iletisi gönderir (çarpıya basmak gibi) ve kapanmasını bekler. Zorla kapatmaz."""
    w = ana_pencere(pid)
    if not w:
        return not psutil.pid_exists(pid)
    u32.PostMessageW(w[0], WM_CLOSE, 0, 0)
    son = time.time() + bekle
    while time.time() < son:
        if not psutil.pid_exists(pid):
            return True
        time.sleep(0.2)
    return False
