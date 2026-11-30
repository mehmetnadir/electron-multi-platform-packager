# YDS Digital kabuğu — ÖNCE 0.7.1 ↔ SONRA 0.7.2 perf ölçümü (Mac vekil, GİZLİ kip)

Tarih: 24.10.2026. Ölçen: kabuk-perf-olcum ajanı. Klonlara yazılmadı.
ÖNCE = `masaustu-f0` (0.7.1 yayın). SONRA = `masaustu-f0-072` (perf düzeltmeleri; 24.10 17:00 çalışma ağacı).
Set o6kov, kitap 72380 (248 sayfa), YDS markası. Hat kısılmadı (Mac, yerel ağ). ProBook: **erişilebilir değil** (`ping` 100% kayıp, `nc :22` ret, `ssh` zaman aşımı).

## 0. Özet

| # | Ölçüm | ÖNCE | SONRA | Fark |
|---|---|---|---|---|
| 1 | İlk açılış (temiz veri): kitapAc → ilk sayfa (ms) | 3620 | 3282 | −9% (aralıklar çakışıyor: gürültü içinde) |
| 1 | İlk açılış: görünüre kadar ağ isteği / bayt | 68 / 7,8 MB | 43,5 / 5,2 MB | −36% / −34% |
| 2 | İndirilmiş kitap, ağ açık: kitapAc → ilk sayfa (ms) | 2781 | 2131 | −23% |
| 2 | İndirilmiş kitap, ağ kapalı (M4): ilk sayfa (ms) | 2079 | 1924 | −7% |
| 2 | İndirilmiş kitap: ilk sayfaya kadar ağ isteği | 11 | 2 | −82% |
| 3 | Kitap açık 30 sn: ağ isteği / bayt | 244,5 / 72,8 MB | 4 / 0,25 MB | −98% / −99,7% |
| 3 | `Uploads/…/pages` istekleri ağdan (30 sn) | 228,5 | 0 | 280 istek depodan |
| 3 | Depoda çift anahtar (tek açılıştan sonra) | 429 sayfa, +140 MB | 0 | çift yazım kalktı |
| 4 | Yükleyici/load → ilk sayfa (ms) | load+2290 | load+1759 | −531 ms |
| 4 | `STORAGE_APP_TOUR` / tur örtüsü | yok / var | `completed:true` / yok | tur kapandı |
| 5 | CPU ilk 30 sn toplam (% tek çekirdek) | 31,9 | 23,1 | −28% |
| 5 | CPU boşta (sonraki 20 sn) | 25,7 | 12,8 | −50% |
| 5 | RSS 30. sn (MB) | 1312 | 1151 | −12% |
| 6 | Atlama M5a: küçük resim → sayfa 150 (ms) | 91 | 52 | −43% |
| 6 | Atlama M5b: `defaultPageNo` yeniden yükleme (ms) | 2592 | 1805 | −30% |

Tekrar sayısı: ilk açılış n=10, indirilmiş (ağ açık) n=8, ağ kapalı n=3, atlama n=3, hazırlama n=1. Değer = medyan. Aralıklar §2'de.

**UYARI (iki bulgu):**
1. İlk sayfanın görünme süresini yeni bir kapı belirliyor: set polyfill'inin `#bk-yukleniyor` örtüsü. Örtü `load` olayından 1500 ms sonra kalkar, 250 ms söner. SONRA'da `load → görünür` her koşuda 1753–1762 ms (ağ açık/kapalı). Karşılama 1500→250 düzeltmesi ve tur kapatma bu kapının altında kaldı. Daha fazla kazanç için kapı kısaltılmalı (§4).
2. İlk açılışta (temiz veri) süre kazancı yok. Çerçeve dosyaları SONRA'da da ağdan iniyor (hash adlı 11–13 istek). Çerçeve ön-tohumlama bu sürümde yok.

## 1. Düzenek (kanıt ve sınırlar)

