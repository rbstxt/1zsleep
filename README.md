<img src="assets/icon.svg" width="64" height="64" alt="">

# 1zsleep

部屋の電気を消してからつけるまでを睡眠として記録し、毎日 0:00 (JST) に [sleep.1zworks.com](https://sleep.1zworks.com) で公開する。

- `mac/`: 照明サービス（`odelic serve`、`ODELIC_HISTORY`）が残した点灯・消灯の時刻を Worker に送る
- `cli/`: 記録を読む CLI。依存なし
- `skills/read-sleep/`: エージェント向けの SKILL。サイトも同じファイルを配る
- `src/`: Cloudflare Worker。操作は KV に非公開で貯め、0:00 の cron で睡眠だけを計算して公開する。3時間未満は数えない

## 使う

```sh
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - latest   # CLI
npx skills add rbstxt/1zsleep   # SKILL
claude mcp add --transport http sleep https://sleep.1zworks.com/mcp
```

API は [/docs](https://sleep.1zworks.com/docs)。

## 開発

```sh
npm install
cp .dev.vars.example .dev.vars   # PUBLISH_TOKEN に好きな長い文字列を入れる
npm run dev
npm test
npm run check
```

## 公開

`cloudflare.config.ts` の `domains`、`src/site.ts` の URL を自分のものに変える。

```sh
export CLOUDFLARE_ACCOUNT_ID=...   # アカウントが複数ある時
npx cf deploy --secrets-file .dev.vars
mac/install.sh   # 先に ~/.config/sleep/token へ PUBLISH_TOKEN と同じ値を入れる
```

## 記録の形式

`~/.local/share/sleep/lights.log` に1行1操作。推測した時刻には `guess` を付けると、`estimated: true` で公開される。

```
2026-01-01T15:00:00.000Z off
2026-01-01T23:00:00.000Z on guess
```

送信は追加だけなので、記録を消す時は KV の `lights` を直す。すぐ反映するには `PUT /lights?publish`。

## ライセンス

[MIT](LICENSE)

図の文字は [Geist](https://github.com/vercel/geist-font) と [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP)の輪郭で、ページには Geist を使っています（どちらも [SIL Open Font License 1.1](assets/OFL.txt)）。`scripts/glyphs.py` で `src/glyphs.json` を作り直せます。
