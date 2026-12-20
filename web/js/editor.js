// Gösterge editörü (TradingView'daki Pine Editör gibi): grafiklerin altında açılan panel.
// Kendi göstergeler gostergeler/benim/ klasörüne kaydedilir; hazır göstergeler kopyalanarak düzenlenir.
import { kayit, menuKapat, disariKapat, kacis } from "./yardim.js";
import { pencere, sor, bildirim } from "./pencere.js";
import { TANIMLAR, yoldanId } from "./gosterge_api.js";

const CM = "/kutuphane/codemirror/";
const SABLON = `// Yeni gösterge. Kılavuz için üstteki 📖 düğmesine bas.
// Kaydet: Ctrl+S  ·  Grafiğe ekle: ▶
export default {
  ad: "Benim göstergem",       // ekleme penceresinde görünen ad
  kisa: "BG",                  // grafikteki kısa ad
  panel: "alt",                // "ana" = mumların üstü, "alt" = ayrı panel, "ana_ayri" = mumların altında kendi ölçeği
  girdiler: {
    uzunluk: girdi.sayi(14, "Uzunluk", { min: 1 }),
    kaynak: girdi.kaynak("close"),
    renk: girdi.renk("#2962FF", "Çizgi rengi"),
  },
  hesap({ mum, g, ta, ciz }) {
    // mum.close, mum.high, mum.low, mum.open, mum.volume, mum.time: her çubuk için bir değer (dizi)
    // g.uzunluk, g.kaynak...: girdilerin şu anki değerleri
    const r = ta.rsi(g.kaynak, g.uzunluk);
    ciz.yatay(70); ciz.yatay(30);
    ciz.cizgi(r, { ad: "Değer", renk: g.renk, kalinlik: 2 });
    ciz.sekil(ta.crossover(r, 30), { ad: "Al", sekil: "ucgenYukari", konum: "grafikAlti", renk: "#089981" });
    ciz.alarm(ta.crossunder(r, 70), "70'in altına indi");
  },
};
`;

const PINE_SABLON = `//@version=6
indicator("Benim Pine göstergem", shorttitle = "BPG", overlay = false)

uzunluk = input.int(14, "Uzunluk", minval = 1)
kaynak = input.source(close, "Kaynak")

r = ta.rsi(kaynak, uzunluk)
plot(r, "RSI", color = r > 50 ? color.teal : color.red, linewidth = 2)
ust = hline(70, "Üst", color.gray)
alt = hline(30, "Alt", color.gray)
fill(ust, alt, color = color.new(color.purple, 90))
plotshape(ta.crossover(r, 30), "Al", shape.triangleup, location.bottom, color.lime, size = size.small)
`;

// Pine Script için basit renklendirme (CodeMirror simple mode)
function pineKipi() {
  if (CodeMirror.modes.pine) return;
  CodeMirror.defineSimpleMode("pine", {
    start: [
      { regex: /\/\/.*/, token: "comment" },
      { regex: /"(?:[^\\"]|\\.)*"|'(?:[^\\']|\\.)*'/, token: "string" },
      { regex: /#[0-9a-fA-F]{6,8}\b/, token: "number" },
      { regex: /\b\d+(?:\.\d+)?(?:e[-+]?\d+)?\b/i, token: "number" },
      { regex: /\b(?:if|else|for|to|by|in|while|switch|var|varip|import|export|method|type|enum|return|break|continue|and|or|not|true|false|na)\b/, token: "keyword" },
      { regex: /\b(?:int|float|bool|string|color|line|label|box|table|array|matrix|map|series|simple|const|polyline|linefill|chart\.point)\b/, token: "variable-3" },
      { regex: /\b(?:indicator|strategy|library|plot|plotshape|plotchar|plotarrow|plotcandle|plotbar|hline|fill|bgcolor|barcolor|alert|alertcondition)\b/, token: "def" },
      { regex: /\b(?:ta|math|str|input|request|color|timeframe|syminfo|barstate|session|strategy|array|matrix|map|label|line|box|table|polyline|linefill|chart|shape|location|size|position|extend|xloc|yloc|display|format|plot|hline|barmerge|alert|order|currency|dayofweek|text|font|time)\.[a-zA-Z_]\w*/, token: "builtin" },
      { regex: /\b(?:open|high|low|close|volume|time|time_close|bar_index|hl2|hlc3|ohlc4|hlcc4|last_bar_index)\b/, token: "atom" },
      { regex: /[-+*\/%=<>!?:]+/, token: "operator" },
    ],
  });
}