| Öğe | Değer |
|---|---|
| Kip | Her koşu `F0_GIZLI=1 F0_VERI=<ayrı dizin> F0_KURMA=1 F0_TAM_EKRAN=0`. `open -n` yok. `F0_GIZLI=0` yok. `env -u CLAUDECODE` yok |
| Başlatma | `Electron.app/Contents/MacOS/Electron -r kanca.js --remote-debugging-port=<9300–9899> …` doğrudan (sarmalayıcı yok). Mimari arm64 (`file` doğruladı) |
| `kanca.js` (ana süreç, `-r`) | Dock simgesini gizler. Her `webContents` için `setBackgroundThrottling(false)` (gizli pencerede kare üretimi sürsün). `net.request`/`net.fetch`/`session.fetch` çağrılarını `ag-kanca.jsonl`'a yazar |
| Neden `setBackgroundThrottling(false)` | Önceki ajanın gizli denemesi kare üretilmediği için takıldı (`yukleyiciBitti null`, 93 sn). Bu ayarla gizli pencere görünür pencere gibi çizer |
| Ölçüm | CDP: `Page`, `Network`, `Runtime`. Sayfa içi izleyici (`izleyici.js`, önceki araç). Kabuk günlüğü `f0-olcum.jsonl`. `ps -axo time,%cpu,rss` (10/20/30 sn) |
| Veri | Her sürüm kendi `hazirla` koşusuyla kendi tabanını kurdu (31,7 sn ve 35,7 sn, 172,3 MB, hata 0). Her koşu tabanın APFS klonuyla başlar |
| Sıra | Her tekrarda ÖNCE sonra SONRA (yük kayması iki tarafa eşit) |
| Yük | Başka ajanlar çalışıyordu: load average koşu başında 5–127 (taze koşuları en kötü). Medyan bu gürültüyü bastırır; aralıklar §2'de |
| Kod değişimi | 0.7.2'de ölçüm boyunca yalnız `ui/kutuphane.html` değişti (öteki ajan; 3 sürüm). `main.js`, `depo.js`, `icerik-preload.js`, `preload.js`, `ucus.js`, `gezinti.js` sabit kaldı (`parmak` alanı her koşuda kayıtlı) |
| Düşen koşu | Yok. Yeniden deneme gerekmedi. İlk 4 deneme koşusu (`sonuc/deneme/`) tablolara girmedi |

**Sınırlar (dürüst):**
- Gizli pencerede ilk kare `kitapAc`'tan ≈1,04 sn sonra çıkıyor (iki sürümde de aynı). Kareye bağlı alt olaylar (`canvas-dolu`, `yükleyici bitti`) bu tabanın altında görülemiyor. Bu yüzden `yükleyici bitti → görünür` her koşuda ölçülemedi (SONRA ağ açıkta 0/8). Başlık ölçümü `kitapAc → görünür` zamanlayıcıyla (load + 1750) sınırlı; ilk karenin gecikmesinden etkilenmedi. Kanıt: önceki ajanın görünür-pencere koşularıyla uyum (ÖNCE-benzeri 2770 ms ↔ burada 2757–2781; SONRA 2063 ↔ 2131).
- Mac vekildir. ProBook'ta (4 çekirdek, 10 Mbit kısma) mutlak süreler farklıdır.
- CDP `Network` baytları (`encodedDataLength`) protokol işleyicisi yüzünden gerçek hat baytı değildir; bayt için kabuk günlüğü ve kanca kullanıldı.
- `setTimeout.__ydsKarsilama` bayrağı çevrimdışıda `true`, çevrimiçide `false` çıktı: çevrimiçi sayfada Sentry `setTimeout`'u sarıyor, bayrak kayboluyor. Bu, karşılama düzeltmesinin işlemediği anlamına gelmez (bkz. §4).

## 2. Tüm tablolar (medyan; min…maks; n)

### 2.1 İlk açılış — temiz veri, ağ açık (M3 vekili)

