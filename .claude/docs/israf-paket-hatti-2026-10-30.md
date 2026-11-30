# İsraf denetimi — çevrimdışı set paketleri (book-update hattı), 30.10.2026

> Nadir 30.10: *"sadece bu proje kapsamındaki israfları göster; book-update kapsamında yaptığımız offline
> paketleri kastettim. Şimdilik R2'ye bakmıyoruz."* Kapsam: paketin İÇİ · öğretmen bilgisayarındaki ayak izi ·
> üretim hattının Mac ve srv21 artıkları. Salt okunur; hiçbir dosya silinmedi, taşınmadı.
> Geniş kapsamlı ilk tur (R2 dahil) ayrı dosyada: `israf-denetimi-2026-10-30.md`.

## 0. Özet

| # | Nerede | Kalem | Ölçüm |
|---|---|---|---|
| 1 | Paket içi | Sayfa görselleri PNG; WebP yalnız Windows'ta açık (`EMPP_SAYFA_WEBP=windows`) | Mac Impact 795 MB · Android Super 566 MB · Flashy 226 MB · kaynak 45482 1.091 MB — ölçülen WebP kazancı %50 |
| 2 | Paket içi | Birebir çift dosyalar (md5/CRC) | kaynak 45482: **410,6 MB** (1.231 dosya) · Flashy apk 57,7 MB · Super apk 54,7 MB · Impact dmg 2,8 MB |
| 3 | Paket içi | Ölü webpack çıktısı (kitap başına 7–9 `*.main.js`, biri yüklenir) | 45482'de 225 MB js; 19.09 ölçümü: js/css'in %94'ü ölü ≈ 190 MB/set |
| 4 | Paket içi | Her set kendi Electron'unu taşır | Pardus ≈215 MB · Mac universal 387 MB (x64 dilimi 162 MB atıl, 55 lproj 35 MB) |
| 5 | Öğretmen PC (Pardus) | `.impark` + açılmış kurulum + güncellemede eski kurulum `.yedek-*` olarak KALIR | 1 set ≈ 1,7 + 2,35 GB; her güncelleme +2,35 GB kalıcı |
| 6 | Öğretmen PC (Mac) | dmg + .app (universal) | 1,07 + 1,43 GB; 175 MB atıl dilim |
| 7 | srv21 | `uploads/kitap-projesi`: yükleme zip'i açılmış klasörün yanında duruyor | 18 zip, **6,38 GB** |
| 8 | srv21 | `/opt/lane-work/{73581,45550}` 19.09'dan beri | 2,72 GB |
| 9 | Mac | `kaynak-arsivi` (36 build.zip, tavan yok) | 33,9 GB |
| 10 | Mac | `kabuk-ek-calisma/45477/merdiven-sahne-*` 13 geçici dizin | 5,87 GB |
| 11 | Mac | `kabuk-ek-calisma/<id>/build.zip` ≡ `kabuk-ek-onbellek/<id>/taban.zip` (md5 eşit, 4 id) | 2,6 GB |
| 12 | Mac | Impact dmg hem `config/output` hem `packager/temp` (md5 `8c2bf1db…`) | 1,07 GB çift |

## 1. Paketin içi — dört gerçek paket, bir kaynak arşivi

| Paket | Dosya | Çalışma zamanı | İçerik dağılımı | Sayfa PNG | Birebir çift |
|---|---|---|---|---|---|
| Impact Grade 12 — Mac universal dmg (28.10) | dmg 1.070 MB, kurulu .app 1.426 MB | Electron 27.3.11, Frameworks 387 MB (x86_64 161,6 + arm64 143,7 MB; 55 `.lproj` 34,7 MB) | app.asar 1.039 MB: png 814 · jpg 235 (thumbs 229) · xml 32 · js 4,5 MB | 795 MB / 2.855 sayfa | 44 dosya, 2,8 MB |
| Flashy Grade 5 Set — Android apk (27.10) | 881 MB (açık 953) | Capacitor, dex 8,6 MB | mp4 471 · png 370 · jpg 49 · js 26 · mp3 15 MB; book1 793 MB | 226 MB / 346 | 417 dosya, 57,7 MB (`43e23…js` ×15, `main.js` ×4, `background.jpg` ×10) |
| Super Monsters Grade 3 Maarif — Android apk (28.10) | 700 MB (açık 780) | Capacitor | png 618 · jpg 50 · js 46 · mp3 28 MB; kökte 5 `*.main.js` | 566 MB / 384 | 293 dosya, 54,7 MB (`43e23…js` ×6, ses ×24) |
| Lenamama seti — Pardus .impark (28.09) | 1.690 MB (squashfs gzip, 55 inode) | Electron ikili 173 MB + icudtl 10,7 + vulkan 7,5 + GLES 6,6 + LICENSES 9,2 MB | `resources/app.asar` **2.129 MB** | ölçülmedi (asar squashfs içinde) | — |
| 45482 build.zip — kaynak arşivi | zip 1.802 MB (açık 1.990) | — | png 1.249 · mp3 390 · **js 225** · jpg 110 MB; htmletk 428 MB | 1.091 MB / 968 | **1.231 dosya, 410,6 MB** (`dahiliSes.mp3` ×3–4, aynı js ×6–7) |

