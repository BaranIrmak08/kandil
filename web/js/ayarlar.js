// Grafik ayarları (TradingView: Ayarlar penceresi). Değerler sunucudaki durum dosyasında saklanır.
import { kayit, disariKapat, kacis } from "./yardim.js";
import { pencere, baslik, satir, onayKutusu, secim, sayiGir, renkSec, dugme, sor, bildirim } from "./pencere.js";
import { guncellemeDenetle, kuruluSurum } from "./guncelleme.js";

export const VARSAYILAN = {
  // Sembol
  govdeGoster: true, yukariGovde: "#089981", asagiGovde: "#f23645",
  kenarGoster: true, yukariKenar: "#089981", asagiKenar: "#f23645",
  fitilGoster: true, yukariFitil: "#089981", asagiFitil: "#f23645",
  cizgiRenk: "#2962ff",
  // Durum çizgisi
  baslikGoster: true, ohlcGoster: true, hacimGoster: false, alSatGoster: true, gostergeDegerleri: true, gostergeBasliklari: true,
  // Ölçekler
  sonFiyatGoster: true, sonFiyatCizgisi: true, sonFiyatEtiketi: true, geriSayim: true, yuksekDusukGoster: false, gostergeSonDeger: true,
  // Kanvas
  arkaplanTip: "duz", arkaplan: "#131722", arkaplan2: "#1e222d",
  dikeyIzgara: true, dikeyIzgaraRenk: "rgba(42,46,57,0.6)", yatayIzgara: true, yatayIzgaraRenk: "rgba(42,46,57,0.6)",
  imlecRenk: "#9598a1", imlecStil: "dashed", imlecYatay: true, imlecDikey: true,
  filigran: false, filigranRenk: "rgba(120,123,134,0.15)",
  olcekYaziRenk: "#d1d4dc", olcekYaziBoyut: 12, olcekCizgiRenk: "#2a2e39",
  ustMarj: 10, altMarj: 8, sagBosluk: 10,
  // Zaman
  saatDilimi: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul",
  // Davranış
  sesliAlarm: true,
};

const dinleyiciler = [];
export const ayarlar = {
  _v: { ...VARSAYILAN },
  yukle() { this._v = { ...VARSAYILAN, ...(kayit.veri.ayarlar || {}) }; },
  deger(k) { return this._v[k]; },
  hepsi() { return this._v; },
  ayarla(k, v) { this._v[k] = v; this.bildir(); },
  hepsiniAyarla(v) { this._v = { ...VARSAYILAN, ...v }; this.bildir(); },
  kaydet() { kayit.yaz({ ayarlar: this._v }); },
  dinle(f) { dinleyiciler.push(f); },
  bildir() { dinleyiciler.forEach(f => f(this._v)); },
};

const SAAT_DILIMLERI = [
  ["Etc/UTC", "UTC"], ["Europe/Istanbul", "(UTC+3) İstanbul"], ["Europe/London", "(UTC+0/+1) Londra"], ["Europe/Berlin", "(UTC+1/+2) Berlin"],
  ["America/New_York", "(UTC−5/−4) New York"], ["America/Chicago", "(UTC−6/−5) Chicago"], ["America/Los_Angeles", "(UTC−8/−7) Los Angeles"],
  ["Asia/Dubai", "(UTC+4) Dubai"], ["Asia/Tokyo", "(UTC+9) Tokyo"], ["Asia/Hong_Kong", "(UTC+8) Hong Kong"], ["Asia/Singapore", "(UTC+8) Singapur"],
  ["Australia/Sydney", "(UTC+10/+11) Sidney"], ["Europe/Moscow", "(UTC+3) Moskova"],
];

