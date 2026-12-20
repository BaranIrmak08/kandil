// Gösterge yöneticisi: grafiğe ekleme/kaldırma, gösterge satırları, ayar penceresi, ekleme penceresi, şablonlar.
// Hesap ve çizim gosterge_api.js'de; göstergelerin kendisi gostergeler/hazir ve gostergeler/benim klasörlerindeki .js dosyaları.
import { kayit, disariKapat, TF, TF_GRUPLARI, kacis } from "./yardim.js";
import { pencere, baslik, satir, onayKutusu, secim, sayiGir, yaziGir, renkSec, kalinlikSec, dugme, sor, bildirim } from "./pencere.js";
import { ayarlar } from "./ayarlar.js";
import { hacimYaz } from "./grafik.js";
import { TANIMLAR, ORNEKLER, kodAdi, dosyalariYukle, dosyaYukle, rengiCoz, fiyatYaz, KAYNAKLAR, kaynakCoz } from "./gosterge_api.js";
import { bip } from "./alarm.js";

const kopya = x => JSON.parse(JSON.stringify(x ?? null));
export const KATEGORILER = [["", "Hepsi"], ["benim", "Benim göstergelerim"], ["trend", "Trend"], ["osilator", "Osilatörler"], ["volatilite", "Volatilite"], ["hacim", "Hacim"], ["akis", "Order flow"], ["diger", "Diğer"]];
const CIZGI_STILLERI = [["cizgi", "Çizgi"], ["cizgiKirik", "Kesintili çizgi"], ["adim", "Basamak"], ["histogram", "Histogram"], ["sutun", "Sütun"], ["daire", "Daire"], ["arti", "Artı"], ["alan", "Alan"]];
const opak = r => String(r || "#787b86").replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, "rgb($1,$2,$3)");
let sayac = 0;
const yeniKimlik = () => "k" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Bir göstergenin kaynak olarak kullandığı başka göstergelerin kimlikleri
const kaynakKimlikleri = g => Object.entries(TANIMLAR[g.id]?.girdiler || {}).filter(([, d]) => d.tip === "kaynak").map(([k]) => kaynakCoz(g.girdi[k])?.kimlik).filter(Boolean);

// Göstergenin ondalık basamağı: "fiyat" ya da (belirtilmemişse) ana grafikteki göstergeler sembolün fiyat basamağıyla
function hassasiyet(t, h) {
  if (t.hassasiyet === "fiyat" || (t.hassasiyet == null && t.panel === "ana")) return Math.max(2, h.s?.ondalik ?? 2);
  return typeof t.hassasiyet === "number" ? t.hassasiyet : 2;
}

export class GostergeYoneticisi {
  constructor(uyg) { this.u = uyg; this.sablonlar = kayit.veri.gostergeSablonlari || {}; }

  // Program açılırken: bütün gösterge dosyalarını yükle
  async hazirla() {
    await dosyalariYukle(hatalar => bildirim(`⚠ ${hatalar.length} gösterge dosyası yüklenemedi: ${kacis(hatalar.map(h => h.yol).join(", "))}`, 8000));
  }

  kur(h, liste) {
    h._gost = [];
    // Hacim yalnızca hiç kayıt yokken (ilk kurulum) gelir; kullanıcı kaldırdıysa boş liste kayıtlıdır, geri eklenmez
    const ilk = Array.isArray(liste) ? liste : [{ ad: "hacim" }];
    // Dosyası yüklenemeyen gösterge (hatalı benim/ dosyası, Pine zaman aşımı, adı değişen hazır dosya) ayarlarıyla
    // birlikte saklanır ve kayıtta aynen geri yazılır; dosya düzelince geri gelir (R8)
    h._kayip = [];
    for (const g of ilk) if (TANIMLAR[g.ad]) this.ekle(h, g.ad, g, false); else h._kayip.push(g);
  }
  liste(h) { return h?._gost || []; }
  durum(h) { return [...this.liste(h).map(g => ({ ad: g.id, girdi: g.girdi, stil: g.stil, gorunur: g.gorunur, alarm: g.alarm, kimlik: g.kimlik, ...(g.ust ? { ust: g.ust } : {}) })), ...(h?._kayip || [])]; }

