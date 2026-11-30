# Kabuk performans analizi — kök neden raporu (ProBook ölçümü, 24.10.2026)

Kapsam: salt okuma. Kod: `masaustu-f0-072/` (0.7.2) ve `masaustu-f0/` (0.7.1; ölçülen sürüm).
Satır atıfları 24.10 okuma anındandır. `depo.js` başka bir ajanda değişiyor; o dosyanın satırları kayabilir.
Yeni ölçüm yapılmadı. Sayı verirken kaynak dosya yazıldı. "Öngörü" = ölçülmedi, hesapla çıkarıldı.

## 0. Özet tablo

| # | Soru | Kök neden | En küçük düzeltme | Beklenen kazanç | Güven |
|---|---|---|---|---|---|
| 1a | Küçük dosya 1,2 sn | Süre dosyadan gelmiyor. Aynı ms'de başlayan 25–45 isteğin kuyruğu. Tipik küçük dosya 190–300 ms. Gecikme `yakala()` içinde. Kuyruğun yeri (ağ yığını mı, ana süreç mi) ölçülmedi. | `agIstegi`'ye öncelik ver (`priority`); `session.preconnect`; `yakala`'ya 4 zaman damgası ekle | Bilinmiyor. Zaman damgaları nedeni kesinleştirir | Olgu: emin. Neden: **varsayım** |
| 1b | (aynı) Çerçeve dosyaları ağdan geliyor | İlk açılışta 66 istek ağa gidiyor. Depodan gelince aynı akış 1,9 sn kısalıyor. | Çerçeveyi önceden depoya al; hash adlı dosyaları set/kitap bağımsız tek kayıtta tut | M3 kablolu 5,57 → ≈3,7 sn. Ağ baytı 6,9 → ≈1,9 MB | Fark: emin (ölçülen). Kazanç: öngörü |
| 1c | (aynı) `dinamik` istekler ağ-önce | `istekTuru` html/json/xml/slash için ağ-önce (`depo.js:34`, `main.js:283`). 10 Mbit/s'te bu istekler okuyucunun önyükleme trafiğinin arkasında bekliyor. | Hazır sette depo-önce + arka planda doğrula. Hazır olmayan sette 60 sn TTL | M4b IPC çevrimiçi 4,30 → ≈3,3 (−1,0 sn). M5b 10 Mbit/s 10,4 → ≈4 sn | Neden: emin. Kazanç: öngörü |
| 2a | İlk sayfa 4,3 MB | Çerçeve ≈5,3 MB, içerik ≈1,9 MB (çözülmüş bayt). Sayfa PNG 1,46 MB. `pages2x` yok, WebP yok. En büyük çerçeve dosyaları: main.js 936 KB, 43e23 811 KB, abstract-5.jpg 1,26 MB, ButtonCollab.svg 622 KB. | Çerçeveyi önceden al (1b). `abstract-5.jpg` ve `ButtonCollab.svg` okuyucu derlemesinde küçült | 2 Mbit/s: inen ≈1,9 MB → kuramsal 7,7 sn (eşik 15) | Bayt: emin. Süre: öngörü |
| 2b | (aynı) Sayfa iki kez iniyor ve iki kez saklanıyor | Aynı sayfa iki adresle istenir: `bookN/pages/N.png` (okuyucu tuvali) ve `/Uploads/WebDijitapDosyalar/<id>/pages/N.png` (önyükleme betiği, set sayfası ön-ısıtıcısı). Depo adrese göre anahtarlar. | `Uploads/…` adresini `bookN/…` anahtarına eşle (set `settings.json` assetId haritası) | 7 depoda 174 çift = 147 MB fazla disk. İndirilmiş kitapta arka plan trafiği ≈0 | emin |
| 3 | Atlama okuyucuyu yeniden yüklüyor | Kabuk atlamayı yapmıyor. M5b'yi ölçüm sürücüsü `Page.navigate` ile yaptı. Kabukta `defaultPageNo` yalnız `sayfayiYenile` (`main.js:415`). Okuyucuda dışa açık "sayfaya git" yok (`gitSayfa` yok). Süre = yükleyici 1,3 sn + karşılama 1,5 sn + tuval. | Kitap açıkken küçük resim düğmesini `executeJavaScript` ile tıkla (M5a yolu). Kalıcı: okuyucuya `window.__bkGit(n)` | M5b 3,35 → M5a 0,78 sn (kablolu). 10 Mbit/s: 10,4 → ≈1,5–4 | Mekanizma: emin. Kazanç: öngörü |
| 4a | Karşılama turu 1,2 sn | Okuyucu paketinde sabit `setTimeout(…,1500)`; logo `onLoad` sonrası başlar. `AppConfig`'de anahtar yok. 20 koşunun 20'sinde görünür − yükleyici bitti ≥ 1,98 sn. | Kabuk, `icerik` görünümünde `setTimeout(…,1500)` çağrısını (gövde `.LOADED` içeriyorsa) 250 ms yapar | M4 3,34 → ≈2,2–2,3 sn. M5b 3,3 → ≈1,9–2,3 sn | Neden: emin. Kazanç: öngörü |
| 4b | Açılış turu (react-joyride) | `localStorage.STORAGE_APP_TOUR` = `{"completed":true}` ise tur açılmaz (okuyucu `open: !completed`). | İlk belgeden önce bu anahtarı yaz (`icerik` için preload) | Boşta CPU %27 → %13,5 (ölçülen: `tur-1`) | emin (ölçülen) |
| 5a | CPU %71 (30 sn) | 30 sn penceresi M5b yeniden yüklemesinin hemen ardından başlıyor. İçinde okuyucunun tüm kitabı (248 sayfa) 3 eşzamanlı çekmesi var. Her dosya kabuk işleyicisinden geçiyor (ana %23, ağ servisi %12, renderer %31, gpu %5). `__pageCache` okuyucuda hiç okunmuyor. | 2b'deki eşleme + `Uploads/…` istekleri için düşük öncelik ve en çok 1 eşzamanlı | Ana süreç CPU'su ≈0'a iner (depo isabeti). Renderer blob yükü düşer | Dağılım: emin. Pay ayrımı: varsayım |
| 5b | SHA ve düşük donanım kipi | SHA-256 ana süreçte senkron (`depo.js:214`), kimse karşılaştırmıyor. Maliyet küçük (tahmin ≈%3 CPU). ProBook 4 mantıksal çekirdek; "düşük" eşiği ≤2 çekirdek → ProBook "normal" kalıyor (6 eşzamanlı). | `DUSUK_CEKIRDEK` 2 → 4; `kitapAcikkenYavasla` düşük kipte açık; SHA'yı manifest gelene kadar atla | Küçük. İndirme 26 sn'de bitiyor, sorun yok | Varsayım |
| 6 | Aynı sınıf anahtar hataları | 6 bulgu (bölüm 7): çift yazım, büyük/küçük harf, sürüm belirteçli sorgu, kalıcı statik yetki sonucu, olumsuz yanıt saklanmıyor, zaman damgalı sorgu. | Bölüm 7 tablosu | Çevrimdışı tutarlılık, disk | emin (7 depo, 1960 kayıt) |