export function ayarlarPenceresi(baslangicSekme = 0) {
  const eski = JSON.parse(JSON.stringify(ayarlar.hepsi()));
  const a = () => ayarlar.hepsi();
  const d = (k) => v => ayarlar.ayarla(k, v); // anında önizleme
  const renkCifti = (etiket, acikK, yukK, asaK) => satir(this_kutu, etiket,
    onayKutusu(a()[acikK], d(acikK)), renkSec(a()[yukK], d(yukK)), renkSec(a()[asaK], d(asaK)));
  let this_kutu;

  const sekmeler = [
    { ad: "🕯 Sembol", ciz: k => {
      this_kutu = k;
      baslik(k, "Mumlar");
      renkCifti("Gövde", "govdeGoster", "yukariGovde", "asagiGovde");
      renkCifti("Kenarlıklar", "kenarGoster", "yukariKenar", "asagiKenar");
      renkCifti("Fitil", "fitilGoster", "yukariFitil", "asagiFitil");
      baslik(k, "Çizgi ve alan grafiği");
      satir(k, "Çizgi rengi", renkSec(a().cizgiRenk, d("cizgiRenk"), { alfa: false }));
    } },
    { ad: "☰ Durum çizgisi", ciz: k => {
      baslik(k, "Sembol");
      satir(k, "", onayKutusu(a().baslikGoster, d("baslikGoster"), "Başlık"));
      satir(k, "", onayKutusu(a().ohlcGoster, d("ohlcGoster"), "Açılış, yüksek, düşük, kapanış ve değişim"));
      satir(k, "", onayKutusu(a().hacimGoster, d("hacimGoster"), "Hacim"));
      satir(k, "", onayKutusu(a().alSatGoster, d("alSatGoster"), "Alış ve satış düğmeleri"));
      baslik(k, "Göstergeler");
      satir(k, "", onayKutusu(a().gostergeBasliklari, d("gostergeBasliklari"), "Başlıklar"));
      satir(k, "", onayKutusu(a().gostergeDegerleri, d("gostergeDegerleri"), "Değerler"));
    } },
    { ad: "⟂ Ölçekler ve çizgiler", ciz: k => {
      baslik(k, "Fiyat ölçeği");
      satir(k, "", onayKutusu(a().sonFiyatEtiketi, d("sonFiyatEtiketi"), "Son fiyat etiketi"));
      satir(k, "", onayKutusu(a().sonFiyatCizgisi, d("sonFiyatCizgisi"), "Son fiyat çizgisi"));
      satir(k, "", onayKutusu(a().geriSayim, d("geriSayim"), "Çubuk kapanışına geri sayım"));
      satir(k, "", onayKutusu(a().yuksekDusukGoster, d("yuksekDusukGoster"), "Görünür alandaki en yüksek ve en düşük fiyat"));
      satir(k, "", onayKutusu(a().gostergeSonDeger, d("gostergeSonDeger"), "Gösterge son değer etiketleri"));
    } },
    { ad: "✎ Kanvas", ciz: k => {
      baslik(k, "Basit grafik stilleri");
      satir(k, "Arkaplan", secim([["duz", "Katı"], ["gradyan", "Gradyan"]], a().arkaplanTip, v => { ayarlar.ayarla("arkaplanTip", v); p.sekmeAc(3); }),
        renkSec(a().arkaplan, d("arkaplan")), a().arkaplanTip === "gradyan" ? renkSec(a().arkaplan2, d("arkaplan2")) : null);
      satir(k, "", onayKutusu(a().dikeyIzgara, d("dikeyIzgara"), "Dikey ızgara çizgileri"), renkSec(a().dikeyIzgaraRenk, d("dikeyIzgaraRenk")));
      satir(k, "", onayKutusu(a().yatayIzgara, d("yatayIzgara"), "Yatay ızgara çizgileri"), renkSec(a().yatayIzgaraRenk, d("yatayIzgaraRenk")));
      satir(k, "Artı işareti", renkSec(a().imlecRenk, d("imlecRenk")),
        secim([["dashed", "Kesikli"], ["solid", "Düz"]], a().imlecStil, d("imlecStil")));
      satir(k, "", onayKutusu(a().imlecYatay, d("imlecYatay"), "Yatay çizgi"), onayKutusu(a().imlecDikey, d("imlecDikey"), "Dikey çizgi"));
      satir(k, "Filigran", secim([["0", "Gizli"], ["1", "Görünür"]], a().filigran ? "1" : "0", v => ayarlar.ayarla("filigran", v === "1")), renkSec(a().filigranRenk, d("filigranRenk")));
      baslik(k, "Ölçekler");
      satir(k, "Metin", renkSec(a().olcekYaziRenk, d("olcekYaziRenk")), secim([10, 11, 12, 13, 14, 16].map(x => [x, x]), a().olcekYaziBoyut, v => ayarlar.ayarla("olcekYaziBoyut", +v)));
      satir(k, "Çizgiler", renkSec(a().olcekCizgiRenk, d("olcekCizgiRenk")));
      baslik(k, "Marjlar");
      satir(k, "Üst", sayiGir(a().ustMarj, d("ustMarj"), { min: 0, max: 40 }), yazi("%"));
      satir(k, "Alt", sayiGir(a().altMarj, d("altMarj"), { min: 0, max: 40 }), yazi("%"));
      satir(k, "Sağ", sayiGir(a().sagBosluk, d("sagBosluk"), { min: 0, max: 100 }), yazi("çubuklar"));
    } },
    { ad: "🕓 Zaman", ciz: k => {
      baslik(k, "Saat dilimi");
      const liste = SAAT_DILIMLERI.some(x => x[0] === a().saatDilimi) ? SAAT_DILIMLERI : [[a().saatDilimi, a().saatDilimi], ...SAAT_DILIMLERI];
      satir(k, "Saat dilimi", secim(liste, a().saatDilimi, d("saatDilimi")));
    } },
    { ad: "🔔 Alarmlar", ciz: k => {
      baslik(k, "Alarmlar");
      satir(k, "", onayKutusu(a().sesliAlarm, d("sesliAlarm"), "Alarm çalınca ses çal"));
      const b = dugme("Tarayıcı bildirimlerine izin ver", () => Notification?.requestPermission?.().then(s => bildirim(s === "granted" ? "Bildirimler açık" : "Bildirim izni verilmedi")), "ikincil");
      satir(k, "Masaüstü bildirimi", b);
    } },
    { ad: "⟳ Güncelleme", ciz: k => {
      baslik(k, "Güncelleme");
      const s = yazi("…"); satir(k, "Kurulu sürüm", s); kuruluSurum().then(v => (s.textContent = v));
      satir(k, "", dugme("Güncellemeleri denetle", () => guncellemeDenetle({ elle: true }), "ikincil"));
      if (kayit.veri.guncellemeAtla) satir(k, "Atlanan sürüm", yazi(`${kayit.veri.guncellemeAtla} (denetleyince yine kurabilirsin)`));
      satir(k, "", yazi("Kandil her açılışta GitHub'daki son sürüme bakar; yeni sürüm varsa sorar. Güncelleme çizimlere, ayarlara, alarmlara, sanal hesaplara ve kendi göstergelerine dokunmaz."));
    } },
  ];
  function yazi(t) { const s = document.createElement("span"); s.className = "p-ek"; s.textContent = t; return s; }

  const p = pencere({
    baslik: "Ayarlar", genislik: 720, sekmeler,
    altSol: k => {
      const sablonlar = () => kayit.veri.ayarSablonlari || {};
      const b = dugme("Şablon ▾", e => {
        const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
        const oge = (y, f) => { const o = document.createElement("div"); o.className = "oge"; o.innerHTML = y; o.onclick = () => { m.remove(); f(); }; m.appendChild(o); };
        oge("Varsayılanlara dön", () => { ayarlar.hepsiniAyarla({}); p.sekmeAc(0); });
        oge("Farklı kaydet…", async () => {
          const ad = await sor("Şablon adı"); if (!ad) return;
          kayit.yaz({ ayarSablonlari: { ...sablonlar(), [ad]: { ...ayarlar.hepsi() } } }); bildirim(`"${ad}" kaydedildi`);
        });
        const s = sablonlar();
        if (Object.keys(s).length) { const h = document.createElement("div"); h.className = "baslik"; h.textContent = "Şablonlar"; m.appendChild(h); }
        for (const ad of Object.keys(s)) oge(`${kacis(ad)} <span class="sil" title="Sil">✕</span>`, () => { ayarlar.hepsiniAyarla(s[ad]); p.sekmeAc(0); });
        m.querySelectorAll(".sil").forEach((x, i) => x.onclick = ev => { ev.stopPropagation(); const yeni = { ...s }; delete yeni[Object.keys(s)[i]]; kayit.yaz({ ayarSablonlari: yeni }); m.remove(); });
        document.body.appendChild(m);
        const r = e.currentTarget.getBoundingClientRect(); m.style.left = r.left + "px"; m.style.top = (r.top - m.offsetHeight - 4) + "px";
        disariKapat(m);
      }, "ikincil");
      k.appendChild(b);
    },
    tamam: () => { ayarlar.kaydet(); },
    iptal: () => { ayarlar.hepsiniAyarla(eski); },
  });
  if (baslangicSekme) p.sekmeAc(baslangicSekme);
}
