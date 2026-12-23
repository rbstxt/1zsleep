import { clock, type Data, type Day, days, duration, jstIso, period, stats } from "./data.ts";
import {
	CLI_RUN,
	DESCRIPTION,
	DOCS_DESCRIPTION,
	DOCS_UPDATED,
	MCP_ADD,
	SEARCH_HELP,
	SITE,
	SKILL_ADD,
} from "./site.ts";

export function front(title: string, description: string, path: string, updated?: string): string {
	return `---
title: ${JSON.stringify(title)}
description: ${JSON.stringify(description)}
url: "${SITE}${path}"
docs_index: /llms.txt
${updated ? `last_updated: ${updated.slice(0, 10)}\n` : ""}agent:
  instructions: ${JSON.stringify(SEARCH_HELP)}
  endpoint: "${SITE}/.well-known/search?q={query}"
  method: "GET"
  documentation: "${SITE}/docs"
---
`;
}

export const dayLine = (d: Day) =>
	`| ${d.date} | ${d.sleeps.map((s) => `${clock(s.start)}–${clock(s.end)}`).join("、") || "睡眠なし"} | ${duration(d.minutes)} |`;
export const tableHead = "| 日付 | 時刻 (JST) | 睡眠時間 |\n| --- | --- | --- |";

export function summary(data: Data | null): string {
	const last = data?.sleeps.at(-1);
	if (!data || !last) return "まだ記録がありません。";
	const p = period(last);
	const list = days(data);
	const m = stats(list, 30);
	return `- 最後の睡眠: ${duration(p.minutes)}（${p.start.slice(0, 16).replace("T", " ")} – ${p.end.slice(0, 16).replace("T", " ")} JST）
- 7日平均: ${duration(stats(list, 7).averageMinutes)}
- 30日平均: ${duration(m.averageMinutes)}（記録 ${m.days}日分）、中央値 ${duration(m.medianMinutes)}
- 平均の就寝: ${m.averageBedtime ?? "なし"}、起床: ${m.averageWakeTime ?? "なし"} (JST)
- 更新: ${jstIso(Date.parse(data.updatedAt))}`;
}

export function homeMd(
	data: Data | null,
	max = 60,
	path = "/",
	page = { title: "1zsleep", description: DESCRIPTION },
): string {
	const list = data ? days(data) : [];
	return `${front(page.title, page.description, path, data ? jstIso(Date.parse(data.updatedAt)) : undefined)}
# ${page.title}

${DESCRIPTION}

${summary(data)}

## 記録

日付は起きた日です。1日は前日18:00から当日18:00までです。

${tableHead}
${list.slice(0, max).map(dayLine).join("\n")}

## 関連

- [リズム](${SITE}/rhythm.md)
- [予想](${SITE}/forecast.md)
- [API](${SITE}/docs)
- [llms.txt](${SITE}/llms.txt)
- [サイトマップ](${SITE}/sitemap.md)
`;
}

export const DOCS: [string, string, string][] = [
	[
		"GET",
		"/api/overview",
		"まずこれ。最後の睡眠、7日と30日の平均、7日間どうしの変化、周期とずれ、予想、注意点",
	],
	["GET", "/api/latest", "最後の睡眠だけ"],
	[
		"GET",
		"/api/days?from=2026-12-17&to=2026-12-23&limit=7",
		"日ごとの記録。新しい順。from、to、limit (1–366、既定 60)。続きは next",
	],
	["GET", "/api/days/2026-12-21", "1日分の記録"],
	[
		"GET",
		"/api/sleeps?sort=-minutes&limit=1",
		"睡眠1回ずつ。from、to、minMinutes、maxMinutes、estimated、sort、limit (1–100、既定 20)",
	],
	[
		"GET",
		"/api/at?time=2026-12-21T23:00:00%2B09:00",
		"その時刻の状態 (asleep / awake / unknown) と、その睡眠・前後の睡眠。オフセット必須",
	],
	[
		"GET",
		"/api/stats?days=7&compare=previous",
		"平均、中央値、就寝と起床の時刻、時間帯と曜日の集計。days (1–365) か from と to、compare=previous",
	],
	[
		"GET",
		"/api/rhythm?days=30",
		"周期、1日のずれ、規則性、エントロピー、睡眠負債、相関などの指標。include=periodogram で periodogram",
	],
	["GET", "/api/forecast", "次の睡眠の予想と、過去にさかのぼって測った平均誤差"],
	["GET", "/api/forecast/methods", "全手法の予想と誤差"],
	["GET", "/api/forecast/history?method=two-process", "過去の予想と実際の差"],
	["GET", "/api/health", "稼働状況と最終更新"],
	["GET", "/sleep.csv", "CSV。全件。from と to で絞れる"],
	["GET", "/sleep.json", "CSV と同じ列の全記録"],
	["GET", "/sleep.ics", "カレンダー購読用"],
];
const CURL_EXAMPLE = `curl ${SITE}/api/overview`;

