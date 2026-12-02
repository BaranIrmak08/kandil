// Denge hacmi (TradingView: "On Balance Volume")
export default {
  ad: "Denge hacmi (OBV)", kisa: "OBV", panel: "alt", kategori: "hacim", hassasiyet: 0,
  girdiler: {},
  hesap({ mum, ta, ciz }) { ciz.cizgi(ta.obv(mum.close, mum.volume), { ad: "OBV", renk: "#2962FF" }); },
};
