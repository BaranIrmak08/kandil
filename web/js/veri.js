// Sunucuyla konuşma: sembol listesi, arama, mumlar, canlı fiyatlar.

const dinleyiciler = {};
export function dinle(olay, f) { (dinleyiciler[olay] ||= []).push(f); }
function yay(olay, veri) { (dinleyiciler[olay] || []).forEach(f => { try { f(veri); } catch (e) { console.error(olay, e); } }); }

export async function semboller() {
  const r = await fetch("/api/semboller");
  return r.json();
}

export async function ara(q, tur = "") {
  const r = await fetch("/api/ara?" + new URLSearchParams({ q, tur }));
  return r.json();
}

export async function tanimEkle(t) {
  const r = await fetch("/api/tanim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(t) });
  return r.json();
}

export async function listeAyarla(liste, yeni = []) {
  await fetch("/api/liste", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ liste, yeni }) });
}

const onbellek = new Map(); // aynı isteği aynı anda iki grafik yaparsa tek sefer çek
export async function mumlar(s, tf, bitisMs, n = 1000) {
  const q = new URLSearchParams({ s, tf, n });
  if (bitisMs) q.set("bitis", Math.floor(bitisMs / 1000));
  const anahtar = q.toString();
  if (onbellek.has(anahtar)) return onbellek.get(anahtar);
  const is = (async () => {
    const r = await fetch("/api/mumlar?" + q);
    const v = await r.json();
    if (!r.ok) throw new Error(v.hata || "veri alınamadı");
    return v;
  })();
  onbellek.set(anahtar, is);
  setTimeout(() => onbellek.delete(anahtar), 1500);
  return is;
}

let ws = null, izlenen = [], bekleme = 1000;
export function izle(liste) {
  izlenen = liste;
  if (ws?.readyState === 1) ws.send(JSON.stringify({ tip: "izle", semboller: liste }));
}

export function baglan() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => { bekleme = 1000; yay("baglanti", true); izle(izlenen); };
  ws.onclose = () => { yay("baglanti", false); setTimeout(baglan, bekleme); bekleme = Math.min(bekleme * 2, 15000); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    yay(m.tip, m);
  };
}