## 1. Veri sınırı (önce oku)

- Yerel `ham-*.jsonl` dosyaları toplu özettir. Her koşuda yalnız en uzun 5 (CDP) ve 5 (ana süreç) istek vardır. İsteklerin tam zaman çizelgesi ProBook'ta kaldı: `~/testler/perf-2410/veri-<etiket>/f0-olcum.jsonl`.
- ProBook'a erişim denendi: `etap.local` çözülmüyor, `192.168.1.55` ve `.241` zaman aşımı (bu Mac başka ağda). Dosyalar alınamadı.
- Bu yüzden iki vekil veri kullanıldı:
  - Mac günlüğü `f0-ui-veri/f0-olcum.jsonl` (20.10, aynı set `o6kov`, aynı kitap 72380, aynı okuyucu paketi `1478d1f68940d2fdb30a.main.js` = 936 237 bayt). 264 istek, tam çizelge.
  - ProBook günlüğü `kutuphane-070/sf425-probook/veri/f0-olcum.jsonl` (21.10, 0.7.0, set indirme, 554 ağ isteği).
- Vekil veriyle çıkan her sonuç "vekil" diye işaretlendi.
- Bayt sütunları çözülmüş bayttır: `main.js:135-141` Chromium'un açtığı gövdeyi toplar. CDP `bayt:0` (`ham-m3-1.jsonl` `agEnUzun`) olduğundan hat baytı ölçülmedi. JS, SVG, XML için hat baytı daha küçüktür (varsayım: CDN sıkıştırır).

## 2. Soru 1 — Küçük dosya 1,2 sn

### Kanıt (olgu)

