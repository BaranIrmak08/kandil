# Bağımsız ikinci uygulama: Pine'ın çubuk çubuk çalışma biçimiyle (her çubukta yalnızca geçmişi görerek) yazıldı.
import json, math, sys
NA = float("nan")
def na(x): return x is None or (isinstance(x, float) and math.isnan(x))

d = json.load(open(sys.argv[1]))
O = [x["o"] for x in d]; H = [x["h"] for x in d]; L = [x["l"] for x in d]; C = [x["c"] for x in d]; V = [x["v"] for x in d]; T = [x["t"] for x in d]
N = len(C)

def pencere(s, i, n):
    if i < n - 1: return None
    w = s[i - n + 1:i + 1]
    return None if any(na(v) for v in w) else w

def sma(s, n):
    out = []
    for i in range(N):
        w = pencere(s, i, n); out.append(NA if w is None else sum(w) / n)
    return out

def ustel(s, n, alfa):
    out, e, tampon = [], NA, []
    for i in range(N):
        v = s[i]
        if na(v):
            if na(e): tampon = []
            out.append(NA); continue
        if na(e):
            tampon.append(v)
            if len(tampon) == n: e = sum(tampon) / n; out.append(e)
            else: out.append(NA)
        else:
            e = alfa * v + (1 - alfa) * e; out.append(e)
    return out
def ema(s, n): return ustel(s, n, 2 / (n + 1))
def rma(s, n): return ustel(s, n, 1 / n)

def wma(s, n):
    out = []
    for i in range(N):
        w = pencere(s, i, n)
        if w is None: out.append(NA); continue
        out.append(sum(w[k] * (k + 1) for k in range(n)) / (n * (n + 1) / 2))
    return out

def stdev(s, n):
    out = []
    for i in range(N):
        w = pencere(s, i, n)
        if w is None: out.append(NA); continue
        m = sum(w) / n; out.append(math.sqrt(sum((x - m) ** 2 for x in w) / n))
    return out

def change(s):
    return [NA] + [s[i] - s[i - 1] for i in range(1, N)]

def bol(a, b):
    try:
        r = a / b
        return r if math.isfinite(r) else NA
    except ZeroDivisionError:
        return NA

def rsi(s, n):
    ch = change(s)
    up = rma([NA if na(x) else max(x, 0) for x in ch], n)
    dn = rma([NA if na(x) else -min(x, 0) for x in ch], n)
    out = []
    for u, dd in zip(up, dn):
        if na(u) or na(dd): out.append(NA)
        elif dd == 0: out.append(100.0)
        elif u == 0: out.append(0.0)
        else: out.append(100 - 100 / (1 + u / dd))
    return out

def tr(naIsle):
    out = []
    for i in range(N):
        if i == 0: out.append(H[0] - L[0] if naIsle else NA)
        else: out.append(max(H[i] - L[i], abs(H[i] - C[i - 1]), abs(L[i] - C[i - 1])))
    return out
def atr(n): return rma(tr(True), n)

def highest(s, n):
    return [NA if i < n - 1 else max(x for x in s[i - n + 1:i + 1] if not na(x)) for i in range(N)]
def lowest(s, n):
    return [NA if i < n - 1 else min(x for x in s[i - n + 1:i + 1] if not na(x)) for i in range(N)]

def stoch(n):
    hh, ll = highest(H, n), lowest(L, n)
    return [bol(100 * (C[i] - ll[i]), hh[i] - ll[i]) if not na(hh[i]) else NA for i in range(N)]

def cci(s, n):
    m = sma(s, n); out = []
    for i in range(N):
        w = pencere(s, i, n)
        if w is None: out.append(NA); continue
        dv = sum(abs(x - m[i]) for x in w) / n
        out.append(bol(s[i] - m[i], 0.015 * dv))
    return out

def mfi(s, n):
    ch = change(s)
    def kosul(x, f): return False if na(x) else f(x)
    up = [V[i] * (0 if kosul(ch[i], lambda x: x <= 0) else s[i]) for i in range(N)]
    lo = [V[i] * (0 if kosul(ch[i], lambda x: x >= 0) else s[i]) for i in range(N)]
    out = []
    for i in range(N):
        if i < n - 1: out.append(NA); continue
        a, b = sum(up[i - n + 1:i + 1]), sum(lo[i - n + 1:i + 1])
        r = bol(a, b); out.append(NA if na(r) else 100 - 100 / (1 + r))
    return out

def fixnan(s):
    son, out = NA, []
    for v in s:
        if not na(v): son = v
        out.append(son)
    return out

def dmi(n, m):
    up = [NA] + [H[i] - H[i - 1] for i in range(1, N)]
    dn = [NA] + [-(L[i] - L[i - 1]) for i in range(1, N)]
    pdm = [NA if na(up[i]) else (up[i] if up[i] > dn[i] and up[i] > 0 else 0) for i in range(N)]
    mdm = [NA if na(dn[i]) else (dn[i] if dn[i] > up[i] and dn[i] > 0 else 0) for i in range(N)]
    trur = rma(tr(False), n)
    rp, rm = rma(pdm, n), rma(mdm, n)
    plus = fixnan([bol(100 * rp[i], trur[i]) for i in range(N)])
    minus = fixnan([bol(100 * rm[i], trur[i]) for i in range(N)])
    x = []
    for i in range(N):
        t = plus[i] + minus[i]
        x.append(abs(plus[i] - minus[i]) / (1 if t == 0 else t))
    adx = [100 * v for v in rma(x, m)]
    return plus, minus, adx

