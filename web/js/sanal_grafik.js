// Grafikte sanal işlem katmanı: pozisyon, bekleyen emir, zarar kes / kâr al çizgileri (sürüklenerek değişir)
// ve kapanmış işlemlerin giriş/çıkış okları. Çizgiler KLineChart'ın üstünde ayrı bir katmandır; her karede
// fiyat → piksel dönüşümüyle yeniden konumlanır (kaydırma, yakınlaştırma, ölçek değişimi kendiliğinden izlenir).
import { sayi, isaretli, kayit } from "./yardim.js";
import { bildirim } from "./pencere.js";

const PANE = { paneId: "candle_pane" };
const RENK = { al: "#2962ff", sat: "#f23645", sl: "#f23645", tp: "#089981", so: "#ff9800" };
const kacis = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export class SanalKatman {
  constructor(sanal) {
    this.s = sanal;
    this.katmanlar = new Map(); // hücre -> { el, svg, cizgiler: Map(anahtar -> dom), imza }
    this.surukle = null;
    this.degerler = {};         // "hesap:sembol" -> { veri, zaman, istek }
    addEventListener("mousemove", e => this.surukleHareket(e));
    addEventListener("mouseup", e => this.surukleBitir(e));
    const iptal = () => { if (this.surukle) { this.surukle = null; document.body.classList.remove("sanal-surukleniyor"); } };  // imleç ve seçim takılı kalmasın (P10)
    addEventListener("keydown", e => { if (e.key === "Escape") iptal(); }, true);
    addEventListener("blur", iptal);  // Alt+Tab'da mouseup kaçarsa çizgi fareyi izlemesin (P9)
    const kare = () => { try { this.ciz(); } catch (e) { console.warn("Sanal katman:", e); } requestAnimationFrame(kare); };
    requestAnimationFrame(kare);
  }

  get cizgiGoster() { return kayit.veri.sanalCizgiGoster !== false; }
  get gecmisGoster() { return kayit.veri.sanalGecmisGoster !== false; }

  // 1 lotta 1,0 fiyat değişiminin hesap parası karşılığı (sunucudan, 30 sn önbellek)
  deger(sembol) {
    const h = this.s.hesap; if (!h) return null;
    const a = h.id + ":" + sembol, k = (this.degerler[a] ||= {});
    if ((!k.veri || Date.now() - k.zaman > 30000) && !k.istek) {
      k.istek = fetch(`/api/sanal/deger?hesap=${h.id}&s=${encodeURIComponent(sembol)}`).then(r => (r.ok ? r.json() : null))
        .then(v => { if (v) { k.veri = v; k.zaman = Date.now(); } }).catch(() => {}).finally(() => { k.istek = null; });
    }
    return k.veri || null;
  }
  // Bırakılan seviye kâr al mı? Ölçüt pozisyonun kapanacağı tarafın anlık fiyatı (uzunda bid, kısada ask): kâra geçmiş
  // pozisyonda girişin üstüne bırakılan kâr kilitleme stopu "kâr al" sanılıp reddediliyordu (P14)
  karTarafi(p, yeni) {
    const f = this.s.hamFiyat?.(p.sembol) || {}, ref = p.yon === "al" ? (f.b ?? f.p) : (f.a ?? f.p);
    const r = Number.isFinite(ref) ? ref : p.giris;
    return (yeni - r) * (p.yon === "al" ? 1 : -1) > 0;
  }
  karYazisi(sembol, giris, seviye, yon, miktar) {
    const d = this.deger(sembol), h = this.s.hesap;
    if (!d || seviye == null) return "";
    // USDJPY tipi paritede K/Z seviyenin kendisiyle çevrilir (sunucu gibi, P21)
    const k = (d.karTabanli && seviye ? (seviye - giris) * d.sozlesme / seviye : (seviye - giris) * d.deger) * (yon === "al" ? 1 : -1) * miktar;
    const bakiye = this.s.durum?.ozet?.bakiye || h.bakiye;
    return `${isaretli(k, 2, " " + h.para)} (${isaretli(k / bakiye * 100, 2, "%")})`;
  }

  // ---------- Bir hücrenin çizgileri ----------
  ogeler(h) {
    const d = this.s.durum, sembol = h.s?.ad, ogeler = [];
    if (!d || !sembol || !this.cizgiGoster) return ogeler;
    const api = (yol, yontem, govde) => this.s.istek(yol, yontem, govde);
    for (const p of d.pozisyonlar.filter(x => x.sembol === sembol)) {
      const kar = d.ozet?.pozisyonlar?.[p.id]?.kar;
      const birim = p.spec?.kaynak === "mt5" ? "lot" : p.spec?.birim || "";
      ogeler.push({
        anahtar: "p:" + p.id, fiyat: p.giris, renk: RENK[p.yon], kesik: false, spec: p.spec,
        etiket: `${p.yon === "al" ? "Alış" : "Satış"} ${+p.miktar.toFixed(8)} ${birim}`, kar: kar == null ? "" : isaretli(kar, 2, " " + (this.s.hesap?.para || "")), karRenk: kar,
        ipucu: "Sürükle: kâr yönüne bırakırsan kâr al, zarar yönüne bırakırsan zarar kes oluşur",
        surukleYeni: yeni => { const kz = this.karTarafi(p, yeni); return { tur: kz ? "tp" : "sl", etiket: kz ? "Kâr al" : "Zarar kes", renk: kz ? RENK.tp : RENK.sl, kar: this.karYazisi(sembol, p.giris, yeni, p.yon, p.miktar) }; },
        birak: yeni => { const kz = this.karTarafi(p, yeni); return api("/pozisyon", "PUT", { id: p.id, [kz ? "tp" : "sl"]: yeni }); },
        kapat: () => api("/pozisyon", "POST", { id: p.id }), kapatIpucu: "Pozisyonu kapat (piyasa fiyatından)",
      });
      for (const t of ["sl", "tp"]) if (p[t] != null) ogeler.push({
        anahtar: `p:${p.id}:${t}`, fiyat: p[t], renk: RENK[t], kesik: true, spec: p.spec,
        etiket: t === "sl" ? (p.takip ? "Zarar kes (takip)" : "Zarar kes") : "Kâr al", kar: this.karYazisi(sembol, p.giris, p[t], p.yon, p.miktar), karRenk: t === "tp" ? 1 : -1,
        yazilacak: yeni => this.karYazisi(sembol, p.giris, yeni, p.yon, p.miktar),
        birak: yeni => api("/pozisyon", "PUT", { id: p.id, [t]: yeni }),
        kapat: () => api("/pozisyon", "PUT", { id: p.id, [t]: null }), kapatIpucu: (t === "sl" ? "Zarar kesi" : "Kâr alı") + " kaldır",
      });
    }
    // Kademeli kâr al seviyeleri (sürüklenir, ✕ ile kaldırılır) ve sembolün tahmini stop out fiyatı
    for (const p of d.pozisyonlar.filter(x => x.sembol === sembol)) {
      (p.tplar || []).forEach((t, i) => {
        const pay = (p.ilkMiktar ?? p.miktar) * t.oran / 100;
        const degis = yeni => (p.tplar || []).map((x, j) => (j === i ? { ...x, fiyat: yeni } : x));
        ogeler.push({
          anahtar: `p:${p.id}:tp${i}`, fiyat: t.fiyat, renk: RENK.tp, kesik: true, soluk: true, spec: p.spec,
          etiket: `Kâr al ${i + 1} (%${+t.oran.toFixed(2)})`, kar: this.karYazisi(sembol, p.giris, t.fiyat, p.yon, pay), karRenk: 1,
          yazilacak: yeni => this.karYazisi(sembol, p.giris, yeni, p.yon, pay),
          birak: yeni => api("/pozisyon", "PUT", { id: p.id, tplar: degis(yeni) }),
          kapat: () => api("/pozisyon", "PUT", { id: p.id, tplar: (p.tplar || []).filter((_, j) => j !== i) }), kapatIpucu: "Bu kademeyi kaldır",
        });
      });
    }
    const soPoz = d.pozisyonlar.find(x => x.sembol === sembol && d.ozet?.pozisyonlar?.[x.id]?.likidasyon != null);
    if (soPoz) ogeler.push({
      anahtar: "so:" + sembol, fiyat: d.ozet.pozisyonlar[soPoz.id].likidasyon, renk: RENK.so, kesik: true, spec: soPoz.spec,
      etiket: "Stop out ≈", kar: "", ipucu: `Tahmini stop out: hesabın marjin seviyesi %${this.s.hesap?.stopOut ?? 50}'ye bu fiyatta iner (diğer semboller sabitken)`,
    });
    for (const e of d.emirler.filter(x => x.sembol === sembol)) {
      const birim = e.spec?.kaynak === "mt5" ? "lot" : e.spec?.birim || "";
      ogeler.push({
        anahtar: "e:" + e.id, fiyat: e.fiyat, renk: RENK[e.yon], kesik: true, spec: e.spec,
        etiket: `${{ limit: "Limit", stop: "Stop", stoplimit: "Stop-limit" }[e.tur] || e.tur} ${e.yon === "al" ? "alış" : "satış"} ${+e.miktar.toFixed(8)} ${birim}`, kar: "",
        ipucu: "Sürükleyerek emir fiyatını değiştir",
        birak: yeni => api("/emir", "PUT", { id: e.id, fiyat: yeni }),
        kapat: () => api("/emir?id=" + e.id, "DELETE"), kapatIpucu: "Emri iptal et",
      });
      if (e.tur === "stoplimit" && e.limitFiyat != null) ogeler.push({
        anahtar: `e:${e.id}:limit`, fiyat: e.limitFiyat, renk: RENK[e.yon], kesik: true, soluk: true, spec: e.spec,
        etiket: "Limit (stop tetiklenince)", kar: "", ipucu: "Sürükleyerek limit fiyatını değiştir",
        birak: yeni => api("/emir", "PUT", { id: e.id, limitFiyat: yeni }),
      });
      for (const t of ["sl", "tp"]) if (e[t] != null) ogeler.push({
        anahtar: `e:${e.id}:${t}`, fiyat: e[t], renk: RENK[t], kesik: true, spec: e.spec, soluk: true,
        etiket: (t === "sl" ? "Zarar kes" : "Kâr al") + " (emir)", kar: this.karYazisi(sembol, e.fiyat, e[t], e.yon, e.miktar), karRenk: t === "tp" ? 1 : -1,
        yazilacak: yeni => this.karYazisi(sembol, e.fiyat, yeni, e.yon, e.miktar),
        birak: yeni => api("/emir", "PUT", { id: e.id, [t]: yeni }),
        kapat: () => api("/emir", "PUT", { id: e.id, [t]: null }), kapatIpucu: (t === "sl" ? "Zarar kesi" : "Kâr alı") + " kaldır",
      });
    }
    return ogeler;
  }

  katman(h) {
    let k = this.katmanlar.get(h);
    if (k && k.el.isConnected) return k;
    const el = document.createElement("div"); el.className = "sanal-katman";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.classList.add("sanal-gecmis");
    el.appendChild(svg);
    h.kutu.appendChild(el);
    k = { el, svg, cizgiler: new Map(), imza: "" };
    this.katmanlar.set(h, k);
    return k;
  }

  // ---------- Her kare ----------
  ciz() {
    const hucreler = this.s.u.hucreler || [];
    for (const [h, k] of this.katmanlar) if (!hucreler.includes(h) || !k.el.isConnected) { k.el.remove(); this.katmanlar.delete(h); }
    for (const h of hucreler) {
      if (!h.k || !h.s) continue;
      const k = this.katman(h);
      const gizli = !this.s.hesap || !!h.tekrar !== (this.s.hesap.tur === "tekrar") || !!h.tekrar?.sanalYok; // tekrar hesabı yalnızca işlem yapılan tekrardaki grafikte
      k.el.hidden = gizli; if (gizli) continue;
      const yer = h.k.getSize("candle_pane", "main"); if (!yer) continue;
      const ox = h.el.offsetLeft + yer.left, oy = h.el.offsetTop + yer.top;
      const Y = v => { const p = h.k.convertToPixel({ value: v }, PANE); return p && Number.isFinite(p.y) ? p.y : NaN; };
      this.cizgileriCiz(h, k, yer, ox, oy, Y);
      this.gecmisCiz(h, k, yer, ox, oy, Y);
    }
  }

  cizgileriCiz(h, k, yer, ox, oy, Y) {
    const ogeler = this.ogeler(h), canli = new Set();
    const sur = this.surukle?.h === h ? this.surukle : null;
    for (const o of ogeler) {
      canli.add(o.anahtar);
      let dom = k.cizgiler.get(o.anahtar);
      if (!dom) { dom = this.cizgiYap(h, o); k.el.appendChild(dom.el); k.cizgiler.set(o.anahtar, dom); }
      dom.o = o;
      const fiyat = sur?.anahtar === o.anahtar && sur.yeni != null && !o.surukleYeni ? sur.yeni : o.fiyat;
      const kar = sur?.anahtar === o.anahtar && sur.yeni != null && o.yazilacak ? o.yazilacak(sur.yeni) : o.kar;
      this.cizgiKonum(dom, { ...o, fiyat, kar }, yer, ox, oy, Y);
    }
    // Giriş çizgisinden sürüklerken oluşacak zarar kes / kâr al önizlemesi
    const onizAnahtar = "__onizleme";
    let oniz = k.cizgiler.get(onizAnahtar);
    if (sur && sur.yeni != null && sur.o?.surukleYeni && sur.hareketli) {
      const n = sur.o.surukleYeni(sur.yeni);
      const o = { anahtar: onizAnahtar, fiyat: sur.yeni, renk: n.renk, kesik: true, etiket: n.etiket, kar: n.kar, karRenk: n.tur === "tp" ? 1 : -1, spec: sur.o.spec };
      if (!oniz) { oniz = this.cizgiYap(h, o); oniz.el.classList.add("onizleme"); k.el.appendChild(oniz.el); k.cizgiler.set(onizAnahtar, oniz); }
      oniz.o = o; this.cizgiKonum(oniz, o, yer, ox, oy, Y); canli.add(onizAnahtar);
    }
    for (const [a, dom] of k.cizgiler) if (!canli.has(a)) { dom.el.remove(); k.cizgiler.delete(a); }
  }

  cizgiYap(h, o) {
    const el = document.createElement("div"); el.className = "sc";
    el.innerHTML = `<div class="sc-cizgi"></div><div class="sc-tut"></div><div class="sc-etiket"><span class="sc-tur"></span><span class="sc-kar"></span><button class="sc-kapat">✕</button></div><div class="sc-fiyat"></div>`;
    const dom = { el, cizgi: el.querySelector(".sc-cizgi"), tut: el.querySelector(".sc-tut"), etiket: el.querySelector(".sc-etiket"), tur: el.querySelector(".sc-tur"), kar: el.querySelector(".sc-kar"),
      kapat: el.querySelector(".sc-kapat"), fiyatEl: el.querySelector(".sc-fiyat"), son: {} };
    const basla = e => {
      if (e.button !== 0 || !dom.o?.birak) return;
      e.preventDefault(); e.stopPropagation();
      this.s.u.aktifYap?.(h);
      this.surukle = { h, anahtar: dom.o.anahtar, o: dom.o, y0: e.clientY, yeni: null, hareketli: false };
      document.body.classList.add("sanal-surukleniyor");
    };
    dom.tut.addEventListener("mousedown", basla);
    dom.etiket.addEventListener("mousedown", e => { if (!e.target.closest(".sc-kapat")) basla(e); else e.stopPropagation(); });
    dom.kapat.addEventListener("click", e => { e.stopPropagation(); dom.o?.kapat?.().catch(err => bildirim("⚠ " + err.message, 5000)); });
    el.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); });
    return dom;
  }

  cizgiKonum(dom, o, yer, ox, oy, Y) {
    const y = Y(o.fiyat), gorunur = Number.isFinite(y) && y >= -1 && y <= yer.height + 1;
    const s = dom.son;
    if (s.gorunur !== gorunur) { dom.el.style.display = gorunur ? "" : "none"; s.gorunur = gorunur; }
    if (!gorunur) return;
    const top = Math.round(oy + y), sol = Math.round(ox), gen = Math.round(yer.width);
    if (s.top !== top) { dom.el.style.top = top + "px"; s.top = top; }
    if (s.sol !== sol || s.gen !== gen) { dom.el.style.left = sol + "px"; dom.el.style.width = gen + "px"; s.sol = sol; s.gen = gen; }
    const stil = `${o.renk}|${o.kesik}|${o.soluk}|${!!o.birak}|${!!o.kapat}`;
    if (s.stil !== stil) {
      dom.cizgi.style.borderTop = `1px ${o.kesik ? "dashed" : "solid"} ${o.renk}`;
      dom.el.style.opacity = o.soluk ? 0.75 : 1;
      dom.tur.style.background = o.renk; dom.fiyatEl.style.background = o.renk;
      dom.etiket.style.borderColor = o.renk;
      dom.tut.style.display = o.birak ? "" : "none";
      dom.etiket.style.cursor = o.birak ? "ns-resize" : "default";
      dom.kapat.style.display = o.kapat ? "" : "none";
      dom.kapat.title = o.kapatIpucu || "";
      dom.etiket.title = o.ipucu || (o.birak ? "Sürükleyerek değiştir" : "");
      s.stil = stil;
    }
    if (s.etiket !== o.etiket) { dom.tur.textContent = o.etiket; s.etiket = o.etiket; }
    const karYazi = o.kar || "";
    if (s.kar !== karYazi) { dom.kar.textContent = karYazi; dom.kar.style.display = karYazi ? "" : "none"; s.kar = karYazi; }
    const kr = o.karRenk == null ? "" : o.karRenk > 0 ? "yukari" : o.karRenk < 0 ? "asagi" : "";
    if (s.kr !== kr) { dom.kar.className = "sc-kar " + kr; s.kr = kr; }
    const fy = sayi(o.fiyat, o.spec?.ondalik ?? 5);
    if (s.fy !== fy) { dom.fiyatEl.textContent = fy; s.fy = fy; }
  }

  // ---------- Sürükleme ----------
  surukleHareket(e) {
    const s = this.surukle; if (!s) return;
    if (!(e.buttons & 1)) { this.surukle = null; document.body.classList.remove("sanal-surukleniyor"); return; }  // (P9)
    const h = s.h, yer = h.k.getSize("candle_pane", "main"); if (!yer) return;
    if (!s.hareketli && Math.abs(e.clientY - s.y0) < 3) return;
    s.hareketli = true;
    const r = h.el.getBoundingClientRect();
    const py = e.clientY - r.top - yer.top;
    const p = h.k.convertFromPixel([{ x: 10, y: py }], PANE), v = (Array.isArray(p) ? p[0] : p)?.value;
    if (!Number.isFinite(v)) return;
    const t = s.o.spec?.tick;
    s.yeni = t ? +(Math.round(v / t) * t).toFixed(10) : v;
  }
  async surukleBitir() {
    const s = this.surukle; if (!s) return;
    this.surukle = null;
    document.body.classList.remove("sanal-surukleniyor");
    if (!s.hareketli || s.yeni == null) return;
    try { await s.o.birak(s.yeni); }
    catch (err) { bildirim("⚠ " + err.message, 6000); }
  }

  // ---------- Geçmiş işlemlerin okları ----------
  gecmisCiz(h, k, yer, ox, oy, Y) {
    const svg = k.svg, d = this.s.durum, sembol = h.s.ad;
    if (!this.gecmisGoster || !d) { if (svg.childNodes.length) svg.innerHTML = ""; k.imza = ""; return; }
    const liste = h.k.getDataList(), n = liste.length; if (!n) return;
    const r = h.k.getVisibleRange(), bs = h.k.getBarSpace();
    const islemler = d.gecmis.filter(i => i.sembol === sembol);
    if (!islemler.length) { if (svg.childNodes.length) svg.innerHTML = ""; k.imza = ""; return; }  // önceki sembolün okları kalmasın (P23)
    const imza = [sembol, h.tf, r.from, r.to, bs.bar, Y(liste[n - 1].close), Y(liste[n - 1].close * 1.01), yer.width, yer.height, ox, oy, n, liste[0].timestamp, islemler.length, islemler[0]?.id].join("|");
    if (imza === k.imza) return;
    k.imza = imza;
    Object.assign(svg.style, { left: ox + "px", top: oy + "px", width: yer.width + "px", height: yer.height + "px" });
    const ilk = liste[Math.max(0, r.from)]?.timestamp ?? liste[0].timestamp, son = liste[Math.min(n - 1, Math.max(0, r.to - 1))]?.timestamp ?? liste[n - 1].timestamp;
    const sira = t => { if (t <= liste[0].timestamp) return 0; let a = 0, b = n - 1; while (a < b) { const c = (a + b + 1) >> 1; if (liste[c].timestamp <= t) a = c; else b = c - 1; } return a; };
    const X = t => { const p = h.k.convertToPixel({ dataIndex: sira(t) }, PANE); return p?.x; };
    const ond = i => i.spec?.ondalik ?? 5;
    let html = "";
    for (const i of islemler.slice(0, 300)) {
      if (i.kapanis < ilk || i.acilis > son + 864e5) continue;
      const x1 = X(i.acilis), x2 = X(i.kapanis), y1 = Y(i.giris), y2 = Y(i.cikis);
      if (![x1, x2, y1, y2].every(Number.isFinite)) continue;
      const al = i.yon === "al", kr = i.net >= 0 ? RENK.tp : RENK.sl, ar = RENK[i.yon];
      const ipucu = kacis(`${al ? "Alış" : "Satış"} ${+i.miktar.toFixed(8)} · ${sayi(i.giris, ond(i))} → ${sayi(i.cikis, ond(i))} · ${isaretli(i.net, 2)} ${this.s.hesap?.para || ""}`);
      const ok = al ? `M${x1},${y1 + 3} l-5,9 l10,0 z` : `M${x1},${y1 - 3} l-5,-9 l10,0 z`;
      html += `<g><title>${ipucu}</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${kr}" stroke-width="1.2" stroke-dasharray="4 3"/>` +
        `<path d="${ok}" fill="${ar}"/><circle cx="${x2}" cy="${y2}" r="3.5" fill="${kr}" stroke="#131722" stroke-width="1"/></g>`;
    }
    svg.innerHTML = html;
  }
}
