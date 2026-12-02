// Alarmlar: fiyat seviyesi ya da çizim (yatay çizgi, trend çizgisi, dikdörtgen...) için.
// Fiyatlar canlı aktıkça tarayıcıda kontrol edilir; çalınca ses + masaüstü bildirimi + liste.
import { kayit, sayi, trMetin } from "./yardim.js";
import { pencere, satir, secim, sayiGir, yaziGir, onayKutusu, bildirim, baslik } from "./pencere.js";
import { ayarlar } from "./ayarlar.js";

const KOSULLAR = [["kesisim", "Kesişim"], ["yukari", "Yukarı kesişim"], ["asagi", "Aşağı kesişim"], ["buyuk", "Büyüktür"], ["kucuk", "Küçüktür"]];
const ALAN_KOSUL = [["girer", "Alana girer"], ["cikar", "Alandan çıkar"], ["kesisim", "Sınırı keser"]];
const TETIK = [["bir", "Yalnızca bir kez"], ["her", "Her seferinde"], ["dakika", "Dakikada en fazla bir kez"]];
const CIZGI_ALARM = ["yatay", "yatayIsin", "trend", "isin", "uzatilmis", "paralelKanal", "dikdortgen"];

// Çizimin verilen andaki fiyat seviyeleri
function cizimSeviyeleri(c, t) {
  const p = c.points; if (!p?.length) return [];
  if (c.ad === "yatay" || c.ad === "yatayIsin") return [p[0].value];
  const cizgi = (a, b) => (b.timestamp === a.timestamp ? a.value : a.value + (b.value - a.value) * (t - a.timestamp) / (b.timestamp - a.timestamp));
  if (c.ad === "trend" || c.ad === "isin" || c.ad === "uzatilmis") {
    const [a, b] = p; if (!b) return [];
    const ilk = Math.min(a.timestamp, b.timestamp), son = Math.max(a.timestamp, b.timestamp);
    const sol = c.ad === "uzatilmis" || c.ayar?.solUzat, sag = c.ad !== "trend" || c.ayar?.sagUzat;
    if ((!sol && t < ilk) || (!sag && t > son)) return [];
    return [cizgi(a, b)];
  }
  if (c.ad === "paralelKanal" && p.length >= 3) {
    const [a, b, k] = p, fark = k.value - cizgi(a, b) + (cizgi(a, b) - (a.value + (b.value - a.value) * (k.timestamp - a.timestamp) / ((b.timestamp - a.timestamp) || 1)));
    const kayma = k.value - (a.value + (b.value - a.value) * (k.timestamp - a.timestamp) / ((b.timestamp - a.timestamp) || 1));
    void fark; return [cizgi(a, b), cizgi(a, b) + kayma];
  }
  if (c.ad === "dikdortgen" && p.length >= 2) return [Math.min(p[0].value, p[1].value), Math.max(p[0].value, p[1].value)];
  return [];
}

let ses = null;
export function bip() {
  try {
    ses ||= new AudioContext();
    [0, 0.18, 0.36].forEach(gecikme => {
      const o = ses.createOscillator(), g = ses.createGain(); o.type = "sine"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ses.currentTime + gecikme); g.gain.exponentialRampToValueAtTime(0.25, ses.currentTime + gecikme + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ses.currentTime + gecikme + 0.15);
      o.connect(g).connect(ses.destination); o.start(ses.currentTime + gecikme); o.stop(ses.currentTime + gecikme + 0.16);
    });
  } catch {}
}

klinecharts.registerOverlay({
  name: "tv_alarm", totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, bounding, overlay }) => coordinates.length ? [{ type: "line", attrs: { coordinates: [{ x: 0, y: coordinates[0].y }, { x: bounding.width, y: coordinates[0].y }] }, styles: { style: "dashed", dashedValue: [4, 3], size: 1, color: overlay.extendData?.aktif ? "#f7a600" : "#787b86" } }] : [],
  createYAxisFigures: ({ coordinates, overlay, chart }) => {
    if (!coordinates.length) return [];
    const p = chart.getSymbol()?.pricePrecision ?? 2;
    return [{ type: "text", attrs: { x: 0, y: coordinates[0].y, text: "⏰ " + trMetin(overlay.points[0].value.toFixed(p)), align: "left", baseline: "middle" },
      styles: { style: "fill", color: "#131722", size: 11, weight: "bold", family: "sans-serif", backgroundColor: overlay.extendData?.aktif ? "#f7a600" : "#787b86", borderColor: "rgba(0,0,0,0)", borderSize: 0, borderRadius: 2, paddingLeft: 3, paddingRight: 3, paddingTop: 2, paddingBottom: 2 } }];
  },
});