  ekle(h, id, kayitli = {}, kaydetSonra = true) {
    const t = TANIMLAR[id]; if (!t || !h?.k) return;
    const varsayilan = Object.fromEntries(Object.entries(t.girdiler).map(([k, d]) => [k, d.v]));
    const eski = { ...(kayitli.params || {}), ...(kayitli.girdi || {}) };
    if (kayitli.sembol && t.girdiler.sembol) eski.sembol = kayitli.sembol; // eski karşılaştırma kaydı
    const girdi = { ...varsayilan, ...Object.fromEntries(Object.entries(eski).filter(([k]) => k in t.girdiler)) };
    const g = { uid: `g${++sayac}_${h.no}`, id, h, girdi, stil: (kayitli.girdi ? kopya(kayitli.stil) : null) || {}, gorunur: kayitli.gorunur ?? true, alarm: kopya(kayitli.alarm) || {}, surum: 0, panel: t.panel };
    g.kimlik = kayitli.kimlik && !this.liste(h).some(x => x.kimlik === kayitli.kimlik) ? kayitli.kimlik : yeniKimlik();
    // Göstergenin üstüne gösterge: alt paneldeki bir göstergenin üstüne eklenen onun panelinde çizilir
    const ust = kayitli.ust ? this.liste(h).find(x => x.kimlik === kayitli.ust) : null;
    g.ust = ust ? ust.kimlik : null;
    g.olay = (tur, ...a) => this.olay(h, g, tur, ...a);
    ORNEKLER.set(g.uid, g);
    let paneId, yAxisId;
    const ustPanelde = ust?.panel === "alt";
    if (ustPanelde) { paneId = ust.paneId; g.panel = "alt"; }
    else if (ust?.panel === "ana_ayri" && t.panel === "ana") { paneId = "candle_pane"; yAxisId = "olcek_" + ust.uid; } // hacmin üstüne ortalama: hacmin ölçeğinde
    else if (t.panel === "ana") paneId = "candle_pane";
    else if (t.panel === "ana_ayri") {
      paneId = "candle_pane"; yAxisId = "olcek_" + g.uid;
      const oran = 100 / Math.max(5, Math.min(100, t.olcekYuzde || 22));
      h.k.createYAxis({
        id: yAxisId, paneId, inside: true, position: "left", gap: { top: 0, bottom: 0 }, needWidget: false,
        createRange: ({ defaultRange: d }) => { const to = d.from + (d.to - d.from) * oran; return { from: d.from, to, range: to - d.from, realFrom: d.from, realTo: to, realRange: to - d.from, displayFrom: d.from, displayTo: to, displayRange: to - d.from }; },
      });
    }
    const hass = hassasiyet(t, h);
    const sonuc = h.k.createIndicator({ name: kodAdi(id), id: g.uid, paneId, yAxisId, calcParams: [0], extendData: { uid: g.uid }, visible: g.gorunur, precision: hass, minValue: t.min ?? null, maxValue: t.max ?? null }, !!paneId);
    if (!sonuc) { ORNEKLER.delete(g.uid); return; }
    g.paneId = h.k.getIndicators({ id: g.uid })[0]?.paneId;
    if (t.panel === "alt" && !ustPanelde) h.k.setPaneOptions({ id: g.paneId, height: 110, minHeight: 40 });
    h._gost.push(g);
    if (kaydetSonra) this.u.kaydet();
    setTimeout(() => this.paneEtiketleri(h), 0);
    return g;
  }

  // Girdi/stil değişince yeniden hesapla ve çiz
  guncelle(h, g, kaydet = true) {
    g.surum++;
    h.k.overrideIndicator({ id: g.uid, calcParams: [g.surum], extendData: { uid: g.uid, s: g.surum }, visible: g.gorunur });
    this.paneEtiketleri(h);
    if (kaydet) this.u.kaydet();
  }

  kaldir(h, g) {
    if (!this.liste(h).includes(g)) return;
    // Bunun panelinde çizilen (üstüne eklenmiş) göstergeler de gider; başka yerde onu kaynak alanlar kapanışa döner
    for (const x of this.liste(h).filter(x => x.ust === g.kimlik)) this.kaldir(h, x);
    for (const x of this.liste(h)) {
      if (x === g) continue;
      let degisti = false;
      for (const [k, d] of Object.entries(TANIMLAR[x.id]?.girdiler || {})) if (d.tip === "kaynak" && kaynakCoz(x.girdi[k])?.kimlik === g.kimlik) { x.girdi[k] = "close"; degisti = true; }
      if (degisti) this.guncelle(h, x, false);
    }
    h.k.removeIndicator({ id: g.uid });
    if (g.panel === "ana_ayri") h.k.removeYAxis({ id: "olcek_" + g.uid });
    ORNEKLER.delete(g.uid);
    h._gost = h._gost.filter(x => x !== g);
    this.paneEtiketleri(h); this.u.kaydet();
    if (!document.getElementById("nesne-panel").hidden) this.u.cizimler.nesneAgaci();
  }
  hepsiniSil(h) { for (const g of [...this.liste(h)]) this.kaldir(h, g); h._kayip = []; }