| Ölçüt | ÖNCE 0.7.1 | SONRA 0.7.2 |
|---|---|---|
| kitapAc → ilk sayfa (ms) | 3620 (2792…4885; n=10) | 3282 (2372…4430; n=10) |
| görünüre kadar ağ isteği | 68 (56…78) | 43,5 (33…59) |
| görünüre kadar ağ baytı (KB) | 7772 (7360…12920) | 5158 (4674…7279) |
| görünüre kadar çerçeve ağ isteği / hash adlı | 47 / 12 | 29,5 / 11,5 |
| ilk 30 sn ağ isteği | 332 (262…350) | 198 (138…262) |
| ilk 30 sn ağ baytı (MB) | 92,3 (66,0…98,4) | 49,5 (32,5…70,6) |
| ilk 30 sn çerçeve / hash adlı ağ isteği | 47 / 13 | 47 / 13 |
| ilk 30 sn `Uploads/…/pages` ağdan | 251 (168…269) | 119,5 (59…184) |
| `load` olayı (ms; n=5) | 734 | 752 |
| `load → görünür` (ms; n=5) | 2738 (2223…3703) | 1757 (1754…2140) |
| CPU 30 sn / boşta 20 sn (%) | 34,8 / 27,7 | 28,1 / 17,8 |
| RSS (MB) | 1299 | 1144 |

### 2.2 İndirilmiş kitap, ağ AÇIK (M4b, kullanıcı yolu)

| Ölçüt | ÖNCE 0.7.1 (n=8) | SONRA 0.7.2 (n=8) |
|---|---|---|
| kitapAc → ilk sayfa (ms) | 2781 (2658…3363) | 2131 (2034…2919) |
| `load → görünür` (ms; n=3) | 2290 (2267…2727) | 1759 (1753…1759) |
| ilk sayfaya kadar ağ isteği (kaynak=ağ) / bayt | 11 / 152 KB | 2 / 3,5 KB |
| ilk sayfaya kadar çerçeve ağ isteği | 0 | 0 |
| ilk 30 sn ağ isteği (kaynak=ağ) | 244,5 (194…265) | 4 (4…4) |
| ilk 30 sn ağ baytı | 72,8 MB (56,2…79,9) | 248 KB |
| ilk 30 sn depodan sunulan | 85 | 359 |
| ilk 30 sn webz'e çıkan istek (kanca; fetch katmanları birleşik) | 254 (204…270) | 18 (17…18) |
| webz'e çıkanın baytı | 74,4 MB | 273 KB |
| arka plan doğrulaması (304, `throttled`) | 0 | 4 (2…4) |
| `dinamik` istek (html/json/xml) toplam / depodan / ağdan | 15 / **0** / 15 | 15 / **12** / 3 |
| `Uploads/…/pages\|thumbs` ağdan / depodan | **228,5** / 18 | **0** / 280 |
| `bookN/pages\|thumbs` ağdan / depodan | 0 / 6 | 0 / 6 |
| CPU ilk 30 sn toplam / ana / renderer / ağ servisi / gpu (%) | 31,9 / 8,3 / 14,9 / 5,9 / 3,4 | 23,1 / 6,2 / 12,6 / 1,5 / 3,0 |
| CPU örnek 0–10 / 10–20 / 20–30 sn (toplam %) | 44,2 / 24,7 / 27,6 | 37,1 / 16,9 / 14,4 |
| `ps %cpu` 30. sn (çürüyen ortalama) | 20,8 | 12,3 |
| CPU boşta 20 sn toplam / renderer (%) | 25,7 / 11,9 | 12,8 / 6,5 |
| RSS 30. sn toplam / ana / renderer (MB) | 1312 / 378 / 755 | 1151 / 332 / 640 |
| `STORAGE_APP_TOUR` | yok (tur örtüsü açık) | `{"completed":true,"lastIndex":-1}` (örtü yok) |

SONRA'da ağa giden 4 istek (kaynak=ağ): `book1/data/Show.xml` (404; olumsuz yanıt saklanmıyor), `Uploads/…/data/Focus.xml` (aynı dosya ikinci anahtarla), `htmletk/u1/etk/xml/00.xml` ve `etk/assets/00/z.png` (etkinlik önyüklemesi; set hazırlama kapsamında değil, ilk açılışta depoya girer). Webz'e çıkan 18 istekten 4'ü 304 doğrulaması, 4'ü telemetri/yetki (`errors/client`, `IsZKitapKurumAktif`, `HasZKitapKey`).

