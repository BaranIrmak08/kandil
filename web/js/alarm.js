// Alarmlar: fiyat seviyesi ya da çizim (yatay çizgi, trend çizgisi, dikdörtgen...) için.
// Fiyatlar canlı aktıkça tarayıcıda kontrol edilir; çalınca ses + masaüstü bildirimi + liste.
import { kayit, sayi, trMetin, kacis, duzMetin, yereldenUtc, utcdenYerel, TF } from "./yardim.js";
import { pencere, satir, secim, sayiGir, yaziGir, onayKutusu, bildirim, baslik } from "./pencere.js";
import { ayarlar } from "./ayarlar.js";

const KOSULLAR = [["kesisim", "Kesişim"], ["yukari", "Yukarı kesişim"], ["asagi", "Aşağı kesişim"], ["buyuk", "Büyüktür"], ["kucuk", "Küçüktür"]];
const ALAN_KOSUL = [["girer", "Alana girer"], ["cikar", "Alandan çıkar"], ["kesisim", "Sınırı keser"]];
const TETIK = [["bir", "Yalnızca bir kez"], ["her", "Her seferinde"], ["dakika", "Dakikada en fazla bir kez"]];
const CIZGI_ALARM = ["yatay", "yatayIsin", "trend", "isin", "uzatilmis", "paralelKanal", "dikdortgen"];

// Çizimin verilen andaki fiyat seviyeleri. sira(t): zamanın grafikteki (kesirli) çubuk sırası; varsa eğik çizgi ekrandaki
// gibi çubuk sırasıyla hesaplanır (zamanla doğrusal hesap hafta sonu boşluğunda ekrandan ~48 pip sapıyordu, Q2).
// log: grafik log ölçekteyse çizgi log(fiyat) üzerinde düzdür. Uzatma ve ışın yönü çizim koduyla aynı (Q3).
function cizimSeviyeleri(c, t, sira = null, log = false) {
  const p = c.points; if (!p?.length) return [];
  if (c.ad === "yatay") return [p[0].value];
  const x = ts => (sira ? sira(ts) : ts);
  const f = v => (log && v > 0 ? Math.log(v) : v), fi = v => (log ? Math.exp(v) : v);
  const cizgi = (a, b) => { const xa = x(a.timestamp), xb = x(b.timestamp); return xa === xb ? a.value : fi(f(a.value) + (f(b.value) - f(a.value)) * (x(t) - xa) / (xb - xa)); };
  const aralikta = (a, b, sol, sag) => { const ilk = Math.min(a.timestamp, b.timestamp), son = Math.max(a.timestamp, b.timestamp); return !((!sol && t < ilk) || (!sag && t > son)); };
  if (c.ad === "yatayIsin") return t >= p[0].timestamp ? [p[0].value] : [];
  if (c.ad === "trend" || c.ad === "isin" || c.ad === "uzatilmis") {
    const [a, b] = p; if (!b) return [];
    let sol = c.ad === "uzatilmis" || c.ayar?.solUzat, sag = c.ad === "uzatilmis" || c.ayar?.sagUzat;
    if (c.ad === "isin") { const saga = b.timestamp >= a.timestamp; sol = !saga; sag = saga; }  // ışın ikinci noktanın yönüne uzar
    if (!aralikta(a, b, sol, sag)) return [];
    return [cizgi(a, b)];
  }
  if (c.ad === "paralelKanal" && p.length >= 3) {
    const [a, b, k] = p;
    if (!aralikta(a, b, c.ayar?.solUzat, c.ayar?.sagUzat)) return [];  // uzatılmamış kanal yalnızca kendi aralığında
    const xa = x(a.timestamp), xb = x(b.timestamp);
    const kanalda = xa === xb ? a.value : fi(f(a.value) + (f(b.value) - f(a.value)) * (x(k.timestamp) - xa) / (xb - xa));
    const kayma = f(k.value) - f(kanalda);
    const ana = cizgi(a, b);
    return [ana, fi(f(ana) + kayma)];
  }
  if (c.ad === "dikdortgen" && p.length >= 2) return [Math.min(p[0].value, p[1].value), Math.max(p[0].value, p[1].value)];
  return [];
}

