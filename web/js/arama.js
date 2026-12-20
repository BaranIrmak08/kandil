// Sembol arama penceresi (TradingView'daki gibi: yazınca aç, kategori sekmeleri, listeye ekle).
import * as veri from "./veri.js";
import { pencere } from "./pencere.js";
import { ikonHtml, kacis } from "./yardim.js";

const TURLER = [["", "Tümü"], ["kripto", "Kripto"], ["forex", "Forex"], ["endeks", "Endeksler"], ["emtia", "Emtia"], ["hisse", "Hisseler"]];

export function sembolArama(uyg, secildi, { baslik = "Sembol arama", ilk = "", coklu = false } = {}) {
  let tur = "", q = ilk, sonuclar = [], secili = 0, istek = 0;
  const p = pencere({
    baslik, genislik: 720,
    icerik: k => {
      k.classList.add("arama");
      k.innerHTML = `<div class="ar-ust"><span>🔍</span><input class="ar-giris" placeholder="Sembol, ad veya kod" value="${kacis(ilk)}"></div>
        <div class="ar-turler"></div><div class="ar-sonuclar"></div><div class="ar-alt">↑↓ ile seç · Enter: aç · Shift+Enter: listeye ekle${coklu ? " · birden fazla ekleyebilirsin" : ""}</div>`;
      const turKutu = k.querySelector(".ar-turler");
      TURLER.forEach(([kod, ad]) => {
        const b = document.createElement("button"); b.textContent = ad; b.className = kod === tur ? "secili" : "";
        b.onclick = () => { tur = kod; turKutu.querySelectorAll("button").forEach(x => x.classList.toggle("secili", x === b)); getir(); };
        turKutu.appendChild(b);
      });
      const giris = k.querySelector(".ar-giris");
      giris.oninput = () => { q = giris.value; getir(); };
      giris.onkeydown = e => {
        if (e.key === "ArrowDown") { e.preventDefault(); secili = Math.min(secili + 1, sonuclar.length - 1); ciz(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); secili = Math.max(secili - 1, 0); ciz(); }
        else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); const t = sonuclar[secili]; if (t) (e.shiftKey ? ekle(t) : ac(t)); }
      };
      setTimeout(() => { giris.focus(); giris.setSelectionRange(giris.value.length, giris.value.length); }, 20);
    },
  });
  const kutu = p.querySelector(".ar-sonuclar");

  async function getir() {
    const benim = ++istek;
    const v = await veri.ara(q, tur);
    if (benim !== istek) return;
    sonuclar = v; secili = 0; ciz();
  }

  function ciz() {
    kutu.innerHTML = sonuclar.length ? "" : `<div class="ar-bos">Sonuç yok</div>`;
    sonuclar.forEach((t, i) => {
      const d = document.createElement("div"); d.className = "ar-satir" + (i === secili ? " secili" : "");
      const listede = uyg.semboller.includes(t.ad);
      d.innerHTML = `${ikonHtml(t.ad)}<b>${kacis(t.ad)}</b><span class="ar-ack">${kacis(t.aciklama)}</span><span class="ar-tur">${kacis(t.tur)}</span>
        <span class="ar-kaynak">${{ binance: "Binance", vadeli: "Binance Vadeli" }[t.kaynak] || "MT5"}</span>
        <button class="ar-ekle ${listede ? "var" : ""}" title="${listede ? "Listede" : "İzleme listesine ekle"}">${listede ? "✓" : "+"}</button>`;
      d.onclick = e => { if (e.target.closest(".ar-ekle")) ekle(t, d); else ac(t); };
      d.onmouseenter = () => { secili = i; kutu.querySelectorAll(".ar-satir").forEach((x, j) => x.classList.toggle("secili", j === i)); };
      kutu.appendChild(d);
    });
    kutu.querySelector(".secili")?.scrollIntoView({ block: "nearest" });
  }

  async function tanit(t) {
    const tam = await veri.tanimEkle(t);
    uyg.bilgi[tam.ad] = { ...(uyg.bilgi[tam.ad] || {}), ...tam };
    return tam.ad;
  }
  async function ac(t) { const ad = await tanit(t); p.kapat(true); secildi(ad); }
  let ekleSirasi = Promise.resolve();
  function ekle(t, satirEl) { return (ekleSirasi = ekleSirasi.then(() => ekle_(t, satirEl)).catch(() => {})); }  // sırayla: biri ötekini ezmesin (S6)
  async function ekle_(t, satirEl) {
    if (uyg.semboller.includes(t.ad)) return;
    const ad = await tanit(t);
    await veri.listeAyarla([...uyg.semboller, ad]);
    uyg.semboller = [...uyg.semboller, ad];
    if (satirEl) { const b = satirEl.querySelector(".ar-ekle"); b.textContent = "✓"; b.classList.add("var"); }
    if (!coklu && !satirEl) { p.kapat(true); }
  }
  getir();
}