### 2.3 İndirilmiş kitap, ağ KAPALI (M4; `F0_AG_YOK=1`, n=3)

| Ölçüt | ÖNCE | SONRA |
|---|---|---|
| kitapAc → ilk sayfa (ms) | 2079 (2074…2107) | 1924 (1911…1965) |
| `load → görünür` (ms) | 1950 (1885…1957) | 1758 (1754…1762) |
| ağ isteği (kaynak=ağ) | 0 | 0 |
| depodan sunulan (30 sn) | 85 | 362 |
| CPU 30 sn / boşta (%) | 20,2 / 15,3 | 17,1 / 13,4 |
| RSS (MB) | 1078 | 1037 |

### 2.4 Atlama (M5; n=3, ağ açık, indirilmiş kitap)

| Ölçüt | ÖNCE | SONRA |
|---|---|---|
| açılış görünür (ms) | 3227 (2682…3389) | 2228 (2108…2452) |
| M5a küçük resim 150 → görsel tamam (ms) | 91 (75…107) | 52 (47…60) |
| M5a atlamadan sonra 6 sn ağ isteği | 60 | 0 |
| M5b `defaultPageNo=240` yeniden yükleme → görünür (ms) | 2592 (2589…2634) | 1805 (1804…1812) |
| M5b ağ isteği (`dinamik` ağdan) | 12 (8) | 2 (2) |

### 2.5 Set hazırlama (tek koşu)

| Ölçüt | ÖNCE | SONRA |
|---|---|---|
| süre | 31,7 sn | 35,7 sn (tek koşu, yük dalgası; fark yorumlanmadı) |
| indirilen | 172,3 MB, hata 0 | 172,3 MB, hata 0 |
| depo kayıt / çift anahtar | 609 / 18 (9,6 MB) | 591 / 0 |

## 3. Eşik karşılaştırması (`yds-digital-desktop-plan.md` §1; Mac vekil, hat kısılmadı)

| Eşik | Tanım | ÖNCE | SONRA | Durum |
|---|---|---|---|---|
| M3 ≤ 8 sn @10 Mbit | ilk açılış → ilk sayfa | 3,6 sn (kısıtsız hat). Görünüre kadar 7,8 MB: 10 Mbit'te yalnız ağ süresi ≈ 6,2 sn (öngörü) | 3,3 sn (kısıtsız). 5,2 MB: ≈ 4,1 sn (öngörü) | Mac'te geçer. 10 Mbit sonucu ProBook'ta ölçülmeli. SONRA'nın payı bayt azalması (−34%), süre değil |
| M4 ≤ 3 sn (ağ kapalı) | indirilmiş kitapta ilk sayfa | 2,08 sn | 1,92 sn | İkisi geçer. SONRA'da kazanç yalnız tur örtüsünün kalkması (≈150–200 ms) |
| M4b (ağ açık, kullanıcı yolu) | aynı | 2,78 sn | 2,13 sn | −0,65 sn. Neden: tur örtüsü + karşılama bekleme payı kalktı |
| M5 ≤ 2 sn @10 Mbit | sayfaya atlama | M5a 0,09 sn; M5b 2,59 sn | M5a 0,05 sn; M5b 1,81 sn | M5a geçer (hedef sayfa depoda; ağ kısması sonucu etkilemez). M5b (okuyucuyu yeniden yükler) SONRA'da geçer, ÖNCE'de geçmez |

M5a "inmemiş sayfa" değil, depodaki sayfadır. Kısıtlı hatta inmemiş sayfa için ProBook gerekir.

## 4. Bulgu: ilk sayfayı `#bk-yukleniyor` örtüsü tutuyor

Tanı: pasif gözlem (`sonda` koşuları). `(80,80)` noktasındaki öğe zamanla izlendi.