def sar(start, inc, mx):
    out = [NA] * N
    result = maxMin = acc = NA; isBelow = False
    for i in range(1, N):
        first = False
        if i == 1:
            if C[1] > C[0]: isBelow, maxMin, result = True, H[1], L[0]
            else: isBelow, maxMin, result = False, L[1], H[0]
            first = True; acc = start
        result = result + acc * (maxMin - result)
        if isBelow:
            if result > L[i]: first = True; isBelow = False; result = max(H[i], maxMin); maxMin = L[i]; acc = start
        else:
            if result < H[i]: first = True; isBelow = True; result = min(L[i], maxMin); maxMin = H[i]; acc = start
        if not first:
            if isBelow:
                if H[i] > maxMin: maxMin = H[i]; acc = min(acc + inc, mx)
            else:
                if L[i] < maxMin: maxMin = L[i]; acc = min(acc + inc, mx)
        if isBelow:
            result = min(result, L[i - 1])
            if i > 1: result = min(result, L[i - 2])
        else:
            result = max(result, H[i - 1])
            if i > 1: result = max(result, H[i - 2])
        out[i] = result
    return out

def supertrend(f, n):
    a = atr(n); st, dr = [NA] * N, [NA] * N
    lowerPrev = upperPrev = stPrev = NA
    for i in range(N):
        src = (H[i] + L[i]) / 2
        up, lo = src + f * a[i], src - f * a[i]
        pl = 0 if na(lowerPrev) else lowerPrev
        pu = 0 if na(upperPrev) else upperPrev
        c1 = C[i - 1] if i > 0 else NA
        lo = lo if (lo > pl or (not na(c1) and c1 < pl)) else pl
        up = up if (up < pu or (not na(c1) and c1 > pu)) else pu
        if i == 0 or na(a[i - 1]): d_ = 1
        elif stPrev == pu: d_ = -1 if C[i] > up else 1
        else: d_ = 1 if C[i] < lo else -1
        s = lo if d_ == -1 else up
        # ATR yokken TradingView çizgi göstermez → na (ta.js ile aynı kural)
        st[i], dr[i] = (NA, NA) if na(a[i]) else (s, d_)
        lowerPrev, upperPrev, stPrev = lo, up, s
    return st, dr

def macd(f, s_, g):
    a, b = ema(C, f), ema(C, s_)
    m = [a[i] - b[i] for i in range(N)]
    sg = ema(m, g)
    return m, sg, [m[i] - sg[i] for i in range(N)]

def obv():
    out, t = [], 0
    for i in range(N):
        if i > 0:
            ch = C[i] - C[i - 1]; t += (1 if ch > 0 else -1 if ch < 0 else 0) * V[i]
        out.append(t)
    return out

def vwap_gun():
    out, pv, vv, gun = [], 0, 0, None
    for i in range(N):
        g = T[i] // 86400000
        if g != gun: gun, pv, vv = g, 0, 0
        src = (H[i] + L[i] + C[i]) / 3; pv += src * V[i]; vv += V[i]
        out.append(pv / vv if vv else NA)
    return out

def linreg(s, n):
    out = []
    for i in range(N):
        w = pencere(s, i, n)
        if w is None: out.append(NA); continue
        xs = list(range(n)); mx = sum(xs) / n; my = sum(w) / n
        b = sum((x - mx) * (y - my) for x, y in zip(xs, w)) / sum((x - mx) ** 2 for x in xs)
        out.append(my - b * mx + b * (n - 1))
    return out

hl2 = [(H[i] + L[i]) / 2 for i in range(N)]; hlc3 = [(H[i] + L[i] + C[i]) / 3 for i in range(N)]
p, m_, adx = dmi(14, 14); st, dr = supertrend(3, 10); mc, sg, hs = macd(12, 26, 9)
sonuc = {
  "sma20": sma(C, 20), "ema9": ema(C, 9), "rma14": rma(C, 14), "wma9": wma(C, 9), "stdev20": stdev(C, 20),
  "rsi14": rsi(C, 14), "atr14": atr(14), "stoch14": stoch(14), "cci20": cci(hlc3, 20), "mfi14": mfi(hlc3, 14),
  "dmiArti": p, "dmiEksi": m_, "adx": adx, "sar": sar(0.02, 0.02, 0.2), "supertrend": st, "stYon": dr,
  "macd": mc, "macdSinyal": sg, "macdHist": hs, "obv": obv(), "vwap": vwap_gun(), "linreg20": linreg(C, 20),
}
json.dump({k: [None if na(x) else x for x in v] for k, v in sonuc.items()}, open(sys.argv[2], "w"))
print("python tamam", len(sonuc))
