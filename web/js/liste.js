// Sağdaki izleme listesi: canlı fiyat, değişim, sürükleyerek sıralama, kaldırma, sağ tık menüsü.
// Birden fazla liste (başlıktaki açılır menü) ve renkli bayraklar (TradingView'daki gibi: bir sembolün tek bayrağı
// olur, her renk kendi "bayraklı listesini" oluşturur). Listeler sunucuda veri/semboller.json içinde tutulur.
import { sayi, isaretli, ikonHtml, menuKapat, disariKapat, menuAc, kayit, kacis } from "./yardim.js";
import { sor, bildirim, pencere } from "./pencere.js";

function onayla(baslik, yazi, evet = "Sil") {
  return new Promise(coz => {
    let tamam = false;
    const p = pencere({ baslik, genislik: 420, icerik: k => { const d = document.createElement("div"); d.style.lineHeight = "1.5"; d.textContent = yazi; k.appendChild(d); },
      tamam: () => { tamam = true; coz(true); }, kapaninca: () => { if (!tamam) coz(false); } });
    const t = p?.querySelector?.(".birincil"); if (t) t.textContent = evet;
  });
}

const BAYRAK_SVG = `<svg viewBox="0 0 10 12" width="10" height="12"><path d="M1 0.5h1.2v11H1zM2.2 1h6.6L6.9 3.9l1.9 2.9H2.2z" fill="currentColor"/></svg>`;