export class Alarmlar {
  constructor(uyg) {
    this.u = uyg;
    this.liste = kayit.veri.alarmlar || [];
    this.gunluk = kayit.veri.alarmGunlugu || [];
    this.son = {};
  }
  kaydet() { kayit.yaz({ alarmlar: this.liste, alarmGunlugu: this.gunluk.slice(0, 200) }); this.cizgileriCiz(); if (!document.getElementById("alarm-panel").hidden) this.panel(); this.u.izlenenleriBildir(); }
  gunlukEkle(yazi) { this.gunluk.unshift({ zaman: Date.now(), yazi: yazi.replace(/<[^>]+>/g, " ") }); this.kaydet(); }
  semboller() { return [...new Set(this.liste.filter(a => a.aktif).map(a => a.sembol))]; }

  // ---------- Yeni / düzenle ----------
  yeni(h, sembol = h?.s?.ad, mevcut = null, fiyat = null) {
    if (!sembol) return;
    const s = this.u.bilgi[sembol] || {};
    const a = mevcut ? { ...mevcut } : { id: "a" + Date.now().toString(36), sembol, tip: "fiyat", kosul: "kesisim", deger: +(fiyat ?? s.p ?? 0).toFixed(s.ondalik ?? 2), tetik: "bir", mesaj: "", aktif: true, ses: true };
    this.pencere(a, !!mevcut);
  }
  cizimAlarmi(h, o) {
    const ad = o.extendData.ad; if (!CIZGI_ALARM.includes(ad)) { bildirim("Bu çizime alarm eklenemez"); return; }
    const a = { id: "a" + Date.now().toString(36), sembol: h.s.ad, tip: "cizim", kosul: ad === "dikdortgen" ? "girer" : "kesisim", tetik: "bir", mesaj: "", aktif: true, ses: true,
      cizim: { ad, kimlik: o.extendData.kimlik, points: o.points.map(p => ({ timestamp: p.timestamp, value: p.value })), ayar: o.extendData.ayar } };
    this.pencere(a, false);
  }
  pencere(a, duzenle) {
    const s = this.u.bilgi[a.sembol] || {};
    pencere({
      baslik: duzenle ? "Alarmı düzenle" : `${a.sembol} için alarm oluştur`, genislik: 520,
      icerik: k => {
        baslik(k, "Koşul");
        satir(k, "Sembol", Object.assign(document.createElement("b"), { textContent: a.sembol }));
        if (a.tip === "fiyat") {
          satir(k, "Fiyat", secim(KOSULLAR, a.kosul, v => (a.kosul = v)));
          satir(k, "Değer", sayiGir(a.deger, v => (a.deger = v), { adim: Math.pow(10, -(s.ondalik ?? 2)), genislik: 160 }), Object.assign(document.createElement("span"), { className: "p-ek", textContent: `Şu an ${sayi(s.p, s.ondalik ?? 2)}` }));
        } else {
          const ad = { yatay: "Yatay çizgi", yatayIsin: "Yatay ışın", trend: "Trend çizgisi", isin: "Işın", uzatilmis: "Uzatılmış çizgi", paralelKanal: "Paralel kanal", dikdortgen: "Dikdörtgen" }[a.cizim.ad];
          satir(k, "Çizim", Object.assign(document.createElement("span"), { textContent: ad }));
          satir(k, "Fiyat", secim(a.cizim.ad === "dikdortgen" ? ALAN_KOSUL : KOSULLAR.slice(0, 3), a.kosul, v => (a.kosul = v)));
        }
        baslik(k, "Seçenekler");
        satir(k, "Tetikleme", secim(TETIK, a.tetik, v => (a.tetik = v)));
        const bitis = document.createElement("input"); bitis.type = "datetime-local"; bitis.className = "p-yazi"; bitis.style.width = "210px";
        if (a.bitis) { const d = new Date(a.bitis), i = n => String(n).padStart(2, "0"); bitis.value = `${d.getFullYear()}-${i(d.getMonth() + 1)}-${i(d.getDate())}T${i(d.getHours())}:${i(d.getMinutes())}`; }
        bitis.onchange = () => (a.bitis = bitis.value ? new Date(bitis.value).getTime() : null);
        satir(k, "Bitiş (isteğe bağlı)", bitis);
        satir(k, "Mesaj", yaziGir(a.mesaj, v => (a.mesaj = v), { genislik: 300, yer: "Örn. direnç kırıldı" }));
        satir(k, "", onayKutusu(a.ses, v => (a.ses = v), "Ses çal"));
      },
      tamam: () => {
        a.aktif = true; a.olusturma ||= Date.now();
        if (duzenle) this.liste = this.liste.map(x => (x.id === a.id ? a : x)); else this.liste.push(a);
        this.son[a.id] = undefined;
        this.kaydet(); bildirim(`⏰ Alarm ${duzenle ? "güncellendi" : "oluşturuldu"}: ${this.ozet(a)}`);
        if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
      },
    });
  }
  ozet(a) {
    const s = this.u.bilgi[a.sembol] || {};
    if (a.tip === "fiyat") return `${a.sembol} ${KOSULLAR.find(k => k[0] === a.kosul)[1].toLowerCase()} ${sayi(a.deger, s.ondalik ?? 2)}`;
    const ad = { yatay: "yatay çizgi", yatayIsin: "yatay ışın", trend: "trend çizgisi", isin: "ışın", uzatilmis: "uzatılmış çizgi", paralelKanal: "paralel kanal", dikdortgen: "dikdörtgen" }[a.cizim.ad];
    return `${a.sembol} · ${ad} · ${([...KOSULLAR, ...ALAN_KOSUL].find(k => k[0] === a.kosul) || ["", a.kosul])[1].toLowerCase()}`;
  }