  // Editörden kaydedilen gösterge: tanımı yeniden yükle, grafikteki örnekleri yeni koda geçir
  async yenidenYukle(yol) {
    const id = await dosyaYukle(yol);
    for (const h of this.u.hucreler) for (const g of [...this.liste(h)]) {
      if (g.id !== id) continue;
      if (g.panel !== TANIMLAR[id].panel && !g.ust) { const d = { girdi: g.girdi, stil: g.stil, gorunur: g.gorunur, alarm: g.alarm }; this.kaldir(h, g); this.ekle(h, id, d); }
      else { const t = TANIMLAR[id]; for (const k of Object.keys(t.girdiler)) if (!(k in g.girdi)) g.girdi[k] = t.girdiler[k].v; this.guncelle(h, g); }
    }
    // Açılışta yüklenemeyip saklanan örnekler: dosya artık yükleniyor, grafiğe geri koy
    for (const h of this.u.hucreler) {
      const geri = (h._kayip || []).filter(x => x.ad === id);
      if (!geri.length) continue;
      h._kayip = h._kayip.filter(x => x.ad !== id);
      for (const k of geri) this.ekle(h, id, k);
    }
    return id;
  }

  karsilastirmaEkle(h, sembol) {
    if (!h || sembol === h.s?.ad) return;
    const renk = ["#FF9800", "#E91E63", "#00BCD4", "#8BC34A", "#9C27B0"][this.liste(h).filter(x => x.id === "karsilastir").length % 5];
    if (this.ekle(h, "karsilastir", { girdi: { sembol, renk } })) bildirim(`${kacis(sembol)} karşılaştırma olarak eklendi`);
  }
  // Sembol değişince fiyat basamağı değişebilir (BTC 2, EURUSD 5): ana grafikteki göstergelerin hassasiyeti de güncellenir.
  // Yoksa fiyat ekseni göstergenin 2 basamağına göre yuvarlanıp gereksiz genişler.
  veriYenilendi(h) {
    for (const g of this.liste(h)) {
      const t = TANIMLAR[g.id]; if (!t) continue;
      const p = hassasiyet(t, h);
      if (g._hass !== p) { g._hass = p; try { h.k.overrideIndicator({ id: g.uid, precision: p }); } catch {} }
    }
  }

  // Hesap motorundan gelen olaylar
  olay(h, g, tur, ...a) {
    if (tur === "hesaplandi") {
      // Bir sonraki adımda bak: kaynağını bekleyen üst gösterge o ana kadar yeni sonuçla hesaplanmış olur
      setTimeout(() => this.bagimlilariYenile(h, g), 0);
      const anahtar = (g.sonuc?.kayit.cizgiler.map(c => c.ad).join("|") || "") + (g.hata || "");
      if (anahtar !== g._etiket) { g._etiket = anahtar; this.paneEtiketleri(h); }
      if (!h.imlecUstunde) { cancelAnimationFrame(h._degerZ); h._degerZ = requestAnimationFrame(() => this.degerleriYaz(h)); }
    } else if (tur === "alarm") {
      if (kayit.pasif) return; // başka pencere etkin: alarm orada çalar
      if (h.tekrar) return; // tekrar oynatmadaki geçmiş olaylar gerçek alarm değildir (TradingView'da da çalmaz)
      const t = TANIMLAR[g.id], yazi = `⏰ ${kacis(h.s?.ad)} · ${kacis(t.kisa)}: ${kacis(a[0])}`;
      bildirim(yazi, 10000);
      if (ayarlar.deger("sesliAlarm")) bip();
      try { if ("Notification" in window && Notification.permission === "granted") new Notification(`Gösterge alarmı: ${h.s?.ad}`, { body: `${t.kisa}: ${a[0]}` }); } catch {}
      this.u.alarmlar.gunlukEkle?.(yazi);
    } else if (tur === "hata") {
      this.u.editor?.hataBildir?.(g.id, a[0], a[1]);
    }
  }