async function istek(yol, yontem, govde) {
  const r = await fetch(yol, { method: yontem, headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.hata || "istek başarısız");
  return v;
}

export class Liste {
  constructor(kutu, semboller, secildi, uyg) {
    this.kutu = kutu; this.secildi = secildi; this.uyg = uyg; this.bekleyen = new Map();
    this.sonBayrak = kayit.veri.sonBayrak || "kirmizi";
    this.secici = document.getElementById("liste-secici");
    if (this.secici) this.secici.onclick = () => this.listeMenusu();
    this.ciz(semboller);
    setInterval(() => this.yenile(), 250);
    setInterval(() => this.adlar.forEach(a => this.satir(a)), 30e3);
  }

  get bilgi() { return this.uyg.bilgi; }
  get lb() { return this.uyg.listeBilgi || { listeler: [], secili: "", bayraklar: {}, bayrak_renkleri: [] }; }
  renk(id) { return this.lb.bayrak_renkleri.find(b => b.id === id); }
  bayrakliMi() { return this.lb.secili.startsWith("b:"); }
  seciliAd() {
    const lb = this.lb;
    if (lb.secili.startsWith("b:")) { const b = this.renk(lb.secili.slice(2)); return b ? `${b.ad} bayraklı` : "Bayraklı liste"; }
    return lb.listeler.find(l => l.id === lb.secili)?.ad || "İzleme listesi";
  }

  ciz(semboller) {
    this.adlar = semboller.map(s => s.ad);
    this.kutu.innerHTML = "";
    this.baslikCiz();
    if (!semboller.length) {
      const bos = document.createElement("div"); bos.className = "liste-bos";
      bos.innerHTML = this.bayrakliMi()
        ? `Bu renkte bayraklı sembol yok.<br>Bir sembolün solundaki bayrağa tıkla ya da sağ tıklayıp renk seç.`
        : `Liste boş. Sembol eklemek için ＋ düğmesine bas.`;
      this.kutu.appendChild(bos);
    }
    semboller.forEach((s, i) => {
      const el = document.createElement("div");
      el.className = "satir"; el.dataset.s = s.ad; el.title = s.aciklama || ""; el.draggable = true;
      const sonraki = semboller[i + 1];
      if (sonraki && (sonraki.tur || sonraki.kaynak) !== (s.tur || s.kaynak)) el.classList.add("grup-sonu");
      el.innerHTML = `<span class="bayrak" title="Bayrak koy / kaldır (Alt+Enter)">${BAYRAK_SVG}</span><span class="ad">${ikonHtml(s.ad)}<span class="ad-yazi">${kacis(s.ad)}</span><span class="nokta" title="Piyasa kapalı" hidden></span></span>
        <span class="fiyat"></span><span class="deg"></span><span class="yuzde"></span><button class="kaldir" title="${this.bayrakliMi() ? "Bayrağı kaldır" : "Listeden kaldır"}">✕</button>`;
      el.onclick = e => { if (!e.target.closest(".kaldir, .bayrak")) this.secildi(s.ad); };
      el.querySelector(".bayrak").onclick = e => { e.stopPropagation(); this.bayrakDegistir(s.ad); };
      el.querySelector(".kaldir").onclick = e => { e.stopPropagation(); this.uyg.listedenCikar(s.ad); };
      el.oncontextmenu = e => { e.preventDefault(); this.menu(e, s.ad); };
      el.ondragstart = e => { e.dataTransfer.setData("text/plain", s.ad); el.classList.add("suruklenen"); };
      el.ondragend = () => el.classList.remove("suruklenen");
      el.ondragover = e => { e.preventDefault(); const r = el.getBoundingClientRect(); el.classList.toggle("ust-cizgi", e.clientY < r.top + r.height / 2); el.classList.toggle("alt-cizgi", e.clientY >= r.top + r.height / 2); };
      el.ondragleave = () => el.classList.remove("ust-cizgi", "alt-cizgi");
      el.ondrop = e => {
        e.preventDefault(); el.classList.remove("ust-cizgi", "alt-cizgi");
        const tasinan = e.dataTransfer.getData("text/plain"); if (!tasinan || tasinan === s.ad) return;
        const r = el.getBoundingClientRect(), once = e.clientY < r.top + r.height / 2;
        const yeni = this.adlar.filter(a => a !== tasinan);
        yeni.splice(yeni.indexOf(s.ad) + (once ? 0 : 1), 0, tasinan);
        this.uyg.listeSirala(yeni);
      };
      this.kutu.appendChild(el);
      this.bayrakCiz(el, s.ad);
      this.satir(s.ad);
    });
    this.sec(this.uyg.aktif?.s?.ad);
  }

  baslikCiz() {
    if (!this.secici) return;
    const lb = this.lb, b = lb.secili.startsWith("b:") ? this.renk(lb.secili.slice(2)) : null;
    this.secici.innerHTML = `${b ? `<span class="bayrak-ikon" style="color:${b.renk}">${BAYRAK_SVG}</span>` : ""}<span class="secici-ad">${kacis(this.seciliAd())}</span><span class="ok">▾</span>`;
    this.secici.title = "Listeyi değiştir, yeni liste oluştur, içe aktar";
  }

  bayrakCiz(el, ad) {
    const renk = this.lb.bayraklar[ad], b = renk && this.renk(renk), f = el.querySelector(".bayrak");
    f.classList.toggle("var", !!b);
    f.style.color = b ? b.renk : "";
    f.title = b ? `${b.ad} bayrak (tıkla: kaldır, sağ tık: renk seç)` : "Bayrak koy (Alt+Enter)";
  }

  // ---------- Bayraklar ----------
  async bayrakKoy(ad, renk) {
    if (renk) { this.sonBayrak = renk; kayit.yaz({ sonBayrak: renk }); }
    try { await istek("/api/bayrak", "PUT", { ad, renk }); } catch (e) { bildirim("Bayrak değiştirilemedi: " + e.message); }
  }
  bayrakDegistir(ad) { return this.bayrakKoy(ad, this.lb.bayraklar[ad] ? null : this.sonBayrak); }

  // ---------- Listeler ----------
  async islem(govde) {
    try { return await istek("/api/listeler", "POST", govde); } catch (e) { bildirim("İşlem yapılamadı: " + e.message); return null; }
  }

  listeMenusu() {
    const lb = this.lb;
    menuAc(this.secici, m => {
      m.classList.add("liste-menusu");
      const oge = (html, f, sinif = "") => { const o = document.createElement("div"); o.className = "oge " + sinif; o.innerHTML = html; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); return o; };
      const baslik = y => { const b = document.createElement("div"); b.className = "baslik"; b.textContent = y; m.appendChild(b); };
      const ayrac = () => { const a = document.createElement("div"); a.className = "ayrac-yatay"; m.appendChild(a); };
      baslik("Listelerim");
      for (const l of lb.listeler) oge(`<span class="isaret">${l.id === lb.secili ? "✓" : ""}</span>${kacis(l.ad)}<span class="kisayol">${l.n}</span>`, () => this.islem({ islem: "sec", id: l.id }), l.id === lb.secili ? "secili" : "");
      ayrac(); baslik("Bayraklı listeler");
      for (const b of lb.bayrak_renkleri) oge(`<span class="isaret">${"b:" + b.id === lb.secili ? "✓" : ""}</span><span class="bayrak-ikon" style="color:${b.renk}">${BAYRAK_SVG}</span>${b.ad} bayraklı<span class="kisayol">${b.n || ""}</span>`, () => this.islem({ islem: "sec", id: "b:" + b.id }), "b:" + b.id === lb.secili ? "secili" : "");
      ayrac();
      oge("＋ Yeni liste oluştur…", async () => { const ad = await sor("Yeni listenin adı", "Yeni liste"); if (ad?.trim()) this.islem({ islem: "yeni", ad }); });
      if (!this.bayrakliMi()) {
        const l = lb.listeler.find(x => x.id === lb.secili);
        oge("✎ Yeniden adlandır…", async () => { const ad = await sor("Listenin yeni adı", l?.ad || ""); if (ad?.trim()) this.islem({ islem: "adlandir", id: lb.secili, ad }); });
        oge("⧉ Kopyasını oluştur", () => this.islem({ islem: "kopyala", id: lb.secili }));
      }
      oge("⤓ TradingView listesini içe aktar…", () => this.iceAktar());
      if (!this.bayrakliMi() && lb.listeler.length > 1) {
        const l = lb.listeler.find(x => x.id === lb.secili);
        oge("🗑 Bu listeyi sil", async () => {
          if (await onayla("Listeyi sil", `"${l?.ad}" listesi silinsin mi? Bayraklar ve diğer listeler etkilenmez. Bu geri alınamaz.`)) this.islem({ islem: "sil", id: lb.secili });
        }, "tehlike");
      }
    });
  }

  async iceAktar() {
    const metin = await sor("TradingView listesini yapıştır (TradingView'da listenin menüsü › \"Listeyi dışa aktar\" ile indirilen .txt dosyasının içeriği; örnek: BINANCE:BTCUSDT,OANDA:XAUUSD)", "", { cokSatir: true });
    if (!metin?.trim()) return;
    const ad = await sor("Yeni listenin adı", "TradingView listesi");
    if (ad == null) return;
    bildirim("Semboller aranıyor…");
    const v = await this.islem({ islem: "ice_aktar", ad: ad || "TradingView listesi", metin });
    if (!v) return;
    bildirim(`${v.eklenen} sembol eklendi.` + (v.bulunamayan?.length ? ` Bulunamayan (${v.bulunamayan.length}): ${v.bulunamayan.slice(0, 12).join(", ")}${v.bulunamayan.length > 12 ? "…" : ""}` : ""), v.bulunamayan?.length ? 12000 : 4000);
  }

  // ---------- Satır menüsü ----------
  menu(e, ad) {
    menuKapat();
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
    const oge = (y, f) => { const o = document.createElement("div"); o.className = "oge"; o.innerHTML = y; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); };
    const ayrac = () => { const a = document.createElement("div"); a.className = "ayrac-yatay"; m.appendChild(a); };
    oge("Grafikte aç", () => this.secildi(ad));
    if (this.uyg.hucreler.length > 1) this.uyg.hucreler.forEach((h, i) => oge(`${i + 1}. grafikte aç`, () => this.uyg.sembolSec(ad, h)));
    oge("🔔 Alarm ekle…", () => this.uyg.alarmlar.yeni(this.uyg.aktif, ad));
    ayrac();
    // Bayrak renkleri tek satırda
    const mevcut = this.lb.bayraklar[ad];
    const satir = document.createElement("div"); satir.className = "oge bayrak-satiri"; satir.innerHTML = `<span>Bayrak</span>`;
    for (const b of this.lb.bayrak_renkleri) {
      const d = document.createElement("button"); d.className = "bayrak-sec" + (b.id === mevcut ? " secili" : ""); d.title = b.ad; d.style.color = b.renk; d.innerHTML = BAYRAK_SVG;
      d.onclick = ev => { ev.stopPropagation(); menuKapat(); this.bayrakKoy(ad, b.id === mevcut ? null : b.id); };
      satir.appendChild(d);
    }
    m.appendChild(satir);
    if (mevcut) oge("Bayrağı kaldır", () => this.bayrakKoy(ad, null));
    const digerleri = this.lb.listeler.filter(l => l.id !== this.lb.secili);
    if (digerleri.length) {
      ayrac();
      for (const l of digerleri.slice(0, 10)) oge(`＋ "${kacis(l.ad)}" listesine ekle`, () => this.baskaListeyeEkle(l.id, ad));
    }
    ayrac();
    oge("↑ En üste taşı", () => this.uyg.listeSirala([ad, ...this.adlar.filter(a => a !== ad)]));
    oge(this.bayrakliMi() ? "✕ Bayrağı kaldır" : "✕ Listeden kaldır", () => this.uyg.listedenCikar(ad));
    document.body.appendChild(m);
    m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(e.clientY, innerHeight - m.offsetHeight - 8) + "px";
    disariKapat(m);
  }

  async baskaListeyeEkle(id, ad) {
    const v = await this.islem({ islem: "ekle", id, ad });
    if (v) bildirim(`${ad}, "${this.lb.listeler.find(l => l.id === id)?.ad}" listesine eklendi`);
  }

  sec(ad) {
    this.kutu.querySelectorAll(".satir").forEach(el => el.classList.toggle("secili", el.dataset.s === ad));
  }

  fiyat(m) {
    if (!this.adlar.includes(m.s) || m.p == null) return;
    const s = this.bilgi[m.s];
    const yon = s._oncekiP == null ? null : m.p > s._oncekiP ? "yukari" : m.p < s._oncekiP ? "asagi" : null;
    s._oncekiP = m.p;
    this.bekleyen.set(m.s, yon || this.bekleyen.get(m.s) || null);
  }

  onceki() { this.adlar.forEach(a => this.satir(a)); }

  yenile() { this.bekleyen.forEach((yon, ad) => this.satir(ad, yon)); this.bekleyen.clear(); }

  satir(ad, yon) {
    const s = this.bilgi[ad], el = this.kutu.querySelector(`.satir[data-s="${CSS.escape(ad)}"]`);
    if (!s || !el) return;
    const f = el.querySelector(".fiyat");
    f.textContent = sayi(s.p, s.ondalik);
    if (yon) {
      f.classList.remove("yukari", "asagi"); void f.offsetWidth; f.classList.add(yon);
      clearTimeout(f._z); f._z = setTimeout(() => f.classList.remove("yukari", "asagi"), 500);
    }
    const fark = s.p != null && s.onceki ? s.p - s.onceki : null;
    const renk = fark == null ? "" : fark >= 0 ? "yesil" : "kirmizi";
    const d = el.querySelector(".deg"), y = el.querySelector(".yuzde");
    d.className = "deg " + renk; y.className = "yuzde " + renk;
    d.textContent = isaretli(fark, s.ondalik);
    y.textContent = fark == null ? "—" : isaretli(fark / s.onceki * 100, 2, "%");
    el.querySelector(".nokta").hidden = this.uyg.acikMi(ad);
  }
}
