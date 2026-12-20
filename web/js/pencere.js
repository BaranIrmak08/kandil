// Pencere (modal), renk seçici ve form parçaları. TradingView'daki ayar pencerelerinin ortak iskeleti.

export function pencere({ baslik, genislik = 560, icerik, sekmeler, altSol, tamam, iptal, kapaninca }) {
  kapatHepsi();
  const arka = document.createElement("div"); arka.className = "pencere-arka";
  const p = document.createElement("div"); p.className = "pencere"; p.style.width = genislik + "px";
  p.innerHTML = `<div class="p-ust"><span>${baslik}</span><button class="p-kapat" title="Kapat">✕</button></div><div class="p-govde"></div><div class="p-alt"><div class="p-alt-sol"></div><div class="p-alt-sag"></div></div>`;
  arka.appendChild(p); document.body.appendChild(arka);
  const govde = p.querySelector(".p-govde");
  const kapat = (onay) => { document.querySelector(".renk-palet")?.remove(); arka.remove(); document.removeEventListener("keydown", tus, true); kapaninca?.(onay); };  // iptalden sonra açık kalan paletten renk seçilemesin (S19)
  const tus = e => {
    if (!arka.isConnected) { document.removeEventListener("keydown", tus, true); return; }  // kapatHepsi ile kaldırılan pencere (P6)
    if (e.key === "Escape") { e.stopPropagation(); iptal?.(); kapat(false); }
    if (e.key === "Enter" && tamam && !(e.target.tagName === "TEXTAREA")) { e.preventDefault(); e.stopPropagation(); if (tamam() !== false) kapat(true); }
  };
  document.addEventListener("keydown", tus, true);
  p.querySelector(".p-kapat").onclick = () => { iptal?.(); kapat(false); };
  arka.addEventListener("mousedown", e => { if (e.target === arka) { iptal?.(); kapat(false); } });

  if (sekmeler) {
    govde.classList.add("sekmeli");
    const sol = document.createElement("div"); sol.className = "p-sekmeler";
    const sag = document.createElement("div"); sag.className = "p-icerik";
    govde.append(sol, sag);
    const ac = i => {
      sol.querySelectorAll("button").forEach((b, j) => b.classList.toggle("secili", i === j));
      sag.innerHTML = ""; sekmeler[i].ciz(sag);
    };
    sekmeler.forEach((s, i) => { const b = document.createElement("button"); b.innerHTML = s.ad; b.onclick = () => ac(i); sol.appendChild(b); });
    ac(0);
    p.sekmeAc = ac;
  } else if (icerik) icerik(govde);

  if (altSol) altSol(p.querySelector(".p-alt-sol"));
  const sag = p.querySelector(".p-alt-sag");
  if (tamam) {
    const i = dugme("İptal", () => { iptal?.(); kapat(false); }, "ikincil");
    const t = dugme("Tamam", () => { if (tamam() !== false) kapat(true); }, "birincil");
    sag.append(i, t);
  } else p.querySelector(".p-alt").style.display = altSol ? "" : "none";
  p.kapat = kapat;
  setTimeout(() => p.querySelector("input:not([type=checkbox]):not([type=color])")?.focus(), 30);
  return p;
}

export function kapatHepsi() { document.querySelectorAll(".pencere-arka").forEach(e => e.remove()); }

export function dugme(yazi, f, sinif = "") {
  const b = document.createElement("button"); b.className = "p-dugme " + sinif; b.innerHTML = yazi; b.onclick = f; return b;
}

export function baslik(kutu, yazi) { const d = document.createElement("div"); d.className = "p-bolum"; d.textContent = yazi; kutu.appendChild(d); }

// Satır: etiket + denetimler
export function satir(kutu, etiket, ...denetimler) {
  const d = document.createElement("div"); d.className = "p-satir";
  const e = document.createElement("label"); e.innerHTML = etiket; d.appendChild(e);
  const s = document.createElement("div"); s.className = "p-denetim"; denetimler.filter(Boolean).forEach(x => s.appendChild(x)); d.appendChild(s);
  kutu.appendChild(d); return d;
}

export function onayKutusu(deger, degisti, etiket) {
  const l = document.createElement("label"); l.className = "p-onay";
  const i = document.createElement("input"); i.type = "checkbox"; i.checked = !!deger; i.onchange = () => degisti(i.checked);
  l.appendChild(i); if (etiket) l.append(" " + etiket);
  return l;
}

export function secim(secenekler, deger, degisti) {
  const s = document.createElement("select"); s.className = "p-secim";
  for (const [k, v] of secenekler) { const o = document.createElement("option"); o.value = k; o.textContent = v; s.appendChild(o); }
  s.value = deger; s.onchange = () => degisti(s.value);
  return s;
}

export function sayiGir(deger, degisti, { min, max, adim = 1, genislik = 80 } = {}) {
  const i = document.createElement("input"); i.type = "number"; i.className = "p-sayi"; i.value = deger;
  if (min != null) i.min = min; if (max != null) i.max = max; i.step = adim; i.style.width = genislik + "px";
  i.oninput = () => { const v = parseFloat(i.value); if (!isNaN(v)) degisti(v); };
  return i;
}

export function yaziGir(deger, degisti, { genislik = 200, yer = "" } = {}) {
  const i = document.createElement("input"); i.type = "text"; i.className = "p-yazi"; i.value = deger ?? ""; i.placeholder = yer; i.style.width = genislik + "px";
  i.oninput = () => degisti(i.value);
  return i;
}