  // ---------- Göstergenin üstüne gösterge ----------
  // g yeniden hesaplandı: onu kaynak alan göstergeler eski sonucu kullandıysa onları da yeniden hesapla
  bagimlilariYenile(h, g) {
    for (const x of this.liste(h)) {
      if (x === g || !kaynakKimlikleri(x).includes(g.kimlik) || x._kaynakDamga?.[g.kimlik] === g.damga) continue;
      x.surum++;
      h.k.overrideIndicator({ id: x.uid, calcParams: [x.surum], extendData: { uid: x.uid, s: x.surum } });
    }
  }
  // x, g'yi (dolaylı da olsa) kaynak alıyor mu? (döngüyü önlemek için)
  bagimliMi(h, x, g, gorulen = new Set()) {
    if (gorulen.has(x)) return false; gorulen.add(x);
    return kaynakKimlikleri(x).some(k => k === g.kimlik || (() => { const y = this.liste(h).find(z => z.kimlik === k); return y ? this.bagimliMi(h, y, g, gorulen) : false; })());
  }
  // Kaynak listesi: mum alanları + bu grafikteki diğer göstergelerin çizgileri
  kaynakSecenekleri(h, g, deger) {
    const t = TANIMLAR[g.id], liste = [...KAYNAKLAR];
    if (t?.pine) return liste; // Pine göstergelerine başka göstergenin çizgisi verilemiyor (PineTS sınırı)
    for (const x of this.liste(h)) {
      if (x === g || this.bagimliMi(h, x, g)) continue;
      const gorulen = new Set();
      for (const c of x.sonuc?.kayit.cizgiler || []) {
        if (c.gorunmez || gorulen.has(c.ad)) continue; gorulen.add(c.ad);
        liste.push([`@${x.kimlik}:${c.ad}`, this.kaynakEtiketi(h, `@${x.kimlik}:${c.ad}`)]);
      }
    }
    if (kaynakCoz(deger) && !liste.some(([v]) => v === deger)) liste.push([deger, this.kaynakEtiketi(h, deger)]);
    return liste;
  }
  kaynakEtiketi(h, v) {
    const r = kaynakCoz(v); if (!r) return (KAYNAKLAR.find(([k]) => k === v) || [v, v])[1];
    const x = this.liste(h).find(z => z.kimlik === r.kimlik); if (!x) return `${r.ad} (bulunamadı)`;
    const kisa = TANIMLAR[x.id]?.kisa || x.id;
    return kisa === r.ad ? kisa : `${kisa}: ${r.ad}`;
  }
  // Seçilen göstergeyi g'nin üstüne ekle: kaynağı g'nin ilk çizgisi olur
  ustuneEkle(h, ust, id) {
    const t = TANIMLAR[id], anahtar = Object.entries(t?.girdiler || {}).find(([, d]) => d.tip === "kaynak")?.[0];
    const cizgi = ust.sonuc?.kayit.cizgiler.find(c => !c.gorunmez);
    if (!anahtar || !cizgi) { bildirim(!anahtar ? `${kacis(t?.ad)} bir kaynak girdisi almıyor` : "Bu göstergenin üstüne eklenecek bir çizgisi yok", 3000); return; }
    const g = this.ekle(h, id, { girdi: { [anahtar]: `@${ust.kimlik}:${cizgi.ad}` }, ust: ust.kimlik });
    if (g) bildirim(`${kacis(t.ad)}, ${kacis(TANIMLAR[ust.id].kisa)} üstüne eklendi`, 1800);
  }

