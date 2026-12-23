#!/bin/bash
# Mac に同期を入れる。先に ~/.config/sleep/token（Worker の PUBLISH_TOKEN と同じ値）を作っておく
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
LABEL=com.1zworks.sleep-sync
DIR="$HOME/.local/share/sleep"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
[ -s "$HOME/.config/sleep/token" ] || { echo "~/.config/sleep/token がない" >&2; exit 1; }
install -d -m 700 "$DIR"
install -m 700 "$HERE/sync.sh" "$DIR/sync.sh"
touch "$DIR/lights.log" && chmod 600 "$DIR/lights.log"
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/sync.sh</string></array>
  <key>WatchPaths</key><array><string>$DIR/lights.log</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>23</integer><key>Minute</key><integer>50</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/sleep-sync.log</string>
</dict></plist>
EOF
plutil -lint "$PLIST" >/dev/null
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "入れた: $LABEL"