  // ---------- Kontrol ----------
  fiyat(f) {
    if (f.p == null) return;
    const onceki = this.son[f.s]; this.son[f.s] = f.p;
    if (onceki == null) return;
    const simdi = Date.now();
    for (const a of this.liste) {
      if (!a.aktif || a.sembol !== f.s) continue;
      if (a.bitis && simdi > a.bitis) { a.aktif = false; this.kaydet(); continue; }
      if (a.tetik === "dakika" && a.sonCalma && simdi - a.sonCalma < 60e3) continue;
      if (this.kontrol(a, onceki, f.p, f.t || simdi)) this.cal(a, f.p);
    }
  }
  kontrol(a, o, p, t) {
    const kes = (v) => (a.kosul === "kesisim" ? (o < v && p >= v) || (o > v && p <= v) : a.kosul === "yukari" ? o < v && p >= v : a.kosul === "asagi" ? o > v && p <= v : false);
    if (a.tip === "fiyat") {
      if (a.kosul === "buyuk") return p > a.deger && !(o > a.deger);
      if (a.kosul === "kucuk") return p < a.deger && !(o < a.deger);
      return kes(a.deger);
    }
    const sev = cizimSeviyeleri(a.cizim, t); if (!sev.length) return false;
    if (a.cizim.ad === "dikdortgen") {
      const [alt, ust] = sev, t0 = Math.min(a.cizim.points[0].timestamp, a.cizim.points[1].timestamp), t1 = Math.max(a.cizim.points[0].timestamp, a.cizim.points[1].timestamp);
      if (t < t0 || t > t1) return false;
      const icerde = x => x >= alt && x <= ust;
      if (a.kosul === "girer") return !icerde(o) && icerde(p);
      if (a.kosul === "cikar") return icerde(o) && !icerde(p);
    }
    return sev.some(kes);
  }
  cal(a, fiyat) {
    a.sonCalma = Date.now();
    if (a.tetik === "bir") a.aktif = false;
    const s = this.u.bilgi[a.sembol] || {};
    const yazi = `⏰ ${this.ozet(a)} — fiyat ${sayi(fiyat, s.ondalik ?? 2)}${a.mesaj ? `<br><b>${a.mesaj}</b>` : ""}`;
    this.gunluk.unshift({ zaman: a.sonCalma, yazi: yazi.replace(/<[^>]+>/g, " "), id: a.id });
    bildirim(yazi, 10000);
    document.querySelectorAll(".bildirim").forEach(b => b.innerHTML === yazi && b.classList.add("alarm-bildirimi"));
    if (a.ses && ayarlar.deger("sesliAlarm")) bip();
    try { if ("Notification" in window && Notification.permission === "granted") new Notification(`Alarm: ${a.sembol}`, { body: yazi.replace(/<[^>]+>/g, " ") }); } catch {}
    this.kaydet();
  }