  // ---------- Gösterge satırları ----------
  paneEtiketleri(h) {
    const ana = h.$(".ind-satirlari"), altlar = h.$(".pane-gostergeleri");
    if (!ana) return;
    ana.innerHTML = ""; altlar.innerHTML = "";
    const a = ayarlar.hepsi(), panelKutu = {};
    for (const g of this.liste(h)) {
      const t = TANIMLAR[g.id]; if (!t) continue;
      const el = document.createElement("div"); el.className = "ind-satir" + (g.gorunur ? "" : " gizli"); el.dataset.uid = g.uid;
      const paramlar = Object.entries(t.girdiler).filter(([, d]) => ["sayi", "kaynak", "sembol", "zaman"].includes(d.tip) && !d.gizli).map(([k, d]) => d.tip === "kaynak" && kaynakCoz(g.girdi[k]) ? this.kaynakEtiketi(h, g.girdi[k]) : g.girdi[k]).filter(v => v !== "" && v != null).join(" ");
      const hata = g.hata ? `<span class="ind-hata" title="${kacis(g.hata)}">⚠ hata</span>` : "";
      el.innerHTML = `<span class="ad">${kacis(t.kisa)} ${a.gostergeBasliklari ? `<span style="color:var(--soluk)">${kacis(paramlar)}</span>` : ""}</span>${hata}<span class="degerler"></span>
        <span class="araclar"><button title="Göster/gizle">${g.gorunur ? "👁" : "🚫"}</button><button title="Ayarlar">⚙</button><button title="Kaynak kodu">{}</button><button title="Kaldır">✕</button><button title="Diğer">⋯</button></span>`;
      const d = el.querySelectorAll(".araclar button");
      d[0].onclick = () => { g.gorunur = !g.gorunur; this.guncelle(h, g); };
      d[1].onclick = () => this.ayarPenceresi(h, g);
      d[2].onclick = () => this.u.editor?.ac(t.yol);
      d[3].onclick = () => this.kaldir(h, g);
      d[4].onclick = e => this.digerMenu(h, g, e);
      el.querySelector(".ad").ondblclick = () => this.ayarPenceresi(h, g);
      if (g.panel === "alt") {
        let k = panelKutu[g.paneId];
        if (!k) { k = document.createElement("div"); k.className = "pane-gostergesi"; const yer = h.k.getSize(g.paneId, "main"); k.style.top = ((yer?.top ?? 0) + 2) + "px"; altlar.appendChild(k); panelKutu[g.paneId] = k; }
        k.appendChild(el);
      } else ana.appendChild(el);
    }
    this.degerleriYaz(h);
  }

  degerleriYaz(h, indeks) {
    if (!h._gost?.length) return;
    const n = h.k.getDataList().length; if (indeks == null || indeks < 0) indeks = n - 1;
    const goster = ayarlar.deger("gostergeDegerleri");
    for (const g of h._gost) {
      const el = h.kutu.querySelector(`.ind-satir[data-uid="${g.uid}"] .degerler`); if (!el) continue;
      if (!goster || !g.sonuc) { el.innerHTML = ""; continue; }
      const t = TANIMLAR[g.id], hacimMi = t.panel === "ana_ayri";
      el.innerHTML = g.sonuc.kayit.cizgiler.filter(c => c.goster !== false && !c.gorunmez && !g.stil[c.ad]?.gizli).map(c => {
        const j = indeks - (c.kayma || 0), v = Array.isArray(c.seri) ? c.seri[j] : c.seri;
        const rk = opak(g.stil[c.ad]?.renk || rengiCoz(c.renk, j) || rengiCoz(c.renk, n - 1));
        const yazi = v == null || Number.isNaN(v) ? "∅" : hacimMi ? hacimYaz(v) : fiyatYaz(g, v);
        return `<span class="deger" style="color:${kacis(rk)}">${kacis(yazi)}</span>`;
      }).join(" ");
    }
  }

  digerMenu(h, g, e) {
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
    const oge = (y, f) => { const o = document.createElement("div"); o.className = "oge"; o.innerHTML = y; o.onclick = () => { m.remove(); f(); }; m.appendChild(o); };
    const t = TANIMLAR[g.id];
    oge("⚙ Ayarlar…", () => this.ayarPenceresi(h, g));
    if (t.yol) oge("{} Kaynak kodunu aç", () => this.u.editor?.ac(t.yol));
    if (t.yol?.startsWith("hazir/")) oge("⧉ Kopyasını düzenle (benim göstergelerime)", () => this.u.editor?.kopyala(t.yol));
    oge("ƒ Bu göstergenin üstüne gösterge ekle…", () => this.pencere(h, g));
    // Kopya üst göstergesini (RSI üstündeki SMA gibi) korur; başka grafikte olmayan "@" kaynağı kapanışa döner (R9)
    oge("⧉ Grafiğe bir tane daha ekle", () => this.ekle(h, g.id, kopya({ girdi: g.girdi, stil: g.stil, alarm: g.alarm, ...(g.ust ? { ust: g.ust } : {}) })));
    if (this.u.hucreler.length > 1) oge("▦ Tüm grafiklere ekle", () => {
      let dustu = false;
      this.u.hucreler.forEach(x => {
        if (x === h) return;
        const girdi = Object.fromEntries(Object.entries(g.girdi).map(([a, v]) => { const r = kaynakCoz(v); if (r && !this.liste(x).some(y => y.kimlik === r.kimlik)) { dustu = true; return [a, "close"]; } return [a, v]; }));
        this.ekle(x, g.id, kopya({ girdi, stil: g.stil, alarm: g.alarm }));
      });
      if (dustu) bildirim("Bazı grafiklerde kaynak gösterge olmadığı için kaynak 'Kapanış' yapıldı", 4000);
    });
    oge("✕ Kaldır", () => this.kaldir(h, g));
    document.body.appendChild(m);
    m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(e.clientY + 8, innerHeight - m.offsetHeight - 8) + "px";
    disariKapat(m);
  }

