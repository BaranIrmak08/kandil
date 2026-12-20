// Sanal işlem raporları: istatistik (kartlar, bakiye/varlık eğrisi, kırılımlar), işlem günlüğü (not, etiket,
// grafik görüntüleri) ve CSV dışa aktarma. Hesaplar sunucuda (sunucu/sanal.py Motor.istatistik).
import { sayi, isaretli, kayit } from "./yardim.js";
import { ayarlar } from "./ayarlar.js";
import { bildirim, pencere } from "./pencere.js";

const kacis = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const renk = v => (v == null ? "" : v > 0 ? "yukari" : v < 0 ? "asagi" : "");
const para = (v, p = "") => (v == null ? "—" : sayi(v, 2) + (p ? " " + p : ""));
const isaretliPara = (v, p = "") => (v == null ? "—" : isaretli(v, 2, p ? " " + p : ""));
const tz = () => ayarlar.deger("saatDilimi") || "UTC";
const zaman = (ms, kisa = false) => new Date(ms).toLocaleString("tr-TR", { timeZone: tz(), day: "2-digit", month: "2-digit", year: kisa ? undefined : "2-digit", hour: "2-digit", minute: "2-digit" });
function sure(ms) {
  if (ms == null) return "—";
  const dk = Math.round(ms / 60000);
  if (dk < 60) return `${dk} dk`;
  if (dk < 1440) return `${Math.floor(dk / 60)} sa ${dk % 60} dk`;
  return `${Math.floor(dk / 1440)} g ${Math.floor((dk % 1440) / 60)} sa`;
}
const NEDEN = { elle: "Elle", sl: "Zarar kes", tp: "Kâr al", takip: "Takip eden stop", "stop out": "Stop out", "ters işlem": "Ters işlem", "ters çevir": "Ters çevir" };
const nedenAdi = n => NEDEN[n] || (/^tp\d+$/.test(n) ? `Kâr al ${n.slice(2)}` : n);

async function api(yol, yontem = "GET", govde) {
  const r = await fetch("/api/sanal" + yol, { method: yontem, headers: govde ? { "Content-Type": "application/json" } : {}, body: govde ? JSON.stringify(govde) : undefined });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.hata || "İşlem yapılamadı");
  return v;
}

