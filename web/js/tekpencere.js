// Aynı anda tek etkin pencere (Q18). Sunucu ayarları üst düzeyde birleştiriyor; iki pencere açıkken son kaydeden
// ötekinin çizimlerini ve alarmlarını siliyordu, alarmlar da iki kez çalıyordu. Yeni açılan pencere etkin olur,
// eskisi durur: kayıt yapmaz, alarm çalmaz, önünde "Bu pencereyi kullan" düğmesi olan bir perde durur.
import { kayit } from "./yardim.js";

export function tekPencere() {
  if (!("BroadcastChannel" in window)) return;
  const kanal = new BroadcastChannel("kandil-pencere");
  const ben = Math.random().toString(36).slice(2);
  kanal.onmessage = e => { if (e.data?.tur === "yeni" && e.data.id !== ben) durdur(); };
  kanal.postMessage({ tur: "yeni", id: ben });
}

function durdur() {
  if (kayit.pasif) return;
  kayit.pasif = true;
  const d = document.createElement("div"); d.className = "pasif-perde";
  d.innerHTML = `<div class="pasif-kutu"><b>Kandil başka bir pencerede açıldı</b>
    <p>İki pencere birbirinin çizimlerini ve ayarlarını ezmesin diye bu pencere durduruldu. Buradaki değişiklikler kaydedilmez, alarmlar burada çalmaz.</p>
    <button class="p-dugme birincil">Bu pencereyi kullan</button></div>`;
  // Yeniden yüklenen pencere en güncel kaydı okur ve kendini duyurur; öteki pencere bu kez durur
  d.querySelector("button").onclick = () => location.reload();
  document.body.appendChild(d);
}