let ses = null;
// Pencereye hiç tıklanmadan çalan ilk alarm sessiz kalıyordu: bağlam ilk etkileşimde açılır, askıdaysa sürdürülür (Q22)
addEventListener("pointerdown", () => { try { ses ||= new AudioContext(); ses.resume?.(); } catch {} }, { once: true, capture: true });
export function bip() {
  try {
    ses ||= new AudioContext();
    if (ses.state === "suspended") ses.resume?.();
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
    setInterval(() => this.sureDenetle(), 60e3);
  }
  kaydet() { kayit.yaz({ alarmlar: this.liste, alarmGunlugu: this.gunluk.slice(0, 200) }); this.cizgileriCiz(); if (!document.getElementById("alarm-panel").hidden) this.panel(); this.u.izlenenleriBildir(); }
  gunlukEkle(yazi) { this.gunluk.unshift({ zaman: Date.now(), yazi: duzMetin(yazi) }); this.kaydet(); }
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
        const tz = ayarlar.deger("saatDilimi");
        if (a.bitis) bitis.value = utcdenYerel(a.bitis, tz);
        bitis.onchange = () => (a.bitis = bitis.value ? yereldenUtc(bitis.value, tz) : null);
        satir(k, "Bitiş (isteğe bağlı)", bitis);
        satir(k, "Mesaj", yaziGir(a.mesaj, v => (a.mesaj = v), { genislik: 300, yer: "Örn. direnç kırıldı" }));
        satir(k, "", onayKutusu(a.ses, v => (a.ses = v), "Ses çal"));
      },
      tamam: () => {
        a.aktif = true; a.olusturma ||= Date.now();
        if (a.bitis && a.bitis <= Date.now()) a.bitis = null;
        if (duzenle) this.liste = this.liste.map(x => (x.id === a.id ? a : x)); else this.liste.push(a);
        this.yeniKuruldu(a);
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

  // Alarm kuruldu ya da yeniden başlatıldı: önceki fiyat (kesişim için) sıfırlanır; "büyüktür/küçüktür" ilk tikte
  // koşul zaten doğruysa çalar (Q14, Q21). Önceden sıfırlama a.id ile yapılıyordu ama fiyat sembolle tutuluyordu.
  yeniKuruldu(a) { (this.taze ||= new Set()).add(a.id); }
  // Süresi dolan alarm sessizce kapanmasın: günlüğe yazılır (Q24); tik gelmese de dakikada bir denetlenir
  sureDenetle() {
    const simdi = Date.now(); let degisti = false;
    for (const a of this.liste) if (a.aktif && a.bitis && simdi > a.bitis) {
      a.aktif = false; a.suresiDoldu = true; degisti = true;
      this.gunluk.unshift({ zaman: simdi, yazi: `⏰ ${this.ozet(a)} — süresi doldu, alarm kapandı`, id: a.id });
    }
    if (degisti) this.kaydet();
  }
  // Çizim alarmı çizimi kimliğiyle izler: taşınan çizimin yeni yeri; silinmişse alarm kapanır (Q1)
  guncelCizim(a) {
    const c = this.u.cizimler?.veri?.[a.sembol]?.find(x => x.id === a.cizim.kimlik);
    if (!a.cizim.kimlik || c) return c ? { ...a.cizim, points: c.points, ayar: c.ayar } : a.cizim;
    a.aktif = false;
    this.gunluk.unshift({ zaman: Date.now(), yazi: `⏰ ${this.ozet(a)} — çizim silindiği için alarm kapandı`, id: a.id });
    bildirim(`⏰ Çizimi silinen alarm kapatıldı: ${kacis(this.ozet(a))}`, 6000);
    this.kaydet();
    return null;
  }
  // Grafikte bu sembol açıksa çubuk sırası ve ölçek (eğik çizgi ekrandakiyle aynı fiyatta çalsın, Q2)
  sembolGrafigi(sembol) {
    const h = this.u.hucreler?.find(x => x.s?.ad === sembol && !x.tekrar); if (!h) return {};
    const L = h.k.getDataList(); if (L.length < 2) return {};
    const adim = TF[h.tf]?.ms || (L.at(-1).timestamp - L.at(-2).timestamp);
    const sira = ts => {
      if (ts >= L.at(-1).timestamp) return L.length - 1 + (ts - L.at(-1).timestamp) / adim;
      if (ts <= L[0].timestamp) return (ts - L[0].timestamp) / adim;
      let lo = 0, hi = L.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m].timestamp <= ts) lo = m; else hi = m; }
      return lo + (ts - L[lo].timestamp) / ((L[hi].timestamp - L[lo].timestamp) || 1);
    };
    return { sira, log: h.olcek?.tip === "log" };
  }

  // ---------- Kontrol ----------
  fiyat(f) {
    if (f.p == null) return;
    const onceki = this.son[f.s]; this.son[f.s] = f.p;
    const simdi = Date.now();
    this.sureDenetle();
    for (const a of this.liste) {
      if (!a.aktif || a.sembol !== f.s) continue;
      const taze = this.taze?.has(a.id); this.taze?.delete(a.id);
      const o = taze ? null : onceki;
      if (o == null && !(taze && a.tip === "fiyat" && (a.kosul === "buyuk" || a.kosul === "kucuk"))) continue;
      if (a.tetik === "dakika" && a.sonCalma && simdi - a.sonCalma < 60e3) continue;
      if (this.kontrol(a, o, f.p, f.t || simdi)) this.cal(a, f.p);
    }
  }
  kontrol(a, o, p, t) {
    const kes = (v) => (o == null ? false : a.kosul === "kesisim" ? (o < v && p >= v) || (o > v && p <= v) : a.kosul === "yukari" ? o < v && p >= v : a.kosul === "asagi" ? o > v && p <= v : false);
    if (a.tip === "fiyat") {
      if (a.kosul === "buyuk") return p > a.deger && !(o != null && o > a.deger);
      if (a.kosul === "kucuk") return p < a.deger && !(o != null && o < a.deger);
      return kes(a.deger);
    }
    const cz = this.guncelCizim(a); if (!cz) return false;
    const { sira, log } = this.sembolGrafigi(a.sembol);
    const sev = cizimSeviyeleri(cz, t, sira, log); if (!sev.length) return false;
    if (cz.ad === "dikdortgen") {
      const [alt, ust] = sev;
      const t0 = cz.ayar?.solUzat ? -Infinity : Math.min(cz.points[0].timestamp, cz.points[1].timestamp);
      const t1 = cz.ayar?.sagUzat ? Infinity : Math.max(cz.points[0].timestamp, cz.points[1].timestamp);  // sağa uzatılmış dikdörtgen (Q3)
      if (t < t0 || t > t1) return false;
      const icerde = x => x >= alt && x <= ust;
      if (a.kosul === "girer") return !icerde(o) && icerde(p);
      if (a.kosul === "cikar") return icerde(o) && !icerde(p);
    }
    return sev.some(kes);
  }
  cal(a, fiyat) {
    if (kayit.pasif) return; // başka pencere etkin: alarm orada çalar
    a.sonCalma = Date.now();
    if (a.tetik === "bir") a.aktif = false;
    const s = this.u.bilgi[a.sembol] || {};
    const yazi = `⏰ ${kacis(this.ozet(a))} — fiyat ${sayi(fiyat, s.ondalik ?? 2)}${a.mesaj ? `<br><b>${kacis(a.mesaj)}</b>` : ""}`;
    this.gunluk.unshift({ zaman: a.sonCalma, yazi: duzMetin(yazi), id: a.id });
    bildirim(yazi, 10000).classList.add("alarm-bildirimi");
    if (a.ses && ayarlar.deger("sesliAlarm")) bip();
    try { if ("Notification" in window && Notification.permission === "granted") new Notification(`Alarm: ${a.sembol}`, { body: duzMetin(yazi) }); } catch {}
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
      d.innerHTML = `<div class="ust-y">${kacis(this.ozet(a))}</div><div class="alarm-dugmeler"><button title="${a.aktif ? "Durdur" : "Yeniden başlat"}">${a.aktif ? "⏸" : "▶"}</button><button title="Düzenle">✎</button><button title="Sil">🗑</button></div>
        <div class="alt-y">${a.aktif ? "Etkin" : a.suresiDoldu ? "Süresi doldu" : a.sonCalma ? "Çaldı · " + new Date(a.sonCalma).toLocaleString("tr-TR") : "Durduruldu"}${a.mesaj ? " · " + kacis(a.mesaj) : ""}</div>`;
      const [dur, dz, sl] = d.querySelectorAll("button");
      dur.onclick = () => {
        a.aktif = !a.aktif;
        if (a.aktif) { a.suresiDoldu = false; if (a.bitis && a.bitis <= Date.now()) { a.bitis = null; bildirim("Bitiş tarihi geçmişti; kaldırıldı", 3000); } this.yeniKuruldu(a); }
        this.kaydet();
      };
      dz.onclick = () => this.yeni(this.u.aktif, a.sembol, a);
      sl.onclick = () => { this.liste = this.liste.filter(x => x !== a); this.kaydet(); };
      d.ondblclick = () => this.u.sembolSec(a.sembol);
      g.appendChild(d);
    }
    if (this.gunluk.length) {
      const b = document.createElement("div"); b.className = "p-bolum"; b.style.margin = "16px 12px 4px"; b.textContent = "Günlük"; g.appendChild(b);
      for (const x of this.gunluk.slice(0, 50)) g.insertAdjacentHTML("beforeend", `<div class="alarm"><div class="alt-y">${new Date(x.zaman).toLocaleString("tr-TR")}</div><div>${kacis(x.yazi)}</div></div>`);
    }
  }
}