// ---------- İstatistik ----------
export async function istatistikCiz(kutu, S) {
  const h = S.hesap; if (!h) return;
  const f = S.raporSuzgec ||= { etiket: "", sembol: "" };
  kutu.innerHTML = `<div class="sp-bos">Hesaplanıyor…</div>`;
  let ist;
  try {
    const q = new URLSearchParams({ hesap: h.id, tz: tz() });
    if (f.etiket) q.set("etiket", f.etiket === "(etiketsiz)" ? "" : f.etiket);
    if (f.sembol) q.set("sembol", f.sembol);
    ist = await api("/istatistik?" + q);
  } catch (e) { kutu.innerHTML = `<div class="sp-bos">⚠ ${kacis(e.message)}</div>`; return; }
  if (S.sekme !== "istatistik") return;
  const g = ist.genel, P = h.para;
  const secenekler = (liste, secili, bos) => `<option value="">${bos}</option>` + liste.map(x => `<option value="${kacis(x)}" ${x === secili ? "selected" : ""}>${kacis(x)}</option>`).join("");
  const tumEtiketler = (S._etiketler ||= new Set()); ist.kirilim.etiket.forEach(k => tumEtiketler.add(k.ad));
  const tumSemboller = (S._semboller ||= new Set()); ist.kirilim.sembol.forEach(k => tumSemboller.add(k.ad));
  const kart = (ad, deger, sinif = "", ipucu = "") => `<div class="ist-kart" title="${kacis(ipucu)}"><small>${ad}</small><b class="${sinif}">${deger}</b></div>`;
  const kf = g.karFaktoru == null ? (g.kazanan && !g.kaybeden ? "∞" : "—") : sayi(g.karFaktoru, 2);
  const dd = g.enBuyukDusus;
  kutu.innerHTML = `<div class="ist">
    <div class="ist-ust">
      <select class="p-secim ist-etiket">${secenekler([...tumEtiketler], f.etiket, "Bütün etiketler")}</select>
      <select class="p-secim ist-sembol">${secenekler([...tumSemboller], f.sembol, "Bütün semboller")}</select>
      <span class="soluk">Kısmi kapamalar pozisyon başına tek işlem sayılır. Gün ve seans: ${kacis(tz())} saatiyle, açılış anına göre.</span>
    </div>
    ${g.n ? "" : `<div class="sp-bos">Bu süzgeçte kapanmış işlem yok.</div>`}
    <div class="ist-kartlar">
      ${kart("Net K/Z", isaretliPara(g.net, P), renk(g.net))}
      ${kart("Getiri (hesap)", isaretli(g.getiri, 2, "%"), renk(g.getiri), "Bakiyenin başlangıca göre değişimi (süzgeçten bağımsız)")}
      ${kart("İşlem", `${g.n} <small>(${g.kazanan}K / ${g.kaybeden}Z / ${g.basabas}B)</small>`)}
      ${kart("Kazanma oranı", g.kazanmaOrani == null ? "—" : sayi(g.kazanmaOrani, 1) + "%")}
      ${kart("Kâr faktörü", kf, "", "Brüt kâr ÷ brüt zarar")}
      ${kart("Beklenen değer", isaretliPara(g.beklenen, P), renk(g.beklenen), "İşlem başına ortalama net")}
      ${kart("Ortalama R", g.ortR == null ? "—" : isaretli(g.ortR, 2, "R"), renk(g.ortR), `Zarar kesli ${g.rSayisi} işlemden; R = net ÷ ilk risk`)}
      ${kart("Toplam R", g.toplamR == null ? "—" : isaretli(g.toplamR, 2, "R"), renk(g.toplamR))}
      ${kart("En büyük düşüş", dd.para ? `${para(-dd.para)} <small>(${sayi(dd.yuzde, 2)}%)</small>` : "—", dd.para ? "asagi" : "", dd.bas ? `${zaman(dd.bas)} → ${zaman(dd.son)} (varlık eğrisi)` : "")}
      ${kart("Ort. kazanç / kayıp", `${isaretliPara(g.ortKazanc)} / ${isaretliPara(g.ortKayip)}`)}
      ${kart("En büyük kazanç / kayıp", `${isaretliPara(g.enBuyukKazanc)} / ${isaretliPara(g.enBuyukKayip)}`)}
      ${kart("En uzun seri", `${g.enUzunKazancSerisi} kazanç / ${g.enUzunKayipSerisi} kayıp`)}
      ${kart("Ortalama süre", sure(g.ortSure), "", `Kazananlarda ${sure(g.ortKazancSure)}, kaybedenlerde ${sure(g.ortKayipSure)}`)}
      ${kart("Komisyon / swap", `${para(-g.komisyon)} / ${isaretliPara(g.swap)}`)}
    </div>
    <div class="ist-egri"></div>
    <div class="ist-kirilimlar"></div>
  </div>`;
  kutu.querySelector(".ist-etiket").onchange = e => { f.etiket = e.target.value; istatistikCiz(kutu, S); };
  kutu.querySelector(".ist-sembol").onchange = e => { f.sembol = e.target.value; istatistikCiz(kutu, S); };
  egriCiz(kutu.querySelector(".ist-egri"), ist, P, S.hesap?.tur === "tekrar" ? S.hesap.tekrar?.zaman : Date.now()); // tekrar hesabında "şimdi" tekrarın saati
  const kir = kutu.querySelector(".ist-kirilimlar");
  for (const [anahtar, baslikAd] of [["sembol", "Sembol"], ["yon", "Yön"], ["etiket", "Etiket"], ["gun", "Gün"], ["seans", "Seans"]]) {
    const satirlar = ist.kirilim[anahtar];
    if (!satirlar.length) continue;
    kir.insertAdjacentHTML("beforeend", `<table class="sp-tablo ist-tablo"><thead><tr><th>${baslikAd}</th><th>İşlem</th><th>Kazanma</th><th>Net</th><th>Ort. R</th></tr></thead><tbody>${satirlar.map(k =>
      `<tr><td>${kacis(k.ad)}</td><td>${k.n}</td><td>${k.kazanmaOrani == null ? "—" : sayi(k.kazanmaOrani, 0) + "%"}</td><td class="${renk(k.net)}">${isaretliPara(k.net)}</td><td class="${renk(k.ortR)}">${k.ortR == null ? "—" : isaretli(k.ortR, 2, "R")}</td></tr>`).join("")}</tbody></table>`);
  }
}