export function docsMd(): string {
	return `${front("1zsleep API", DOCS_DESCRIPTION, "/docs", DOCS_UPDATED)}
# 1zsleep API

認証は不要です。時刻は ISO 8601 の JST、長さは分です。記録は毎日0:00 JSTに更新されます。

\`\`\`sh
${CURL_EXAMPLE}
\`\`\`

## エンドポイント

| 方法 | パス | 内容 |
| --- | --- | --- |
${DOCS.map(([m, p, d]) => `| ${m} | \`${p}\` | ${d} |`).join("\n")}

仕様: [openapi.json](${SITE}/openapi.json)

## エラー

エラーは \`application/problem+json\` (RFC 9457) で、\`type\`、\`title\`、\`status\`、\`detail\`、\`code\`、必要なら \`parameter\` と \`hint\` を返します。\`hint\` に直し方があります。\`type\` は ${SITE}/docs#errors です。知らないクエリパラメータや繰り返しは 400 になります。

成功した REST・CSV・ICS の応答には本文から作る \`ETag\` が付き、\`If-None-Match\` が一致すれば 304 を本文なしで返します。\`nextUpdateAt\` は次の更新予定 (0:00 JST) です。

## CLI

\`\`\`sh
${CLI_RUN}
\`\`\`

\`overview\`、\`latest\`、\`day\`、\`days\`、\`sleeps\`、\`at\`、\`stats\`、\`rhythm\`、\`forecast\`、\`csv\`、\`health\`。結果は JSON で、\`--text\` を付けると短い文に、\`--fields a,b.c\` で選んだ項目だけになります。\`forecast --methods\` と \`forecast --history\` もあります。

## SKILL

\`\`\`sh
${SKILL_ADD}
\`\`\`

## MCP

\`\`\`sh
${MCP_ADD}
\`\`\`

ツール: \`get_sleep_overview\` (まずこれ)、\`find_sleeps\`、\`list_sleep_days\`、\`get_sleep_stats\`、\`get_sleep_rhythm\`、\`forecast_next_sleep\`

## 記録の決め方

- 電気を消した時刻から、次につけた時刻までを睡眠とします。
- 3時間より短いものは数えません。
- 部屋の電気の操作だけから求めるので、実際の入眠と起床とは少しずれます。

## 関連

- [記録](${SITE}/)
- [llms.txt](${SITE}/llms.txt)
- [サイトマップ](${SITE}/sitemap.md)
`;
}

export function llms(data: Data | null): string {
	return `# 1zsleep

> ${DESCRIPTION}

Base URL: ${SITE}/

${summary(data)}

認証は不要です。日付は起きた日で、1日は前日18:00から当日18:00 (JST) までです。

## 記録

- [睡眠の記録](${SITE}/index.md): 直近60日の寝た時刻、起きた時刻、睡眠時間
- [全文](${SITE}/llms-full.txt): 全記録と API の説明を1つにしたもの

## API

- [API の使い方](${SITE}/docs.md): エンドポイント、CLI、SKILL、MCP、記録の決め方
- [OpenAPI](${SITE}/openapi.json): API の仕様
- [概要](${SITE}/api/overview): 最後の睡眠、平均、変化、リズム、予想、注意点を1回で返す JSON。まずこれ
- [最後の睡眠](${SITE}/api/latest): JSON
- [日ごとの記録](${SITE}/api/days): JSON。limit と next で続き
- [睡眠1回ずつ](${SITE}/api/sleeps): 絞り込みと並べ替え。最長は sort=-minutes&limit=1
- [ある時刻の状態](${SITE}/api/at?time=2026-12-21T23:00:00%2B09:00): asleep / awake / unknown と前後の睡眠
- [集計](${SITE}/api/stats): 平均などの JSON。compare=previous で前の期間と比較
- [リズム](${SITE}/api/rhythm): 周期、ずれ、規則性などの JSON
- [次の睡眠の予想](${SITE}/api/forecast): JSON
- [全手法の予想](${SITE}/api/forecast/methods): 手法ごとの予想と過去の誤差の JSON
- [MCP サーバー](${SITE}/mcp): Streamable HTTP
- [CLI](${SITE}/cli.mjs): \`${CLI_RUN}\`
- [SKILL](${SITE}/.well-known/agent-skills/read-sleep/SKILL.md): \`${SKILL_ADD}\`

## Optional

- [検索](${SITE}/.well-known/search?q=latest): 日付か言葉で探す
- [CSV](${SITE}/sleep.csv)
- [カレンダー](${SITE}/sleep.ics)
- [サイトマップ](${SITE}/sitemap.md)
`;
}