| Sürüm | Ağ | `load` (ms) | load+1750 (öngörü) | görünür (ms) | Sıra |
|---|---|---|---|---|---|
| ÖNCE | açık | 493 | 2243 | 2724 | örtü → karşılama → tur → tuval |
| ÖNCE | açık | 1152 | 2902 | 2911 | örtü → tuval |
| ÖNCE | kapalı | 139 | 1889 | 2053 | örtü → tur → tuval |
| ÖNCE | kapalı | 111 | 1861 | 2059 | örtü → tur → tuval |
| SONRA | açık | 324 | 2074 | 2084 | örtü → tuval |
| SONRA | açık | 716 | 2466 | 2471 | örtü → tuval |
| SONRA | kapalı | 149 | 1899 | 1906 | örtü → tuval |
| SONRA | kapalı | 160 | 1910 | 1917 | örtü → tuval |

- Örtü `polyfill.js` içindedir (`#bk-yukleniyor`, `__bkKaldirildi`). Kaldırma sırası: (a) `/pages/` içeren `<img>` yüklenince, (b) `load` + 1500 ms, (c) 25 sn. Kabukta (a) hiç tetiklenmiyor; (b) işliyor. Sönme 250 ms.
- SONRA'da görünür süre = `load` + ≈1750 (fark ≤10 ms, 4/4). Karşılama (1500→250) ve tur artık yolu geciktirmiyor; örtünün altında kalıyor.
- ÖNCE'de örtü kalktıktan sonra karşılama (`div.style-2`) ve tur örtüsü (`react-joyride__overlay`) 160–480 ms ek bekletiyor. SONRA'nın kazancı budur.
- **Sonraki en küçük kazanç:** örtüyü `load`+1500 yerine tuval dolunca (ya da `load`+250) kaldırmak. Kabuk tarafı: `icerik-preload.js` içinde `setTimeout(…,1500)` + gövdesi `__bkKaldirildi` içeren çağrıyı kısaltmak. Etki öngörüsü: indirilmiş kitapta ilk sayfa ≈ 1,1–1,6 sn (öngörü, ölçülmedi; alt sınır tuvalin dolma süresi: önceki görünür koşularda 1,0–1,5 sn).
- Sentry bayrağı: çevrimiçi sayfada `setTimeout.__ydsKarsilama` `false`. Sebep büyük olasılıkla Sentry'nin `setTimeout` sarmalı. Karşılama kısaltmasının etkisi bu koşularda doğrudan görülemedi (örtü kapısı baskın). Sarmalın çalışıp çalışmadığı örtü kalkınca ölçülmeli.

## 5. Bulgu: çift anahtar (Uploads ↔ bookN)

| Durum | ÖNCE 0.7.1 | SONRA 0.7.2 |
|---|---|---|
| Hazırlama sonrası depo | 609 kayıt, 187,9 MB, 18 çift sayfa (9,6 MB) | 591 kayıt, 178,4 MB, 0 çift |
| Kitabı ağ açıkken 1 kez açtıktan sonra | 1023 kayıt, 318,9 MB (medyan, n=8) | 593 kayıt, 178,6 MB |
| Çift anahtarlı sayfa | 429 (345…467); fazla disk 140,3 MB (113,7…153,4) | 0 |
| 30 sn içinde `Uploads/…/pages` ağdan | 228,5 istek, ≈ 72,8 MB toplam ağ | 0; 280 istek depodan |

- ÖNCE: okuyucu önyüklemesi her sayfayı `Uploads/WebDijitapDosyalar/<id>/pages/N.png` adresiyle ister. Depo `bookN/pages/N.png` anahtarıyla saklamıştı; eşleşmez, tüm kitap bir daha iner ve ikinci kayıt olarak yazılır. Her açılış ≈ 131 MB ağ + disk.
- SONRA: `depo.esle()` iki adresi tek anahtara eşliyor. İndirilmiş kitapta açılış ağsız; disk büyümüyor.
- Açık kalan çift: `Uploads/…/data/Focus.xml` (3,5 KB, dinamik dosya; eşleme yalnız sayfa/küçük resimde). Küçük, ama aynı sınıf.

## 6. Pencere ve odak doğrulaması