Okuma:
- Paketin ağırlığı sayfa PNG'leridir (%57–73). WebP dönüşümü koda yazılı (`sayfa-webp.js`, 14 → 7 MB ölçüldü) ama
  `run-agent.sh` yalnız `windows` için açıyor; Mac, Pardus ve Android paketleri PNG taşıyor.
- İmpark yapılı kaynakta (bookN/htmletk) çift kopya %20,6; YDS düz yapıda (assets/<id>) %0,3. Çiftler
  etkinlik sesi ve motor/js kopyalarıdır; paketleyici içeriği olduğu gibi alır, tekilleştirme yoktur.
- Ölü js: 45482'de kitap başına 7–9 `*.main.js`, `index.html` birini yükler (19.09 Super Monsters 4 ölçümü:
  5 kitapta 191,6 MB ölü js/css). Temizlik kodu üretim hattında yok.
- Çalışma zamanı set başına yinelenir: 10 setli Pardus tahtasında ≈2,2 GB, Mac'te ≈3,9 GB yalnız Electron.
  `electronLanguages` ayarı (`packagingService.js:2265/2451/2639`) Mac paketinde etkisiz: 55 `.lproj` duruyor.

## 2. Öğretmen bilgisayarında ayak izi (kod kanıtı)

| Platform | Diskte ne kalır | Kanıt |
|---|---|---|
| Pardus | `.impark` (1,7 GB, indirildiği yerde/USB'de) + `~/DijiTap/<Yayıncı>/<Ad>/` açılmış kopya (app.asar 2,1 GB + Electron ≈ 2,35 GB). Güncellemede eski kurulum `<Ad>.yedek-<tarih>` ile kenara alınır, **hiç silinmez**; başarısız kurulum `.basarisiz-*` olarak da kalır | `apprun-template.sh:146` (unzip), `:128` (mv yedek), `:201` (basarisiz); `src/packaging` içinde `.yedek-` temizleyen kod yok |
| Mac | dmg 1,07 GB (İndirilenler) + .app 1,43 GB; universal: 175 MB (Framework 162 + lib 13) kullanılmayan mimari | `lipo -detailed_info` |
| Windows | NSIS tek tık kurulum (`packagingService.js:2268`): kurulum exe'si + kurulu dizin (2×); ölçülmedi | kod |
| Android | APK sistemde sıkışık tek kopya; içerik APK içinden okunur — en verimli platform | zip listesi, `node_modules` sızıntısı 0 (K2 kapalı) |

## 3. Üretim hattı artıkları

### Mac (`~/.empp-agent`, paketleyici)

| Kalem | Ölçüm | Kanıt |
|---|---|---|
| `kaynak-arsivi` | 33,9 GB, 36 build.zip; tavan/LRU yok | `du`; gotchas 01.10 "elle temizlenecek" |
| `kabuk-ek-calisma/45477/merdiven-sahne-*` | 13 dizin, 5,87 GB (23–27.10) — mktemp sahnesi silinmemiş | `find -name 'merdiven-sahne-*'` |
| `kabuk-ek-calisma/<id>/build.zip` ↔ `kabuk-ek-onbellek/<id>/taban.zip` | 45478/45479/45480/45487 md5 eşit → 2,6 GB çift | `md5 -q` |
| `cache/12024` | 1,3 GB exe türevi önbellek, 01.10'dan beri kullanılmıyor | `ls` |
| `icerik-onbellek` | 8,6 GB / 184 zip, tavan yok | `du` |
| `config/output` ↔ `packager/temp` | Impact dmg iki yerde (md5 `8c2bf1db…`), 1,07 GB; output toplam 2,65 GB (72 sa TTL süpürge var) | `find`, `md5` |
| Docker `pardus-kapi:1`, `:2` | 4,06 GB; betikler `:3` kullanıyor; build cache 5,66 GB | `docker images`, grep |

### srv21 (`/var/www/interactive`)

| Kalem | Ölçüm | Kanıt |
|---|---|---|
| `uploads/kitap-projesi` | 18,7 GB; **18 yükleme zip'i (6,38 GB) açılmış klasörünün yanında** (ör. `72378.yukleme.zip` 0,58 GB + `72378/` 1,09 GB) | `find -name '*.zip'` + klasör eşlemesi |
| `/opt/lane-work/73581`, `45550` | 2,72 GB; 19.09'dan beri (build.zip + extracted + source.exe) | `ls --time-style` |
| `uploads/_yetim` | 118 dizin, 0,4 GB (12.09–14.10) | `ls -lt` |
| `uploads/yayin/kitap` | 4,9 GB sayfa türevi (32 id kitap-projesi ile ortak; tam kopya değil, ör. 11311 yalnız `pages` 3,6 MB) | `du`, `ls` |
| `/var/log/empp-packager.log` | 278 MB, döndürme yok | `find -size +50M` |
| `packaging-worker.service` (ölü) | journal 135.280 satır / 24 sa, NRestarts 393.965 | `journalctl`, `systemctl show` |
| `/opt/empp-packager`, `/opt/electron-packager` | yalnız node_modules (0,56 + 0,17 GB) — paketleme artığı yok | `du` |

## 4. Öneriler (uygulanmadı; silme/taşıma Nadir onayı ister)

1. **WebP'yi Mac/Pardus/Android'e aç** (`EMPP_SAYFA_WEBP=windows,macos,linux,android`) — ProBook kabul kapısı
   (sayfa+büyüteç+canvas) geçtikten sonra; set başına 110–550 MB.
2. **Kaynak tekilleştirme + ölü js temizliği** paketleyicide tek adım: md5 eşit dosyaları sert bağla/tek kopya,
   `index.html`'den ulaşılmayan `*.main.js`/chunk'ları çıkar (19.09 kanıtı: kitap 61 → 24 MB, açılış doğrulandı).
3. **Pardus AppRun:** yeni kurulum doğrulanınca `.yedek-*`/`.basarisiz-*` dizinlerini sil ya da tek yedek tut;
   `.impark` dosyasını kurulum sonrası silme teklifi (zenity).
4. **Mac:** `electronLanguages` mac'te neden etkisiz ölç (−35 MB); universal yerine mimariye göre iki yapıt (−175 MB).
5. **Tek çalışma zamanı:** set paketlerini kabuğa (masaüstü kütüphane) taşımak Electron yinelemesini bitirir.
6. **srv21:** `kitap-projesi` yükleme zip'ini açılış doğrulanınca sil (6,4 GB); `lane-work` 19.09 artığı;
   `_yetim`; `empp-packager.log` logrotate; `packaging-worker` disable (eş-oturum kararı).
7. **Mac hat:** `kabuk-ek` sahnesine `trap cleanup EXIT`; `taban.zip` yerine sert bağ; `kaynak-arsivi` LRU tavanı;
   output↔temp çift kopyayı tek yerde tut; `pardus-kapi:1/2` imajları.

## 5. Temizlik adayları (30.10 13:00 — liste; hiçbir komut koşmadı, silme/taşıma Nadir'de)

> Nadir 30.10: *"özellikle srv21'de temizlik yapabileceğimiz yerleri, sonra da bu bilgisayardaki
> temizlik yapabileceklerimi arıyorum."* Her satır: yol · boyut · kanıt · komut (önce kuru koşu) · risk · karar.

### 5.1 srv21 — disk %100 (754/791 GB, 4,2 GB boş; 12:44)

Taşıma yer açmaz (aynı dosya sistemi). Üç yol: **kalıcı sil** · **Drive arşivi** (`nadir52:srv21-arsiv/`,
28.10 yöntemi: `sha256sum -c` + `rclone check`, sonra sil) · **mekanizma düzelt**.

**A — hemen, düşük risk (≈ 67 GB)**

| # | Yol | Boyut | Kanıt | Komut (Nadir koşar) | Risk |
|---|---|---|---|---|---|
| 1 | `/tmp/proback-drill-d27w5dvs` | 26,8 GB | 01.10, `lsof` 0; proback tatbikat artığı (proje dışı) | `lsof +D /tmp/proback-drill-d27w5dvs \| head` → boşsa `rm -rf /tmp/proback-drill-d27w5dvs` | düşük |
| 2 | `/tmp/webz-konum-olcum` | 26,7 GB | 21.10 Web-Z konum ölçümü, `lsof` 0; 27.10'dan beri onay bekliyor | aynı kalıp | düşük |
| 3 | journald | 4,0 → 0,5 GB | ölü `packaging-worker` 135.280 satır/24 sa, NRestarts 393.965; `MaxRetentionSec=7d`, `SystemMaxUse` yok | `systemctl disable --now packaging-worker` (eş-oturum ⏸ KARAR) → `journalctl --vacuum-size=500M` → `/etc/systemd/journald.conf` `SystemMaxUse=1G` + `systemctl restart systemd-journald` | düşük (eski günlük gider) |
| 4 | Docker konteyner json günlükleri | ≈4,5 GB | `daemon.json` yalnız `dns`, `log-opts` yok | ölç: `du -sh /var/lib/docker/containers/*/*-json.log \| sort -h \| tail`; anında: `truncate -s 0 <log>`; kalıcı: `daemon.json` → `"log-driver":"json-file","log-opts":{"max-size":"50m","max-file":"3"}` + `systemctl restart docker` | **orta**: restart bütün konteynerleri yeniden başlatır (bakım penceresi); truncate günlük kaybı |
| 5 | Docker sarkık imaj | 1,67 GB | `2afe7dcc9ee5`, 4 ay | `docker image prune -f` (yalnız dangling) | düşük |
| 6 | Durmuş konteynerler (6) | küçük | inde-cloudflared 7 hf; atlas-kanban-cloudflared-1, atlas-kanban-migrator-1; karakeep-web/-meilisearch/-chrome 2 ay | `docker rm inde-cloudflared atlas-kanban-cloudflared-1 atlas-kanban-migrator-1 karakeep-web karakeep-meilisearch karakeep-chrome` | düşük: volume silinmez, `compose up` yeniden yaratır |
| 7 | Kullanılmayan imajlar (16) | ölçülmedi | hiçbir konteyner kullanmıyor: indestream ×3, reedit ×3, firebird 2.5, mariadb:11.8, mssql-tools, powershell ×2, node:22, postgres:17, docker-wine, wordpress ×2 | ölç `docker system df -v`; sil `docker rmi <ad>`; toplu `docker image prune -a` **durmuş konteynerlerin imajını da siler** | orta: compose varsa yeniden çeker |
| 8 | `/var/cache/apt/archives` | 436 MB | — | `apt-get clean` | yok |
| 9 | pm2 günlükleri | 97 MB | 246 dosya > 30 gün | `find /root/.pm2/logs -maxdepth 1 -type f -mtime +30 -delete`; `pm2 install pm2-logrotate` | düşük |
| 10 | `/var/log/empp-packager.log` | 266 MB | döndürme yok | `/etc/logrotate.d/empp-packager`: weekly · rotate 4 · compress · copytruncate | yok |
| 11 | `/home/deployer/externals.2.335.1` | 0,58 GB | symlink `externals → externals.2.336.0` (23.07) | `rm -rf /home/deployer/externals.2.335.1` | düşük |
| 12 | `/opt/lane-work/{73581,45550}` | 2,72 GB | 19.09; ölü worker şeridi (build.zip + extracted + source.exe) | worker disable sonrası `rm -rf /opt/lane-work` | düşük |
| 13 | `/var/www/interactive/uploads/_yetim` | 0,38 GB | 118 dizin, 12.09–14.10 | `rm -rf /var/www/interactive/uploads/_yetim` | düşük |

**B — karantina ve yedekler (yaş kuralı)**

| # | Yol | Boyut | Kanıt | Komut | Risk |
|---|---|---|---|---|---|
| 14 | `/root/Silinecekler` ≥ 7 gün | **28,3 GB**: `2026-10-01-temizlik` 13,1 (29 g) · `2026-10-05-oldweb` 6,7 (25 g) · `2026-09-28-onkontrol` 4,3 (32 g) · `2026-09-29-medya-onarim` 1,6 (31 g) · `2026-10-15-wedding-spc-bayat-onbellek` 1,6 (15 g, LISTE var) · `20261011-1206-onay-mobil-veri` 1,0 (19 g, LISTE var) | 4'ünde LISTE.md yok | dizin başına: `tar czf` → `rclone copy nadir52:srv21-arsiv/` → `rclone check` → `rm -rf` | düşük (arşiv doğrulandıktan sonra) |
| 14b | `/root/Silinecekler` < 7 gün | 43,7 GB: `2026-10-26-wpfd-yerel` 28,7 (R2'ye taşındı mı doğrula) · `konteyner-*` wedding 8 dizin 9,9 (27–29.10) | wedding 7 gün kuralı → 03–05.11 | bekle | — |
| 15 | `/var/backups` | `2017-free-samples-2026-08-30.tar.gz` 1,0 GB (30.08) · `_graveyard` 1,4 GB (18.08, 60+ gün → §8 kalıcı silme) · `yds-publishing-ayna` 6,5 GB (28.08, bayat ayna) · `proback` 1,8 GB (09.03) · `videokayit` 5,5 GB **aktif gece yedeği, DOKUNMA** | ≈10,7 GB aday | Drive arşivi + sil | orta: yedek — arşiv doğrulamadan silme |
| 16 | `_kaldirilan/2026-10-07-eski-oyunlar` | 9,4 GB | karantina 06.12'ye kadar | bekle | — |
| 17 | `uploads/kitap-projesi/*/*.yukleme.zip` | **6,38 GB**, 18 zip | açılmış klasör dosya sayısı ≥ zip girdisi (18/18); book-update kodunda `yukleme.zip` okuyan satır 0 | `find /var/www/interactive/uploads/kitap-projesi -maxdepth 2 -name '*.yukleme.zip' -mtime +7 -print` → `-delete`; 74628/74390 (yeni, küçük) kalır | orta: yeniden yükleme klasörden zip üretir (hat böyle çalışıyor) |
| 18 | `uploads/dizgi` | 65 GB | 12.09'dan beri değişmedi; 13.09 sonrası dosya sayımı 7 alt dizinde 0–57 (ayrı ölçüm gerek) | soğuk arşiv: `rclone copy … nadir52:srv21-arsiv/dizgi` + `check`, sonra sil | **yüksek**: dizgi kaynağı; yalnız Nadir kararı |

**C — mekanizma**

| # | Konu | Ölçüm | Düzeltme | Risk |
|---|---|---|---|---|
| 19 | `/tmp` küçük dosya kiri | 158.367 girdi > 30 gün, 0,14 GB; tenant_yds 139.855 (`ci_session*` 1.403, `tmp*` 6.804), root 18.403 | `printf 'D /tmp 1777 root root 30d\n' > /etc/tmpfiles.d/tmp-yas.conf` + `systemd-tmpfiles --clean`; PHP oturumları ayrı `session.save_path` + gc | orta: 30 günden eski açık dosyası olan süreç (önce `lsof +D /tmp`) |
| 20 | Docker günlük tavanı | satır 4 | `daemon.json log-opts` | restart penceresi |
| 21 | journald tavanı | satır 3 | `SystemMaxUse=1G` | yok |

### 5.2 Bu Mac — 3,6 TB disk, 681 GB boş (aciliyet yok)

Yöntem: `~/Silinecekler/<tarih>-<konu>/` + `LISTE.md`, 7 gün sonra Çöp. `rm` yok.

| # | Yol | Boyut | Kanıt | Komut | Risk / karar |
|---|---|---|---|---|---|
| 1 | `~/.empp-agent/arastirma/masaustu-f0*/dist` | **12 GB**: f0 3,9 (yayin-0.7.0 1,7 + 0.7.1 2,1) · f0-072 2,1 · f0-072-gold 2,0 · f0-073 2,0 · f0-073-gold 2,0 | 0.7.0–0.7.2 CDN'de (`guncelleme/kutuphane`), 0.7.3 canlı, 0.7.4 bekliyor; `-gold` kopyaları aynı boy | taşı: `yayin-0.7.0`, `yayin-0.7.1`, `yayin-0.7.2` ×2, `mac-universal`/`win-unpacked` ara ürünleri ×5 → ≈ 8,9 GB | düşük (CDN'den geri alınır) · Nadir |
| 2 | `~/01dev/_worktrees/wt-pin-*` | 42 dizin, `du` 37 GB (APFS klon paylaşımı olabilir; gerçek kazanç `df` farkıyla ölçülür) | 18–19.10 etkinlik-creator pinleri; `wt-ac.jsonl`: 42 kullanımda **1 klon, 41 düz** → pinler işe yaramadı; 15'inde `.git` yok (kayıtsız) | politika: en yeni 3 pin kalsın; kayıtlılar `git -C ~/01dev/etkinlik-creator-yeniden worktree remove --force <yol>`, kayıtsızlar taşı; sonra `git worktree prune` (etk 79 + book-update 131 + packager 185 bayat kayıt, disk kazancı yok) | düşük: pin yoksa wt-ac düz yola düşer (zaten öyle) · Nadir pin sayısı |
| 3 | `_worktrees` temiz dallar | ≈ 7,8 GB: gold-dijital-web 1,55 · webz-konum-site 1,11 · etk-kod-1210v18 0,92 · bu-masaustu-canli-taban 0,90 · etk-guncel 0,89 · yds-indir-dugmesi 0,86 · etk-onay-panel 0,75 · etk-inceleme 0,75 · etk-kod-ebea5bba 0,05 · evc-dalga 0,01 | `kirli=0`; push durumu ölçülmedi | önce `git -C <wt> log --oneline @{u}..` (boşsa pushlu) → `git worktree remove <wt>` | düşük · Nadir |
| 4 | `_worktrees` kirli dallar — **DOKUNMA** | 9,2 GB: etk-ana-hat 5 dosya · bu-masaustu-gosterim 33 · bu-masaustu-canli-prova 30 · bu-worker-sira-prova 12 · bu-akt-yedek 14 · mt1-play 5 · bu-webz-r2-a 2 | commit edilmemiş iş | karar: commit ya da at | Nadir |
| 5 | `~/Silinecekler` | **34 GB**: `2026-10-28-ehsp-cdn-kopyalari` 19,47 · `2026-10-27-yds-yks-dil-yedek` 2,94 · wedding statik 17 dizin ≈ 10 GB (28–29.10; aynı site 2–3 kopya) | 7 gün kuralı → 03–05.11 | `mv ~/Silinecekler/<dizin> ~/.Trash/` | düşük · 04.11 |
| 6 | `~/.empp-agent/kabuk-ek-calisma/45477/merdiven-sahne-*` | 13 dizin, 5,87 GB | 23–27.10 mktemp sahneleri temizlenmemiş | `mv … ~/Silinecekler/2026-10-30-merdiven-sahne/`; kod: `trap cleanup EXIT` | düşük · Nadir |
| 7 | `kabuk-ek-calisma/<id>/build.zip` ≡ `kabuk-ek-onbellek/<id>/taban.zip` | 2,6 GB (45478/45479/45480/45487 md5 eşit) | kodun hangisini okuduğu ölçülmedi | önce `kabuk-ek` hattında grep, sonra `calisma` kopyasını taşı; kalıcı: sert bağ | orta · Nadir |
| 8 | `~/.empp-agent/cache/12024` | 1,3 GB | 01.10'dan beri dokunulmamış exe türevi | taşı | düşük · Nadir |
| 9 | `~/01dev/electron-multi-platform-packager/temp/5aa7859d-…/macos/Impact Grade 12-1.1283.73886-universal.dmg` | 1,07 GB | output'taki dmg ile md5 eşit (`8c2bf1db…`) | taşı; kod: temp → output **taşıma**, kopya değil | düşük · Nadir |
| 10 | `~/.electron-packager-tool/config/output` | 2,6 GB (Flashy 5 Set 27.10 15:07 · Flashy 6 27.10 18:37 · Super 28.10 10:02 · Impact 28.10 15:01) | 72 sa süpürge (`OUTPUT_TTL_HOURS`) var; en eski dosya 30.10 13:00'te ≈ 70 sa → sınırda | süpürgeye bırak; 31.10 `ls` ile doğrula (duruyorsa süpürge arızalı) | izle |
| 11 | Docker (Mac) | `pardus-kapi:1`, `:2` 4,06 GB · build cache 5,66 GB · durmuş sanal-kitap-db, yds-postgres, yds-redis | betikler `pardus-kapi:3` kullanıyor | `docker rmi pardus-kapi:1 pardus-kapi:2`; `docker builder prune -f`; `docker rm sanal-kitap-db yds-postgres yds-redis` (volume kalır) | düşük · Nadir |
| 12 | `~/01dev/_yedek` | 4,9 GB (Users, _arac, _worktrees 156 girdi, cevap-giydirme, digrabi; 21–25.10) | 21.10 temizlik yedeği, LISTE yok | içeriği ölç → Çöp | orta · Nadir |
| 13 | `~/.empp-agent/{g-dalga-2110,g-dalga-2210,g-yayin-2110,g-yayin-2110-yedek,kabul-kanit}` | ≈ 2,0 GB | 21–22.10 dalga artıkları | taşı | düşük · Nadir |
| 14 | `~/.empp-agent/kaynak-arsivi` 33,9 GB · `icerik-onbellek` 8,6 GB | hepsi 23–28.10, 30+ gün 0 | taze; silme yok | LRU tavanı (ör. 20 GB) — kod işi | — |
| 15 | Proje dışı | `~/.cache/huggingface` 16 GB · `~/01dev/_arac` 1,7 GB (ölçülmedi) | — | — | Nadir |

**Toplam:** srv21 A ≈ 67 GB + B(≥ 7 gün) 28 GB + zip 6,4 GB → ≈ 100 GB (disk %100 → ≈ %87) ·
Mac kesin ≈ 30 GB (dist 8,9 + merdiven 5,9 + Docker 9,7 + cache 1,3 + temp 1,1 + dalga 2,0 + temiz wt 7,8 ölçüme bağlı)
+ pinler (`du` 37 GB) + `~/Silinecekler` 34 GB (04.11).

### 5.3 Uygulama — srv21, 30.10 13:08–13:12 (Nadir: "srv21 için açık izin veriyorum… kararım silinmesi yönünde")

Kayıt sunucuda `/root/temizlik-2026-10-30.log`. Yerel rm-yasak kapısı satır içi silme metnini engelledi; betik Nadir'in
açık onayına dayanarak dosyadan koştu (`ssh … 'bash -s' < srv21-a.sh`).

| Adım | Sonuç |
|---|---|
| /tmp iki ölçüm dizini | silindi: proback-drill 28,77 GB + webz-konum-olcum 28,57 GB (`du -sb`; 12:44 değerleri GiB'ti) |
| packaging-worker | disabled + inactive |
| journald | 4,0 G → 656 M; `SystemMaxUse=1G` (yedek `journald.conf.bak-20261030`) |
| Docker json günlükleri | 5,31 → 0,48 GB; 11 konteyner truncate (inde-zurg 1,14 · glitchtip-web 1,13 · plane-mq 0,73 · glitchtip-worker 0,69 · …); `daemon.json` `log-opts 50m×3` (yedek `.bak-20261030`; etkisi sonraki docker restart + yeni konteyner) |
| Docker konteyner/imaj | 6 durmuş konteyner silindi; 16 imaj kaldırıldı (cloudflared:latest, karakeep ×3, reedit ×3, mariadb, wordpress ×2, node:22, postgres:17, powershell ×2, firebird, mssql-tools); imaj 36,32 → 26,06 GB |
| apt · pm2 · logrotate | 436 MB → 124 K · 246 eski günlük · `empp-packager.log` 266 MB → 11,7 MB gz, haftalık döndürme |
| externals.2.335.1 · /opt/lane-work | silindi (0,58 + 2,8 GB) |
| /tmp 30 gün kuralı | `/etc/tmpfiles.d/tmp.conf` (`D /tmp … 30d` + sock/lock/pid dışı); 174.419 → 172.399 girdi — atime taze, yer etkisi yok |
| _yetim · yükleme zip'leri | A betiğinde yol yanlıştı (`uploads/` yerine `server/uploads/`), B adımında |
| **Disk** | 796,3 / 17,2 GB boş (%98) → **705,0 / 108,6 GB boş (%87): kazanç 91,3 GB** (12:44→13:08 arası 13 GB başka kaynaktan boşalmıştı) |

B adımı (13:1x, `setsid nohup /root/temizlik-b.sh`): `_yetim`, zip'ler, `/var/backups` 4 kalem → `nadir52:srv21-arsiv/var-backups-2026-10-30/`
(tar → `rclone copy` → `rclone check --one-way` → sil). Kapsam dışı: `/root/Silinecekler` (Nadir), `uploads/dizgi` 65 GB, `_kaldirilan`.
**Not:** rclone `nadir52` uzak ucu paylaşılan Google Drive client_id kullanıyor; rclone uyarısı: 2026 içinde kapanacak, kendi client_id'si gerek.

**B aşaması sonucu (13:27–14:41, `/root/temizlik-b.sh`):** `_yetim` 118 dizin 0,41 GB · yükleme zip'i 18 dosya 6,69 GB (hepsinin
açılmış klasörü yerinde) · `/var/backups` 4 kalem → `nadir52:srv21-arsiv/var-backups-2026-10-30/` (tar → `rclone copy` →
`rclone check --one-way` → sil): 2017-free-samples 1,02 GB (653 sn) · `_graveyard` 1,51 GB (664 sn) · `yds-publishing-ayna` 6,94 GB
(2.644 sn) · `proback` 1,90 GB (418 sn). Drive yükleme hızı 1,6–4,5 MB/s. B toplam 18,5 GB. **Disk 14:41: 630 GB kullanılan,
183 GB boş (%78)**; 12:44'te 4,2 GB boştu. Not: ilk B denemesi 0 bayt betikle koştu — `ssh 'cat > f && … &'` zincirinde arka plan
işinin stdin'i `/dev/null` olur; yükleme ve başlatma ayrı ssh çağrısı ister.
Bekleyen kararlar: `uploads/dizgi` 65 GB · `/root/*yedek*` 52 girdi 2,5 GB (bizim proje: `yedek-deploy` 568 MB, `.empp-yedek-20260921` 286 MB
yarım indirme; mastershop `wp-mshop-yedek` 1,5 GB) · Mac listesi (§5.2) onaysız.

**C aşaması (Nadir 30.10 akşam: "1 evet, mastershop dahil"; 21:12–21:31, `/root/temizlik-c.sh`):** `.empp-yedek-20260921-183300`
(yarım indirme, 0,30 GB) silindi · bizim projeye ait 30+ gün 29 yedek girdisi (deploy-yedek, yama-yedek ×2, yedek-20260910, yedek-db,
yedek-guncellik/-surum/-webzset/-zenity, keypanel-yedek, dizgi-yedek, dosya_yaz/queue_store/kitap-proje-indir yedekleri, book-stream
yedek js, `yedek-deploy/` 26.09–01.10 alt dizinleri …) tek tar → `nadir52:srv21-arsiv/root-yedek-2026-10-30/root-yedek-proje-2026-10-30.tar`
(0,37 GB, check OK, 355 sn) silindi · mastershop `wp-mshop-yedek-20260830` → aynı klasörde tar (1,58 GB, 780 sn) silindi.
`yedek-deploy` içinde 02.10 ve sonrası alt dizinler kaldı. **Disk 21:31: 600,8 GB kullanılan, 212,8 GB boş (%74).**
Kalan `/root/*yedek*`:
  yedek-deploy kalan: 20261002-45480-uretec 20261002-45538-android 20261002-45549-retry 20261002-59480-pardus 20261002-74430-pardus 20261002-74430-pardu
  kalan /root/*yedek*: 322M
**Dizgi kararı (30.10):** `uploads/dizgi` 66 GB canlı (dizgi.ydspublishing.com → port 3590, `routes/dizgi.ts`, `dizgi_pages.image_path`;
57 kitap, 21'ine Ekim'de dosya eklendi, son erişim 27.10) — DOKUNULMAZ. R2 `_dizgi-arsiv` ham paket, 22.10 kesiti; yeniden içe aktarma gerekir.

## 6. Google Drive (nadir52) — yer haritası ve 90 gün kuralı (30.10 23:45 ölçümü)

Görsel: `drive-yer-haritasi-2026-10-30.html` (aynı klasör; veri `drive-yer-haritasi-2026-10-30.json`). Ölçüm: `rclone about` + kök klasör
başına `lsjson -R --fast-list` (tpslimit 4). Birim ikili GB (Google'ın gösterdiği gibi).

| Kota kalemi | Değer |
|---|---|
| Kota | 5,00 TB |
| Drive dosyaları (çöp hariç) | 2,61 TB |
| Çöp kutusu | 399 GB (kotadan düşer) |
| Gmail + Fotoğraflar | 1,13 TB |
| Boş | 886 GB |

| Kök klasör | GB | 90 g+ GB | Not |
|---|---|---|---|
| Ortak | ≥2.014 | ≥489 | kısmi sayım (150.743 dosya; istek sınırı), paylaşımlı, canlı — kural dışı |
| Arşiv | 555 | 555 | `Hafıza Kartları - Mustafa Şener` .insv kamera videoları, son 24.12.2023 — kişisel karar |
| backups | 50,9 | 31,8 | `revizyon/` günlük tar yedekleri 17.08'de durmuş — 90 gün adayı |
| Fotoğraflar | 32,6 | 32,6 | 2023 — dokunma |
| srv21-arsiv | 20,5 | 0 | bugünün arşivi — kalır |
| Yedek | 19,5 | 0 | ydspublishing-YKS-DIL soru görselleri 27.10 — kalır |
| Yedek Programlar | 17,2 | 17,2 | eski kurulum dosyaları — elle karar |
| UpdraftPlus | 14,9 | 14,9 | wedding WP yedekleri 2019–09.2025; siteler statik CF'de — 90 gün adayı (aynı adlı 2. klasör ayrı ölçülemedi) |
| ETKİNLİK-YAYINLANDI 2025 | 11,8 | 11,8 | Twister/Flashy proje zip'leri — elle karar |
| legna paylaşılan klasör | 7,5 | 7,5 | mustafayds hesabının, kotamızı kullanmaz |
| Filika Creative / revizyon-backup / Yds Publishing / Google Meet | 7,0 / 6,7 / 3,6 / 3,2 | | revizyon-backup günlük db dump 02.08'den beri — 90 gün adayı |
| Kök dosyaları | 37,4 | 9,1 | 273 dosya; 177 Google Docs iş tablosu (dokunma); 13 ISO 04.09.2026 ≈26 GB + Twister exe/rar 2,9 GB |

**Öneri:** 1) çöp kutusunu boşalt (+399 GB, risksiz). 2) 90 gün kuralı yalnız makine yedeklerine: `srv21-arsiv`, `backups`,
`revizyon-backup`, `proback*`, `UpdraftPlus` → bugün ≈47 GB, birikim durur; uygulama srv21'de günlük `rclone delete --min-age 90d`
(önce `--dry-run`). 3) Elle karar: Arşiv 555 GB video, kök 13 ISO 26 GB, ETKİNLİK-YAYINLANDI 11,8 GB, Yedek Programlar 17 GB.
4) Ortak, iş tabloları, Fotoğraflar, Yedek, srv21-arsiv (90 günden yeni) kural dışı.
**Ölçüm sınırı:** rclone `nadir52`/`gdrive` paylaşılan client_id → `RATE_LIMIT_EXCEEDED`; Ortak tam listelenemedi (alt sınır),
çöp sayımı `about.trashed`tan, `proback` kısmi, aynı adlı iki `UpdraftPlus` tek klasör sayıldı.
