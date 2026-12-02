// Harika osilatör (TradingView: "Awesome Oscillator")
export default {
  ad: "Harika osilatör (AO)", kisa: "AO", panel: "alt", kategori: "osilator", hassasiyet: "fiyat",
  girdiler: {},
  hesap({ mum, ta, ciz }) {
    const a = ta.sma(mum.hl2, 5), b = ta.sma(mum.hl2, 34), ao = a.map((x, i) => x - b[i]);
    ciz.cizgi(ao, { ad: "AO", stil: "sutun", renk: ao.map((v, i) => (i > 0 && v - ao[i - 1] <= 0 ? "#F44336" : "#009688")) });
  },
};