| Bulgu | Sayı | Kaynak |
|---|---|---|
| Süre boyuta bağlı değil | main.css 11 KB: 1076 ms. main.js 936 KB: 1157 ms. threepoint.png 401 B: 1211 ms | `sonuc/analiz.md` "En uzun 5 istek" (m3-1, m3-2) |
| Gecikme `yakala()` içinde | CDP süresi 1359 ms, ana süreç `ms` 1345 ms (ButtonPreview.svg). İstek, CDP'den 12 ms sonra işleyiciye girmiş (başlangıç 3427 → 3439) | `ham-m3-1.jsonl` `agEnUzun` + `anaSurecEnUzun` |
| Tipik gecikme küçük | M3 ortalaması 232–315 ms/istek. SVG ortalaması 279–417 ms; yalnız tepe 1,0–1,35 sn | `bayt-ozet.jsonl` (`kova`, `istekSureToplamSn`) |
| Sakin indirmede de ≈220 ms | ProBook set indirme: 554 istek, küçük dosya medyanı 220 ms, p90 359 ms (6 eşzamanlı) | vekil: sf425 günlüğü |
| Eşzamanlılıkla hafif artış | 0 eşzamanlı 182 ms; 10 eşzamanlı ≈240 ms; 25 eşzamanlı ≈300 ms (≈ +5 ms/istek) | vekil: sf425 günlüğü |
| Tepe aynı isimler | ButtonMarker, ButtonHome, threepoint.png, ButtonDualPage: 1275–1355 ms. 24.10 koşularının tepe listesiyle aynı simgeler | vekil: sf425 günlüğü |
| Dalga biçimi | Mac: 34 istek 116 ms içinde başladı. 30'u ≤0,35 sn bitti. 4'ü 1,72–1,84 sn bitti (ButtonMenu, ArrowDown, Pin, Preview) | vekil: Mac günlüğü, 13.44 sn dalgası |
| Ortak bitiş anı | Mac ilk dalga: BookContent.xml (1289 ms), images.js (1100), ikinci index.html (940) 10.64–10.68 sn'de birlikte bitti (40 ms içinde) | vekil: Mac günlüğü |
| Depo yolu hızlı | Aynı pencerede depodan gelen dosyalar 9–70 ms (`depo/png` 9/60/69 ms; `m3-2m-3` 41 depo isteği ort. 29,7 ms) | `bayt-ozet.jsonl` |
| Hat yeterli | 139 Mbit/s. 6,9 MB = 0,4 sn. Tek yönlü gecikme 1,25 ms. `curl` ilk bayt: TLS sonrası 60–140 ms | `ortam-genel.txt` |

Sonuç: "400 baytlık dosya 1,2 sn" doğru ama yanıltıcı. Bu, dalganın son istekleridir. Aynı ms'de 25–45 istek başlayınca son istekler ≈1,3 sn bekler.

### Kodda ne var (hangisi süreyi yiyor)

| Aday | Kod | Karar |
|---|---|---|
| `protocol.handle` yolu | `ses.protocol.handle('https', yakala)` `main.js:2457`; `yakala` `main.js:265-315` | Her https isteği ana süreçten geçer. Sınırsız eşzamanlılık |
| Her istekte SHA | `depo.yaz` `depo.js:214` (senkron, ana iş parçacığı) | Maliyeti küçük. 1,4 MB ≈ 6 ms (tahmin). 1 sn'yi açıklamaz |
| `net.fetch` keep-alive | Statik/dinamik yol `net.fetch` kullanmıyor. `net.request` kullanıyor (`main.js:124`). `net.fetch` yalnız katalog, raf kapağı, kabuk güncellemesi | Soru geçersiz. Bağlantı yeniden kullanımı Chromium'da otomatik |
| `net.request` önceliği | Electron 44.7.2 `electron.d.ts:21227`: `priority` varsayılan **`idle`**; `priorityIncremental` varsayılan `true`. `main.js` hiçbirini ayarlamıyor (`grep priority\|preconnect main.js` boş) | **En güçlü şüpheli.** Belgeyle kanıtlı varsayılan; etkisi ölçülmedi |
| Tek uçuş kilidi | `ucus.js:11-22`. Yalnız aynı `href` birleşir. Farklı dosyaları sıraya dizmez. 0.7.1'de yok (ölçülen sürüm) | Gecikme kaynağı değil. 0.7.1'de aynı URL iki kez iner |
| Eşzamanlılık sınırı | `yakala`'da yok. Yalnız indirici `havuz` (6; `ucus.js:37-54`) ve `arkaPlanaAl` (2; `main.js:250-263`) | Okuyucu dalgası sınırsız |
| Depo okuma | `depo.oku` async `fsp` (`depo.js:170`). Senkron değil. İstek başına ≈12 libuv işlemi (okuma 2, yazma 5, akış, `olc` appendFile 3) | libuv havuzu 4 iş parçacığı (varsayım: darboğaz mı bilinmiyor) |
| Kuyruk | JS tarafında yok | — |
| Ağ-önce `dinamik` | `main.js:283`: `kayit && (tur==='statik' \|\| AG_YOK)`. `dinamik` çevrimiçiyken hep ağa gider | Tablo satırı 1c. M4b'de +1,0 sn (`ipc2on` 4,30 ↔ `ipc2off` 3,34) |
| Yazıp sonra yanıt | 0.7.2 `getirVeSakla` (`main.js:175-238`): gövde tam iner → diske yazılır → diskten okunup yanıtlanır. 0.7.1: gövde tam iner → yazılır → bellekten yanıt | İlk bayt gövdenin tamamı ve yazma bitince çıkar. Büyük dosyada gecikir, küçük dosyada etkisi küçük |

### Aday nedenler (sıralı)