  // ---------- Grafikte alarm çizgileri ----------
  cizgileriCiz() {
    for (const h of this.u.hucreler) {
      h.k.removeOverlay({ groupId: "alarm" });
      if (!h.s) continue;
      for (const a of this.liste.filter(x => x.tip === "fiyat" && x.sembol === h.s.ad && x.aktif)) {
        h.k.createOverlay({
          name: "tv_alarm", groupId: "alarm", points: [{ timestamp: Date.now(), value: a.deger }], extendData: { aktif: a.aktif, id: a.id },
          onPressedMoveEnd: e => { a.deger = +e.overlay.points[0].value.toFixed(h.s.ondalik); this.kaydet(); bildirim(`⏰ Alarm fiyatı ${sayi(a.deger, h.s.ondalik)} oldu`, 1500); },
          onDoubleClick: () => this.yeni(h, a.sembol, a),
          onRightClick: e => { e.preventDefault?.(); this.yeni(h, a.sembol, a); },
        });
      }
    }
  }

  // ---------- Sağ panel ----------
  panel() {
    const k = document.getElementById("alarm-panel");
    k.innerHTML = `<div class="panel-ust">Alarmlar<button class="dugme ikon-dugme" title="Alarm ekle">＋</button></div><div class="panel-govde"></div>`;
    k.querySelector(".panel-ust .dugme").onclick = () => this.yeni(this.u.aktif);
    const g = k.querySelector(".panel-govde");
    if (!this.liste.length) g.innerHTML = `<div class="bos-yazi">Henüz alarm yok.<br>Üstteki ⏰ Alarm düğmesi, Alt+A ya da bir çizimin menüsüyle ekleyebilirsin.<br><br>Alarmlar bu sayfa açıkken çalışır.</div>`;
    for (const a of this.liste.slice().reverse()) {
      const d = document.createElement("div"); d.className = "alarm" + (a.aktif ? "" : " kapali") + (a.sonCalma && !a.aktif ? " caldi" : "");
      d.innerHTML = `<div class="ust-y">${this.ozet(a)}</div><div class="alarm-dugmeler"><button title="${a.aktif ? "Durdur" : "Yeniden başlat"}">${a.aktif ? "⏸" : "▶"}</button><button title="Düzenle">✎</button><button title="Sil">🗑</button></div>
        <div class="alt-y">${a.aktif ? "Etkin" : a.sonCalma ? "Çaldı · " + new Date(a.sonCalma).toLocaleString("tr-TR") : "Durduruldu"}${a.mesaj ? " · " + a.mesaj : ""}</div>`;
      const [dur, dz, sl] = d.querySelectorAll("button");
      dur.onclick = () => { a.aktif = !a.aktif; this.kaydet(); };
      dz.onclick = () => this.yeni(this.u.aktif, a.sembol, a);
      sl.onclick = () => { this.liste = this.liste.filter(x => x !== a); this.kaydet(); };
      d.ondblclick = () => this.u.sembolSec(a.sembol);
      g.appendChild(d);
    }
    if (this.gunluk.length) {
      const b = document.createElement("div"); b.className = "p-bolum"; b.style.margin = "16px 12px 4px"; b.textContent = "Günlük"; g.appendChild(b);
      for (const x of this.gunluk.slice(0, 50)) g.insertAdjacentHTML("beforeend", `<div class="alarm"><div class="alt-y">${new Date(x.zaman).toLocaleString("tr-TR")}</div><div>${x.yazi}</div></div>`);
    }
  }
}
