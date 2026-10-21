#!/bin/bash
# MERKEZİ MOTOR BEKÇİSİ — tur sarmalayıcısı (21.10). `motor-bekcisi.js --uygula --json` koşar,
# eski motorlu platformları ntfy `bekci` kanalına bildirir (`~/.empp-agent/alarm-bildir.sh`:
# yalnız durum değişimi, 24 sa soğuma, tek özet). Silme yok.
# Ortam: MB_REPO (paketleyici deposu) · MB_UYGULA=0 → kuru (DB'ye yazmaz) · ALARM_BILDIR (alarm
#   katmanı yolu) · motor-bekcisi.js'in ortamı (EMPP_MOTOR_KANONIK, MOTOR_BEKCI_SQL).
# Çıkış: motor-bekcisi.js'in çıkışı (0 eski yok · 1 eski var · 2 ölçülemedi ya da DB'ye yazılamadı).
set -u
REPO="${MB_REPO:-$HOME/01dev/electron-multi-platform-packager}"
NODE="${MB_NODE:-node}"
ARG="--json"
[ "${MB_UYGULA:-1}" = "0" ] || ARG="--uygula --json"
J=$(cd "$REPO" && "$NODE" tools/motor-bekcisi/motor-bekcisi.js $ARG)
RC=$?
. "${ALARM_BILDIR:-$HOME/.empp-agent/alarm-bildir.sh}"
alarm_baslat "motor-bekcisi"
if [ "$RC" -eq 2 ]; then
  H=$(printf '%s' "$J" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).hata||"")}catch(e){console.log("çıktı okunamadı")}})')
  alarm_ekle "motor:olcum" "motor bekçisi ölçemedi/yazamadı: ${H:-sebep yok}" "merkez kanonik.json ve srv21 pipeline-sql erişimini denetle"
elif [ "$RC" -eq 1 ]; then
  while IFS="$(printf '\t')" read -r P N SHA ORN MERKEZ; do
    [ -n "$P" ] || continue
    alarm_ekle "motor:$P" "$P: $N paket eski motor ($SHA ≠ merkez $MERKEZ; ör. $ORN)" \
      "üretici makinenin kanoniğini eşitle (scripts/motor-kanonik-doldur.js), sonra yeniden üret"
  done <<EOF
$(printf '%s' "$J" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);for(const [p,o] of Object.entries(j.ozet||{}))if(o.eski>0)console.log([p,o.eski,o.eskiSha.join(","),o.eskiOrnek.join(","),j.merkez.sha12].join("\t"))})')
EOF
fi
alarm_bitir
printf '%s\n' "$J"
exit "$RC"