function betikYukle(src) { return new Promise((coz, red) => { const s = document.createElement("script"); s.src = src; s.onload = coz; s.onerror = () => red(new Error(src + " yüklenemedi")); document.head.appendChild(s); }); }
function stilYukle(href) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l); }

export class Editor {
  constructor(uyg) { this.u = uyg; this.yol = null; this.kirli = false; this.hazir = null; }

  async kur() {
    if (this.hazir) return this.hazir;
    this.hazir = (async () => {
      stilYukle(CM + "codemirror.min.css"); stilYukle(CM + "material-darker.min.css");
      await betikYukle(CM + "codemirror.min.js");
      for (const f of ["javascript.min.js", "simple.min.js", "matchbrackets.min.js", "closebrackets.min.js", "comment.min.js", "active-line.min.js"]) await betikYukle(CM + f);
      pineKipi();
      const p = document.createElement("div"); p.id = "editor"; p.hidden = true;
      p.innerHTML = `<div class="ed-tutamac" title="Sürükleyerek boyutlandır"></div>
        <div class="ed-ust"><button class="dugme ed-dosya" title="Dosyalar">📄 <span class="ed-ad">—</span> ▾</button><span class="ed-durum"></span><span class="bosluk"></span>
          <button class="dugme ed-kaydet" title="Kaydet (Ctrl+S)">💾 Kaydet</button><button class="dugme ed-ekle" title="Kaydet ve grafiğe ekle / güncelle">▶ Grafiğe ekle</button>
          <button class="dugme ed-farkli" title="Farklı kaydet">⧉ Farklı kaydet</button><button class="dugme ed-kilavuz" title="Kılavuz">📖 Kılavuz</button><button class="dugme ed-kapat" title="Kapat">✕</button></div>
        <div class="ed-govde"><div class="ed-kod"></div><div class="ed-konsol"></div></div>`;
      document.body.appendChild(p); this.p = p;
      this.cm = CodeMirror(p.querySelector(".ed-kod"), {
        mode: "javascript", theme: "material-darker", lineNumbers: true, tabSize: 2, indentUnit: 2, matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true, lineWrapping: false,
        extraKeys: { "Ctrl-S": () => this.kaydet(), "Cmd-S": () => this.kaydet(), "Ctrl-/": "toggleComment", "Cmd-/": "toggleComment", "Ctrl-Enter": () => this.grafigeEkle(), Tab: cm => cm.execCommand(cm.somethingSelected() ? "indentMore" : "insertSoftTab") },
      });
      this.cm.on("change", () => { if (!this.yukleniyor) { this.kirli = true; this.durum(); } });
      p.querySelector(".ed-dosya").onclick = e => this.dosyaMenusu(e.currentTarget);
      p.querySelector(".ed-kaydet").onclick = () => this.kaydet();
      p.querySelector(".ed-ekle").onclick = () => this.grafigeEkle();
      p.querySelector(".ed-farkli").onclick = () => this.farkliKaydet();
      p.querySelector(".ed-kilavuz").onclick = () => this.kilavuz();
      p.querySelector(".ed-kapat").onclick = () => this.kapat();
      p.addEventListener("keydown", e => e.stopPropagation()); // grafik kısayolları editörde çalışmasın
      this.boyutlandirma();
      addEventListener("resize", () => this.yerlestir());
      addEventListener("beforeunload", e => { if (this.kirli) { e.preventDefault(); e.returnValue = ""; } });
    })().catch(e => { this.hazir = null; bildirim("⚠ Editör yüklenemedi: " + e.message, 6000); throw e; });  // sonraki tıklamada yeniden denenir (S23)
    return this.hazir;
  }