1. **Önceliksiz fan-out.** 30–45 `net.request` aynı anda `idle` önceliğiyle çıkıyor. Chromium ağ yığını bunları sıraya koyabilir. Kanıt dolaylı: dalga biçimi, boyuttan bağımsızlık.
2. **Bağlantı kurma ya da yeniden iletim (≈1 sn).** Gecikme farkı ≈1,0 sn sabit (ProBook 0,9–1,15; Mac 0,94–1,29). 1 sn, TCP ilk yeniden iletim süresiyle uyumlu. Kanıt dolaylı.
3. **Ana süreç olay döngüsü tıkanması.** Mac'teki ortak bitiş anı bunu düşündürür. ProBook'ta o penceredeki ana süreç CPU'su ölçülmedi.

Üçünü ayıran tek ölçüm: `yakala`/`agIstegi` içine 4 zaman damgası (giriş, `response` olayı, `end` olayı, `depo.yaz` bitişi) ve aynı koşuda `ss -tn state syn-sent`. Ölçüm yapılmadı (kural).

### Düzeltme (nedenden bağımsız çalışanlar)

1. Çerçeveyi ağdan çıkar (bölüm 3). Dalga yoksa kuyruk yok.
2. `agIstegi(href, başlıklar, öncelik)`: görüntü isteği (`bookN/pages/…`, çerçeve) `priority:'highest'`; `Uploads/…` istekleri `'lowest'`.
3. `session.preconnect({ url: 'https://' + WEBZ, numSockets: 6 })` — kart tıklanınca ve set sayfası açılınca (Electron belgesi; kodda yok).
4. `dinamik` için depo-önce (tablo satırı 1c).

## 3. Soru 2 — İlk sayfa için 4,3 MB

Kitap 72380, ilk açılış penceresi. Kaynak: Mac günlüğü (vekil, aynı paket) ve `bayt-ozet.jsonl` toplamları (ProBook).

### İlk 15 dosya (bayta göre, benzersiz)