  nesneListesi(h, kutu) {
    if (!this.liste(h).length) { kutu.insertAdjacentHTML("beforeend", `<div class="bos-yazi">Gösterge yok.</div>`); return; }
    for (const g of this.liste(h)) {
      const t = TANIMLAR[g.id], d = document.createElement("div"); d.className = "nesne";
      d.innerHTML = `<span>ƒ</span><span class="ad">${kacis(t.ad)}${g.girdi.sembol ? " · " + kacis(g.girdi.sembol) : ""}</span><button title="Göster/gizle">${g.gorunur ? "👁" : "🚫"}</button><button title="Kaldır">🗑</button>`;
      const [gz, sl] = d.querySelectorAll("button");
      gz.onclick = e => { e.stopPropagation(); g.gorunur = !g.gorunur; this.guncelle(h, g); this.u.cizimler.nesneAgaci(); };
      sl.onclick = e => { e.stopPropagation(); this.kaldir(h, g); };
      d.onclick = () => this.ayarPenceresi(h, g);
      kutu.appendChild(d);
    }
  }

  // ---------- Gösterge ekleme penceresi ----------
  pencere(h, ust = null) {
    if (!h) return;
    let kat = "", q = "";
    const p = pencere({
      baslik: ust ? `${kacis(TANIMLAR[ust.id]?.kisa)} üstüne gösterge ekle` : "Göstergeler, metrikler ve stratejiler", genislik: 780,
      icerik: k => {
        k.classList.add("gp");
        k.innerHTML = `<div class="gp-sol"></div><div class="gp-sag"><div style="display:flex;gap:8px;margin:8px 12px"><input class="p-yazi gp-ara" placeholder="Ara" style="flex:1"><button class="p-dugme mavi gp-yeni">{} Yeni gösterge yaz</button><button class="p-dugme gp-pine" title="TradingView'dan kopyaladığın Pine kodunu yapıştır">Pine Script yapıştır</button></div><div class="gp-liste"></div></div>`;
        const sol = k.querySelector(".gp-sol");
        [...KATEGORILER, ["sablon", `Şablonlarım (${Object.keys(this.sablonlar).length})`]].forEach(([kod, ad]) => {
          const b = document.createElement("button"); b.textContent = ad; b.className = kod === kat ? "secili" : "";
          b.onclick = () => { kat = kod; sol.querySelectorAll("button").forEach(x => x.classList.toggle("secili", x === b)); ciz(); };
          sol.appendChild(b);
        });
        const ara = k.querySelector(".gp-ara"); ara.oninput = () => { q = ara.value.toLocaleLowerCase("tr"); ciz(); };
        k.querySelector(".gp-yeni").onclick = () => { p.kapat(true); this.u.editor?.yeni(); };
        k.querySelector(".gp-pine").onclick = () => { p.kapat(true); this.u.editor?.yeni("pine"); };
        setTimeout(() => ara.focus(), 30);
      },
    });
    const liste = p.querySelector(".gp-liste");
    const ciz = () => {
      liste.innerHTML = "";
      if (kat === "sablon") {
        liste.appendChild(Object.assign(dugme("+ Bu grafiğin göstergelerini şablon olarak kaydet", async () => {
          const ad = await sor("Şablon adı"); if (!ad) return;
          this.sablonlar[ad] = this.durum(h); kayit.yaz({ gostergeSablonlari: this.sablonlar }); bildirim(`"${kacis(ad)}" kaydedildi`);
        }, "ikincil"), { style: "margin:8px 16px" }));
        for (const ad of Object.keys(this.sablonlar)) {
          const d = document.createElement("div"); d.className = "gp-oge";
          d.innerHTML = `<span>${kacis(ad)}</span><small>${kacis(this.sablonlar[ad].map(x => TANIMLAR[x.ad]?.kisa).filter(Boolean).join(", "))}</small><span style="margin-left:auto" class="sil" title="Sil">✕</span>`;
          d.onclick = e => { if (e.target.classList.contains("sil")) { delete this.sablonlar[ad]; kayit.yaz({ gostergeSablonlari: this.sablonlar }); ciz(); return; } this.hepsiniSil(h); for (const g of this.sablonlar[ad]) this.ekle(h, g.ad, g); bildirim(`"${kacis(ad)}" uygulandı`); };
          liste.appendChild(d);
        }
        return;
      }
      // Üstüne ekleme kipinde yalnızca kaynak girdisi olan (JavaScript) göstergeler; Pine'a başka göstergenin çizgisi verilemiyor
      const uygun = t => !ust || (!t.pine && Object.values(t.girdiler).some(d => d.tip === "kaynak"));
      const tanimlar = Object.values(TANIMLAR).filter(t => t.kategori !== "gizli" && uygun(t) && (!kat || t.kategori === kat) && (!q || (t.ad + " " + t.kisa).toLocaleLowerCase("tr").includes(q)))
        .sort((a, b) => (b.kategori === "benim") - (a.kategori === "benim") || a.ad.localeCompare(b.ad, "tr"));
      if (!tanimlar.length) liste.innerHTML = `<div class="bos-yazi">${kat === "benim" ? "Henüz kendi göstergen yok. Sağ üstteki “Yeni gösterge yaz” ile başlayabilirsin." : "Sonuç yok"}</div>`;
      for (const t of tanimlar) {
        const d = document.createElement("div"); d.className = "gp-oge";
        d.innerHTML = `<span>${kacis(t.ad)}</span><small>${t.panel === "alt" ? "alt panel" : "grafik üstü"}${t.kategori === "benim" ? " · benim" : ""}${t.pine ? " · Pine" : ""}</small>`;
        d.onclick = () => { if (ust) { p.kapat(true); this.ustuneEkle(h, ust, t.id); return; } this.ekle(h, t.id); bildirim(`${kacis(t.ad)} eklendi`, 1500); };
        liste.appendChild(d);
      }
    };
    ciz();
  }