  yerlestir() {
    if (!this.p || this.p.hidden) return;
    const r = document.getElementById("hucreler").getBoundingClientRect(), y = Math.max(160, Math.min(innerHeight - 120, kayit.veri.editorYukseklik || Math.round(innerHeight * 0.42)));
    Object.assign(this.p.style, { left: r.left + "px", width: r.width + "px", height: y + "px", top: (r.bottom - y) + "px" });
    this.cm?.refresh();
  }
  boyutlandirma() {
    const t = this.p.querySelector(".ed-tutamac");
    t.onmousedown = e => {
      e.preventDefault(); const r = document.getElementById("hucreler").getBoundingClientRect();
      const tasi = ev => { kayit.veri.editorYukseklik = Math.max(160, r.bottom - ev.clientY); this.yerlestir(); };
      const bit = () => { removeEventListener("mousemove", tasi); removeEventListener("mouseup", bit); kayit.yaz({ editorYukseklik: kayit.veri.editorYukseklik }); };
      addEventListener("mousemove", tasi); addEventListener("mouseup", bit);
    };
  }

  async goster() { await this.kur(); this.p.hidden = false; this.yerlestir(); setTimeout(() => this.cm.focus(), 30); }
  kapat() {
    if (this.kirli && !confirm("Kaydedilmemiş değişiklikler var. Yine de kapatılsın mı?")) return;
    this.p.hidden = true;
  }
  dilAyarla(dil) { this.dil = dil; this.cm?.setOption("mode", dil === "pine" ? "pine" : "javascript"); this.cm?.setOption("indentUnit", dil === "pine" ? 4 : 2); this.cm?.setOption("tabSize", dil === "pine" ? 4 : 2); }
  ac2(metin, yol, dil) { this.dilAyarla(dil || (yol?.endsWith(".pine") ? "pine" : "js")); this.yukleniyor = true; this.cm.setValue(metin); this.cm.clearHistory(); this.yukleniyor = false; this.yol = yol; this.kirli = false; this.durum(); this.konsol(""); }

  // Bir gösterge dosyasını aç (hazır ya da benim)
  async ac(yol) {
    if (!yol) return;
    await this.goster();
    if (this.kirli && !confirm("Kaydedilmemiş değişiklikler kaybolacak. Devam edilsin mi?")) return;
    const r = await fetch("/api/gosterge?yol=" + encodeURIComponent(yol));
    if (!r.ok) { bildirim("Dosya açılamadı"); return; }
    this.ac2(await r.text(), yol);
    if (yol.startsWith("hazir/")) this.konsol(`ℹ Bu hazır bir gösterge. Değiştirip kaydedersen kopyası "benim göstergelerim"e kaydedilir, asıl dosya değişmez.`);
  }
  async yeni(dil = "js") { await this.goster(); if (this.kirli && !confirm("Kaydedilmemiş değişiklikler kaybolacak. Devam edilsin mi?")) return; this.ac2(dil === "pine" ? PINE_SABLON : SABLON, null, dil); this.kirli = true; this.durum(); if (dil === "pine") this.konsol("ℹ Pine Script (v5/v6). TradingView'dan kopyaladığın kodu buraya yapıştırabilirsin. Çalıştırıcı: PineTS (LuxAlgo, AGPL-3.0)."); }
  async kopyala(yol) { await this.ac(yol); this.yol = null; this.kirli = true; this.durum(); this.konsol(`ℹ Kopya: kaydedince yeni bir ad soracak ve "benim göstergelerim"e yazacak.`); }

