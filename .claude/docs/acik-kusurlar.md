# Açık kusurlar / karar bekleyenler

> Kod değişikliği içermez — yalnız kayıt. Bir madde çözülünce buradan silinir,
> karar/düzeltme ilgili sözleşmeye veya `changelog.md`'ye taşınır.

## G sürüm numarası üç bağımsız yerden üretiliyor — karar Nadir'de

Kaynak: `~/.empp-agent/arastirma/g-surum-ad-alani-onerisi-20260926.md` (26.09, kod yok).

Biçim tek (`2.<panel>.<N>`) ama üç ayrı yerden bağımsız üretiliyor: (1) paket claim'i DB'de
platform başına `paket_sayaci`, (2) `g-yayin/yayinla.js`'in kendi `sonraki()` hesaplaması (DB'yi
görmez), (3) elle geçilen `--surum`. İstemci üçünü TEK kıyasa sokuyor (kurulu = max(paket sürümü,
G sürümü); yeni manifest ancak KESİN büyükse uygulanır) — bu yüzden platform sayaçları ayrışırsa
(S2) veya yeni paket G'den büyük numarayla çıkarsa (S3) G içeriği sessizce atlanıyor/kayboluyor.
Rapor üç seçenek sunuyor (A: tek ortak sayaç; B: paket numarası ≠ G içerik numarası, istemci
yalnız G'yi kıyaslar — ÖNERİLEN; C: içerik özetine bağlı tekillik, A/B'nin üstüne). Ölçülen: DB
`paket_sayaci` canlıda tüm platform satırlarında 0 — G3 numaralı paket sahada henüz yok, değişiklik
için en ucuz an şimdi. Nadir'e 3 açık soru: B mi A mı? Taze kurulumda canlı son G yeniden uygulansın
mı? Panel kodu olmayanlar `2.0.<sayaç>` + panel "asla küçülmez" kaydı onaylı mı?

## Üç düzeltme `canli-aday-20260928` dalında kaldı, agent-mode'a birleşmedi

Doğrulama (`git merge-base --is-ancestor <commit> agent-mode`, 2026-10-01, worktree `knowhow-20261001`
üzerinden): aşağıdaki üç düzeltme yalnızca kendi dallarında ve `canli-aday-20260928`'de duruyor,
`agent-mode`'un atası DEĞİL — yani bugünkü çalışan koda dahil değiller.

| Düzeltme | Dal | Konu |
|---|---|---|
| `mainjs-sablon-sozdizimi` | `mainjs-sablon-sozdizimi` | main.js şablon `\n` kaçış hatası + `vm.Script` sözdizimi kapısı |
| `cambridge-kapi-runner` | `cambridge-kapi-runner` | İmpark-dışı yayınevi (Cambridge) savunma kapısı (`imparkKaynakliMi`) |
| `s1-kimlik-tolerans` | `s1-kimlik-tolerans` | S1 görsel benzerlik (12.0) / yer tutucu stddev (5.0) eşikleri |

Ayrıca (bu görevin kapsamı dışında ama aynı doğrulamayla bulundu): `bos-flexibleitems` dalındaki
0 bayt `flexibleItems.json` onarımı (`bosJsonOnar`) da agent-mode'un atası DEĞİL — aynı birleştirme
borcuna dahil edilmeli.

Bu dört dal Şef tarafından `agent-mode`'a birleştirilmeden, gotchas.md/kitap-kaynak-sozlesmesi.md'deki
ilgili kayıtlar "belgelendi ama koda yansımadı" durumundadır.

## Masaüstü kabuk 0.7.2 (`~/.empp-agent/arastirma/masaustu-f0-072`) — açık kalemler (26.10)

