#!/bin/bash
# 照明サービスが残した点灯・消灯の履歴を sleep.1zworks.com に送る。
# launchd が、履歴が変わった時と毎日 23:50 に動かす。毎回まとめて送るので、届かなかった分は次で埋まる
set -uo pipefail
HISTORY="$HOME/.local/share/sleep/lights.log"
TOKEN="$HOME/.config/sleep/token"
[ -s "$HISTORY" ] || exit 0

for wait in 0 5 20 60; do
  sleep "$wait"
  # トークンは引数に出さず、標準入力の設定で渡す
  if tail -n 1000 "$HISTORY" |
    /usr/bin/jq -Rnc '{lights: [inputs | split(" ") | select(length >= 2) | {at: .[0], on: (.[1] == "on")} + (if .[2] == "guess" then {guess: true} else {} end)]}' |
    /usr/bin/curl -fsS --max-time 15 -o /dev/null -X PUT -H 'content-type: application/json' \
      -K <(printf 'header = "authorization: Bearer %s"\n' "$(cat "$TOKEN")") \
      --data-binary @- "${SLEEP_URL:-https://sleep.1zworks.com}/lights"; then
    exit 0
  fi
done
echo "$(date '+%F %T') 送れなかった" >&2
exit 1