| Kanıt | Sonuç |
|---|---|
| Koşu sayısı | 58 (hazırlama 2, ilk açılış 20, ağ açık 16, ağ kapalı 6, atlama 6, tanı 8) |
| Ön plandaki uygulama (`lsappinfo front`, 3 sn aralık) | 957 örnekte Electron ön planda **0 kez**. Görülen: Google Chrome, Code, AnyDesk, loginwindow, OneDrive (öteki iş) |
| Ekranda pencere (`CGWindowListCopyWindowInfo` OnScreenOnly, 5 sn aralık, Electron pid'leri) | maks **0** |
| Süreç kapanışı | 58/58 koşuda Electron ağacı kapalı (`ps`). Son kontrol: `masaustu-f0*/node_modules/electron` satırı 0 |
| Kimin pid'i | Yalnız kendi başlattığım pid'ler kapatıldı. `masaustu-f0-072` içindeki öteki ajanın süreçlerine dokunulmadı |

İlk gizli deneme sırasında `ps` satırı:
`10524 10507 0.0 182176 …/masaustu-f0/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron -r …/kabuk-perf-olcum/kanca.js --remote-debugging-port=9411 --disable-renderer-backgrounding --disable-background-timer-throttling --disable-backgrounding-occluded-windows .`
`pencere-say 10524` → `{"toplam":22,"benim":[]}`. `lsappinfo front` öncesi ve sonrası aynı (AnyDesk).

Not: `kanca.js` Dock simgesini gizler. Kancasız 0.7.1 (`F0_GIZLI=1` tek başına) Dock simgesi gösterebilir; bu koşulmadı (Dock simgesi de dikkat çeker).

## 7. Ek gözlemler

- İlk açılışta SONRA 10 koşunun ilk 5'inde zincirde ≈1 sn'lik tek duraklamalar vardı (ör. `CheckZKitapAllowForWebZKitap` 1072 ms; `main.js` indirmesi 1106 ms). Sonraki 5 koşuda yoktu (2372–3178 ms). Analiz belgesindeki "küçük dosya 1,2 sn" kuyruğuyla uyumlu; nedeni yine ölçülmedi. İlk açılış medyanındaki −9% bu yüzden güvenilir sayılmamalı.
- Webz dışı çıkan istek ≈68–72 / 30 sn (ÖNCE 68, SONRA 71,5). Çoğu `akillitahta.ndr.ist` (okuyucu; ≈66 istek, `gecir` yolu) ve kütüphane raf/kapak/poster çağrıları. İki sürümde yakın; kitap açılışını geciktirdiği görülmedi.
- Disk: `kosu/` mantıksal 19 GB (çoğu APFS klonu; gerçek yazım birkaç GB, ölçülmedi). Disk %99 dolu. `rm` yasak olduğu için silinmedi. Silinebilir: `kosu/*/veri/depo`.

## 8. Dosyalar

Kök: `/private/tmp/claude-501/-Users-nadir/006cff11-8d65-4460-944b-a19c21ec727c/scratchpad/kabuk-perf-olcum/`

| Dosya | İçerik |
|---|---|
| `sonuc/<mod>-<once\|sonra>.jsonl` | Ham koşu kayıtları (hazirla, taze, ac, cevrimdisi, atla, sonda) |
| `sonuc/deneme/` | Tablolara girmeyen ilk denemeler |
| `kosu/<mod>-<sürüm>-<n>/veri/f0-olcum.jsonl` | Kabuğun yakalayıcı günlüğü (istek başına kaynak: ağ/depo) |
| `kosu/<mod>-<sürüm>-<n>/ag-kanca.jsonl` | Bağımsız ağ sayacı (kanca): kabuğun çıkardığı her istek |
| `kosu/<mod>-<sürüm>-<n>/uygulama.log` | Uygulama çıktısı |
| `ozet.md`, `ozet.json` | Otomatik tablolar (`node ozet.js`) |
| `olc.js`, `kanca.js`, `izleyici.js`, `depo-say.js`, `ozet.js`, `incele.js`, `api-sure.js`, `sonda-kaynak.js`, `pencere-say(.swift)`, `hepsi.sh`, `hepsi2.sh` | Araçlar |
| `log/*.log` | Koşu başına tek satır özet |

Yeniden üretim: `node olc.js --mod ac --tekrar 5` (taban `kosu/hazirla-*-1/veri` gerekir; `node olc.js --mod hazirla --tekrar 1 --surum once|sonra`).
