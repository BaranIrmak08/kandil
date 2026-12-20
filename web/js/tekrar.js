// Çubuk tekrar oynatma (TradingView "Bar Replay"): bir başlangıç çubuğu seç, oradan ileri oynat.
import { bildirim } from "./pencere.js";
import { heikinAshi } from "./grafik.js";

export class Tekrar {
  constructor(uyg, h) {
    this.u = uyg; this.h = h; this.oynuyor = false; this.hiz = 1; this.zaman = null; this.tam = null; this.i = 0;
    h.tekrar = this;
    this.cubuk();
    this.secimModu();
  }

  cubuk() {
    const c = document.createElement("div"); c.className = "tekrar-cubugu";
    c.innerHTML = `<button class="dugme" data-i="sec" title="Başlangıç noktasını seç">⏮ Başlangıç seç</button>
      <button class="dugme" data-i="oynat" title="Oynat / duraklat (Shift+↓)">▶</button>
      <button class="dugme" data-i="ileri" title="Bir çubuk ileri (Shift+→)">⏭</button>
      <select title="Hız"><option value="0.3">0,3×</option><option value="1" selected>1×</option><option value="3">3×</option><option value="10">10×</option><option value="30">30×</option></select>
      <span class="ayrac"></span><button class="dugme" data-i="bitir" title="Gerçek zamana dön">✕ Çık</button>`;
    c.addEventListener("mousedown", e => e.stopPropagation());
    c.querySelector('[data-i="sec"]').onclick = () => this.secimModu();
    c.querySelector('[data-i="oynat"]').onclick = () => this.oynatDuraklat();
    c.querySelector('[data-i="ileri"]').onclick = () => this.ileri();
    c.querySelector('[data-i="bitir"]').onclick = () => this.bitir();
    c.querySelector("select").onchange = e => { this.hiz = +e.target.value; if (this.oynuyor) { this.durdur(); this.oynat(); } };
    this.h.kutu.appendChild(c); this.el = c;
    this.tusDinle = e => {
      if (!e.shiftKey || e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); this.ileri(); }
      if (e.key === "ArrowDown") { e.preventDefault(); this.oynatDuraklat(); }
    };
    addEventListener("keydown", this.tusDinle);
  }

  secimModu() {
    if (this.secimde) this.secimBitir();  // ikinci basışta önceki ipucu kutusu kalmasın (P11)
    this.durdur();
    this.secimde = true;
    this.cizgi?.remove();
    const cizgi = document.createElement("div"); cizgi.className = "tekrar-cizgisi"; this.h.kutu.appendChild(cizgi); this.cizgi = cizgi;
    const ipucu = document.createElement("div"); ipucu.className = "ipucu-kutu"; ipucu.textContent = "Tekrar oynatmanın başlayacağı çubuğa tıkla"; this.h.kutu.appendChild(ipucu); this.ipucu = ipucu;
    const kutu = this.h.el;
    this.hareket = e => { const r = this.h.kutu.getBoundingClientRect(); cizgi.style.left = (e.clientX - r.left) + "px"; };
    this.tik = e => {
      if (!this.secimde) return;
      e.stopPropagation(); e.preventDefault();
      const r = this.h.el.getBoundingClientRect();
      const nokta = this.h.k.convertFromPixel([{ x: e.clientX - r.left, y: e.clientY - r.top }], { paneId: "candle_pane" })[0] || this.h.k.convertFromPixel([{ x: e.clientX - r.left, y: 10 }], { paneId: "candle_pane" });
      const idx = Math.round(nokta?.dataIndex ?? -1);
      this.secimBitir();
      if (idx < 10) { bildirim("Daha ileride bir çubuk seç"); this.secimModu(); return; }
      this.baslat(idx);
    };
    kutu.addEventListener("mousemove", this.hareket);
    kutu.addEventListener("click", this.tik, true);
  }
  secimBitir() {
    this.secimde = false;
    this.h.el.removeEventListener("mousemove", this.hareket); this.h.el.removeEventListener("click", this.tik, true);
    this.cizgi?.remove(); this.ipucu?.remove();
  }

  baslat(idx) {
    const h = this.h;
    this.tam = h.hamListe.slice();
    this.i = Math.min(idx, this.tam.length - 1);
    h.nesil++; h.k.resetData();
    h.gosterge();
    this.u.sanal?.tekrarBasladi(this); // tekrar hesabı: saat başlangıç çubuğuna gelir
  }

  getBars({ type, callback }) {
    if (type !== "init" || !this.tam) { callback([], false); return; }
    const parca = this.tam.slice(0, this.i + 1);
    callback(this.h.tip === "heikin_ashi" ? heikinAshi(parca) : parca, { forward: false, backward: false });
    setTimeout(() => this.h.paneEtiketleri(), 0);
  }

  ileri() {
    if (!this.tam || this.secimde || this.bekle || document.querySelector(".pencere-arka")) return;  // (P17)
    if (this.i >= this.tam.length - 1) { this.durdur(); bildirim("Tekrar oynatma sona geldi"); return; }
    this.i++;
    let m = this.tam[this.i];
    if (this.h.tip === "heikin_ashi") m = heikinAshi([m], heikinAshi(this.tam.slice(Math.max(0, this.i - 200), this.i)).at(-1))[0];
    this.h.canli?.(m);
    this.u.sanal?.tekrarMum(this, this.tam[this.i]); // ham mum (Heikin Ashi değil) tekrar hesabına
    if (this.u.aktif === this.h) this.u.baslikYaz?.();  // pencere başlığı tekrar fiyatıyla (S10)
    if (!this.h.imlecUstunde) this.h.gosterge();
  }

  oynatDuraklat() { this.oynuyor ? this.durdur() : this.oynat(); }
  oynat() {
    if (!this.tam) { bildirim("Önce başlangıç çubuğunu seç"); return; }
    this.oynuyor = true; this.el.querySelector('[data-i="oynat"]').textContent = "⏸";
    this.zaman = setInterval(() => this.ileri(), 1000 / this.hiz);
  }
  durdur() { this.oynuyor = false; clearInterval(this.zaman); if (this.el) this.el.querySelector('[data-i="oynat"]').textContent = "▶"; }

  bitir(sessiz = false) {
    this.durdur(); this.secimBitir();
    removeEventListener("keydown", this.tusDinle);
    this.el?.remove();
    this.u.sanal?.tekrarBitti(this);
    this.h.tekrar = null;
    if (!sessiz) this.h.yenidenYukle();
  }
}