// Bakiye (basamak) ve varlık eğrisi; en büyük düşüş bölgesi gölgeli
function egriCiz(kutu, ist, P, simdi = Date.now()) {
  const b = ist.egri.bakiye, v = ist.egri.varlik;
  if (b.length < 2 && v.length < 2) { kutu.innerHTML = `<div class="sp-bos soluk">Eğri için henüz yeterli veri yok.</div>`; return; }
  const W = 1000, H = 200, sol = 70, alt = 22;
  const hepsi = [...b, ...v];
  // Spread (...dizi) 150 bin noktada RangeError veriyordu: döngüyle (P16)
  let t0 = Infinity, t1 = simdi || -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [t, y] of hepsi) { if (t < t0) t0 = t; if (t > t1) t1 = t; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const enDusuk = y0, enYuksek = y1;
  if (y1 - y0 < 1e-9) { y0 -= 1; y1 += 1; }
  const pay = (y1 - y0) * 0.08; y0 -= pay; y1 += pay;
  const X = t => sol + (t - t0) / ((t1 - t0) || 1) * (W - sol - 8), Y = y => 6 + (1 - (y - y0) / (y1 - y0)) * (H - alt - 6);
  let bd = "";
  b.forEach(([t, y], i) => { bd += i ? ` H${X(t).toFixed(1)} V${Y(y).toFixed(1)}` : `M${X(t).toFixed(1)},${Y(y).toFixed(1)}`; });
  if (b.length) bd += ` H${X(t1).toFixed(1)}`;
  const vd = v.map(([t, y], i) => `${i ? "L" : "M"}${X(t).toFixed(1)},${Y(y).toFixed(1)}`).join(" ");
  const dd = ist.genel.enBuyukDusus;
  const ddBolge = dd.bas && dd.son ? `<rect x="${X(dd.bas)}" y="6" width="${Math.max(2, X(dd.son) - X(dd.bas))}" height="${H - alt - 6}" fill="rgba(242,54,69,0.12)"><title>En büyük düşüş: ${para(-dd.para, P)} (${sayi(dd.yuzde, 2)}%)</title></rect>` : "";
  const bas = ist.egri.baslangic;
  kutu.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="ist-svg">
    ${ddBolge}
    <line x1="${sol}" x2="${W - 8}" y1="${Y(bas)}" y2="${Y(bas)}" stroke="#787b86" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <path d="${bd}" fill="none" stroke="#2962ff" stroke-width="2" vector-effect="non-scaling-stroke"/>
    ${vd ? `<path d="${vd}" fill="none" stroke="#ff9800" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` : ""}
  </svg>
  <div class="ist-egri-yazi"><span><i style="background:#2962ff"></i>Bakiye</span>${v.length ? `<span><i style="background:#ff9800"></i>Varlık (açık pozisyonlarla)</span>` : ""}<span><i style="background:#787b86"></i>Başlangıç ${para(bas, P)}</span>
    <span class="soluk">${zaman(t0)} → ${zaman(t1)} · en düşük ${para(enDusuk)} · en yüksek ${para(enYuksek)}</span></div>`;
}

// ---------- Günlük ----------
export function gunlukCiz(kutu, S) {
  const d = S.durum, h = S.hesap; if (!d || !h) return;
  const oto = kayit.veri.sanalGorselOto !== false;
  kutu.innerHTML = `<div class="gunluk-ust"><label class="sp-secenek"><input type="checkbox" class="gunluk-oto" ${oto ? "checked" : ""}> Emir dolunca ve pozisyon kapanınca grafiğin görüntüsünü otomatik ekle</label>
    <span class="soluk">(o sembolün grafiği açıksa)</span></div><div class="gunluk-liste"></div>`;
  kutu.querySelector(".gunluk-oto").onchange = e => kayit.yaz({ sanalGorselOto: e.target.checked });
  const liste = kutu.querySelector(".gunluk-liste");
  if (!d.gecmis.length) { liste.innerHTML = `<div class="sp-bos">Henüz kapanmış işlem yok. Not ve etiket emir verirken de eklenebilir; burada sonradan düzenlenir.</div>`; return; }
  for (const i of d.gecmis.slice(0, 200)) {
    const el = document.createElement("div"); el.className = "gunluk-kart";
    const birim = i.spec?.kaynak === "mt5" ? "lot" : i.spec?.birim || "", ond = i.spec?.ondalik ?? 5;
    el.innerHTML = `<div class="gk-ust"><b>${kacis(i.sembol)}</b> <span class="${i.yon === "al" ? "yon-al" : "yon-sat"}">${i.yon === "al" ? "Alış" : "Satış"}</span> ${+i.miktar.toFixed(8)} ${birim}
        · ${sayi(i.giris, ond)} → ${sayi(i.cikis, ond)} · <span class="${renk(i.net)}">${isaretliPara(i.net, h.para)}</span>${i.R != null ? ` · <span class="${renk(i.R)}">${isaretli(i.R, 2, "R")}</span>` : ""}
        · ${nedenAdi(i.neden)}${i.cevrimdisi ? ' <span class="sp-etiket">çevrimdışı</span>' : ""}
        <span class="soluk gk-zaman">${zaman(i.acilis)} → ${zaman(i.kapanis)} (${sure(i.kapanis - i.acilis)})</span></div>
      <div class="gk-alanlar"><input class="p-yazi gk-etiket" placeholder="Etiket (ör. CRT)" value="${kacis(i.etiket)}"><textarea class="p-metin gk-not" placeholder="Not (isteğe bağlı): neden girdin, ne öğrendin?">${kacis(i.not)}</textarea></div>
      <div class="gk-gorseller">${(i.gorseller || []).map(g => `<img src="/sanal_goruntuler/${encodeURIComponent(g.dosya)}" title="${{ acilis: "Açılış", kapanis: "Kapanış", elle: "Elle eklendi" }[g.tur] || g.tur} · ${zaman(g.zaman)}" loading="lazy">`).join("")}
        <button class="p-dugme ikincil gk-ekle" title="Aktif grafiğin görüntüsünü bu işleme ekle">📷 Aktif grafiği ekle</button></div>`;
    let zz;
    const kaydet = () => { clearTimeout(zz); zz = setTimeout(() => api("/islem", "PUT", { id: i.id, etiket: el.querySelector(".gk-etiket").value, not: el.querySelector(".gk-not").value })
      .then(r => Object.assign(i, r.islem), e => bildirim("⚠ " + e.message, 5000)), 600); };
    el.querySelector(".gk-etiket").oninput = kaydet; el.querySelector(".gk-not").oninput = kaydet;
    el.querySelectorAll(".gk-gorseller img").forEach(img => (img.onclick = () => pencere({ baslik: kacis(img.title), genislik: Math.min(innerWidth - 40, 1400), icerik: k => { const b = document.createElement("img"); b.src = img.src; b.style.maxWidth = "100%"; k.appendChild(b); } })));
    el.querySelector(".gk-ekle").onclick = () => S.gorselYakala(i.id, "elle", null, true, i);
    liste.appendChild(el);
  }
}

// ---------- CSV (Excel Türkçe: noktalı virgül, ondalık virgül, UTF-8 BOM) ----------
export async function csvIndir(S) {
  const h = S.hesap; if (!h) return;
  let gecmis;
  try { gecmis = (await api("/gecmis?hesap=" + h.id)).gecmis; } catch (e) { bildirim("⚠ " + e.message, 5000); return; }
  if (!gecmis.length) { bildirim("Dışa aktarılacak işlem yok", 2500); return; }
  const t = ms => new Date(ms).toLocaleString("tr-TR", { timeZone: tz(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const s = (v, d) => (v == null || Number.isNaN(+v) ? "" : (+v).toFixed(d).replace(".", ","));
  const alan = v => { const x = String(v ?? ""); return /[;"\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const satirlar = [["Kapanış", "Açılış", "Sembol", "Yön", "Miktar", "Birim", "Giriş", "Çıkış", "Brüt K/Z", "Komisyon", "Swap", "Net K/Z", "R", "Kapanış nedeni", "Etiket", "Not", "Çevrimdışı", "Para birimi"]];
  for (const i of gecmis.slice().reverse()) {
    const ond = i.spec?.ondalik ?? 5;
    satirlar.push([t(i.kapanis), t(i.acilis), i.sembol, i.yon === "al" ? "Alış" : "Satış", s(i.miktar, 8).replace(/,?0+$/, ""), i.spec?.kaynak === "mt5" ? "lot" : i.spec?.birim || "",
      s(i.giris, ond), s(i.cikis, ond), s(i.kar, 2), s(-i.komisyon, 2), s(i.swap, 2), s(i.net, 2), s(i.R, 2), nedenAdi(i.neden), i.etiket || "", i.not || "", i.cevrimdisi ? "evet" : "", h.para]);
  }
  const metin = "﻿" + satirlar.map(r => r.map(alan).join(";")).join("\r\n");
  const ad = `sanal-islemler-${h.ad.replace(/[^\p{L}\p{N}_-]+/gu, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([metin], { type: "text/csv;charset=utf-8" })); a.download = ad;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  bildirim(`${gecmis.length} işlem dışa aktarıldı: ${ad}`, 3500);
}
