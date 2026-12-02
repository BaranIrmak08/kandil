# Üçüncü taraf yazılımlar

Kandil aşağıdaki açık kaynak kütüphaneleri kullanır. Tarayıcıda çalışanlar `web/kutuphane/` klasöründe, lisans dosyalarıyla birlikte değiştirilmeden durur. Python paketleri depoya konmaz; `requirements.txt` ile kullanıcının bilgisayarına kurulur.

## Programla birlikte gelenler (`web/kutuphane/`)

| Kütüphane | Sürüm | Lisans | Ne için | Lisans dosyası |
|---|---|---|---|---|
| [KLineChart](https://github.com/klinecharts/KLineChart) | 10.0.4 | Apache-2.0 | Grafik çizimi | `web/kutuphane/LICENSE-klinecharts.txt` |
| [CodeMirror](https://codemirror.net/5/) | 5.65.16 | MIT | Gösterge editörü | `web/kutuphane/codemirror/LICENSE.txt` |
| [PineTS](https://github.com/LuxAlgo/PineTS) (LuxAlgo) | 0.13.1 | AGPL-3.0 | Pine Script kodlarını çalıştırma | `web/kutuphane/pinets/LICENSE` |

PineTS AGPL-3.0 lisanslı olduğu için Kandil'in tamamı da AGPL-3.0 ile dağıtılır (`LICENSE`).

## Kullanıcının kurduğu Python paketleri (`requirements.txt`)

| Paket | Lisans | Ne için |
|---|---|---|
| [aiohttp](https://github.com/aio-libs/aiohttp) | Apache-2.0 | Yerel sunucu ve Binance bağlantısı |
| [NumPy](https://numpy.org/) | BSD-3-Clause | Order flow için işlem akışını bellekte tutma |
| [psutil](https://github.com/giampaolo/psutil) | BSD-3-Clause | MT5 terminalini bulma |
| [tzdata](https://github.com/python/tzdata) | Apache-2.0 | Saat dilimleri (Windows'ta) |
| [MetaTrader5](https://pypi.org/project/MetaTrader5/) (MetaQuotes) | MetaQuotes'un koşulları | MT5 terminalinden veri okuma (isteğe bağlı) |

## Veri kaynakları

Kandil hiçbir fiyat verisi içermez ve dağıtmaz. Veriyi her kullanıcı kendi bilgisayarından, kendi bağlantısıyla çeker:

- **Binance:** herkese açık piyasa verisi servisleri (anahtar gerekmez). [Binance Kullanım Koşulları](https://www.binance.com/en/terms) geçerlidir.
- **MetaTrader 5:** kullanıcının kendi kurumundaki (demo ya da gerçek) hesabı. O kurumun koşulları geçerlidir.

## Markalar

TradingView, Pine Script, MetaTrader, MetaQuotes ve Binance, sahiplerinin markalarıdır. Kandil bu şirketlerin hiçbiriyle bağlantılı değildir; onlar tarafından desteklenmez ya da onaylanmaz. Adlar yalnızca uyumluluğu anlatmak için geçer.
