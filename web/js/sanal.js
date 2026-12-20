// Sanal işlem (paper trading) arayüzü: alt panel, hesaplar, emir penceresi, grafikteki Al/Sat düğmeleri.
// Motor sunucuda çalışır (sunucu/sanal.py); emirler pencere kapalıyken de takip edilir. Hiçbir yere gerçek emir gitmez.
import { kayit, sayi, isaretli, TF, yerelSayi, yereldenUtc } from "./yardim.js";
import { pencere, baslik, satir, secim, sayiGir, yaziGir, dugme, bildirim, sor, onayKutusu } from "./pencere.js";
import { ayarlar } from "./ayarlar.js";
import * as veri from "./veri.js";
import { SanalKatman } from "./sanal_grafik.js";
import { istatistikCiz, gunlukCiz, csvIndir } from "./sanal_rapor.js";

async function api(yol, yontem = "GET", govde) {
  const r = await fetch("/api/sanal" + yol, { method: yontem, headers: govde ? { "Content-Type": "application/json" } : {}, body: govde ? JSON.stringify(govde) : undefined });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(v.hata || "İşlem yapılamadı"), { durum: r.status });
  return v;
}
const SINIFLAR = [["forex", "Forex"], ["metal", "Metaller (altın, gümüş)"], ["endeks", "Endeksler"], ["enerji", "Enerji (petrol, gaz)"], ["hisse", "Hisseler"], ["kripto", "Kripto"]];
const PARALAR = [["USD", "USD"], ["EUR", "EUR"], ["GBP", "GBP"], ["JPY", "JPY"], ["TRY", "TRY"]];
const NEDEN = { elle: "Elle", sl: "Zarar kes", tp: "Kâr al", takip: "Takip eden stop", "stop out": "Stop out", "ters işlem": "Ters işlem", "ters çevir": "Ters çevir" };
const kacis = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const para = (v, p = "") => (v == null ? "—" : sayi(v, 2) + (p ? " " + p : ""));
const isaretliPara = (v, p = "") => (v == null ? "—" : isaretli(v, 2, p ? " " + p : ""));
const renk = v => (v == null ? "" : v > 0 ? "yukari" : v < 0 ? "asagi" : "");
const zaman = ms => new Date(ms).toLocaleString("tr-TR", { timeZone: ayarlar.deger("saatDilimi"), day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const miktarYaz = (m, spec) => `${+m.toFixed(8)} ${spec?.kaynak === "mt5" ? "lot" : spec?.birim || ""}`.trim();

export class SanalIslem {
  constructor(uyg) {
    this.u = uyg;
    this.hesaplar = []; this.durum = null; this.ozellikler = {};
    this.hesapId = kayit.veri.sanalHesap || null;
    this.sekme = kayit.veri.sanalSekme || "pozisyonlar";
    this.acik = !!kayit.veri.sanalPanelAcik;
    this.yukseklik = kayit.veri.sanalPanelYukseklik || 240;
    this.el = document.getElementById("islem-panel");
    veri.dinle("sanal", m => this.olay(m));
    veri.dinle("sanal_anlik", m => this.anlik(m));
    veri.dinle("baglanti", acik => { if (acik) this.yenile(); });
  }

  async basla() {
    const alt = document.getElementById("alt"), saat = document.getElementById("saat");
    this.dugme = document.createElement("button"); this.dugme.className = "dugme sanal-dugme"; this.dugme.title = "Sanal işlem paneli (paper trading)";
    this.dugme.innerHTML = "💼 Sanal işlem";
    this.dugme.onclick = () => this.panelAcKapa();
    alt.insertBefore(this.dugme, saat);
    this.panelGoster();
    this.katman = new SanalKatman(this);
    await this.yenile();
  }
  // Grafikteki çizgilerden gelen istekler: gönder, sonra durumu tazele
  async istek(yol, yontem, govde) { const v = await this.api(yol, yontem, govde); await this.yenile(); return v; }
  // Tekrar hesabında emir, kapatma ve SL/TP istekleri önce mum kuyruğunu bekler: hızlı tekrarda geride kalmış fiyattan dolmasın (P2)
  async api(yol, yontem, govde) {
    if (this.hesap?.tur === "tekrar" && this._tekrarKuyruk) await this._tekrarKuyruk.catch(() => {});
    return api(yol, yontem, govde);
  }

  // ---------- Veri ----------
  get hesap() { return this.hesaplar.find(h => h.id === this.hesapId) || null; }
  async yenile() {
    const no = (this._yenileNo = (this._yenileNo || 0) + 1);
    try {
      const l = await api("");
      if (no !== this._yenileNo) return;  // daha yeni bir yenileme başladı (P7)
      this.hesaplar = l.hesaplar; this.varsayilanMaliyet = l.varsayilanMaliyet;
      this.telafiGoster(l);
      if (!this.hesap) this.hesapId = this.hesaplar[0]?.id || null;
      const hid = this.hesapId;
      const durum = hid ? await api("/durum?hesap=" + hid) : null;
      if (no !== this._yenileNo || hid !== this.hesapId) return;  // hesap bu arada değiştiyse eski yanıt paneli ezmesin
      this.durum = durum;
    } catch (e) { console.warn("Sanal işlem:", e); }
    this.ciz();
  }
  // Sunucu kapalıyken geçen sürenin telafi özeti: açılıştan sonra bir kez (son 15 dakika içindeyse)
  telafiGoster(l) {
    if (l.telafiSuruyor && !this._telafiUyari) { this._telafiUyari = true; bildirim("💼 Sunucu kapalıyken geçen süre telafi ediliyor…", 4000); }
    const t = l.telafi; if (!t || Date.now() - t.zaman > 15 * 60000) return;
    let son = null; try { son = localStorage.getItem("sanalTelafiGosterilen"); } catch {}
    if (String(t.zaman) === son || this._telafiGosterilen === t.zaman) return;
    this._telafiGosterilen = t.zaman;
    try { localStorage.setItem("sanalTelafiGosterilen", String(t.zaman)); } catch {}
    bildirim("💼 " + t.mesaj, 12000);
  }
  hesapSec(id) { this.hesapId = id; kayit.yaz({ sanalHesap: id }); return this.yenile(); }

  // Günlük için grafiğin görüntüsü: o sembolün açık grafiği (tekrarda değil); elle eklemede aktif grafik
  async gorselYakala(kimlik, tur, sembol, elle = false, nesne = null, tekrarda = false) {
    const h = (sembol && this.u.hucreler.find(x => x.s?.ad === sembol && !!x.tekrar === tekrarda)) || (elle ? this.u.aktif : null);
    if (!h?.k) { if (elle) bildirim("Görüntü için açık grafik yok", 2500); return; }
    try {
      let png = h.k.getConvertPictureUrl(true, "png", ayarlar.deger("arkaplan") || "#131722");
      if (nesne && nesne.sembol === h.s?.ad) png = await this.seviyeleriCiz(h, png, nesne).catch(() => png);
      const r = await api("/gorsel", "POST", { id: kimlik, tur, png });
      if (elle && r.gorsel) { bildirim("📷 Görüntü işleme eklendi", 2000); this.yenile(); }
    } catch (e) { if (elle) bildirim("⚠ " + e.message, 5000); }
  }

  // Görüntüye giriş / SL / TP / çıkış çizgilerini işler (bu çizgiler grafiğin değil HTML katmanının parçası).
  async seviyeleriCiz(h, png, n) {
    const img = new Image(); img.src = png; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const o = img.width / (h.el.clientWidth || img.width), yer = h.k.getSize("candle_pane", "main");
    if (!yer) return png;
    const od = n.spec?.ondalik ?? h.s?.ondalik ?? 5;
    const sev = [["Giriş", n.giris, "#2962ff"], ["SL", n.sl, "#f23645"], ["TP", n.tp, "#089981"], ["Çıkış", n.cikis, "#ff9800"]];
    g.font = `${Math.round(11 * o)}px sans-serif`; g.textBaseline = "middle";
    for (const [ad, v, renk] of sev) {
      if (v == null || !Number.isFinite(+v)) continue;
      const p = h.k.convertToPixel({ value: +v }, { paneId: "candle_pane" }), y = p?.y;
      if (!Number.isFinite(y) || y < 0 || y > yer.height) continue;
      const Y = Math.round((yer.top + y) * o) + 0.5, W = yer.width * o;
      g.strokeStyle = renk; g.lineWidth = Math.max(1, o); g.setLineDash(ad === "Giriş" || ad === "Çıkış" ? [] : [6 * o, 4 * o]);
      g.beginPath(); g.moveTo(0, Y); g.lineTo(W, Y); g.stroke(); g.setLineDash([]);
      const yazi = `${ad} ${sayi(+v, od)}`, gw = g.measureText(yazi).width + 8 * o, gy = 16 * o;
      g.fillStyle = renk; g.fillRect(W - gw - 4 * o, Y - gy / 2, gw, gy);
      g.fillStyle = "#fff"; g.fillText(yazi, W - gw, Y);
    }
    return c.toDataURL("image/png");
  }

  olay(m) {
    if (kayit.veri.sanalGorselOto !== false) for (const o of m.olaylar || []) {
      if (o.cevrimdisi) continue;
      const tk = !!o.tekrar || this.hesaplar.find(x => x.id === o.hesap)?.tur === "tekrar", bekle = tk ? 30 : 900; // tekrarda grafik hızla ilerler: hemen çek
      if (o.tip === "doldu" && o.pozisyon?.id) setTimeout(() => this.gorselYakala(o.pozisyon.id, "acilis", o.pozisyon.sembol, false, o.pozisyon, tk), bekle);
      if (o.tip === "kapandi" && o.islem?.id) setTimeout(() => this.gorselYakala(o.islem.id, "kapanis", o.islem.sembol, false, o.islem, tk), bekle);
    }
    const cok = (m.olaylar || []).length > 6; // telafide çok olay olursa yalnızca özet
    for (const o of m.olaylar || []) {
      if (o.tip === "telafi") { this._telafiGosterilen = null; this.yenile(); continue; }
      if (cok && o.cevrimdisi) continue;
      if (!o.mesaj || !["doldu", "kapandi", "sifirlandi", "marjinCagrisi", "suresi doldu", "hata"].includes(o.tip) && !(o.tip === "iptal" && o.mesaj.includes("dolamadı")) && !(o.tip === "emir" && o.mesaj.includes("tetiklendi"))) continue;
      const h = this.hesaplar.find(x => x.id === o.hesap);
      bildirim(`💼 ${h && this.hesaplar.length > 1 ? kacis(h.ad) + ": " : ""}${kacis(o.mesaj)}`, o.tip === "kapandi" ? 6000 : 3500);
    }
    clearTimeout(this._yz); this._yz = setTimeout(() => this.yenile(), 80);
  }
  anlik(m) {
    const o = m.ozetler?.[this.hesapId]; if (!o || !this.durum) return;
    this.durum.ozet = o;
    this.ozetYaz();
    for (const [id, k] of Object.entries(o.pozisyonlar || {})) {
      const tr = this.el.querySelector(`tr[data-id="${id}"]`); if (!tr) continue;
      const p = this.durum.pozisyonlar.find(x => x.id === id);
      const kar = tr.querySelector(".kar"), anlik = tr.querySelector(".anlik"), sw = tr.querySelector(".swap"), lik = tr.querySelector(".lik");
      if (kar) { kar.textContent = isaretliPara(k.kar); kar.className = "kar " + renk(k.kar); }
      if (sw) { sw.textContent = k.swap ? isaretliPara(k.swap) : "—"; sw.className = "swap " + renk(k.swap); }
      if (lik) lik.textContent = k.likidasyon != null ? sayi(k.likidasyon, p?.spec.ondalik ?? 5) : "—";
      if (anlik && k.fiyat != null) anlik.textContent = sayi(k.fiyat, p?.spec.ondalik ?? 5);
    }
  }

  // ---------- Panel ----------
  panelAcKapa(ac = !this.acik) { this.acik = ac; kayit.yaz({ sanalPanelAcik: ac }); this.panelGoster(); if (ac) this.yenile(); }
  panelGoster() {
    this.el.hidden = !this.acik;
    this.el.style.height = this.yukseklik + "px";
    this.dugme?.classList.toggle("secili", this.acik);
  }

  ciz() {
    this.u.hucreler?.forEach(h => this.alsatHazirla(h));
    if (!this.acik) return;
    if (this.sekme === "gunluk" && document.activeElement?.closest?.(".gunluk-kart") && this.el.contains(document.activeElement)) return; // not yazarken bozma
    const h = this.hesap, d = this.durum;
    if (!h) {
      this.el.innerHTML = `<div class="sp-tutamac"></div><div class="sp-bos">Sanal işlem için önce bir hesap oluştur. Hesaplar tamamen sanaldır, hiçbir yere gerçek emir gitmez.<br><br></div>`;
      this.el.querySelector(".sp-bos").appendChild(dugme("+ Sanal hesap oluştur", () => this.hesapPenceresi(), "birincil"));
      this.tutamacKur(); return;
    }
    const sayilar = { pozisyonlar: d?.pozisyonlar.length || 0, emirler: d?.emirler.length || 0 };
    this.el.innerHTML = `<div class="sp-tutamac" title="Sürükleyerek yüksekliği değiştir"></div>
      <div class="sp-ust">
        <select class="p-secim sp-hesap">${[["canli", "Canlı hesaplar"], ["tekrar", "Tekrar hesapları"]].map(([t, ad]) => { const l = this.hesaplar.filter(x => (x.tur || "canli") === t); return l.length ? `<optgroup label="${ad}">${l.map(x => `<option value="${x.id}" ${x.id === h.id ? "selected" : ""}>${kacis(x.ad)}</option>`).join("")}</optgroup>` : ""; }).join("")}<option value="__yeni">+ Yeni hesap…</option></select>
        <button class="dugme sp-ayar" title="Hesap ayarları, sıfırlama, silme">⚙</button>
        <span class="sp-ozet"></span>
        <span class="bosluk"></span>
        <label class="sp-secenek" title="Pozisyon, emir, zarar kes ve kâr al çizgilerini grafikte göster"><input type="checkbox" class="sp-cizgi" ${kayit.veri.sanalCizgiGoster !== false ? "checked" : ""}> Çizgiler</label>
        <label class="sp-secenek" title="Kapanmış işlemlerin giriş/çıkış oklarını grafikte göster"><input type="checkbox" class="sp-gecmis-ok" ${kayit.veri.sanalGecmisGoster !== false ? "checked" : ""}> Geçmiş okları</label>
        <button class="dugme sp-hepsi" title="Bu hesabın bütün açık pozisyonlarını piyasa fiyatından kapat">Tümünü kapat</button>
        <button class="dugme sp-emir" title="Aktif grafiğin sembolüne emir">＋ Emir</button>
        <button class="dugme sp-kapat" title="Paneli gizle">✕</button>
      </div>
      <div class="sp-sekmeler">
        <button data-s="pozisyonlar">Pozisyonlar (${sayilar.pozisyonlar})</button>
        <button data-s="emirler">Bekleyen emirler (${sayilar.emirler})</button>
        <button data-s="gecmis">Geçmiş</button>
        <button data-s="gunluk">Günlük</button>
        <button data-s="istatistik">İstatistik</button>
        <span class="bosluk"></span>
        <button class="sp-csv" title="Bütün işlem geçmişini Excel'de açılacak CSV dosyası olarak indir">⬇ CSV</button>
      </div>
      <div class="sp-govde"></div>`;
    const sec = this.el.querySelector(".sp-hesap");
    sec.onchange = () => {
      if (sec.value === "__yeni") { sec.value = h.id; this.hesapPenceresi(); return; }
      // Tekrar sürerken hesap değişirse mumlar başka hesaba gidiyor ya da atlanıyordu (P1)
      const tk = this.u.hucreler?.find(x => x.tekrar && !x.tekrar.sanalYok && x.tekrar.hesapId && x.tekrar.hesapId !== sec.value)?.tekrar;
      if (tk) { sec.value = h.id; bildirim("⚠ Tekrar oynatma sürerken hesap değiştirilemez. Önce tekrardan çık (✕ Çık).", 5000); return; }
      this.hesapSec(sec.value);
    };
    this.el.querySelector(".sp-ayar").onclick = () => this.hesapPenceresi(h);
    this.el.querySelector(".sp-emir").onclick = () => this.emirPenceresi({});
    this.el.querySelector(".sp-hepsi").onclick = async () => {
      const n = this.durum?.pozisyonlar.length || 0;
      if (!n) { bildirim("Açık pozisyon yok", 2000); return; }
      const cevap = await sor(`${n} pozisyonun hepsi piyasa fiyatından kapatılsın mı? Onaylamak için KAPAT yaz:`);
      if (cevap == null) return;
      if (cevap.trim().toLocaleUpperCase("tr") !== "KAPAT") { bildirim("Onaylanmadı, kapatılmadı", 2500); return; }
      try { await api("/pozisyon", "POST", { islem: "hepsi", hesap: this.hesapId }); } catch (e) { bildirim("⚠ " + e.message, 5000); }
    };
    this.el.querySelector(".sp-kapat").onclick = () => this.panelAcKapa(false);
    this.el.querySelector(".sp-cizgi").onchange = e => kayit.yaz({ sanalCizgiGoster: e.target.checked });
    this.el.querySelector(".sp-gecmis-ok").onchange = e => kayit.yaz({ sanalGecmisGoster: e.target.checked });
    this.el.querySelector(".sp-csv").onclick = () => csvIndir(this);
    this.el.querySelectorAll(".sp-sekmeler button[data-s]").forEach(b => {
      b.classList.toggle("secili", b.dataset.s === this.sekme);
      b.onclick = () => { this.sekme = b.dataset.s; kayit.yaz({ sanalSekme: this.sekme }); this.ciz(); };
    });
    this.ozetYaz();
    this.tabloCiz();
    this.tutamacKur();
  }

  ozetYaz() {
    const el = this.el.querySelector(".sp-ozet"), h = this.hesap, o = this.durum?.ozet; if (!el || !h || !o) return;
    const uyari = o.seviye != null && o.seviye <= h.marjinCagri;
    el.innerHTML = `<span>Bakiye <b>${para(o.bakiye, h.para)}</b></span><span>Varlık <b>${para(o.varlik, h.para)}</b></span>
      <span>Açık K/Z <b class="${renk(o.acikKar)}">${isaretliPara(o.acikKar, h.para)}</b></span>
      ${o.swap ? `<span>Swap <b class="${renk(o.swap)}">${isaretliPara(o.swap)}</b></span>` : ""}
      <span>Marjin <b>${para(o.marjin)}</b></span><span>Serbest <b class="${o.serbest < 0 ? "asagi" : ""}">${para(o.serbest)}</b></span>
      <span title="Marjin çağrısı %${h.marjinCagri}, stop out %${h.stopOut}">Seviye <b class="${uyari ? "asagi" : ""}">${o.seviye == null ? "—" : sayi(o.seviye, 1) + "%"}</b></span>
      <span class="soluk">${h.tur === "tekrar" ? `<span class="sp-tekrar-etiket" title="Tekrar hesabı: grafikteki tekrar oynatmanın mumlarıyla işler. Hesabın saati son işlenen anı gösterir.">⏪ Tekrar${h.tekrar?.zaman ? " · " + zaman(h.tekrar.zaman) : " · henüz oynatılmadı"}</span> · ` : ""}${h.mod === "netting" ? "Netting" : "Hedging"}${h.swap === false ? " · swapsız" : ""}</span>`;
  }

  tabloCiz() {
    const k = this.el.querySelector(".sp-govde"), d = this.durum; if (!k || !d) return;
    if (this.sekme === "istatistik") { istatistikCiz(k, this); return; }
    if (this.sekme === "gunluk") { gunlukCiz(k, this); return; }
    const ond = x => x.spec?.ondalik ?? 5, f = (v, x) => (v == null ? "—" : sayi(v, ond(x)));
    const yon = y => `<span class="${y === "al" ? "yon-al" : "yon-sat"}">${y === "al" ? "Alış" : "Satış"}</span>`;
    const not = x => [x.etiket && `<span class="sp-etiket">${kacis(x.etiket)}</span>`, x.not && `<span class="soluk" title="${kacis(x.not)}">📝</span>`].filter(Boolean).join(" ");
    let html;
    if (this.sekme === "pozisyonlar") {
      if (!d.pozisyonlar.length) { k.innerHTML = `<div class="sp-bos">Açık pozisyon yok. Grafikteki SAT / AL düğmeleriyle ya da “＋ Emir” ile işlem açabilirsin.</div>`; return; }
      html = `<table class="sp-tablo"><thead><tr><th>Sembol</th><th>Yön</th><th>Miktar</th><th>Giriş</th><th>Anlık</th><th>Zarar kes</th><th>Kâr al</th><th>Swap</th><th>K/Z</th><th title="Tahmini stop out fiyatı (diğer semboller sabitken)">Stop out ≈</th><th>Açılış</th><th></th><th></th></tr></thead><tbody>` +
        d.pozisyonlar.map(p => { const k2 = d.ozet.pozisyonlar?.[p.id] || {}; return `<tr data-id="${p.id}" data-s="${kacis(p.sembol)}">
          <td class="sembol">${kacis(p.sembol)}</td><td>${yon(p.yon)}</td><td>${miktarYaz(p.miktar, p.spec)}</td><td>${f(p.giris, p)}</td><td class="anlik">${f(k2.fiyat, p)}</td>
          <td>${f(p.sl, p)}${p.takip ? ` <span class="sp-etiket" title="Takip eden stop: mesafe ${f(p.takip.mesafe, p)}${p.takip.baslama ? ", başlama " + f(p.takip.baslama, p) : ""}">takip</span>` : ""}</td>
          <td>${f(p.tp, p)}${p.tplar?.length ? ` <span class="sp-etiket" title="${p.tplar.map((t, i) => `Kâr al ${i + 1}: ${f(t.fiyat, p)} (%${t.oran})`).join("\n")}">+${p.tplar.length} kademe</span>` : ""}</td>
          <td class="swap ${renk(k2.swap)}">${k2.swap ? isaretliPara(k2.swap) : "—"}</td><td class="kar ${renk(k2.kar)}">${isaretliPara(k2.kar)}</td><td class="lik soluk">${f(k2.likidasyon, p)}</td>
          <td class="soluk">${zaman(p.acilis)}${p.cevrimdisi ? ' <span class="sp-etiket" title="Sunucu kapalıyken açıldı (bekleyen emir doldu); 1 dakikalık mumlardan">çevrimdışı</span>' : ""}</td><td>${not(p)}</td>
          <td class="islemler"><button data-i="duzenle" title="Zarar kes, kâr al, takip eden stop, kademeli kâr al">✎</button><button data-i="basabas" title="Başa baş: zarar kesi girişe çek">BE</button><button data-i="cevir" title="Ters çevir: kapat ve aynı büyüklükte tersini aç">⇄</button><button data-i="kismi" title="Kısmen kapat">½</button><button data-i="kapat" title="Kapat (piyasa fiyatından)">✕</button></td></tr>`; }).join("") + "</tbody></table>";
    } else if (this.sekme === "emirler") {
      if (!d.emirler.length) { k.innerHTML = `<div class="sp-bos">Bekleyen emir yok.</div>`; return; }
      html = `<table class="sp-tablo"><thead><tr><th>Sembol</th><th>Yön</th><th>Tür</th><th>Miktar</th><th>Fiyat</th><th>Zarar kes</th><th>Kâr al</th><th>Verilme</th><th></th><th></th></tr></thead><tbody>` +
        d.emirler.map(e => `<tr data-id="${e.id}" data-s="${kacis(e.sembol)}"><td class="sembol">${kacis(e.sembol)}</td><td>${yon(e.yon)}</td><td>${{ limit: "Limit", stop: "Stop", stoplimit: "Stop-limit → " + f(e.limitFiyat, e) }[e.tur] || e.tur}${e.bitis ? `<br><small class="soluk">${e.sure === "gun" ? "gün sonu" : "bitiş"} ${zaman(e.bitis)}</small>` : ""}</td><td>${miktarYaz(e.miktar, e.spec)}</td>
          <td>${f(e.fiyat, e)}</td><td>${f(e.sl, e)}</td><td>${f(e.tp, e)}</td><td class="soluk">${zaman(e.zaman)}</td><td>${not(e)}</td>
          <td class="islemler"><button data-i="duzenle" title="Değiştir">✎</button><button data-i="iptal" title="İptal et">✕</button></td></tr>`).join("") + "</tbody></table>";
    } else {
      if (!d.gecmis.length) { k.innerHTML = `<div class="sp-bos">Henüz kapanmış işlem yok.</div>`; return; }
      html = `<table class="sp-tablo"><thead><tr><th>Sembol</th><th>Yön</th><th>Miktar</th><th>Giriş</th><th>Çıkış</th><th>Açılış</th><th>Kapanış</th><th>Neden</th><th>Komisyon</th><th>Swap</th><th>Net K/Z</th><th>R</th><th></th></tr></thead><tbody>` +
        d.gecmis.map(i => `<tr data-s="${kacis(i.sembol)}"><td class="sembol">${kacis(i.sembol)}</td><td>${yon(i.yon)}</td><td>${miktarYaz(i.miktar, i.spec)}</td><td>${f(i.giris, i)}</td><td>${f(i.cikis, i)}</td>
          <td class="soluk">${zaman(i.acilis)}</td><td class="soluk">${zaman(i.kapanis)}</td><td>${NEDEN[i.neden] || kacis(i.neden)}${i.cevrimdisi ? ' <span class="sp-etiket" title="Sunucu kapalıyken oldu; 1 dakikalık mumlardan telafi edildi">çevrimdışı</span>' : ""}</td><td>${para(-i.komisyon)}</td><td class="${renk(i.swap)}">${i.swap ? isaretliPara(i.swap) : "—"}</td><td class="${renk(i.net)}">${isaretliPara(i.net)}</td><td class="${renk(i.R)}">${i.R == null ? "—" : isaretli(i.R, 2, "R")}</td><td>${not(i)}</td></tr>`).join("") + "</tbody></table>";
    }
    k.innerHTML = html;
    k.querySelectorAll("tr[data-s]").forEach(tr => {
      tr.querySelector(".sembol").onclick = () => this.u.sembolSec(tr.dataset.s);
      tr.querySelectorAll("button[data-i]").forEach(b => (b.onclick = () => this.satirIslem(b.dataset.i, tr.dataset.id)));
    });
  }

  async satirIslem(islem, id) {
    const d = this.durum;
    try {
      if (this.sekme === "pozisyonlar") {
        const p = d.pozisyonlar.find(x => x.id === id); if (!p) return;
        if (islem === "kapat") await this.api("/pozisyon", "POST", { id });
        else if (islem === "basabas") await this.api("/pozisyon", "POST", { id, islem: "basabas", ofset: 0 });
        else if (islem === "cevir") await this.api("/pozisyon", "POST", { id, islem: "cevir" });
        else if (islem === "kismi") {
          const adim = p.spec.adim || p.spec.min || 0.01, yarim = Math.max(p.spec.min || adim, Math.floor(p.miktar / 2 / adim + 1e-9) * adim);  // adıma yuvarlı öneri (P22)
          const m = await sor(`Kapatılacak miktar (${p.spec.kaynak === "mt5" ? "lot" : p.spec.birim}, en fazla ${+p.miktar.toFixed(8)})`, String(+Math.min(yarim, p.miktar).toFixed(8)));
          if (m) { const x = yerelSayi(m, { tekNoktaOndalik: true }); if (x == null) { bildirim("⚠ Miktar anlaşılmadı: " + kacis(m), 4000); return; } await this.api("/pozisyon", "POST", { id, miktar: x }); }
        } else this.slTpPenceresi(p, false);
      } else {
        const e = d.emirler.find(x => x.id === id); if (!e) return;
        if (islem === "iptal") await api("/emir?id=" + id, "DELETE");
        else this.slTpPenceresi(e, true);
      }
    } catch (err) { bildirim("⚠ " + err.message, 5000); }
  }

  tutamacKur() {
    const t = this.el.querySelector(".sp-tutamac"); if (!t) return;
    t.onmousedown = e => {
      e.preventDefault();
      const y0 = e.clientY, h0 = this.el.offsetHeight;
      const hareket = ev => { this.yukseklik = Math.max(120, Math.min(innerHeight * 0.75, h0 + (y0 - ev.clientY))); this.el.style.height = this.yukseklik + "px"; };
      const birak = () => { removeEventListener("mousemove", hareket); removeEventListener("mouseup", birak); kayit.yaz({ sanalPanelYukseklik: Math.round(this.yukseklik) }); };
      addEventListener("mousemove", hareket); addEventListener("mouseup", birak);
    };
  }

  // ---------- Hesap penceresi (oluştur / ayarlar) ----------
  hesapPenceresi(h = null) {
    const kopyaM = m => JSON.parse(JSON.stringify(m || this.varsayilanMaliyet || {}));
    const v = h ? { ...h, maliyet: kopyaM(h.maliyet) } : { ad: `Sanal hesap ${this.hesaplar.length + 1}`, baslangic: 10000, para: "USD", mod: "hedging", maliyet: kopyaM(), marjinCagri: 100, stopOut: 50, swap: true, telafiYolu: "kotumser", tur: "canli" };
    const acikVar = h && this.durum && (this.durum.pozisyonlar.length || this.durum.emirler.length);
    const p = pencere({
      baslik: h ? `Hesap ayarları: ${kacis(h.ad)}` : "Yeni sanal hesap", genislik: 760,
      icerik: k => {
        satir(k, "Hesap adı", yaziGir(v.ad, x => (v.ad = x), { genislik: 240 }));
        if (!h) {
          const adKutu = k.querySelector("input");
          satir(k, "Tür", secim([["canli", "Canlı: gerçek zamanlı fiyatlarla"], ["tekrar", "Tekrar: grafikteki tekrar oynatmanın mumlarıyla (geçmişte işlem)"]], v.tur, x => {
            v.tur = x;
            const otomatik = /^(Sanal|Tekrar) hesap \d+$/.test(v.ad);
            if (otomatik) { v.ad = `${x === "tekrar" ? "Tekrar" : "Sanal"} hesap ${this.hesaplar.length + 1}`; if (adKutu) adKutu.value = v.ad; }
          }));
          satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Tekrar hesabı canlı hesaplardan tamamen ayrıdır: yalnızca tekrar oynatırken işler, kendi saati vardır (ileri gider, geri gitmez). Spread, sembol bu hesapta ilk oynatıldığında o anki spread'le sabitlenir (geçmiş bid/ask yok); maliyetler aşağıdaki tablodan." }));
        } else if (h.tur === "tekrar") satir(k, "Tür", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Tekrar hesabı (tür sonradan değişmez)" }));
        if (!h) satir(k, "Başlangıç bakiyesi", sayiGir(v.baslangic, x => (v.baslangic = x), { min: 1, adim: 1000, genislik: 140 }));
        else satir(k, "Başlangıç bakiyesi", Object.assign(document.createElement("span"), { textContent: para(h.baslangic, h.para) + " (değiştirmek için sıfırla)", className: "p-ek" }));
        const ps = secim(PARALAR, v.para, x => (v.para = x)); if (acikVar) ps.disabled = true;
        satir(k, "Para birimi", ps);
        const ms = secim([["hedging", "Hedging: her işlem ayrı pozisyon (MT5 gibi)"], ["netting", "Netting: sembol başına tek pozisyon (Binance vadeli gibi)"]], v.mod, x => (v.mod = x));
        if (acikVar) ms.disabled = true;
        satir(k, "Pozisyon modu", ms);
        if (acikVar) satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Açık pozisyon ya da emir varken para birimi ve mod değişmez." }));
        satir(k, "Marjin çağrısı / stop out (%)", sayiGir(v.marjinCagri ?? 100, x => (v.marjinCagri = x), { min: 0, adim: 10, genislik: 80 }), sayiGir(v.stopOut ?? 50, x => (v.stopOut = x), { min: 0, adim: 10, genislik: 80 }));
        satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Marjin seviyesi (varlık ÷ kullanılan marjin) marjin çağrısına inince uyarı gelir; stop out'a inince en çok zarardaki pozisyon kapanır." }));
        satir(k, "", onayKutusu(v.swap !== false, x => (v.swap = x), "Swap ve fonlama uygula (kapalıysa swapsız hesap)"));
        satir(k, "Mum içi yol", secim([["kotumser", "Aynı mumda zarar kes ve kâr al: önce zarar kes (kötümser)"], ["mum", "Mumun yönüne göre (yükselen: düşük önce, düşen: yüksek önce)"]], v.telafiYolu || "kotumser", x => (v.telafiYolu = x)));
        satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: (h?.tur || v.tur) === "tekrar"
          ? "Tekrarda tick yok, yalnızca mumlar var: mum açılış → düşük → yüksek → kapanış (yükselen) ya da açılış → yüksek → düşük → kapanış (düşen) yolunu izler; geçilen seviyeler tam seviyesinden dolar."
          : "Program ya da bilgisayar kapalıyken geçen süre (en fazla 30 gün) açılışta 1 dakikalık mumlarla baştan oynatılır; emirler, zarar kes / kâr al, swap o anki zamanla işlenir. Aynı yol tekrar hesaplarında da kullanılır." }));
        baslik(k, "Maliyetler (varlık sınıfına göre)");
        const tablo = document.createElement("div"); k.appendChild(tablo);
        const maliyetCiz = () => {
          tablo.innerHTML = `<table class="maliyet-tablo"><thead><tr><th></th><th>Komisyon (her yön)</th><th>Ek spread<br><small>puan</small></th><th>En az spread<br><small>fiyatın %'si</small></th><th>Kaldıraç<br><small>1:</small></th><th>Kayma<br><small>puan</small></th></tr></thead><tbody></tbody></table>`;
          const govde = tablo.querySelector("tbody");
          for (const [sinif, ad] of SINIFLAR) {
            const m = v.maliyet[sinif] ||= { komisyonTur: "lot", komisyon: 0, ekSpread: 0, enAzSpread: 0, kaldirac: 100, kayma: 0 };
            const tr = document.createElement("tr"); tr.innerHTML = `<td>${ad}</td><td class="kom"></td><td class="ek"></td><td class="az"></td><td class="kal"></td><td class="kay"></td>`;
            tr.querySelector(".kom").append(sayiGir(m.komisyon, x => (m.komisyon = x), { min: 0, adim: m.komisyonTur === "lot" ? 0.5 : 0.005, genislik: 76 }),
              secim([["lot", "/ lot"], ["yuzde", "% tutar"]], m.komisyonTur, x => { m.komisyonTur = x; maliyetCiz(); }));
            tr.querySelector(".ek").append(sayiGir(m.ekSpread, x => (m.ekSpread = x), { min: 0, adim: 1, genislik: 66 }));
            tr.querySelector(".az").append(sayiGir(m.enAzSpread, x => (m.enAzSpread = x), { min: 0, adim: 0.005, genislik: 70 }));
            tr.querySelector(".kal").append(sayiGir(m.kaldirac ?? 100, x => (m.kaldirac = x), { min: 1, max: 3000, adim: 1, genislik: 64 }));
            tr.querySelector(".kay").append(sayiGir(m.kayma ?? 0, x => (m.kayma = x), { min: 0, adim: 1, genislik: 56 }));
            govde.appendChild(tr);
          }
        };
        maliyetCiz();
        const dondur = dugme("↺ Prop firm varsayılanları", () => { v.maliyet = kopyaM(); maliyetCiz(); }, "ikincil");
        satir(k, "", dondur);
        satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent:
          "Varsayılanlar ortalama prop firm koşulları: forex ve metalde lot başına 2,5 (gidiş-dönüş 5; FTMO, FundingPips, The5ers 3–5 arası), endeks ve enerjide 0, kriptoda işlem tutarının %0,035'i. " +
          "Spread: MT5 sembollerinde akıştaki gerçek spread kullanılır (ham spread'e yakın). Binance'in spread'i prop firm kripto CFD'lerinden çok dar olduğu için kriptoda spread en az fiyatın %0,02'si sayılır (tahmini). " +
          "Ek spread: gerçek spread'e eklenen puan (1 puan = fiyatın en küçük adımı). Kaldıraç: FTMO 2-Step değerleri (forex 1:100, metal 1:30, endeks 1:50, kripto 1:3; enerji 1:10 ve hisse 1:3 tahmini). Kayma: piyasa, stop, zarar kes ve stop out dolumlarında aleyhe eklenen puan." }));
      },
      altSol: h ? k => {
        k.appendChild(dugme("Sıfırla", async () => {
          const b = await sor(`"${kacis(h.ad)}" sıfırlansın mı? Bütün pozisyonlar, emirler ve geçmiş silinir. Başlangıç bakiyesi:`, String(h.baslangic));
          if (b == null) return;
          try { const x = yerelSayi(b); if (x == null || x <= 0) throw new Error("Başlangıç bakiyesi anlaşılmadı: " + b); await api("/sifirla", "POST", { id: h.id, baslangic: x }); p.kapat(true); } catch (e) { bildirim("⚠ " + e.message, 5000); }
        }, "ikincil"));
        k.appendChild(dugme("Hesabı sil", async () => {
          const ad = await sor(`"${kacis(h.ad)}" kalıcı olarak silinecek (geçmişiyle birlikte). Onaylamak için hesap adını yaz:`);
          if (ad == null) return;
          if (ad.trim() !== h.ad.trim()) { bildirim("Ad eşleşmedi, silinmedi", 3000); return; }
          try { await api("/hesap?id=" + h.id, "DELETE"); this.hesapId = null; p.kapat(true); this.yenile(); } catch (e) { bildirim("⚠ " + e.message, 5000); }
        }, "ikincil"));
      } : null,
      tamam: () => {
        (async () => {
          try {
            const r = h ? await api("/hesap", "PUT", { ...v, id: h.id }) : await api("/hesap", "POST", v);
            p.kapat(true);
            if (!h) { this.hesapSec(r.hesap.id); if (!this.acik) this.panelAcKapa(true); bildirim(`💼 "${kacis(r.hesap.ad)}" oluşturuldu`); }
            else this.yenile();
          } catch (e) { bildirim("⚠ " + e.message, 5000); }
        })();
        return false; // pencereyi sunucu yanıtından sonra kapat
      },
    });
  }

  // Hesabın maliyetleriyle etkin alış/satış (sunucu/sanal.py Motor.fiyat ile aynı formül): gerçek spread + ek puan,
  // en az spread yüzdesinin altına inmez. Emir penceresi dolumun olacağı fiyatı gösterir.
  // Hesabın gördüğü ham fiyat: canlı hesapta canlı akış, tekrar hesabında tekrarın son işlenen fiyatı
  hamFiyat(sembol, h = this.hesap) {
    if (h?.tur === "tekrar") { const f = h.tekrar?.fiyat?.[sembol]; return f ? { b: f[0], a: f[1], p: (f[0] + f[1]) / 2 } : {}; }
    return this.u.bilgi[sembol] || {};
  }
  // Grafik ile hesap uyumlu mu: tekrardaki grafikte tekrar hesabı, canlı grafikte canlı hesap
  uygun(h, sessiz = false) {
    const tekrarHesap = this.hesap?.tur === "tekrar";
    if (h?.tekrar?.sanalYok && tekrarHesap) { if (!sessiz) bildirim("💼 Bu tekrar işlem yapılmadan izleniyor (tekrar hesabının saati ileride). İşlem için yeniden başlangıç seç.", 6000); return false; }
    if (!h || !!h.tekrar === tekrarHesap) return true;
    if (!sessiz) bildirim(h.tekrar ? "💼 Tekrar oynatmada işlem için sanal işlem panelinden bir tekrar hesabı seç (yoksa Yeni hesap → Tür: Tekrar)"
      : "💼 Seçili hesap bir tekrar hesabı: canlı grafikte işlem için canlı bir hesap seç", 6000);
    return false;
  }

  etkinFiyat(h, spec, f) {
    const b0 = f.b ?? f.p, a0 = f.a ?? f.p;
    if (b0 == null || a0 == null) return { b: null, a: null };
    const m = h?.maliyet?.[spec?.sinif] || {};
    const orta = (a0 + b0) / 2;
    const spread = Math.max((a0 - b0) + (m.ekSpread || 0) * (spec?.tick || 0), orta * (m.enAzSpread || 0) / 100);
    if (spread <= a0 - b0 + 1e-15) return { b: b0, a: a0 };
    const t = spec?.tick || 0, yb = orta - spread / 2, ya = orta + spread / 2;
    if (!t) return { b: yb, a: ya };
    return { b: +(Math.floor(yb / t + 1e-9) * t).toFixed(10), a: +(Math.ceil(ya / t - 1e-9) * t).toFixed(10) };
  }

  // ---------- Tekrar oynatmada işlem ----------
  // Tekrar başlayınca: tekrar hesabı seçili değilse en son kullanılan tekrar hesabına geç (çıkınca önceki hesaba dönülür),
  // hesabın saatini tekrarın başlangıç çubuğuna getir. Mumlar sırayla (kuyrukla) sunucudaki motora gider.
  async tekrarBasladi(tk) {
    tk.bekle = true;  // "saat ileride" penceresi ve hesap seçimi sürerken Shift+→ ilerlemesin (P17)
    try { return await this.tekrarBasladi_(tk); } finally { tk.bekle = false; }
  }
  async tekrarBasladi_(tk) {
    tk.sanalYok = false;
    let h = this.hesap?.tur === "tekrar" ? this.hesap : null;
    if (!h) {
      const aday = this.hesaplar.filter(x => x.tur === "tekrar").sort((a, b) => (b.tekrar?.zaman || 0) - (a.tekrar?.zaman || 0))[0];
      if (!aday) { bildirim("💼 Tekrarda sanal işlem için panelden bir tekrar hesabı oluştur (Yeni hesap → Tür: Tekrar)", 7000); tk.sanalYok = true; this.tekrarFiyatYaz(tk); return; }
      if (this._oncekiHesap == null) this._oncekiHesap = this.hesapId;
      await this.hesapSec(aday.id); h = this.hesap || aday;
      bildirim(`💼 Tekrarda işlem: "${kacis(aday.ad)}" hesabı seçildi`, 3500);
    }
    tk.hesapId = h.id;  // mumlar yalnızca bu hesaba gider (P1)
    const bar = tk.tam[tk.i], saat = h.tekrar?.zaman;
    if (saat != null && bar.timestamp <= saat) {
      const secim_ = await this.tekrarGeriSor(h, bar.timestamp);
      if (secim_ === "izle") { tk.sanalYok = true; this.tekrarFiyatYaz(tk); return; }
      if (secim_ === "yeni") { tk.sanalYok = true; this.tekrarFiyatYaz(tk); this.hesapPenceresi(); return; }  // (S11)
      try { await api("/sifirla", "POST", { id: h.id }); await this.yenile(); h = this.hesap; tk.hesapId = h.id; } catch (e) { bildirim("⚠ " + e.message, 5000); tk.sanalYok = true; this.tekrarFiyatYaz(tk); return; }
    }
    // Açık pozisyon / emir varsa aradaki mumlar da işlenir (grafikte yüklü olduğu kadar); yoksa saat başlangıca atlar
    const acik = this.durum && (this.durum.pozisyonlar.length || this.durum.emirler.length);
    let mumlar = [bar];
    if (acik && h.tekrar?.zaman != null) {
      mumlar = tk.tam.slice(0, tk.i + 1).filter(m => m.timestamp > h.tekrar.zaman);
      if (tk.tam[0].timestamp > h.tekrar.zaman + this.tekrarSure(tk, tk.tam[0])) bildirim("💼 Hesabın saatiyle tekrarın başlangıcı arasındaki mumların bir kısmı grafikte yüklü değil; o aralık atlandı", 6000);
    }
    await this.tekrarGonder(tk, mumlar);
  }
  tekrarGeriSor(h, bas) {
    return new Promise(coz => {
      let sonuc = "izle";
      const p = pencere({
        baslik: "Tekrar hesabının saati ileride", genislik: 520,
        icerik: k => { k.innerHTML = `<p>"${kacis(h.ad)}" hesabının saati <b>${zaman(h.tekrar.zaman)}</b>. Seçtiğin başlangıç (<b>${zaman(bas)}</b>) daha eski; tekrar hesabında zaman geri gidemez.</p><p class="soluk">Hesabı sıfırlarsan geçmişi ve istatistikleri silinir. Geçmişi korumak istersen yeni bir tekrar hesabı aç ya da daha ileri bir başlangıç seç.</p>`; },
        altSol: k => {
          k.appendChild(dugme("Hesabı sıfırla ve başla", () => { sonuc = "sifirla"; p.kapat(true); }, "birincil"));
          k.appendChild(dugme("Yeni tekrar hesabı", () => { sonuc = "yeni"; p.kapat(true); }, "ikincil"));
          k.appendChild(dugme("İşlem yapmadan izle", () => { sonuc = "izle"; p.kapat(true); }, "ikincil"));
        },
        kapaninca: () => coz(sonuc),
      });
    });
  }
  // Mumun süresi: sonraki mumun açılışı biliniyorsa onunla sınırlı. MT5 aylık mumu önceki ayın son günü 21:00/22:00 UTC'de
  // açıldığı için "UTC ayı" 2–3 saat çıkıyordu; W1'de yaz saati haftası 167 saat olduğu için sonraki hafta atlanıyordu (P3)
  tekrarSure(tk, m) {
    const i = tk.tam ? tk.tam.indexOf(m) : -1, sonraki = i >= 0 ? tk.tam[i + 1] : null;
    const tf = TF[tk.h.tf], ms = tf?.ms || 60000;
    let sure = ms;
    if (tk.h.tf.endsWith("M")) {
      const n = parseInt(tk.h.tf) || 1, d = new Date(m.timestamp + 3 * 864e5);  // mumun asıl ayı (açılış önceki aya taşabiliyor)
      const bas = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), fark = m.timestamp - bas;
      sure = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) + fark - m.timestamp;
    }
    if (sonraki && sonraki.timestamp > m.timestamp) sure = Math.min(sure, sonraki.timestamp - m.timestamp);
    return sure;
  }
  tekrarMum(tk, m) {
    if (tk.sanalYok || !tk.hesapId || !tk.h.s) { this.tekrarFiyatYaz(tk); return; }
    this.tekrarGonder(tk, [m]);
  }
  tekrarGonder(tk, mumlar) {
    const h = this.hesaplar.find(x => x.id === tk.hesapId) || null, sembol = tk.h.s?.ad;
    if (!h || h.tur !== "tekrar" || !sembol || !mumlar.length) return this._tekrarKuyruk;
    const govde = { hesap: h.id, sembol, sure: this.tekrarSure(tk, mumlar.at(-1)),
      mumlar: mumlar.map(m => ({ t: m.timestamp, o: m.open, h: m.high, l: m.low, c: m.close, d: this.tekrarSure(tk, m) })) };
    this._tekrarKuyruk = (this._tekrarKuyruk || Promise.resolve()).then(async () => {
      if (tk.sanalYok) return;
      try {
        let r;
        for (let deneme = 0; ; deneme++) {
          try { r = await api("/tekrar/mum", "POST", govde); break; }
          catch (e) { if (e.durum !== 503 || deneme >= 30) throw e; await new Promise(c => setTimeout(c, 2000)); }  // telafi bitince yeniden (K17)
        }
        if (r.atlanan && !tk._atlamaUyarisi) {
          tk._atlamaUyarisi = true;
          bildirim(`⚠ ${r.atlanan} mum işlenmedi: bu tekrar hesabının saati ileride (aynı hesabı başka bir grafik daha ileriden oynatıyor). Emirler ve SL/TP bu grafikte işlemez; her grafiğe ayrı tekrar hesabı aç.`, 9000);
        }
        const hh = this.hesaplar.find(x => x.id === h.id); if (hh) hh.tekrar = r.tekrar;
        if (this.hesapId === h.id) { this.anlik({ ozetler: { [h.id]: r.ozet } }); this.ozetYaz(); }
        this.tekrarFiyatYaz(tk);
      } catch (e) { tk.sanalYok = true; bildirim("⚠ Tekrarda sanal işlem durdu: " + e.message, 6000); }
    });
    return this._tekrarKuyruk;
  }
  // Tekrardaki grafiğin SAT / AL kutuları: tekrar hesabının maliyetleriyle tekrar fiyatı (hesap yoksa mumun kapanışı)
  async tekrarFiyatYaz(tk) {
    const s = tk.h.s; if (!s || !tk.h.tekrar) return;
    const h = this.hesap, f = h?.tur === "tekrar" && !tk.sanalYok ? this.hamFiyat(s.ad, h) : {};
    if (f.b == null) { const c = tk.tam?.[tk.i]?.close; tk.h.alsat(c, c); return; }
    let spec = this.ozellikler[s.ad];
    if (!spec) try { spec = await this.ozellik(s.ad); } catch { spec = null; }
    const e = this.etkinFiyat(h, spec, f);
    tk.h.alsat(e.b, e.a);
  }
  tekrarBitti(tk) {
    tk.sanalYok = true;
    const baskaTekrar = this.u.hucreler?.some(x => x.tekrar && x.tekrar !== tk);
    if (this._oncekiHesap != null && !baskaTekrar) {
      const id = this._oncekiHesap; this._oncekiHesap = null;
      if (this.hesaplar.some(x => x.id === id) && this.hesap?.tur === "tekrar") this.hesapSec(id);
    }
  }

  // ---------- Sembol özellikleri ----------
  async ozellik(sembol) {
    if (this.ozellikler[sembol]) return this.ozellikler[sembol];
    const o = await api("/ozellik?s=" + encodeURIComponent(sembol));
    this.ozellikler[sembol] = o;
    return o;
  }
  varsayilanMiktar(sembol, spec) {
    const kayitli = kayit.veri.sanalMiktar?.[sembol]; if (kayitli) return kayitli;
    if (spec?.kaynak === "mt5") return Math.max(spec.min, 0.1);
    // Kripto: yaklaşık 100 USD'lik miktar, adıma yuvarlı (en az en küçük miktar)
    const f = this.hamFiyat(sembol).p, adim = spec?.adim || spec?.min || 0.001;
    if (!f) return spec?.min || 0.001;
    return Math.max(spec.min || 0, +(Math.round(100 / f / adim) * adim).toFixed(8));
  }
  miktarKaydet(sembol, m) { const t = { ...(kayit.veri.sanalMiktar || {}) }; t[sembol] = m; kayit.yaz({ sanalMiktar: t }); }

  // ---------- Grafikteki SAT / AL düğmeleri ----------
  alsatHazirla(h) {
    const kutu = h.kutu.querySelector(".alsat"); if (!kutu || kutu._sanal) return;
    kutu._sanal = true;
    kutu.querySelector(".sat").onclick = () => this.hizliIslem(h, "sat");
    kutu.querySelector(".al").onclick = () => this.hizliIslem(h, "al");
    kutu.querySelector(".sat").title = "Sanal satış (piyasa emri)"; kutu.querySelector(".al").title = "Sanal alış (piyasa emri)";
  }
  async hizliIslem(h, yon) {
    if (!h.s) return;
    this.u.aktifYap?.(h);
    if (!this.hesap) { this.hesapPenceresi(); return; }
    if (!this.uygun(h)) return;
    this.emirPenceresi({ sembol: h.s.ad, yon, tur: "piyasa" });
  }

  // ---------- Emir penceresi ----------
  // 1 lotta 1,0 fiyat değişiminin hesap parası karşılığı ve lot başına komisyon (sunucudan, taze)
  async degerAl(sembol) {
    const v = await api(`/deger?hesap=${this.hesapId}&s=${encodeURIComponent(sembol)}`);
    if (this.katman) this.katman.degerler[this.hesapId + ":" + sembol] = { veri: v, zaman: Date.now() };
    return v;
  }
  // Bir yön komisyonu (lot başına) verilen fiyatta: lot türünde sabit, yüzde türünde fiyatla orantılı
  komisyonFiyatta(dg, komisyonTur, fiyat) {
    if (komisyonTur !== "yuzde") return dg.komisyonLot;
    const orta = (dg.bid + dg.ask) / 2;
    return orta ? dg.komisyonLot * fiyat / orta : dg.komisyonLot;
  }
  // 1 lotun giriş → çıkış net sonucu (gidiş-dönüş komisyon dahil), hesap parasıyla
  lotSonucu(dg, komisyonTur, yon, giris, cikis) {
    // USDJPY tipi paritede sunucu K/Z'yi çıkış fiyatıyla çevirir; o anki orta fiyatla hesap kaybı eksik gösteriyordu (P21)
    const ham = dg.karTabanli && cikis ? (cikis - giris) * dg.sozlesme / cikis : (cikis - giris) * dg.deger;
    return ham * (yon === "al" ? 1 : -1) - this.komisyonFiyatta(dg, komisyonTur, giris) - this.komisyonFiyatta(dg, komisyonTur, cikis);
  }
  // Risk hesabı: zarar keste kaybedilecek tutar (gidiş-dönüş komisyon dahil) riske eşit olacak miktar, adıma aşağı yuvarlı
  riskMiktari({ riskTutar, giris, sl, yon, dg, komisyonTur, spec }) {
    const kayipLot = -this.lotSonucu(dg, komisyonTur, yon, giris, sl);
    if (!(kayipLot > 0) || !(riskTutar > 0)) return null;
    const adim = spec.adim || spec.min || 0.01;
    const m = Math.floor(riskTutar / kayipLot / adim + 1e-9) * adim;
    return { miktar: +m.toFixed(8), kayip: m * kayipLot, kayipLot };
  }

  async emirPenceresi({ sembol = this.u.aktif?.s?.ad, yon = "al", tur = "piyasa", fiyat = null, sl = null, tp = null, riskTip = null, risk = null }) {
    if (!this.hesap) { this.hesapPenceresi(); return; }
    if (!sembol) return;
    let spec, dg = null;
    try { spec = await this.ozellik(sembol); } catch (e) { bildirim("⚠ " + e.message, 5000); return; }
    try { dg = await this.degerAl(sembol); } catch { dg = null; }
    const h = this.hesap, bilgi = () => this.etkinFiyat(h, spec, this.hamFiyat(sembol, this.hesaplar.find(x => x.id === h.id) || h));
    const ond = spec.ondalik ?? 5;
    const komisyonTur = h.maliyet?.[spec.sinif]?.komisyonTur || "lot";
    const riskK = kayit.veri.sanalRisk || {};
    const v = {
      yon, tur, miktar: this.varsayilanMiktar(sembol, spec), fiyat, sl, tp, slAcik: sl != null, tpAcik: tp != null, not: "", etiket: "",
      limitFiyat: null, sure: "gtc", bitis: "", takipAcik: false, takip: { mesafe: null, baslama: null }, tplar: [],
      mod: riskTip || kayit.veri.sanalMiktarModu || "miktar",
      risk: { yuzde: riskTip === "yuzde" && risk != null ? risk : riskK.yuzde ?? 1, tutar: riskTip === "tutar" && risk != null ? risk : riskK.tutar ?? 100 },
    };
    const anlikFiyat = () => { const b = bilgi(); return v.yon === "al" ? b.a : b.b; };
    const this_ = this;
    if (v.fiyat == null) v.fiyat = anlikFiyat();
    if (v.tur === "stoplimit" && v.limitFiyat == null) v.limitFiyat = v.fiyat;
    let govde, zamanlayici, p;
    const birim = spec.kaynak === "mt5" ? "lot" : spec.birim;
    const yuvarla = x => +(+x).toFixed(ond);
    const bakiye = () => this.durum?.ozet?.bakiye ?? h.bakiye;
    const giris = () => (v.tur === "piyasa" ? anlikFiyat() : v.tur === "stoplimit" ? (v.limitFiyat ?? v.fiyat) : v.fiyat);
    // Risk modunda miktar hesaplanır; miktar modunda girilen kullanılır
    const hesapla = () => {
      if (v.mod === "miktar") return { miktar: +v.miktar };
      if (!dg) return { hata: "Değer bilgisi alınamadı (fiyat yok ya da kur bulunamadı); miktarı elle gir" };
      if (!v.slAcik || v.sl == null) return { hata: "Riskle miktar hesabı için zarar kes gerekli" };
      const g = giris(); if (g == null) return { hata: "Fiyat yok" };
      const riskTutar = v.mod === "yuzde" ? bakiye() * v.risk.yuzde / 100 : v.risk.tutar;
      const r = this.riskMiktari({ riskTutar, giris: g, sl: v.sl, yon: v.yon, dg, komisyonTur, spec });
      if (!r) return { hata: "Risk hesaplanamadı" };
      if (r.miktar + 1e-12 < spec.min) return { hata: `Bu riskle miktar en küçük miktarın (${spec.min} ${birim}) altında kalıyor: riski artır ya da zarar kesi yaklaştır` };
      return { miktar: r.miktar, kayip: r.kayip };
    };
    const tahmin = hedef => { // net: gidiş-dönüş komisyon dahil
      if (hedef == null || !dg) return "";
      const g = giris(), m = hesapla().miktar; if (g == null || !m) return "";
      const k = this.lotSonucu(dg, komisyonTur, v.yon, g, hedef) * m;
      return ` ≈ ${isaretliPara(k, h.para)} (${isaretli(k / bakiye() * 100, 2, "%")}, net)`;
    };
    function ciz() {
      govde.innerHTML = "";
      govde.classList.add("emir-govde");
      const yonler = document.createElement("div"); yonler.className = "emir-yonler";
      yonler.innerHTML = `<button class="sat ${v.yon === "sat" ? "secili" : ""}"><small>SAT</small><span class="f-sat"></span></button><span class="emir-makas"></span><button class="al ${v.yon === "al" ? "secili" : ""}"><small>AL</small><span class="f-al"></span></button>`;
      const yonDegis = y => { if (v.yon === y) return; v.yon = y; if (v.tur !== "piyasa") v.fiyat = yuvarla(anlikFiyat()); v.sl = v.tp = null; v.slAcik = v.tpAcik = false; ciz(); };
      yonler.querySelector(".sat").onclick = () => yonDegis("sat");
      yonler.querySelector(".al").onclick = () => yonDegis("al");
      govde.appendChild(yonler);
      const turler = document.createElement("div"); turler.className = "emir-turler";
      [["piyasa", "Piyasa"], ["limit", "Limit"], ["stop", "Stop"], ["stoplimit", "Stop-limit"]].forEach(([t, ad]) => {
        const b = document.createElement("button"); b.textContent = ad; b.classList.toggle("secili", v.tur === t);
        b.onclick = () => { v.tur = t; if (t !== "piyasa" && v.fiyat == null) v.fiyat = yuvarla(anlikFiyat()); if (t === "stoplimit" && v.limitFiyat == null) v.limitFiyat = v.fiyat; ciz(); };
        turler.appendChild(b);
      });
      govde.appendChild(turler);
      if (v.tur !== "piyasa") {
        satir(govde, v.tur === "limit" ? "Limit fiyatı" : "Stop fiyatı", sayiGir(v.fiyat ?? "", x => { v.fiyat = x; tahminYaz(); }, { adim: spec.tick, genislik: 150 }));
        if (v.tur === "stoplimit") satir(govde, "Limit fiyatı", sayiGir(v.limitFiyat ?? "", x => { v.limitFiyat = x; tahminYaz(); }, { adim: spec.tick, genislik: 150 }));
        const aciklama = { limit: `${v.yon === "al" ? "Alışta fiyatın altına" : "Satışta fiyatın üstüne"} konur; fiyat oraya gelince dolar.`,
          stop: `${v.yon === "al" ? "Alışta fiyatın üstüne" : "Satışta fiyatın altına"} konur; fiyat geçince dolar (kırılım).`,
          stoplimit: `Fiyat stop'a gelince limit emir konur (${v.yon === "al" ? "alışta limit stop'un altında ya da eşit" : "satışta limit stop'un üstünde ya da eşit"}); kaymayı önler ama dolmayabilir.` }[v.tur];
        satir(govde, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: aciklama }));
        const sureSec = secim([["gtc", "İptal edilene kadar"], ["gun", "Gün sonuna kadar"], ["tarih", "Tarih-saate kadar"]], v.sure, x => { v.sure = x; ciz(); });
        const tarih = Object.assign(document.createElement("input"), { type: "datetime-local", className: "p-yazi", value: v.bitis || "" });
        tarih.oninput = () => (v.bitis = tarih.value);
        const tzAd = Object.assign(document.createElement("span"), { className: "p-ek", textContent: ayarlar.deger("saatDilimi") });
        satir(govde, "Süre", sureSec, v.sure === "tarih" ? tarih : null, v.sure === "tarih" ? tzAd : null);
      }
      const modSec = secim([["miktar", `Miktar (${birim})`], ["yuzde", "Risk: hesabın %'si"], ["tutar", `Risk: tutar (${h.para})`]], v.mod, x => { v.mod = x; kayit.yaz({ sanalMiktarModu: x }); ciz(); });
      const deger = v.mod === "miktar" ? v.miktar : v.risk[v.mod];
      const kutu = sayiGir(deger, x => { if (v.mod === "miktar") v.miktar = x; else { v.risk[v.mod] = x; kayit.yaz({ sanalRisk: { ...v.risk } }); } tahminYaz(); },
        v.mod === "miktar" ? { min: spec.min, adim: spec.adim || spec.min, genislik: 120 } : { min: 0, adim: v.mod === "yuzde" ? 0.1 : 10, genislik: 120 });
      satir(govde, "Miktar", modSec, kutu);
      satir(govde, "", Object.assign(document.createElement("span"), { className: "p-ek miktar-bilgi" }));
      satir(govde, "", Object.assign(document.createElement("span"), { className: "p-ek marjin-bilgi" }));
      for (const [anahtar, ad] of [["sl", "Zarar kes"], ["tp", "Kâr al"]]) {
        const onay = document.createElement("input"); onay.type = "checkbox"; onay.checked = v[anahtar + "Acik"];
        const kutu2 = sayiGir(v[anahtar] ?? "", x => { v[anahtar] = x; tahminYaz(); }, { adim: spec.tick, genislik: 150 });
        kutu2.disabled = !onay.checked;
        onay.onchange = () => {
          v[anahtar + "Acik"] = onay.checked; kutu2.disabled = !onay.checked;
          if (onay.checked && v[anahtar] == null) { // makul bir başlangıç: giriş fiyatının %0,5 uzağı
            const g = giris(), uzak = g * 0.005 * ((anahtar === "tp") === (v.yon === "al") ? 1 : -1);
            v[anahtar] = yuvarla(g + uzak); kutu2.value = v[anahtar];
          }
          tahminYaz();
        };
        const t = Object.assign(document.createElement("span"), { className: "p-ek tahmin-" + anahtar });
        satir(govde, ad, onay, kutu2, t);
      }
      // Takip eden stop
      const tOnay = document.createElement("input"); tOnay.type = "checkbox"; tOnay.checked = v.takipAcik;
      const tMesafe = sayiGir(v.takip.mesafe ?? "", x => (v.takip.mesafe = x), { min: 0, adim: spec.tick, genislik: 110 });
      const tBas = sayiGir(v.takip.baslama ?? "", x => (v.takip.baslama = x), { adim: spec.tick, genislik: 110 });
      tMesafe.placeholder = "mesafe"; tBas.placeholder = "başlama (isteğe bağlı)"; tMesafe.disabled = tBas.disabled = !v.takipAcik;
      tOnay.onchange = () => {
        v.takipAcik = tOnay.checked; tMesafe.disabled = tBas.disabled = !tOnay.checked;
        if (tOnay.checked && v.takip.mesafe == null) { const g = giris(); v.takip.mesafe = yuvarla(g * 0.003); tMesafe.value = v.takip.mesafe; }
      };
      satir(govde, "Takip eden stop", tOnay, tMesafe, tBas);
      satir(govde, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Mesafe fiyat birimiyle (ör. EURUSD'de 0,0010 = 10 pip). Başlama verilirse fiyat oraya gelince çalışmaya başlar; zarar kes yalnızca lehe çekilir." }));
      // Kademeli kâr al
      const tpKutu = document.createElement("div"); tpKutu.className = "kademe-kutu";
      v.tplar.forEach((t, i) => {
        const fy = sayiGir(t.fiyat ?? "", x => { t.fiyat = x; tahminYaz(); }, { adim: spec.tick, genislik: 120 });
        const or = sayiGir(t.oran ?? "", x => (t.oran = x), { min: 1, max: 100, adim: 5, genislik: 70 });
        const sil = dugme("✕", () => { v.tplar.splice(i, 1); ciz(); }, "ikincil");
        satir(tpKutu, `Kâr al ${i + 1}`, fy, Object.assign(document.createElement("span"), { textContent: "fiyatında", className: "p-ek" }), or,
          Object.assign(document.createElement("span"), { textContent: "% kapat", className: "p-ek" }), sil);
      });
      govde.appendChild(tpKutu);
      if (v.tplar.length < 5) satir(govde, v.tplar.length ? "" : "Kademeli kâr al", dugme("+ Kademe ekle", () => {
        const g = giris(), onceki = v.tplar.at(-1)?.fiyat ?? g, adim = g * 0.003 * (v.yon === "al" ? 1 : -1);
        v.tplar.push({ fiyat: yuvarla(onceki + adim), oran: v.tplar.length ? 25 : 50 }); ciz();
      }, "ikincil"));
      if (v.tplar.length) satir(govde, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Oran, ilk miktarın yüzdesi. Kalanı yukarıdaki kâr al (varsa) kapatır." }));
      satir(govde, "Etiket (isteğe bağlı)", yaziGir(v.etiket, x => (v.etiket = x), { genislik: 200, yer: "ör. CRT, Londra açılışı" }));
      satir(govde, "Not (isteğe bağlı)", yaziGir(v.not, x => (v.not = x), { genislik: 300, yer: "Neden bu işlem?" }));
      const hata = document.createElement("div"); hata.className = "emir-hata"; govde.appendChild(hata);
      const gonder = document.createElement("button"); gonder.className = "emir-gonder " + (v.yon === "al" ? "al" : "sat");
      gonder.onclick = gonderF;
      govde.appendChild(gonder);
      fiyatYaz(); tahminYaz();
    }
    function fiyatYaz() {
      const b = bilgi(), sat = b.b, al = b.a;
      govde.querySelector(".f-sat").textContent = sat != null ? sayi(sat, ond) : "—";
      govde.querySelector(".f-al").textContent = al != null ? sayi(al, ond) : "—";
      govde.querySelector(".emir-makas").textContent = sat != null && al != null ? sayi(al - sat, ond) : "";
      const r = hesapla(), m = r.miktar;
      const bilgiEl = govde.querySelector(".miktar-bilgi");
      if (bilgiEl) {
        bilgiEl.classList.toggle("asagi", !!r.hata);
        bilgiEl.textContent = r.hata ? r.hata
          : v.mod === "miktar" ? `en az ${spec.min}${spec.adim ? ", adım " + spec.adim : ""} ${birim}`
          : `→ ${+m.toFixed(8)} ${birim} · zarar keste kayıp ≈ ${isaretliPara(-r.kayip, h.para)} (${isaretli(-r.kayip / bakiye() * 100, 2, "%")}, gidiş-dönüş komisyon dahil)`;
      }
      const mb = govde.querySelector(".marjin-bilgi");
      if (mb) {
        const serbest = this_.durum?.ozet?.serbest ?? dg?.serbest;
        const gereken = dg && m ? dg.marjinLot * m : null;
        mb.classList.toggle("asagi", gereken != null && serbest != null && gereken > serbest);
        mb.textContent = gereken == null ? "" : `Gereken marjin ≈ ${para(gereken, h.para)} (1:${+(+dg.kaldirac).toFixed(1)}) · serbest marjin ${para(serbest, h.para)}`;
      }
      const g = govde.querySelector(".emir-gonder");
      if (g) {
        g.disabled = !!r.hata || gonderiliyor;
        const turAd = { limit: "limit ", stop: "stop ", stoplimit: "stop-limit " }[v.tur];
        g.textContent = `${v.yon === "al" ? "Al" : "Sat"} ${m ? +(+m).toFixed(8) : "—"} ${birim} ${sembol} · ${v.tur === "piyasa" ? "piyasa (" + (anlikFiyat() != null ? sayi(anlikFiyat(), ond) : "—") + ")" : turAd + (v.fiyat != null ? sayi(v.fiyat, ond) : "—") + (v.tur === "stoplimit" && v.limitFiyat != null ? " → " + sayi(v.limitFiyat, ond) : "")}`;
      }
    }
    function tahminYaz() {
      for (const a of ["sl", "tp"]) { const el = govde.querySelector(".tahmin-" + a); if (el) el.textContent = v[a + "Acik"] ? tahmin(v[a]) : ""; }
      fiyatYaz();
    }
    let gonderiliyor = false;
    const gonderF = async () => {
      if (gonderiliyor) return;  // çift tıklama iki pozisyon açıyordu (P15)
      const r = hesapla();
      if (r.hata) { govde.querySelector(".emir-hata").textContent = "⚠ " + r.hata; return; }
      if (v.sure === "tarih" && v.tur !== "piyasa" && !v.bitis) { govde.querySelector(".emir-hata").textContent = "⚠ Bitiş tarihini seç"; return; }
      if (v.takipAcik && !(v.takip.mesafe > 0)) { govde.querySelector(".emir-hata").textContent = "⚠ Takip eden stop için mesafe gir"; return; }
      const govdeV = { hesap: h.id, sembol, yon: v.yon, tur: v.tur, miktar: r.miktar, fiyat: v.tur === "piyasa" ? null : v.fiyat,
        sl: v.slAcik ? v.sl : null, tp: v.tpAcik ? v.tp : null, not: v.not, etiket: v.etiket,
        limitFiyat: v.tur === "stoplimit" ? v.limitFiyat : null, sure: v.tur === "piyasa" ? "gtc" : v.sure,
        bitis: v.sure === "tarih" && v.bitis ? yereldenUtc(v.bitis, ayarlar.deger("saatDilimi")) : null,
        takip: v.takipAcik ? { mesafe: v.takip.mesafe, baslama: v.takip.baslama || null } : null,
        tplar: v.tplar.filter(t => t.fiyat && t.oran) };
      gonderiliyor = true; const dg_ = govde.querySelector(".emir-gonder"); if (dg_) dg_.disabled = true;
      try {
        await this.api("/emir", "POST", govdeV);
        if (v.mod === "miktar") this.miktarKaydet(sembol, +v.miktar);
        p.kapat(true);
        this.yenile();
      } catch (e) { const el = govde.querySelector(".emir-hata"); if (el) el.textContent = "⚠ " + e.message; else bildirim("⚠ " + kacis(e.message), 6000); }
      finally { gonderiliyor = false; fiyatYaz(); }
    };
    p = pencere({
      baslik: `Sanal emir · ${kacis(sembol)} · ${kacis(h.ad)}`, genislik: 600,
      icerik: k => { govde = k; ciz(); },
      kapaninca: () => clearInterval(zamanlayici),
    });
    zamanlayici = setInterval(() => { if (document.body.contains(p)) tahminYaz(); else clearInterval(zamanlayici); }, 300);
  }

  // Sağ tık menüsü: tıklanan fiyattan limit / stop emir (fiyatın altında: limit alış, stop satış; üstünde: limit satış, stop alış)
  menuOgeleri(h, fiyat, oge) {
    if (!this.hesap || !h?.s || fiyat == null || !this.uygun(h, true)) return false;
    const b = this.hamFiyat(h.s.ad), ask = b.a ?? b.p, bid = b.b ?? b.p;
    if (ask == null || bid == null) return false;
    const fy = sayi(fiyat, h.s.ondalik), ac = (yon, tur) => this.emirPenceresi({ sembol: h.s.ad, yon, tur, fiyat });
    if (fiyat < bid) { oge(`💼 Limit alış: ${fy}`, () => ac("al", "limit")); oge(`💼 Stop satış: ${fy}`, () => ac("sat", "stop")); }
    else if (fiyat > ask) { oge(`💼 Limit satış: ${fy}`, () => ac("sat", "limit")); oge(`💼 Stop alış: ${fy}`, () => ac("al", "stop")); }
    oge("💼 Sanal emir…", () => this.emirPenceresi({ sembol: h.s.ad }));
    return true;
  }

  // Uzun / Kısa pozisyon çizim aracından emir: giriş, kâr al, zarar kes ve aracın risk ayarı alınır
  pozisyonAracindan(h, o) {
    if (!h?.s || !o?.points || o.points.length < 3) return;
    if (!this.hesap) { this.hesapPenceresi(); return; }
    if (!this.uygun(h)) return;
    const uzun = o.extendData?.ad === "uzunPozisyon", [g, tp, sl] = o.points.map(p => p.value), a = o.extendData?.ayar || {};
    const b = this.hamFiyat(h.s.ad), ask = b.a ?? b.p, bid = b.b ?? b.p;
    const yon = uzun ? "al" : "sat", ref = uzun ? ask : bid;
    // Giriş anlık fiyata çok yakınsa (spread kadar) piyasa; değilse yönüne göre limit ya da stop
    const yakin = ref != null && Math.abs(g - ref) <= Math.max(Math.abs((ask ?? 0) - (bid ?? 0)), ref * 0.0002);
    const tur = yakin ? "piyasa" : (uzun ? (g < ref ? "limit" : "stop") : (g > ref ? "limit" : "stop"));
    const ond = h.s.ondalik ?? 5, y = x => +(+x).toFixed(ond);
    this.emirPenceresi({ sembol: h.s.ad, yon, tur, fiyat: tur === "piyasa" ? null : y(g), sl: y(sl), tp: y(tp),
      riskTip: a.riskTip === "yuzde" ? "yuzde" : a.riskTip ? "tutar" : null, risk: a.risk ?? null });
  }

  // ---------- Zarar kes / kâr al (ve bekleyen emirde fiyat) düzenleme ----------
  slTpPenceresi(x, emirMi) {
    const ond = x.spec?.ondalik ?? 5, tick = x.spec?.tick;
    const kutular = {};
    const tplar = (x.tplar || []).map(t => ({ ...t }));
    let tpKutu;
    const tpCiz = () => {
      tpKutu.innerHTML = "";
      tplar.forEach((t, i) => {
        const fy = sayiGir(t.fiyat ?? "", y => (t.fiyat = y), { adim: tick, genislik: 120 });
        const or = sayiGir(t.oran ?? "", y => (t.oran = y), { min: 1, max: 100, adim: 5, genislik: 70 });
        satir(tpKutu, `Kâr al ${i + 1}`, fy, Object.assign(document.createElement("span"), { textContent: "% ", className: "p-ek" }), or, dugme("✕", () => { tplar.splice(i, 1); tpCiz(); }, "ikincil"));
      });
      if (tplar.length < 5) satir(tpKutu, tplar.length ? "" : "Kademeli kâr al", dugme("+ Kademe ekle", () => {
        const g = x.fiyat ?? x.giris, onceki = tplar.at(-1)?.fiyat ?? g;
        tplar.push({ fiyat: +(onceki + g * 0.003 * (x.yon === "al" ? 1 : -1)).toFixed(ond), oran: tplar.length ? 25 : 50 }); tpCiz();
      }, "ikincil"));
    };
    const ilkTplar = JSON.stringify(tplar.map(t => [t.fiyat, t.oran])), ilk = {};
    pencere({
      baslik: `${kacis(x.sembol)} · ${x.yon === "al" ? "Alış" : "Satış"} ${miktarYaz(x.miktar, x.spec)} · ${emirMi ? "emri değiştir" : "zarar kes / kâr al"}`, genislik: 560,
      icerik: k => {
        const kutu = (ad, d) => (kutular[ad] = sayiGir(d ?? "", () => {}, { adim: tick, genislik: 150 }));
        if (emirMi) {
          satir(k, x.tur === "limit" ? "Limit fiyatı" : "Stop fiyatı", kutu("fiyat", x.fiyat));
          if (x.tur === "stoplimit") satir(k, "Limit fiyatı", kutu("limitFiyat", x.limitFiyat));
        } else satir(k, "Giriş", Object.assign(document.createElement("span"), { textContent: sayi(x.giris, ond) }));
        satir(k, "Zarar kes", kutu("sl", x.sl));
        satir(k, "Kâr al", kutu("tp", x.tp));
        satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: "Kaldırmak için kutuyu boşalt." }));
        satir(k, "Takip eden stop", kutu("mesafe", x.takip?.mesafe), kutu("baslama", x.takip?.baslama));
        kutular.mesafe.placeholder = "mesafe (boş = kapalı)"; kutular.baslama.placeholder = "başlama (isteğe bağlı)";
        tpKutu = document.createElement("div"); k.appendChild(tpKutu); tpCiz();
        for (const [a, el] of Object.entries(kutular)) ilk[a] = el.value;
      },
      tamam: () => {
        // Geçersiz yazı ("1,08,20") kutuda boş görünüp SL'yi sessizce siliyordu (P19)
        const bozuk = Object.entries(kutular).find(([, el]) => el.validity?.badInput);
        if (bozuk) { bildirim("⚠ Sayı anlaşılmadı: kutudaki değeri düzelt", 4000); bozuk[1].focus(); return false; }
        // Sayı kutusunun değeri her zaman noktalı ondalıktır: yerelSayi "157.255"i binlik sanıp 157255 okuyordu (Y2)
        const oku = ad => { const el = kutular[ad]; if (!el || el.value.trim() === "") return null; const x = el.valueAsNumber; return Number.isFinite(x) ? x : null; };
        const degisti = ad => kutular[ad] && kutular[ad].value !== ilk[ad];
        // Yalnızca kullanıcının değiştirdiği alanlar gider: pencere açıkken dolan kademe ya da takibin taşıdığı zarar kes
        // eski hâliyle geri yazılıp ikinci kez kapanmasın (P20)
        const govde = { id: x.id };
        if (degisti("sl")) govde.sl = oku("sl");
        if (degisti("tp")) govde.tp = oku("tp");
        if (degisti("mesafe") || degisti("baslama")) { const mesafe = oku("mesafe"); govde.takip = mesafe ? { mesafe, baslama: oku("baslama") } : null; }
        if (JSON.stringify(tplar.map(t => [t.fiyat, t.oran])) !== ilkTplar) govde.tplar = tplar.filter(t => t.fiyat && t.oran);
        if (emirMi) { if (degisti("fiyat")) govde.fiyat = oku("fiyat"); if (x.tur === "stoplimit" && degisti("limitFiyat")) govde.limitFiyat = oku("limitFiyat"); }
        this.api(emirMi ? "/emir" : "/pozisyon", "PUT", govde).then(() => this.yenile(), e => bildirim("⚠ " + kacis(e.message), 6000));
      },
    });
  }
}
