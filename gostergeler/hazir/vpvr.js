// Görünür aralık hacim profili (TradingView: "Volume Profile Visible Range")
export default {
  ad: "Görünür aralık hacim profili (VPVR)", kisa: "VPVR", panel: "ana", kategori: "hacim",
  girdiler: { satir: girdi.sayi(24, "Satır sayısı", { min: 4, max: 200 }), genislik: girdi.sayi(25, "Genişlik (%)", { min: 5, max: 100 }), degerAlani: girdi.sayi(70, "Değer alanı (%)", { min: 10, max: 100 }),
    konum: girdi.secim("sag", [["sag", "Sağ"], ["sol", "Sol"]], "Konum"), yukari: girdi.renk("rgba(41,98,255,0.15)", "Yukarı hacim"), asagi: girdi.renk("rgba(251,192,45,0.15)", "Aşağı hacim"),
    yukariDA: girdi.renk("rgba(41,98,255,0.4)", "Değer alanı yukarı"), asagiDA: girdi.renk("rgba(251,192,45,0.4)", "Değer alanı aşağı"), poc: girdi.renk("#F23645", "POC") },
  hesap({ g, mum, ciz }) {
    ciz.serbest((ctx, y) => {
      const i0 = y.gorunur.bas, i1 = y.gorunur.son; if (i1 <= i0) return;
      let yuk = -Infinity, dus = Infinity; for (let i = i0; i <= i1; i++) { yuk = Math.max(yuk, mum.high[i]); dus = Math.min(dus, mum.low[i]); }
      const n = Math.max(4, g.satir | 0), boy = (yuk - dus) / n || 1, u = Array(n).fill(0), d = Array(n).fill(0);
      for (let i = i0; i <= i1; i++) {
        const v = mum.volume[i] || 0, a = mum.high[i] - mum.low[i] || boy;
        for (let j = Math.max(0, Math.floor((mum.low[i] - dus) / boy)); j <= Math.min(n - 1, Math.floor((mum.high[i] - dus) / boy)); j++) {
          const lo = dus + j * boy; let ort = Math.max(0, Math.min(lo + boy, mum.high[i]) - Math.max(lo, mum.low[i]));
          if (!ort) { if (mum.high[i] !== mum.low[i]) continue; ort = a; }  // yedek yalnızca tek fiyatlı mumda; yoksa hacim iki kez sayılıyordu (R18)
          const pay = v * ort / a;
          if (mum.close[i] >= mum.open[i]) u[j] += pay; else d[j] += pay;
        }
      }
      const top = u.map((x, j) => x + d[j]), enb = Math.max(...top) || 1, poc = top.indexOf(enb);
      const hedef = top.reduce((x, z) => x + z, 0) * g.degerAlani / 100; let alt = poc, ust = poc, t2 = top[poc];
      while (t2 < hedef && (alt > 0 || ust < n - 1)) { const sa = alt > 0 ? top[alt - 1] : -1, su = ust < n - 1 ? top[ust + 1] : -1; if (su >= sa) t2 += top[++ust]; else t2 += top[--alt]; }
      const gen = y.genislik * g.genislik / 100;
      for (let j = 0; j < n; j++) {
        const ya = y.y(dus + (j + 1) * boy), yb = y.y(dus + j * boy), h = Math.max(1, yb - ya - 1), da = j >= alt && j <= ust;
        const wu = gen * u[j] / enb, wd = gen * d[j] / enb, x0 = g.konum === "sol" ? 0 : y.genislik - wu - wd;
        ctx.fillStyle = da ? g.yukariDA : g.yukari; ctx.fillRect(x0, ya, wu, h);
        ctx.fillStyle = da ? g.asagiDA : g.asagi; ctx.fillRect(x0 + wu, ya, wd, h);
      }
      const yp = y.y(dus + (poc + 0.5) * boy); ctx.strokeStyle = g.poc; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, yp); ctx.lineTo(y.genislik, yp); ctx.stroke();
    });
  },
};