| # | Bayt | Sınıf | Dosya | Not |
|---|---|---|---|---|
| 1 | 1 644 941 | içerik | `pages/1.png` | HTML'deki `<link rel="preload" as="fetch" href="pages/1.png">` (21.10 kopyası). İlk sayfa 1 değilse boşa iner |
| 2 | 1 464 485 | içerik | `pages/5.png` | ProBook ilk sayfa (ProBook'ta `defaultPageNo=5`) |
| 3 | 1 293 120 | çerçeve | `core/backgrounds/reals/abstract-5.jpg` | Masa arka planı. 1,26 MB JPG |
| 4 | 936 237 | çerçeve | `1478d1f68940d2fdb30a.main.js` | Okuyucu paketi |
| 5 | 811 307 | çerçeve | `43e23fce2b7009474555a77.js?kk=1` | Etkinlik motoru (kancalı). Mac 20.10: 668 638 B, `?kk` yok |
| 6 | 637 618 | çerçeve | `core/icons/ButtonCollab.svg` | 622 KB simge. 25 SVG'nin 668 KB'ının %95'i bu |
| 7 | 332 146 | çerçeve | `a2ed1f1de370422e946f.70.js` | |
| 8 | 286 058 | çerçeve | `2b111a3aee86ed32e95ac48.js` | Katman motoru |
| 9 | 167 105 | çerçeve | `62ae4a0e04137241e56e.907.js` | |
| 10 | 138 789 | çerçeve | `841ce37c4207900156b4.252.js` | |
| 11 | 124 622 | çerçeve | `polyfill.js?v=…` | Set sayfasından depoda; ağa gitmez |
| 12 | 107 846 | çerçeve | `5af7d499e89ce2bed223.222.js` | |
| 13 | 99 813 | içerik | `thumbs/1.jpg` | Küçük resimler 45–110 KB, 5 adet |
| 14 | 84 024 | çerçeve | `8ff295c7bfa3b95d6c41.949.js` | |
| 15 | 69 676 | içerik | `data/Test.xml` | |

### Toplamlar (ProBook M3, `bayt-ozet.jsonl`, 6,88 MiB = 7,21 MB)

| Sınıf | Bayt | Dosyalar |
|---|---|---|
| Çerçeve | ≈5,3 MB | JS 3,11 MB (15 dosya), SVG 0,67 MB (25), arka plan JPG 1,29 MB, CSS 0,06 MB, `core/` PNG ≈0,02 MB |
| İçerik | ≈1,9 MB | `pages/5.png` 1,46 MB, küçük resim 5 adet 0,33 MB, XML 0,11 MB, JSON 0,02 MB |

### Yanıtlar

- Çerçeve dosyaları kurulumda ya da ilk açılışta depoya önceden alınabilir. Hash adlı dosyalar (`^[0-9a-f]{20,24}(\.[a-z0-9]+)?\.(js|css)$`; örnek `1478d1f68940d2fdb30a.main.js`, `a2ed1f1de370422e946f.70.js`) içerik adreslidir. Aynı bayt her set ve kitap yolunda durur.
- Şimdi depo adrese göre anahtarlıyor. Çok kitaplı sette çerçeve kitap sayısı kadar kopyalanıyor: sf425 (6 kitap) 24,3 MB çerçeve tekrarı (vekil). Plan §2.3 "Ortak dosya 1 kez iner" ilkesine aykırı.
- Sayfa biçimi PNG (kayıpsız), 0,2–7,3 MB. Kitap 72378'de ilk sayfa 7,3 MB. WebP yok. `pages2x` yok (hiçbir günlükte `pages2x` isteği yok). Gereksiz 2x yok.
- Plan §2.4 v2 derlemesi kayıpsız WebP üretecek. F0'daki Web-Z v1 hâlâ PNG. Oran ölçülmedi.
- 2 Mbit/s hesabı: çerçeve önceden alınırsa inen ≈1,9 MB. Hat hızında 7,7 sn. Eşik 15 sn → geçer (öngörü). Şimdi inen ≈4,3–7,5 MB (çözülmüş) → eşik geçilemez.
- Ölçülen 32–55 sn hat hızından çok kötü: 4,66 MB / 32,5 sn = 1,15 Mbit/s (hat 2). İki olası pay (varsayım):
  - `tc tbf latency 500ms` düşürmeyle TCP verimini kırıyor.
  - Set sayfasının `BookPreloader` v3'ü (`book-preloader.js`) tıklamadan önce her kitabın ilk 4 sayfasını (+ küçük resim) indirir (Mac günlüğü: 4,4 MB, 6,06–9,1 sn). 2 Mbit/s'te bu 17 sn'lik birikim `index.html` isteğinin önünde bekler. Kanıt: `m3-2m-2` ve `m3-2m-3` "belge başı" 34 552 ve 34 606 ms (neredeyse eşit).
- Gereksiz yükler: `abstract-5.jpg` 1,26 MB (≈100–200 KB'a inebilir; ölçülmedi), `ButtonCollab.svg` 622 KB, `pages/1.png` ön yüklemesi, `Uploads/…` kopyaları (bölüm 7).

## 4. Soru 3 — Sayfaya atlama okuyucuyu yeniden yüklüyor

| Konu | Bulgu | Kaynak |
|---|---|---|
| Kabuk atlamayı nasıl yapıyor | Yapmıyor. Kabukta `defaultPageNo` tek yerde: `sayfayiYenile` (`main.js:415-435`, içerik tazelemesi sonrası). Set sayfası kitabı `?defaultPageNo=<giriş sayfası>` ile kendisi açar (web kodu). M5b'yi `olc.js:323-325` `Page.navigate` ile taklit etti | kod |
| Okuyucuda sayfa içi gitme | Var: reducer `Ie.page.GO_TO_PAGE`. `dispatch` modül içinde (`Ae`). Dışa açık yalnız `window.zkitapState` (salt okunur durum) | okuyucu paketi: ofset 282933 (`window.zkitapState=h`), `GO_TO_PAGE` reducer |
| `goToPage`, `setPage`, hash, `postMessage` | Hiçbiri sayfa gitme için yok. Hash yalnız flipbook kipinde yazılır (`window.location.hash="#"+t`). `postMessage` yalnız polyfill'in konum bildirimi (`webz-konum`) | polyfill `5.96 KONUM` bölümü |
| Kabuktaki ölü koruma | `main.js:2253` `window.gitSayfa && window.gitSayfa(3)`: `gitSayfa` hiçbir yerde tanımlı değil (okuyucu, polyfill). Otomatik test sessizce hiçbir şey yapmıyor | grep: okuyucuda 0, polyfill'de 0 |
| Çalışan yol | Küçük resim düğmesi (`button`, metin = sayfa no). `olc.js:287-296` bunu tıklıyor. M5a kablolu 0,78 sn | `analiz.md` |

### Neden M5b 3,3 sn (kablolu, depodan) ve 10,4 sn (10 Mbit/s)

- Kablolu, depodan: yükleyici bitti 1275–1361 ms. Sonra karşılama zamanlayıcısı 1,5 sn (bölüm 5). Görsel 3239–3315 ms. Ağın payı yok (`ham-m4on`: sayfa verisi depodan 1–25 ms).
- 10 Mbit/s: yükleyici bitti 6908–9026 ms, kablolu 1415 ms. Fark ağda. Statik dosyalar ilk yüklemeden depoda. Geriye `dinamik` istekler kalıyor (`index.html`, `BookContent.xml`, `Test.xml`, `Focus.xml`, `_version.json`). Bunlar ağ-önce. Hat, okuyucunun 3 eşzamanlı sayfa önyüklemesiyle dolu. Sıraya giriyorlar.
- M5a 10 Mbit/s 3,2–4,1 sn: tek sayfa 1,4 MB. Tek başına 1,2 sn sürmeli. Fark, okuyucunun kendi önyüklemesiyle hat paylaşımı. `bookN/pages/…` (gerçek istek) ile `Uploads/…/pages/…` (önyükleme) aynı önceliği taşıyor (ikisi de `idle`).

### Düzeltme

1. Kısa vade: kabuk, kitap açıkken `executeJavaScript` ile küçük resim düğmesini tıklar; düğme yoksa `loadURL`.
2. Kalıcı: okuyucu derlemesine `window.__bkGit = (n) => Ae(Ie.page.GO_TO_PAGE, n)`. Polyfill bunu yapamaz (`Ae` erişilemez).
3. Hat paylaşımı: `Uploads/…` istekleri `lowest` + en çok 1 eşzamanlı; `bookN/pages/…` `highest`. Adres yazımı bedava bir öncelik işareti: yalnız önyükleyiciler `Uploads/…` yazımını kullanıyor.
4. `dinamik` depo-önce (bölüm 2, 1c).

## 5. Soru 4 — Karşılama turu

### Mekanizma (okuyucu `1478d1f68940d2fdb30a.main.js`)

- Karşılama bileşeni: ofset 188655 civarı. Kural: `status===IDLE && logoYüklendi && logoUrl` → `setTimeout(() => status = LOADED, 1500)`.
- Logo adresi `ZKitapLogoUrl` API'sinden gelir (`GetBookSeriesZKitapLogoUrl`); `onLoad` `#loader-root.loading` sınıfını kaldırır. Zamanlayıcı bu andan başlar.
- `AppConfig` içinde karşılama süresi anahtarı yok (`app.config.js` okundu; `appLogo`, `splashVideo`, `alwaysShowTour` yok ya da ilgisiz).
- Ek: izleme günlüğünde tuval üzerinde `opacity:1000ms` geçişi 3397 → ≈4400 ms çalışıyor (`kanit-karsilama-animasyon.txt`). Okuyucuda `transition: opacity 1s ease-in-out` stili var (ofset 282690). Görünür metriği (`elementFromPoint` = CANVAS) geçiş bitmeden doğru çıkar. Kullanıcı tam opak sayfayı ≈1 sn sonra görebilir (kap eşlemesi doğrulanmadı).

### Kanıt: 20 koşu

`görünür − yükleyici bitti` (ms): min 1975, medyan 2407, maks 3344; 20 koşunun 20'sinde ≥ 1500. `görünür − canvas dolu` medyan 792 ms; yavaş ağ koşularında (`m3-3`, `v061-*`) ≈0. Yani karşılama, ağ hızlıyken sınırlayıcı; ağ yavaşken tuval sınırlayıcı.

| Koşu | yükleyici bitti | +1500 | canvas dolu | görünür |
|---|---|---|---|---|
| ipc2off-1 | 926 | 2426 | 2124 | 2935 |
| ipc2off-3 | 927 | 2427 | 2131 | 3338 |
| m4on-1 | 1348 | 2848 | 2543 | 3323 |
| m4off2-1 | 819 | 2319 | 1984 | 3194 |
| m3-3 | 2381 | 3881 | 5723 | 5725 |

### Anahtar ve düzeltme

| Hedef | Yol | Not |
|---|---|---|
| Karşılama 1500 ms | `icerik` görünümünde sayfa betiğinden önce: `const st=window.setTimeout; window.setTimeout=function(f,ms,...a){ if (ms===1500 && typeof f==='function' && /\.LOADED\b/.test(Function.prototype.toString.call(f))) ms=250; return st.call(this,f,ms,...a); }` | `icerik` bugün `preload` kullanmıyor (`main.js:2156`). `webFrame.executeJavaScript` ya da `index.html` gövdesine satır ekleme (kabuk bu yanıtı zaten üretiyor). Marka kararı: logo süresi |
| Açılış turu | `localStorage.setItem('STORAGE_APP_TOUR', '{"completed":true,"lastIndex":-1}')` belgeden önce | `AppConfig.alwaysShowTour` açıksa anahtarı siler (şu an tanımsız). Ürün kararı: ilk açılışta tur gösterilsin mi |

Kazanç (öngörü): M4 görünür = max(canvas dolu, yükleyici bitti) + sonraki çizim (0,4–1,3 sn) ≈ 2,2–2,3 sn. M5b ≈ 1,9–2,3 sn.

## 6. Soru 5 — CPU %71 ve RSS 1,4 GB

### Hangi süreç (`analiz.md`, `m3-1`)

| Pencere | Ana | Renderer | Ağ servisi (utility) | GPU | Toplam (1 çekirdek = %100) |
|---|---|---|---|---|---|
| Kütüphane boşta | 0,4 | 0,2 | 0 | 0 | 0,6 |
| Kitap açıldıktan sonraki ilk 30 sn | 23,3 | 31,5 | 11,7 | 5,0 | 71,5 |
| Kitap açık, sakin, tur görünür | 0,3 | 24,3 | 0 | 2,5 | 27,0 |
| Kitap açık, sakin, tur kapalı | 0,2 | 10,5 | 0,1 | 2,7 | 13,5 |

Pencere sırası (`ham-m3-1.jsonl`): atla-kitap-ici → **atla-defaultPageNo (okuyucu yeniden yüklendi)** → `bellek-kitap-acik-hemen` → 30 sn "yükleme sürüyor". Yani %71 penceresi ilk açılış değil, ikinci yüklemeden sonraki ilk 30 sn.

### Neden

- Okuyucunun önyükleme betiği (`book1/index.html`, satır içi) açılıştan 1,5 sn sonra komşu sayfaları, sonra **tüm kitabı** (`fillQueue`: 1..total) 3 eşzamanlı `fetch` ile çeker. Adres: `/Uploads/WebDijitapDosyalar/<id>/pages/N.png`. Her yanıt `__pageCache` içine blob olarak girer. Okuyucu paketinde `__pageCache` okunmuyor (0 eşleşme). Yani bant, CPU ve bellek harcanıyor, kullanılmıyor.
- 6 sn sonra etkinlik önyüklemesi: birim başına gizli `iframe`, 3 sn arayla, 15 sn yaşar. Bu kitapta 1 benzersiz `htmletk` birimi (u1; 29 tetik) → yük küçük. Çok birimli kitapta artar.
- Her `Uploads/…` isteği kabukta tam yolu çalıştırır: `net.request` → gövde belleğe → SHA-256 → 5 dosya işlemi → Response → renderer. `Uploads/…` kaydı depoda yoksa ağa gider. İndirilmiş kitapta bile yok, çünkü indirici `bookN/pages/…` yazımını kaydediyor (bölüm 7, bulgu 1). Yani **indirilmiş kitabı açınca tüm kitap bir daha iniyor** (≈150 MB).
- Ana süreç RSS 199 → 362 MB (30–60 sn): geçici gövde tamponları (varsayım; ölçülmedi). `olcumler` dizisi (`main.js:72,104-108`) sınırsız ama küçük.

### Ön indirici (kabuk) ve SHA

- Ön indirici yalnız "İndir ve Aç" ile çalışır (`setiHazirla` `main.js:963`). "Hemen Aç" (M3 yolu) kabuk indirmesi yok. %71 okuyucu kaynaklı.
- SHA-256 hesabı ana süreçte (`depo.js:214`). Doğrulama yok: hiçbir kod `meta.sha256` karşılaştırmıyor (USB kopyası hariç, `main.js:1267-1301`). Maliyet tahmini: 164 MB × ≈5 ms/MB ≈ 0,8 sn / 26 sn (≈%3). Ölçülmedi.
- İndirme 512 dosya / 26,3 sn = 19,5 dosya/sn ≈ 6 işçi / 0,3 sn. Gecikme sınırlı, CPU sınırlı değil.
- 0.7.2'ye yeni: `kaldigi-yer.js:165,185` her 2 sn kitap görünümüne `executeJavaScript` (küçük betik) ve `writeFileSync` (`kaldigi-yer.js:104`). 0.7.1 ölçümünde yok. Etkisi ölçülmedi.
- Gizli dinleyici penceresi (`surum-dinleyici.js:39-52`) yalnız bir WebSocket için 1 renderer (≈100 MB RSS). Okuyucu polyfill'i de aynı WebSocket'i açıyor (çift).

### Düşük donanım kipi için somut ayar

| Ayar | Şimdi | Öneri | Neden |
|---|---|---|---|
| `DUSUK_CEKIRDEK` (`ayarlar.js`) | ≤2 | ≤4 | ProBook i5-2520M: 2 fiziksel, 4 mantıksal. `os.cpus()` 4 verir → "normal" kalıyor |
| `kitapAcikkenYavasla` | `false` | düşük kipte `true` | Plan §2.3 "sayfa çevrilirken yavaşlar" |
| `Uploads/…` önyükleme | sınırsız | en çok 1 eşzamanlı, `lowest` | Bölüm 4, 3. madde |
| Okuyucu önyüklemesi | tüm kitap | indirilmiş kitapta depo isabeti (bölüm 7/1) | CPU ve bellek |
| SHA-256 | her yazımda | manifest gelene kadar atla | Kimse karşılaştırmıyor |
| Görsel çözme | — | `ayarOzeti().donanim.ekranHizlandirma` sonraki ölçüme eklensin | GPU birleştirme yazılım mı: ölçülmedi |

## 7. Soru 6 — Aynı sınıftan başka anahtar hatası

Tarama: 7 depo (`depo.js` yapısı), 1960 kayıt. Betik çıktısı salt okuma.

| # | Bulgu | Kanıt | Etki | Öneri |
|---|---|---|---|---|
| 1 | **Çift yazım:** `bookN/pages\|thumbs/N.*` ↔ `/Uploads/WebDijitapDosyalar/<id>/pages\|thumbs/N.*` | 251 `Uploads` kaydı; 174'ü `bookN` yazımıyla da var; 147 MB fazla disk. Aynı bayt (1 644 941 B her ikisi) | Her sayfa 2 kez iner, 2 kez saklanır. İndirilmiş kitap açılınca tüm kitap bir daha iner. `tazele.js:274` `href.startsWith(taban)` yalnız `/go/<sc>/web-stream/` altını tazeler → `Uploads/…` kopyaları bayat kalır | `depoAnahtari`'nda `Uploads/…/<id>/` → `bookN/` eşlemesi (`settings.json` `books.<dir>.assetId`) |
| 2 | Büyük/küçük harf | `core/kurumLogo.png` ↔ `core/kurumlogo.png` (9 çift, 4 depoda); `data/Focus.xml` ↔ `data/focus.xml` (1). Gövdeler birebir aynı (sha256 eşit) | Çevrimdışıyken iki yazım da depoda olmalı. `gizliAc` 6 sn pencere ikincisini kaçırabilir (`focus.xml` küçük harf, etkinlik motorundan) | Anahtarda `core/` ve `data/*.xml` için `pathname.toLowerCase()` (yalnız anahtar; istek adresi aynen kalır) |
| 3 | Sürüm belirteçli sorgu | `images/book1.png` ↔ `book1.png?a=72378` (aynı bayt); `polyfill.js?v=` sürümü değişince eski kayıt öksüz kalır | Küçük disk. Eski belirteçle çevrimdışı hata yok (HTML güncel belirteci taşır) | `depo.js:46-48` bilinçli istisna. `images/bookN.png?a=` için sorgusuz anahtar yeterli |
| 4 | Kalıcı statik yetki sonucu | `CheckZKitapAllowForWebZKitap?bookId=…` (15 B, 6/6 kayıt aynı sha) ve `GetZKitapNameByZKitapId`, `GetBookSeriesZKitapLogoUrl`: uzantısız → `statik` → depo-önce, TTL yok | Yayıncı bir kitabın web iznini kaldırsa kabuk eski "izinli" yanıtını sonsuza dek sunar | `AKTIVASYON` desenine `CheckZKitapAllow` ekle ya da bu API'ler için TTL |
| 5 | Olumsuz yanıt saklanmıyor | `data/Show.xml` günlükte `ag dinamik`, `bayt:None` (200 değil); depoda yok (iki depoda `Show.xml` yok) | Çevrimdışıyken `504` HTML sayfası XML isteğine döner (`yokYaniti`, `main.js:240`) | XML/JSON isteğine `404` (HTML değil) dön. Okuyucu `r.ok` bakıyorsa zararsız |
| 6 | `updates/versions.json?ts=<ms>` | Günlükte her istekte benzersiz sorgu; depoda 0 kayıt (200 değil) | Şimdi zararsız. Sunucu 200 verirse sınırsız öksüz kayıt | `ts`/`_` gibi önbellek kırıcıları anahtardan çıkar |

Not: Devam eden düzeltme (`htmlBelgeMi`, `depo.js:49-57`) yalnız HTML'de sorguyu anahtardan çıkarıyor. Yukarıdaki 1–6 bu düzeltmenin kapsamı dışında. `oku()` HTML için en çok 4 ardışık `kayitOku` yapıyor (`depo.js:176-199`); belge başına birkaç ms, sorun değil.

## 8. Önerilen sıra

| Sıra | İş | Maliyet | Kanıtlı kazanç |
|---|---|---|---|
| 1 | Karşılama zamanlayıcısı 1500 → 250 ms (kabuk, `icerik`) | 10 satır | M4 −1,1 sn; M5b −1,2 sn (öngörü, neden emin) |
| 2 | `Uploads/…` ↔ `bookN/…` eşlemesi + `Uploads/…` için düşük öncelik | `depo.js` + `yakala` | Çift indirme ve %71 CPU kaynağı biter; 147 MB/7 depo |
| 3 | `dinamik` depo-önce (hazır sette) | `yakala` 5 satır | M4b −1,0 sn; M5b 10 Mbit/s −6 sn |
| 4 | Çerçeve ön-tohumlama + hash adlı dosyaları tek kayıtta tut | `gizliAc` benzeri iş | M3 −1,9 sn; 2 Mbit/s eşiği geçer |
| 5 | `agIstegi` öncelik + `preconnect` + 4 zaman damgası | 15 satır | Bölüm 2'deki nedeni kesinleştirir |

Sonraki ölçüm (yeni koşu gerekir): 5. madde zaman damgalarıyla M3 dalgası; `ekranHizlandirma`; CDP `encodedDataLength`; ProBook'ta `f0-olcum.jsonl` dosyalarını bu Mac'e kopyala.
