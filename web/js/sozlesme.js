// İlk açılışta kullanım koşulları ve sorumluluk reddi. Kabul edilince veri/durum.json'a yazılır, bir daha çıkmaz.
// Metin değişirse SURUM artırılır: herkes yeni metni bir kez daha görür ve onaylar.
import { kayit } from "./yardim.js";

export const SURUM = 1;

const METIN = `
<p>Kandil'i kullanmadan önce lütfen aşağıdakileri oku.</p>
<ol>
  <li><b>Yatırım tavsiyesi değildir.</b> Programdaki hiçbir grafik, gösterge, sinyal, alarm, istatistik ya da sanal işlem sonucu yatırım tavsiyesi, al-sat önerisi veya kazanç vaadi değildir.</li>
  <li><b>Garanti yoktur.</b> Kandil ücretsiz ve açık kaynaklı bir yazılımdır (AGPL-3.0 lisansı) ve olduğu gibi sunulur. Doğru, kesintisiz ya da hatasız çalışacağı garanti edilmez. Veriler hatalı, eksik ya da gecikmeli olabilir.</li>
  <li><b>Sanal işlem gerçek değildir.</b> Sanal işlem ve tekrar oynatma sonuçları gerçek piyasa sonuçlarını göstermez. Geçmiş performans geleceğin göstergesi değildir.</li>
  <li><b>Hiçbir kurumla bağlantımız yoktur.</b> Kandil; Binance, MetaQuotes (MetaTrader), TradingView (Pine Script) ya da başka herhangi bir şirketle bağlantılı değildir. Bu şirketlerle hiçbir anlaşması ya da ortaklığı yoktur; onlar tarafından desteklenmez ya da onaylanmaz. Adlar yalnızca uyumluluğu anlatmak için geçer.</li>
  <li><b>Veri kaynaklarının koşulları sana aittir.</b> Veriler senin bilgisayarından, senin bağlantınla çekilir. Binance'in ve kullandığın MetaTrader 5 kurumunun kullanım koşullarına uymak senin sorumluluğundadır.</li>
  <li><b>Bütün sorumluluk sana aittir.</b> Kandil gerçek emir göndermez. Ama programı kullanarak verdiğin her kararın ve sonuçlarının sorumluluğu tamamen sana aittir. Geliştiriciler ve katkıcılar, programın kullanımından ya da kullanılamamasından doğan hiçbir doğrudan veya dolaylı zarardan, para kaybından ya da başka bir sonuçtan sorumlu tutulamaz.</li>
</ol>`;

// Kabul edilmişse hemen döner; edilmemişse pencere kapanmadan (kabul edilene kadar) bekler.
export function sozlesmeDenetle() {
  if ((kayit.veri.sozlesme?.surum || 0) >= SURUM) return Promise.resolve();
  return new Promise(coz => {
    const arka = document.createElement("div"); arka.className = "pencere-arka sozlesme-arka";
    arka.innerHTML = `<div class="pencere sozlesme" role="dialog" aria-modal="true" aria-labelledby="sozlesme-baslik">
      <div class="p-ust"><img src="logo.svg" width="28" height="28" alt=""><span id="sozlesme-baslik">Kullanım koşulları ve sorumluluk reddi</span></div>
      <div class="p-govde sozlesme-metin">${METIN}</div>
      <div class="p-alt">
        <label class="sozlesme-onay"><input type="checkbox"> Okudum, anladım ve kabul ediyorum.</label>
        <div class="p-alt-sag"><button class="p-dugme ikincil sozlesme-red">Kabul etmiyorum</button><button class="p-dugme birincil sozlesme-kabul" disabled>Kabul et ve devam et</button></div>
      </div></div>`;
    document.body.appendChild(arka);
    const kutu = arka.querySelector(".sozlesme-onay input"), kabul = arka.querySelector(".sozlesme-kabul");
    kutu.onchange = () => (kabul.disabled = !kutu.checked);
    // Kapatma yok: dışarı tıklama ve Esc pencereyi kapatmaz, grafik kısayolları arkada çalışmaz
    const tus = e => {
      if (e.key === "Escape" || !arka.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
      else e.stopPropagation();
    };
    document.addEventListener("keydown", tus, true);
    setTimeout(() => kutu.focus(), 30);
    arka.querySelector(".sozlesme-red").onclick = () => {
      arka.querySelector(".sozlesme-metin").insertAdjacentHTML("beforeend",
        `<p class="sozlesme-uyari">Kandil bu koşullar kabul edilmeden kullanılamaz. Kullanmak istemiyorsan pencereyi kapatabilirsin; programı bilgisayarından silmek için klasörünü silmen yeterli.</p>`);
      arka.querySelector(".sozlesme-red").disabled = true;
    };
    kabul.onclick = async () => {
      if (!kutu.checked) return;
      const k = { surum: SURUM, zaman: Date.now() };
      kayit.veri.sozlesme = k;
      try { await fetch("/api/durum", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sozlesme: k }) }); } catch {}
      document.removeEventListener("keydown", tus, true);
      arka.remove();
      coz();
    };
  });
}