  // ---------- Gösterge ayar penceresi (girdilerden ve çizimlerden kendiliğinden) ----------
  ayarPenceresi(h, g) {
    const t = TANIMLAR[g.id]; if (!t) return;
    const eski = kopya({ girdi: g.girdi, stil: g.stil, gorunur: g.gorunur, alarm: g.alarm });
    let zaman = null;
    const yenile = () => { clearTimeout(zaman); zaman = setTimeout(() => this.guncelle(h, g, false), 60); };
    const K = () => g.sonuc?.kayit;
    const sekmeler = [];
    if (Object.keys(t.girdiler).length) sekmeler.push({ ad: "Girdiler", ciz: k => {
      let grup = null;
      for (const [ad, d] of Object.entries(t.girdiler)) {
        if (d.grup && d.grup !== grup) { baslik(k, d.grup); grup = d.grup; }
        const v = g.girdi[ad] ?? d.v, ayarla = x => { g.girdi[ad] = x; yenile(); };
        let el;
        if (d.tip === "sayi") el = sayiGir(v, ayarla, { min: d.min, max: d.max, adim: d.adim, genislik: 110 });
        else if (d.tip === "secim") el = secim(d.secenekler.map(s => (Array.isArray(s) ? s : [s, s])), v, ayarla);
        else if (d.tip === "kaynak") el = secim(this.kaynakSecenekleri(h, g, v), v, ayarla);
        else if (d.tip === "renk") el = renkSec(v, ayarla);
        else if (d.tip === "onay") { satir(k, "", onayKutusu(v, ayarla, d.ad)); continue; }
        else if (d.tip === "zaman") el = secim([["", "Grafikle aynı"], ...TF_GRUPLARI.flatMap(x => x[1]).map(x => [x, TF[x].ad])], v, ayarla);
        else el = yaziGir(v, x => ayarla(d.tip === "sembol" ? x.toUpperCase() : x), { genislik: 220 });
        satir(k, kacis(d.ad || ad), el);
        if (d.ipucu) satir(k, "", Object.assign(document.createElement("span"), { className: "p-ek", textContent: d.ipucu }));
      }
    } });
    sekmeler.push({ ad: "Stil", ciz: k => {
      const kay = K(); if (!kay) { k.innerHTML = `<div class="bos-yazi">Gösterge henüz hesaplanmadı.</div>`; return; }
      const gorulen = new Set();
      for (const c of kay.cizgiler) {
        if (c.gorunmez || gorulen.has(c.ad)) continue; gorulen.add(c.ad);
        const s = (g.stil[c.ad] ||= {}), varsayRenk = typeof c.renk === "string" ? c.renk : rengiCoz(c.renk, (g.sonuc.m.n || 1) - 1) || "#2962ff";
        const den = [onayKutusu(!s.gizli, x => { s.gizli = !x; yenile(); }), renkSec(s.renk || varsayRenk, x => { s.renk = x; yenile(); })];
        if (typeof c.renk !== "string") den.push(dugme("↺ Çok renkli", () => { delete s.renk; yenile(); }, "ikincil"));
        den.push(kalinlikSec(s.kalinlik ?? c.kalinlik, x => { s.kalinlik = x; yenile(); }), secim(CIZGI_STILLERI, s.stil || c.stil, x => { s.stil = x; yenile(); }));
        den.push(secim([["duz", "━ Düz"], ["kesik", "╍ Kesik"], ["noktali", "┅ Noktalı"]], s.cizgiStil || c.cizgiStil, x => { s.cizgiStil = x; yenile(); }));
        satir(k, kacis(c.ad), ...den);
      }
      if (kay.yataylar.length) baslik(k, "Seviyeler");
      for (const y of kay.yataylar) {
        const s = (g.stil[y.ad] ||= {});
        satir(k, kacis(y.ad), onayKutusu(!s.gizli, x => { s.gizli = !x; yenile(); }), sayiGir(s.deger ?? y.deger, x => { s.deger = x; yenile(); }, { adim: 0.1, genislik: 90 }), renkSec(s.renk || y.renk, x => { s.renk = x; yenile(); }),
          secim([["kesik", "╍ Kesik"], ["duz", "━ Düz"], ["noktali", "┅ Noktalı"]], s.cizgiStil || y.cizgiStil, x => { s.cizgiStil = x; yenile(); }));
      }
      const dolgular = kay.dolgular.filter(d => !gorulen.has(d.ad) && gorulen.add(d.ad));
      if (dolgular.length) baslik(k, "Dolgular");
      for (const d of dolgular) { const s = (g.stil[d.ad] ||= {}); satir(k, kacis(d.ad), onayKutusu(!s.gizli, x => { s.gizli = !x; yenile(); }), renkSec(s.renk || (typeof d.renk === "string" ? d.renk : "rgba(41,98,255,0.1)"), x => { s.renk = x; yenile(); })); }
      const sekiller = kay.sekiller.filter(d => !gorulen.has(d.ad) && gorulen.add(d.ad));
      if (sekiller.length) baslik(k, "Şekiller");
      for (const d of sekiller) { const s = (g.stil[d.ad] ||= {}); satir(k, kacis(d.ad), onayKutusu(!s.gizli, x => { s.gizli = !x; yenile(); }), renkSec(s.renk || (typeof d.renk === "string" ? d.renk : "#2962ff"), x => { s.renk = x; yenile(); })); }
    } });
    sekmeler.push({ ad: "Alarmlar", ciz: k => {
      const kay = K(), mesajlar = [...new Set([...(t.pineAlarmlar || []), ...(kay?.alarmlar || []).map(a => a.anahtar || a.mesaj)])];  // Pine alarmları koşul o an doğru olmasa da listelenir (R23)
      if (!mesajlar.length) { k.innerHTML = `<div class="bos-yazi">Bu gösterge alarm koşulu tanımlamıyor.<br>Kodda <code>ciz.alarm(koşul, "mesaj")</code> ile eklenebilir.</div>`; return; }
      baslik(k, "Koşul gerçekleşince haber ver (son çubukta, çubuk başına bir kez)");
      for (const m of mesajlar) satir(k, "", onayKutusu(!!g.alarm[m], x => { g.alarm[m] = x; }, m));
    } });
    sekmeler.push({ ad: "Görünürlük", ciz: k => { satir(k, "", onayKutusu(g.gorunur, x => { g.gorunur = x; yenile(); }, "Grafikte göster")); } });
    const p = pencere({
      baslik: kacis(t.ad), genislik: 640, sekmeler,
      altSol: k => {
        k.appendChild(dugme("Varsayılanlar", () => { g.girdi = Object.fromEntries(Object.entries(t.girdiler).map(([a, d]) => [a, d.tip === "kaynak" && kaynakCoz(g.girdi[a]) ? g.girdi[a] : d.v])); g.stil = {}; yenile(); setTimeout(() => p.sekmeAc(0), 80); }, "ikincil"));  // üstteki göstergenin kaynağı korunur (R10)
        if (t.yol) k.appendChild(dugme("{} Kaynak kodu", () => { p.kapat(true); this.u.kaydet(); this.u.editor?.ac(t.yol); }, "ikincil"));
      },
      tamam: () => { this.guncelle(h, g); },
      iptal: () => { Object.assign(g, kopya(eski)); this.guncelle(h, g, false); },
    });
  }
}
