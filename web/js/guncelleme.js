// Güncelleme: program açılınca GitHub'daki son sürüme bakar; yeni sürüm varsa sorar (Güncelle / Sonra / Bu sürümü atla).
// "Sonra" denirse bir sonraki açılışta yine sorar; "atla" denen sürüm bir daha sorulmaz, ondan yeni bir sürüm çıkınca sorar.
// Kurulumu sunucu yapar (sunucu/guncelleyici.py); bu pencere sunucu yeni sürümle geri gelene kadar bekleyip sayfayı yeniler.
import { kayit } from "./yardim.js";
import { bildirim } from "./pencere.js";

const kacir = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Sürüm notlarındaki basit Markdown'ı (başlık, madde, kalın, kod, bağlantı) güvenli HTML'e çevir
function notlarHtml(md) {
  const satir = t => kacir(t)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, y, u) => `<a href="${u}" target="_blank" rel="noopener">${y}</a>`);
  let html = "", liste = false;
  for (const ham of String(md || "").split(/\r?\n/)) {
    const t = ham.trim();
    const madde = /^[-*] /.test(t);
    if (liste && !madde) { html += "</ul>"; liste = false; }
    if (!t || t === "---") continue;
    if (madde) { if (!liste) { html += "<ul>"; liste = true; } html += `<li>${satir(t.slice(2))}</li>`; }
    else if (/^#{1,6} /.test(t)) html += `<div class="gn-baslik">${satir(t.replace(/^#+ /, ""))}</div>`;
    else html += `<p>${satir(t)}</p>`;
  }
  return html + (liste ? "</ul>" : "");
}

async function bilgiAl(zorla) {
  const r = await fetch("/api/guncelleme" + (zorla ? "?zorla=1" : ""));
  return r.json();
}

// Açılışta (elle = false) ya da Ayarlar'daki düğmeden (elle = true)
export async function guncellemeDenetle({ elle = false } = {}) {
  let b;
  try { b = await bilgiAl(elle); } catch { if (elle) bildirim("Güncelleme denetlenemedi: sunucuya ulaşılamadı", 4000); return; }
  if (b.gelistirme) { if (elle) bildirim(`Geliştirme kopyası (git deposu): güncellemeyi git ile yap. Kurulu sürüm ${b.mevcut}`, 5000); return; }
  if (b.hata) { if (elle) bildirim(`⚠ ${b.hata}`, 5000); return; }
  if (!b.var) { if (elle) bildirim(`Kandil güncel (${b.mevcut})`, 3000); return; }
  if (!elle && kayit.veri.guncellemeAtla === b.son.surum) return;
  pencereAc(b);
}

function pencereAc(b) {
  if (document.querySelector(".guncelleme-arka")) return;
  const arka = document.createElement("div"); arka.className = "pencere-arka guncelleme-arka";
  arka.innerHTML = `<div class="pencere guncelleme" role="dialog" aria-modal="true" aria-labelledby="gn-baslik">
    <div class="p-ust"><img src="logo.svg" width="28" height="28" alt=""><span id="gn-baslik">Yeni sürüm: Kandil ${kacir(b.son.surum)}</span></div>
    <div class="p-govde">
      <div class="gn-ozet">Kurulu sürüm <b>${kacir(b.mevcut)}</b>. Güncelleme çizimlerine, ayarlarına, alarmlarına, sanal hesaplarına ve kendi göstergelerine dokunmaz.</div>
      <div class="gn-notlar">${notlarHtml(b.son.notlar) || "<p>Sürüm notu yok.</p>"}</div>
      <div class="gn-durum" hidden></div>
    </div>
    <div class="p-alt">
      <button class="p-dugme ikincil gn-atla" title="Bu sürüm bir daha sorulmaz; daha yeni bir sürüm çıkınca yine sorar">Bu sürümü atla</button>
      <div class="p-alt-sag"><button class="p-dugme ikincil gn-sonra" title="Program bir sonraki açılışta yine sorar">Sonra</button><button class="p-dugme mavi gn-guncelle">Şimdi güncelle</button></div>
    </div></div>`;
  document.body.appendChild(arka);
  const kapat = () => { document.removeEventListener("keydown", tus, true); arka.remove(); };
  let suruyor = false;
  const tus = e => {
    if (!arka.contains(e.target) || e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === "Escape" && !suruyor) kapat(); }
    else e.stopPropagation();
  };
  document.addEventListener("keydown", tus, true);
  const $ = s => arka.querySelector(s), durum = $(".gn-durum");
  const yaz = (t, hata) => { durum.hidden = false; durum.className = "gn-durum" + (hata ? " hata" : ""); durum.textContent = t; };
  $(".gn-sonra").onclick = kapat;
  $(".gn-atla").onclick = () => { kayit.yaz({ guncellemeAtla: b.son.surum }); kapat(); bildirim(`${b.son.surum} atlandı. Ayarlar › Güncelleme'den istediğin zaman kurabilirsin`, 4000); };
  $(".gn-guncelle").onclick = async () => {
    suruyor = true;
    arka.querySelectorAll("button").forEach(x => (x.disabled = true));
    yaz("İndiriliyor ve kuruluyor… Bu birkaç saniye sürer, pencereyi kapatma.");
    let s;
    try { s = await (await fetch("/api/guncelleme", { method: "POST" })).json(); }
    catch { s = { hata: "Sunucuya ulaşılamadı." }; }
    if (!s.tamam) {
      yaz(`Güncellenemedi: ${s.hata || "bilinmeyen hata"}. Program olduğu gibi duruyor.`, true);
      suruyor = false; arka.querySelectorAll("button").forEach(x => (x.disabled = false)); return;
    }
    yaz(`Kuruldu (${s.degisen} dosya değişti, ${s.eklenen} yeni). Kandil yeniden başlatılıyor…`);
    // Sunucu kapanıp yeni sürümle açılınca sayfayı yenile
    const bas = Date.now();
    const bekle = async () => {
      try {
        const r = await fetch("/api/guncelleme?yerel=1", { cache: "no-store" });
        if (r.ok && (await r.json()).mevcut === (s.surum || b.son.surum)) { location.reload(); return; }  // pencere açıkken daha yeni sürüm çıkmış olabilir (P18)
      } catch {}
      if (Date.now() - bas > 120000) {
        yaz("Kandil yeniden açılamadı. Pencereyi kapatıp Kandil'i masaüstündeki kısayoldan (baslat.vbs) yeniden aç. Sorun sürerse eski dosyalar veri/guncelleme klasöründe.", true);
        return;
      }
      setTimeout(bekle, 1000);
    };
    setTimeout(bekle, 1500);
  };
}

// Ayarlar penceresi için: kurulu sürüm (internete gitmez)
export async function kuruluSurum() {
  try { return (await (await fetch("/api/guncelleme?yerel=1")).json()).mevcut; } catch { return "?"; }
}