  durum() {
    if (!this.p) return;
    const ad = this.yol ? this.yol.replace(/^(hazir|benim)\//, "") : "kaydedilmemiş";
    this.p.querySelector(".ed-ad").textContent = (this.yol?.startsWith("hazir/") ? "🔒 " : "") + ad;
    this.p.querySelector(".ed-durum").textContent = this.kirli ? "● değişti" : this.yol ? "✓ kaydedildi" : "";
    this.p.querySelector(".ed-durum").className = "ed-durum" + (this.kirli ? " kirli" : "");
  }
  konsol(html, tur = "") {
    const k = this.p?.querySelector(".ed-konsol"); if (!k) return;
    if (!html) { k.innerHTML = ""; return; }
    const d = document.createElement("div"); d.className = "ed-mesaj " + tur; d.innerHTML = `<span class="ed-saat">${new Date().toLocaleTimeString("tr-TR")}</span> ${html}`;
    k.appendChild(d); k.scrollTop = k.scrollHeight;
  }

  dosyaAdi(yazi) {
    // toLowerCase (Türkçe değil): "RSI" → "rsi" (önce "rsı" oluyordu, S16). Latin dışı harfler atılır; boş kalırsa kaydet uyarır
    return String(yazi || "").trim().replace(/İ/g, "i").toLowerCase().replace(/\.(js|pine)$/, "").replace(/\s+/g, "-").replace(/[^\wçğıöşü\-]/g, "").slice(0, 60);
  }

  // Sözdizimini klasik betik olarak dene: satır ve sütun numarası alabilmek için
  sozdizimi(metin) {
    return new Promise(coz => {
      // Modül olarak denenir: klasik betikte üst düzey const kalıcı oluyor, ikinci kayıtta "already declared" veriyordu;
      // import/export da hata sayılıyordu (S15). Göreli import'lar denetimde çözülemez: onları içeren satırlar atlanır.
      const kod = metin.replace(/^\s*import\s[^;]*;?\s*$/gm, m => "//" + m.replace(/\n/g, " "));
      const blob = URL.createObjectURL(new Blob([kod + "\n//# sourceURL=gosterge-denetim.js"], { type: "text/javascript" }));
      let hata = null;
      const dinle = e => { if (String(e.filename || "").includes(blob) || String(e.filename || "").includes("gosterge-denetim")) { hata = { mesaj: e.message, satir: e.lineno, sutun: e.colno }; e.preventDefault(); } };
      addEventListener("error", dinle);
      const s = document.createElement("script"); s.type = "module"; s.src = blob;
      let bitti = false;
      const bitir = () => { if (bitti) return; bitti = true; removeEventListener("error", dinle); s.remove(); URL.revokeObjectURL(blob); coz(hata); };
      s.onload = s.onerror = () => setTimeout(bitir, 0);
      setTimeout(bitir, 3000);
      document.head.appendChild(s);
    });
  }

  async kaydet(sessiz = false) {
    if (!this.cm) return null;
    const metin = this.cm.getValue();
    const pine = this.dil === "pine";
    const sd = pine ? null : await this.sozdizimi(metin);
    if (pine) this.pineDenetim(metin);
    if (sd) { this.hataGoster(`Yazım hatası: ${sd.mesaj}`, sd.satir, sd.sutun); return null; }
    let yol = this.yol;
    if (!yol || yol.startsWith("hazir/")) {
      const onerilen = yol ? yol.replace("hazir/", "").replace(/\.(js|pine)$/, "") + "-kopya" : (pine ? metin.match(/(?:indicator|strategy)\s*\(\s*(?:title\s*=\s*)?["']([^"']+)/)?.[1] : metin.match(/ad:\s*["'`]([^"'`]+)/)?.[1]) || "gostergem";
      const girilen = await sor("Dosya adı (gostergeler/benim/ klasörüne kaydedilir)", this.dosyaAdi(onerilen));
      const ad = this.dosyaAdi(girilen);
      if (!ad) { if (girilen?.trim()) bildirim("⚠ Dosya adında Latin harf, rakam, - ya da _ olmalı", 5000); return null; }
      yol = `benim/${ad}.${pine ? "pine" : "js"}`;
      // Yüklenemeyen dosyalar da sayılsın: denetim sunucudaki dosya listesinden, büyük/küçük harf duyarsız (S12)
      let dosyalar = [];
      try { dosyalar = (await (await fetch("/api/gostergeler")).json()).map(x => x.yol.toLowerCase()); } catch {}
      if ((dosyalar.includes(yol.toLowerCase()) || TANIMLAR[yoldanId(yol)]) && !confirm(`${ad}.${pine ? "pine" : "js"} zaten var. Üzerine yazılsın mı? (eskisi .bak olarak saklanır)`)) return null;
    }
    const r = await fetch("/api/gosterge?yol=" + encodeURIComponent(yol), { method: "PUT", body: metin });
    const v = await r.json();
    if (!r.ok) { this.konsol("✕ " + kacis(v.hata || "Kaydedilemedi"), "hata"); return null; }
    this.yol = yol; this.kirli = false; this.durum();
    try {
      const id = await this.u.gostergeler.yenidenYukle(yol);
      if (!sessiz) this.konsol(`✓ Kaydedildi: <b>${kacis(yol)}</b> (“${kacis(TANIMLAR[id].ad)}”)`, "tamam");
      this.cm.getAllMarks().forEach(m => m.clear());
      return id;
    } catch (e) {
      const yer = this.yigittanSatir(e);
      this.hataGoster(`Dosya kaydedildi ama yüklenemedi: ${e.message}`, yer?.satir, yer?.sutun);
      return null;
    }
  }
  pineDenetim(metin) {
    const satirlar = metin.split(/\r?\n/), sorunlu = [];
    satirlar.forEach((s, i) => { if (/^\s+\S/.test(s) && /request\.security(_lower_tf)?\s*\(/.test(s) && !/^\s*\/\//.test(s)) sorunlu.push(i + 1); });
    if (sorunlu.length) this.konsol(`⚠ Satır ${sorunlu.join(", ")}: blok (if/for/fonksiyon) içinde request.security. Pine'da geçerli ama PineTS'in bu sürümünde if içindeki çağrı hata verebilir. Hata alırsan çağrıyı bloğun dışına (en sola) al; sonucu blok içinde kullanabilirsin.`, "uyari");
  }

  // Yeni dosya yazıldı ama yüklenemediyse yol yeni dosyada kalır; yoksa sonraki Ctrl+S yeni kodu eski dosyanın üstüne yazardı (S3)
  async farkliKaydet() { const eski = this.yol; this.yol = null; const id = await this.kaydet(); if (!id && this.yol === null) this.yol = eski; this.durum(); }

  async grafigeEkle() {
    const id = await this.kaydet(true); if (!id) return;
    const h = this.u.aktif;
    const var_ = this.u.gostergeler.liste(h).some(g => g.id === id);
    if (!var_) this.u.gostergeler.ekle(h, id);
    this.konsol(var_ ? `✓ Kaydedildi, grafikteki “${kacis(TANIMLAR[id].ad)}” güncellendi` : `✓ Kaydedildi ve grafiğe eklendi: “${kacis(TANIMLAR[id].ad)}”`, "tamam");
  }

  // Hesap sırasında çıkan hata (gösterge yöneticisinden gelir)
  hataBildir(id, mesaj, e) {
    if (!this.p || this.p.hidden || !this.yol || yoldanId(this.yol) !== id) return;
    const yer = this.yigittanSatir(e);
    if (this._sonHata === mesaj + yer?.satir) return; this._sonHata = mesaj + yer?.satir;
    this.hataGoster(`Çalışma hatası: ${mesaj}`, yer?.satir, yer?.sutun);
  }
  yigittanSatir(e) {
    if (e?.pineSatir) return { satir: e.pineSatir, sutun: e.pineSutun };
    const m = String(e?.stack || "").match(/gostergeler\/[^\s)]*?\.js[^:\s)]*:(\d+):(\d+)/);
    return m ? { satir: +m[1], sutun: +m[2] } : null;
  }
  hataGoster(mesaj, satir, sutun) {
    // PineTS bazı hatalarda satır vermez: mesajdaki tırnaklı adı kodda arayıp satırı bul
    if (!satir && this.dil === "pine") {
      const ad = mesaj.match(/"([A-Za-z_][\w.]*)"/)?.[1];
      if (ad) { const i = this.cm.getValue().split(/\r?\n/).findIndex(s => !/^\s*\/\//.test(s) && new RegExp(`(^|[^\\w.])${ad.replace(/\./g, "\\.")}([^\\w]|$)`).test(s)); if (i >= 0) { satir = i + 1; sutun = this.cm.getLine(i).indexOf(ad) + 1; } }
    }
    this.konsol(`✕ ${mesaj.replace(/</g, "&lt;")}${satir ? ` <a href="#" class="ed-git">(satır ${satir}${sutun ? ", sütun " + sutun : ""})</a>` : ""}`, "hata");
    if (satir) {
      this.cm.getAllMarks().forEach(m => m.clear());
      this.cm.markText({ line: satir - 1, ch: 0 }, { line: satir - 1, ch: 9999 }, { className: "ed-hatali" });
      const a = this.p.querySelectorAll(".ed-git"); a[a.length - 1].onclick = ev => { ev.preventDefault(); this.cm.focus(); this.cm.setCursor({ line: satir - 1, ch: Math.max(0, (sutun || 1) - 1) }); };
    }
  }

  async dosyaMenusu(dugme) {
    menuKapat();
    const liste = await (await fetch("/api/gostergeler")).json();
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu"; m.style.maxHeight = "60vh";
    const oge = (y, f, sinif = "") => { const o = document.createElement("div"); o.className = "oge " + sinif; o.innerHTML = y; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); return o; };
    const baslik = y => { const b = document.createElement("div"); b.className = "baslik"; b.textContent = y; m.appendChild(b); };
    oge("＋ Yeni gösterge (JavaScript)", () => this.yeni("js"));
    oge("＋ Yeni gösterge (Pine Script)", () => this.yeni("pine"));
    baslik("Benim göstergelerim");
    const benim = liste.filter(f => f.yol.startsWith("benim/"));
    if (!benim.length) oge('<span style="color:var(--soluk)">Henüz yok</span>', () => {});
    for (const f of benim) {
      const o = oge(`${f.yol.slice(6)}<span class="sil" title="Sil (veri/silinen_gostergeler klasörüne taşınır)">🗑</span>`, () => this.ac(f.yol));
      o.querySelector(".sil").onclick = async e => {
        e.stopPropagation(); if (!confirm(`${f.yol.slice(6)} silinsin mi? (veri/silinen_gostergeler klasörüne taşınır)`)) return;
        await fetch("/api/gosterge?yol=" + encodeURIComponent(f.yol), { method: "DELETE" });
        for (const h of this.u.hucreler) for (const g of [...this.u.gostergeler.liste(h)]) if (g.id === yoldanId(f.yol)) this.u.gostergeler.kaldir(h, g);
        delete TANIMLAR[yoldanId(f.yol)]; if (this.yol === f.yol) { this.yol = null; this.kirli = true; this.durum(); }
        menuKapat(); bildirim(`${f.yol.slice(6)} silindi`);
      };
    }
    baslik("Hazır göstergeler (örnek olarak açılır)");
    for (const f of liste.filter(f => f.yol.startsWith("hazir/"))) oge(`🔒 ${TANIMLAR[yoldanId(f.yol)]?.ad || f.yol.slice(6)}`, () => this.ac(f.yol));
    document.body.appendChild(m);
    const r = dugme.getBoundingClientRect(); m.style.left = r.left + "px"; m.style.top = Math.max(8, r.top - m.offsetHeight - 4) + "px";
    disariKapat(m);
  }

  async kilavuz() {
    const md = await (await fetch("/gostergeler/BENIOKU.md")).text().catch(() => "Kılavuz bulunamadı");
    pencere({ baslik: "Gösterge yazma kılavuzu", genislik: 860, icerik: k => { k.innerHTML = `<div class="kilavuz">${mdHtml(md)}</div>`; } });
  }
}

// Kılavuz için küçük Markdown çevirici (başlık, kod bloğu, tablo, liste, kalın, satır içi kod)
function mdHtml(md) {
  const kac = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const satirIci = s => kac(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  const out = []; const satirlar = md.split("\n"); let i = 0;
  while (i < satirlar.length) {
    const s = satirlar[i];
    if (s.startsWith("```")) { const kod = []; i++; while (i < satirlar.length && !satirlar[i].startsWith("```")) kod.push(satirlar[i++]); i++; out.push(`<pre>${kac(kod.join("\n"))}</pre>`); continue; }
    if (/^#{1,4} /.test(s)) { const n = s.match(/^#+/)[0].length; out.push(`<h${n + 1}>${satirIci(s.slice(n + 1))}</h${n + 1}>`); i++; continue; }
    if (s.startsWith("|")) { const t = []; while (i < satirlar.length && satirlar[i].startsWith("|")) t.push(satirlar[i++]); const hucre = l => l.split("|").slice(1, -1).map(x => x.trim()); out.push(`<table><tr>${hucre(t[0]).map(x => `<th>${satirIci(x)}</th>`).join("")}</tr>${t.slice(2).map(r => `<tr>${hucre(r).map(x => `<td>${satirIci(x)}</td>`).join("")}</tr>`).join("")}</table>`); continue; }
    if (/^\s*[-*] /.test(s)) { const l = []; while (i < satirlar.length && /^\s*[-*] /.test(satirlar[i])) l.push(satirlar[i++].replace(/^\s*[-*] /, "")); out.push(`<ul>${l.map(x => `<li>${satirIci(x)}</li>`).join("")}</ul>`); continue; }
    if (s.trim()) out.push(`<p>${satirIci(s)}</p>`);
    i++;
  }
  return out.join("");
}