| # | Kalem | Ölçüm | Önerilen |
|---|---|---|---|
| 1 | KAPANDI 27.10 (0.7.3): `flasTara(ayarlar={})` enjekte edilebilir (`adaylariBul`), `test/yayin-hizi.test.js` sahte sürücü listesiyle koşar; tam mutant koşusu 485/485, npm test 665/663/0/2 (ajan raporu `kabuk-oto-guncelle/RAPOR.md`). Eski: gerçek `/Volumes` taraması 298 sn, yük altında 20 sn zaman aşımı | 27.10 ajan + şef kapısı | — |
| 2 | KAPANDI 27.10: 0.7.2 besleme canlı — YDS win/linux/mac + Gold win/linux/mac manifestleri 0.7.2 (`yayin.js uygula --platform`, her biri `dogrula` temiz). İlk Windows derlemesi kökteki `marka.json`ı eski `markalar/yds/` kopyasıyla ezdi (`rafKapakUcu` düştü) → bekçi `test/marka-dosyalari-esit.test.js`, anı `marka-paketle-kok-ezer-markalar-altina-yaz-2710` | CDN HEAD bayt = yerel, `.sig` doğrulandı | — |
| 3 | Gerçek Pardus'ta arka plan kurulum + "Yeniden başlat" doğrulanmadı | yalnız birim testi + gizli e2e (Mac) | ProBook'ta bellek denemesi |
| 3b | 27.10 21:25: 0.7.3 Setup'lar da imzalı ve CDN'de (manifestler 0.7.3). Öncesi: YDS ve Gold `Setup-0.7.1-x64.exe` 66902 yuvasında imzalandı (İm Park Bilişim, DigiCert, zaman damgalı) ve CDN'de (`guncelleme/kutuphane/{yds,gold}/`, aynı ad). Kalan: kurulan uygulama exe'si + kaldırıcı imzasız (Smart App Control riski); yerel `latest.yml` 0.7.1 sha512/boyut imzasız dosyaya göre — manifest yayınlanırken imzalı dosyadan yeniden üret; USB'ye kopyalanan `Setup.exe` CDN'den geldiği için artık imzalı. 27.10 15:00: 0.7.2 YDS + Gold Setup imzalandı (yuva 88–187 sn pencere, 66–157 sn imza), `win-imza-sonrasi.js` manifesti imzalı dosyadan yeniledi, CDN manifestleri 0.7.2; kalan yalnız kurulan exe + kaldırıcı imzasız | `osslsigncode verify` Succeeded ×4, PE güvenlik dizini 10.448 B | kurulan exe imzası için ayrı yuva turu (NSIS içindeki exe'yi imzalatıp yeniden paketleme) |
| 5 | electron-builder uygulamayı noterliyor ve damgalıyor ama `.dmg` kabına damga basmıyor (`stapler validate` dmg: ticket yok; 0.7.1 dmg'si damgalıydı) | 27.10 YDS/Gold 0.7.2 dmg ölçümü | `araclar/mac-dmg-noter.sh <mac dizini>` (notarytool + staple + `latest-mac.yml` dmg satırı) paketlemeden sonra, `yayin.js`den önce; yedek yml'yi `_imzasiz/`e taşı (yayın betiği dizindeki her dosyayı yapıt sayar) |
| 4 | Çekirdek dosyada kalıcı 403 set "hazır değil" kalır, bildirim yok; kesik gövde yalnız istek hatasıyla yakalanır (Content-Length kıyası yok) | ajan raporu `kabuk-indirme-uyarisi/RAPOR.md` | Content-Length ≠ gövde → geçici; 403'ü ayrı sınıf yap |
| 6 | Anahtar zincirindeki notarytool profili `empp-notary` 27.10 15:08–16:47 arasında kayboldu (login/openvpn/System zincirlerinde yok; silen oturum bulunamadı); 0.7.3 Mac derlemeleri `No Keychain password item found` ile düştü | 27.10 17:00 `security find-generic-password`, `notarytool history --keychain-profile` | Geçici yol uygulandı: App Store Connect API anahtarı (`APPLE_API_KEY/APPLE_API_KEY_ID/APPLE_API_ISSUER`, electron-builder 26'da profilden önce; `mac-dmg-noter.sh` aynı değişkenleri okur). Kalıcı karar Nadir: profili yeniden kur (`notarytool store-credentials empp-notary`) ya da API anahtarı yolunu standart yap; silinme sebebi araştırılır |
| 7 | **0.7.4 arayüz paketi hazır, YAYINLANMADI** (klon `~/.empp-agent/arastirma/masaustu-f0-074`, 28.10): 1 kapaksız set markalı yer tutucu (rozet + ad + yayınevi logosu; kapak temizliği `:scope > img`, eski `img` seçicisi logoyu siliyordu) · 2 ızgara/liste görünümü (listede iki düğme alt alta; yan yana ad 60 px kalıyordu) · 4 kitap çipleri KALKTI (Nadir 28.10: Pupil's Book / Workbook ayrımı kartta yok, kitaplar set açılınca okuyucuda) · 5 ipucu çubuğu dokunmatikte kapalı · 6 koyu temada SVG wordmark · 7 tema ayarı (`nativeTheme`) · 8 ilk açılış karşılama · 9 İndir ve Aç bildirimi · 13 Çıkış düşük vurgulu · güncelleme bandı 56 → 32 px (Nadir 28.10 "çok daha az yer"). Benzetim: `~/Benzetim/kabuk-074/index.html` (yerel sunucu 127.0.0.1:3765; claude.ai artifact sunucusu 28.10 'not found') | npm test 674/672/0/2 (`scratchpad/sim-074/test-074-6.log`), köprü testi 8/8, ekran görüntüleri 1440×900 (`sim-074/ss/11-13`) | Nadir: 3 (tek birincil düğme) / 10 (çöp Ayarlar'a) / 11 (köşe çipi) kararları benzetim anahtarlarından; onay sonrası `marka-paketle` yds/gold × win/linux/mac → 66902 imza (kilit protokolü) → `mac-dmg-noter.sh` → `yayin.js uygula/dogrula` |