// Renk + saydamlık seçici (TradingView'daki gibi kare düğme, tıklayınca palet)
const PALET = ["#ffffff", "#d1d4dc", "#b2b5be", "#9598a1", "#787b86", "#5d606b", "#434651", "#2a2e39", "#131722", "#000000",
  "#f23645", "#ff9800", "#ffeb3b", "#4caf50", "#089981", "#00bcd4", "#2962ff", "#673ab7", "#9c27b0", "#e91e63",
  "#fccbcd", "#ffe0b2", "#fff9c4", "#c8e6c9", "#ace5dc", "#b2ebf2", "#bbd9fb", "#d1c4e9", "#e1bee7", "#f8bbd0",
  "#f7525f", "#ffb74d", "#fff176", "#81c784", "#42bda8", "#4dd0e1", "#5b9cf6", "#9575cd", "#ba68c8", "#f06292",
  "#b22833", "#f57c00", "#fbc02d", "#388e3c", "#056656", "#0097a7", "#1848cc", "#512da8", "#7b1fa2", "#c2185b"];

export function hexRgba(hex, alfa = 1) {
  if (!hex) return `rgba(0,0,0,${alfa})`;
  if (hex.startsWith("rgba") || hex.startsWith("rgb")) return hex;
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alfa})`;
}
export function rgbaAyir(renk) {
  const m = String(renk).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (m) return { hex: "#" + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, "0")).join(""), alfa: m[4] != null ? +m[4] : 1 };
  return { hex: renk || "#000000", alfa: 1 };
}

export function renkSec(deger, degisti, { alfa = true } = {}) {
  const b = document.createElement("button"); b.className = "p-renk";
  const ic = document.createElement("span"); b.appendChild(ic);
  let { hex, alfa: a } = rgbaAyir(deger);
  const goster = () => { ic.style.background = hexRgba(hex, a); };
  goster();
  b.onclick = e => {
    e.stopPropagation();
    document.querySelector(".renk-palet")?.remove();
    const p = document.createElement("div"); p.className = "renk-palet";
    p.innerHTML = `<div class="rp-kareler"></div><div class="rp-alt"><input type="color" value="${hex}" title="Özel renk"><span>Saydamlık</span><input type="range" min="0" max="100" value="${Math.round(a * 100)}"><b>${Math.round(a * 100)}%</b></div>`;
    const kareler = p.querySelector(".rp-kareler");
    PALET.forEach(r => { const k = document.createElement("i"); k.style.background = r; k.onclick = () => { hex = r; p.querySelector("input[type=color]").value = r; bildir(); }; kareler.appendChild(k); });
    const bildir = () => { goster(); degisti(alfa ? (a >= 1 ? hex : hexRgba(hex, a)) : hex); };
    p.querySelector("input[type=color]").oninput = e2 => { hex = e2.target.value; bildir(); };
    const r = p.querySelector("input[type=range]");
    if (!alfa) { r.style.display = "none"; p.querySelector(".rp-alt span").style.display = "none"; p.querySelector(".rp-alt b").style.display = "none"; }
    r.oninput = () => { a = r.value / 100; p.querySelector(".rp-alt b").textContent = r.value + "%"; bildir(); };
    document.body.appendChild(p);
    const br = b.getBoundingClientRect();
    p.style.left = Math.min(br.left, innerWidth - p.offsetWidth - 8) + "px";
    p.style.top = (br.bottom + p.offsetHeight + 8 > innerHeight ? br.top - p.offsetHeight - 4 : br.bottom + 4) + "px";
    const kapa = () => { p.remove(); removeEventListener("mousedown", dis, true); removeEventListener("keydown", esc, true); };
    const dis = ev => { if (!p.contains(ev.target)) kapa(); };
    const esc = ev => { if (ev.key === "Escape" && p.isConnected) { ev.stopPropagation(); ev.preventDefault(); kapa(); } };  // Esc önce paleti kapatır (S19)
    setTimeout(() => addEventListener("mousedown", dis, true), 0);
    addEventListener("keydown", esc, true);
  };
  return b;
}

// Çizgi kalınlığı ve stili seçicileri
export function kalinlikSec(deger, degisti) {
  return secim([[1, "1 px"], [2, "2 px"], [3, "3 px"], [4, "4 px"]], deger, v => degisti(+v));
}
export function stilSec(deger, degisti) {
  return secim([["solid", "━━━ Düz"], ["dashed", "╍╍╍ Kesikli"], ["dotted", "┅┅┅ Noktalı"]], deger, degisti);
}

// Kısa bildirim
export function bildirim(yazi, sure = 2500) {
  let k = document.getElementById("bildirimler");
  if (!k) { k = document.createElement("div"); k.id = "bildirimler"; document.body.appendChild(k); }
  const d = document.createElement("div"); d.className = "bildirim"; d.innerHTML = yazi; k.appendChild(d);
  while (k.children.length > 4) k.firstElementChild.remove(); // hızlı tekrar oynatmada ekranı kaplamasın: en eskiler düşer
  setTimeout(() => d.remove(), sure);
  return d;
}

// Basit soru penceresi
export function sor(baslikYazi, varsayilan = "", { cokSatir = false } = {}) {
  return new Promise(coz => {
    let deger = varsayilan, bitti = false;
    pencere({
      baslik: baslikYazi, genislik: 420,
      icerik: k => {
        const i = document.createElement(cokSatir ? "textarea" : "input"); i.className = cokSatir ? "p-metin" : "p-yazi"; i.value = varsayilan;
        if (!cokSatir) i.style.width = "100%";
        i.oninput = () => (deger = i.value); k.appendChild(i);
        setTimeout(() => { i.focus(); i.select?.(); }, 30);
      },
      tamam: () => { bitti = true; coz(deger); },
      kapaninca: () => { if (!bitti) coz(null); },
    });
  });
}