const strip = (md: string) => md.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
export const llmsFull = (data: Data | null) =>
	`${strip(homeMd(data, Number.POSITIVE_INFINITY))}\n\n---\n\n${strip(docsMd())}\n`;

export const sitemapMd = (pages: { path: string; title: string; description: string }[]) =>
	`${front("サイトマップ", "このサイトのページ一覧", "/sitemap.md", DOCS_UPDATED)}
# サイトマップ

## ページ

${pages.map((p) => `- [${p.title}](${SITE}${p.path}): ${p.description}`).join("\n")}

## 機械向け

- [llms.txt](${SITE}/llms.txt)
- [OpenAPI](${SITE}/openapi.json)
- [睡眠の概要 API](${SITE}/api/overview)
- [睡眠1回ずつ API](${SITE}/api/sleeps)
- [時刻の状態 API](${SITE}/api/at?time=2026-12-21T23:00:00%2B09:00)
`;

/** /.well-known/search。日付か言葉に合う部分だけ返す */
export function search(q: string, data: Data | null): string {
	const list = data ? days(data) : [];
	const text = q.normalize("NFKC").toLowerCase();
	const hits: string[] = [];
	const m = text.match(/(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})/);
	if (m) {
		const tail = `${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
		const found = list.filter((d) => (m[1] ? d.date === `${m[1]}-${tail}` : d.date.endsWith(tail)));
		if (found.length)
			hits.push(
				`## [${found[0]!.date} の睡眠](${SITE}/api/days/${found[0]!.date})\n\n${tableHead}\n${found.map(dayLine).join("\n")}`,
			);
	}
	if (/api|mcp|json|csv|ics|openapi|使い方|docs/.test(text))
		hits.push(
			`## [1zsleep API](${SITE}/docs)\n\n${DOCS.map(([a, p, d]) => `- \`${a} ${p}\`: ${d}`).join("\n")}`,
		);
	if (/決め方|method|how|仕組/.test(text))
		hits.push(
			`## [記録の決め方](${SITE}/docs)\n\n電気を消した時刻から、次につけた時刻までを睡眠とします。3時間より短いものは数えません。`,
		);
	if (
		/overview|summary|longest|shortest|when|asleep|awake|概要|最長|最短|いつ|寝ていた|起きていた/.test(
			text,
		) &&
		!m
	)
		hits.push(
			`## [睡眠の概要](${SITE}/api/overview)\n\nまずはこれ。最後の睡眠、7日と30日の平均、変化、リズム、予想、注意点。\n\n- 最長の睡眠: ${SITE}/api/sleeps?sort=-minutes&limit=1\n- ある時刻の状態: ${SITE}/api/at?time=2026-12-21T23:00:00%2B09:00`,
		);
	if (/latest|last|average|recent|sleep|睡眠|平均|最後|最近|昨日|寝|起き|時間/.test(text) && !m)
		hits.push(
			`## [1zsleep](${SITE}/)\n\n${summary(data)}\n\n${tableHead}\n${list.slice(0, 7).map(dayLine).join("\n")}`,
		);
	return `# Search results\n\n${hits.join("\n\n") || `一致なし。日付（2026-12-21）か、latest、average、API で探せます。一覧: ${SITE}/llms.txt`}\n`;
}
