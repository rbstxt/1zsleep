import {
	type Data,
	type Day,
	clock,
	DAY,
	dayStart,
	days,
	duration,
	jst,
	period,
	recent,
	stats,
} from "./data.ts";
import { type Forecast, forecast } from "./forecast.ts";
import { type Rhythm, rhythm } from "./rhythm.ts";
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

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const weekday = (date: string) => WEEK[new Date(date).getUTCDay()];
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const pct = (n: number) => `${+(n * 100).toFixed(2)}%`;

/** 表示する日数。365 は「すべて」 */
const RANGES: [number, string][] = [
	[7, "7日"],
	[30, "30日"],
	[90, "90日"],
	[365, "すべて"],
];

function row(day: Day, data: Data): string {
	const from = dayStart(day.date);
	const bars = data.sleeps
		.map((s) => {
			const a = Math.max(Date.parse(s.start), from);
			const b = Math.min(Date.parse(s.end), from + DAY);
			if (b <= a) return "";
			return `<i${s.estimated ? ' class="est" title="推定"' : ""} style="left:${pct((a - from) / DAY)};width:${pct((b - a) / DAY)}"></i>`;
		})
		.join("");
	const cell = (f: (s: Day["sleeps"][number]) => string) => day.sleeps.map(f).join("<br>") || "–";
	const [, m, d] = day.date.split("-").map(Number);
	return `<tr id="d${day.date}"><th scope="row"><time datetime="${day.date}">${m}/${d} <small>${weekday(day.date)}</small></time><span class="m">${cell((s) => `${clock(s.start)}–${clock(s.end)}`)}</span></th><td class="w">${cell((s) => clock(s.start))}</td><td class="w">${cell((s) => clock(s.end))}</td><td class="track"><span class="lane">${bars}</span></td><td>${day.minutes ? hm(day.minutes) : "0"}</td><td class="w dim">${cell((s) => (s.awakeBefore === null ? "–" : hm(s.awakeBefore)))}</td></tr>`;
}

/** 日ごとの棒グラフ。左が古い日 */
function columns(list: Day[], average: number): string {
	const max = Math.max(480, ...list.map((d) => d.minutes));
	const every = Math.ceil(list.length / 12);
	const cols = list
		.toReversed()
		.map((d, i) => {
			const [, m, day] = d.date.split("-").map(Number);
			const back = list.length - 1 - i;
			const label = back % every ? "" : `${m}/${day}`;
			// 狭い画面では日付を1つおきに隠す
			const sparse = list.length > 14 && (back / every) % 2 === 1;
			return `<a href="#d${d.date}" title="${m}/${day} ${duration(d.minutes)}"><span class="bar${d.sleeps.some((s) => s.estimated) ? " est" : ""}" style="height:${pct(d.minutes / max)}">${list.length <= 14 ? `<b>${hm(d.minutes)}</b>` : ""}</span><small${sparse ? ' class="alt"' : ""}>${label}</small></a>`;
		})
		.join("");
	return `<div class="cols"><span class="mean" style="--y:${+(average / max).toFixed(4)}"></span>${cols}</div>`;
}

function hours(share: number[]): string {
	return `<div class="hours">${share
		.map(
			(v, h) =>
				`<span title="${h}時台 ${Math.round(v * 100)}%"><span class="cell"><i style="height:${pct(v)}"></i></span><small>${h % 6 ? "" : h}</small></span>`,
		)
		.join("")}</div>`;
}

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#0c0c0c;--dim:#666;--line:#dedede;--dot:#d2d2d2;--fill:#f3f3f3}
@media(prefers-color-scheme:dark){:root{--bg:#0c0c0c;--fg:#fafafa;--dim:#a0a0a0;--line:#2b2b2b;--dot:#303030;--fill:#1b1b1b}}
*{box-sizing:border-box}
html{scroll-padding-top:4rem}
body{margin:0;background:var(--bg);color:var(--fg);font:400 .875rem/1.5 "JetBrains Mono",ui-monospace,Menlo,"Hiragino Sans","Noto Sans JP",monospace;font-variant-ligatures:none}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:.25em}
:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
small{font-size:.75rem;color:var(--dim)}
.dim{color:var(--dim)}
.top{display:flex;align-items:center;gap:1.5rem;height:3.5rem;padding:0 1.5rem;border-bottom:1px solid var(--line)}
.top a:first-child{display:flex;align-items:center;gap:.75rem;margin-right:auto}
.top svg{width:1.125rem;height:1.375rem}
main{max-width:70rem;margin:0 auto;padding:clamp(2rem,6vw,5rem) 1.5rem 4rem}
.dots{background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.hero{display:flex;flex-direction:column;align-items:flex-start;min-height:clamp(11rem,24vw,16rem)}
.hero>*{background:var(--bg)}
.hero time{padding:.125rem .5rem;background:var(--fill);color:var(--dim);font-size:.8125rem}
h1{margin:0;padding:.75rem 1rem .5rem 0;font-size:clamp(2.25rem,9vw,4rem);line-height:1.15;font-weight:400;letter-spacing:-.03em}
h1 small{font-size:.5em;letter-spacing:0;color:inherit;margin:0 .1em}
.hero p{margin:auto 0 0 auto;padding:.5rem 0 0 1rem;font-size:1rem}
.panel{border:1px solid var(--line);margin-top:1.5rem}
section{padding:clamp(1.25rem,3.5vw,2.5rem)}
section+section{border-top:1px solid var(--line)}
.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.5rem}
h2{margin:0;font-size:1.25rem;font-weight:400}
.seg{display:flex;border:1px solid var(--line);padding:2px}
.seg a{padding:.25rem .625rem;color:var(--dim);font-size:.8125rem}
.seg a[aria-current]{background:var(--fg);color:var(--bg)}
dl{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;margin:0;background:var(--line);border-bottom:1px solid var(--line)}
dl div{background:var(--bg);padding:1rem clamp(1rem,3.5vw,2.5rem)}
dt{color:var(--dim);font-size:.75rem}
dd{margin:0;font-size:1.375rem;line-height:1.4}
dd small{margin-left:.5em}
.cols{position:relative;display:flex;gap:clamp(1px,.5vw,4px);height:17rem;padding-top:1.5rem}
.cols a{position:relative;flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0;margin-bottom:1.5rem;background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.cols a:hover{text-decoration:none}
.bar{position:relative;display:block;background:var(--fg)}
.est{background:repeating-linear-gradient(135deg,var(--fg) 0 2px,transparent 2px 4px) var(--bg)!important;box-shadow:inset 0 0 0 1px var(--fg)}
.key{display:flex;align-items:center;gap:.5em;margin:0 0 0 auto;color:var(--dim);font-size:.75rem}.key i{width:.75rem;height:.75rem}
.cols a:hover .bar{background:var(--dim)}
.bar b{position:absolute;z-index:2;bottom:100%;left:0;right:0;text-align:center;font-weight:400;font-size:.75rem;background:var(--bg)}
.cols a small{position:absolute;top:100%;left:0;right:0;display:flex;justify-content:center;white-space:nowrap;margin-top:.25rem}
.mean{position:absolute;z-index:1;left:0;right:0;bottom:calc(1.5rem + (100% - 3rem)*var(--y));border-top:1px dashed var(--fg);mix-blend-mode:difference;border-color:#999;pointer-events:none}
.hours{display:grid;grid-template-columns:repeat(24,1fr);gap:clamp(1px,.4vw,3px)}
.hours small{display:block;height:1.25rem;margin-top:.25rem}
.cell{display:flex;align-items:flex-end;height:6rem;background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.cell i{width:100%;background:var(--fg)}.cell .low{background:var(--dim)}
.wave{grid-template-columns:repeat(29,1fr)}
.next p{display:flex;align-items:baseline;gap:1rem;margin:.75rem 0 .25rem;font-size:1.375rem}.next b{font-weight:400;font-size:2rem}.next span{color:var(--dim)}
table{width:100%;border-collapse:collapse}
th,td{padding:.375rem 0;font-weight:400;text-align:right;white-space:nowrap}
th{text-align:left}
thead th{color:var(--dim);font-size:.75rem;text-align:right}
thead th:first-child{text-align:left}
tbody tr{border-top:1px solid var(--line)}
tbody tr:hover,tr:target{background:var(--fill)}
.w{width:5.5rem}.m{display:none}
.ticks{position:relative;display:block;height:1.125rem;margin:0 0 0 2rem}
.ticks b{position:absolute;transform:translateX(-50%);font-weight:400}
.track{position:relative;width:52%}
.track::before{content:"";position:absolute;inset:0 0 0 2rem;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px 25%);border-right:1px solid var(--line)}
.lane{position:absolute;inset:.375rem 0 .375rem 2rem}
.lane i{position:absolute;top:0;bottom:0;min-width:2px;background:var(--fg)}
.get{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--line)}
section.get{padding:0}
.get>div{display:flex;align-items:center;gap:1rem;background:var(--bg);padding:1rem clamp(1rem,3.5vw,2.5rem);min-width:0}
.get code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim)}
.files{flex-wrap:wrap;gap:.5rem 1.5rem!important}
button,.btn{font:inherit;font-size:.8125rem;border:0;border-radius:0;padding:.375rem .75rem;background:var(--fg);color:var(--bg);cursor:pointer}
button:hover{opacity:.8}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:44rem){
main{padding-inline:1rem}.top{padding:0 1rem}
dl{grid-template-columns:1fr 1fr}.get{grid-template-columns:1fr}
.w{display:none}.m{display:block;font-size:.75rem;color:var(--dim)}
.cols .alt{display:none}
.track{width:50%}.track::before,.lane{left:1rem}.ticks{margin-left:1rem}
}
`;

const FONT = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400&display=swap">`;
const TOP = `<header class="top"><a href="/"><svg viewBox="0 0 18 22" aria-hidden="true" fill="currentColor"><path d="M4 0h14v6H4zM0 8h13v6H0zM7 16h11v6H7z"/></svg>1zsleep</a><a href="/docs">API</a><a href="/llms.txt">llms.txt</a></header>`;

const signed = (v: number, f: (n: number) => string) => `${v < 0 ? "−" : "+"}${f(Math.abs(v))}`;

function forecastHtml(f: Forecast | null): string {
	if (!f) return "";
	return `<section class="next"><h2>次の睡眠の予想</h2><p><span>${f.bedtime.slice(5, 10).replace("-", "/")}</span><b>${clock(f.bedtime)}–${clock(f.wakeTime)}</b><span>${hm(f.minutes)}</span></p>
<small>就寝 ${clock(f.bedtimeEarliest)}〜${clock(f.bedtimeLatest)}、誤差 中央値${hm(f.backtest.bedtimeMedianErrorMinutes)}・平均${hm(f.backtest.bedtimeErrorMinutes)}（${f.backtest.count}回）</small></section>`;
}

/** 数理指標。言葉だけで伝わりにくいものは、触れると説明が出る */
function rhythmHtml(r: Rhythm | null): string {
	if (!r) return "";
	const max = Math.max(...r.periodogram.map((p) => p.power));
	const top = r.periodogram.find((p) => p.power === max);
	const facts: [string, string, string][] = [
		["周期", `${r.periodHours.toFixed(1)}h`, "寝起きの波の中で一番強い周期"],
		["1日のずれ", signed(r.driftMinutesPerDay, hm), "周期と24時間の差"],
		["規則性", String(r.regularityIndex), "24時間後も同じ状態だった割合。100で毎日同じ、0で半々"],
		["中央時刻", r.midSleepTime, "睡眠の真ん中の平均時刻"],
		["安定度 IS", r.interdailyStability.toFixed(2), "日ごとの波の揃い方。0から1"],
		["変動度 IV", r.intradailyVariability.toFixed(2), "1日の中での切り替わりの多さ"],
		["就寝の集中度", r.bedtimeConcentration.toFixed(2), "1で毎日同じ時刻、0でばらばら"],
		["起床の集中度", r.wakeTimeConcentration.toFixed(2), "1で毎日同じ時刻、0でばらばら"],
		["標準偏差", hm(r.standardDeviationMinutes), "1回の睡眠の長さのばらつき"],
		["変動係数", r.coefficientOfVariation.toFixed(2), "標準偏差 ÷ 平均"],
		["四分位範囲", hm(r.interquartileRangeMinutes), "真ん中の半分が収まる幅"],
		["歪度", r.skewness.toFixed(2), "正なら長く寝る日に、負なら短い日に偏る"],
		["自己相関", r.lag1Autocorrelation.toFixed(2), "前回と今回の長さの相関"],
		["起きた長さ→睡眠", r.awakeToSleepCorrelation.toFixed(2), "起きていた長さと次の睡眠の相関"],
		[
			"睡眠→起きた長さ",
			r.sleepToAwakeCorrelation.toFixed(2),
			"睡眠の長さと次に起きていた長さの相関",
		],
		[
			"長さの傾向",
			`${signed(r.trendMinutesPerDay, (n) => n.toFixed(1))}分/日`,
			"睡眠の長さの増え方",
		],
		["睡眠負債", signed(r.sleepDebtMinutes, hm), "1日8時間に対する不足の合計"],
		["寝ている割合", `${(r.asleepShare * 100).toFixed(1)}%`, "全部の時間のうち寝ていた割合"],
		["エントロピー", `${r.hourEntropyBits.toFixed(2)}bit`, "寝る時間帯の散らばり。最大4.58"],
		[
			"土日のずれ",
			r.weekendShiftMinutes === null ? "–" : signed(r.weekendShiftMinutes, hm),
			"平日と土日の中央時刻の差",
		],
	];
	return `<section><div class="head"><h2>周期</h2></div><div class="hours wave">${r.periodogram.map((p) => `<div title="${p.hours}時間"><span class="cell"><i${p === top ? "" : ' class="low"'} style="height:${pct(p.power / max)}"></i></span><small>${p.hours % 2 ? "" : p.hours}</small></div>`).join("")}</div></section>
<dl>${facts.map(([k, v, t]) => `<div title="${t}"><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
`;
}

/** コピーのボタンだけ */
export const APP_JS = `document.addEventListener("click",async(e)=>{
const b=e.target.closest?.("button[data-copy]");if(!b)return;
const t=b.textContent;
try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent="コピー済み"}catch{b.textContent="失敗"}
setTimeout(()=>{b.textContent=t},1500)});
`;

export function html(data: Data | null, rangeParam: string | null = null): string {
	const list = data ? days(data) : [];
	const last = data?.sleeps.at(-1);
	const title = "1zsleep";
	const ld = {
		"@context": "https://schema.org",
		"@type": "Dataset",
		name: "睡眠時間",
		description: DESCRIPTION,
		url: `${SITE}/`,
		inLanguage: "ja",
		isAccessibleForFree: true,
		creator: { "@type": "Organization", name: "1zworks", url: "https://1zworks.com/" },
		...(data && list.length
			? {
					dateModified: data.updatedAt,
					temporalCoverage: `${list.at(-1)!.date}/${list[0]!.date}`,
				}
			: {}),
		distribution: [
			{
				"@type": "DataDownload",
				encodingFormat: "application/json",
				contentUrl: `${SITE}/api/days`,
			},
			{ "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: `${SITE}/sleep.csv` },
			{ "@type": "DataDownload", encodingFormat: "text/calendar", contentUrl: `${SITE}/sleep.ics` },
		],
	};
	const range = RANGES.find(([n]) => String(n) === rangeParam)?.[0] ?? 30;
	const main = (() => {
		if (!data || !last) return `<div class="hero dots"><h1>記録なし</h1></div>`;
		const p = period(last);
		const [h, m] = [Math.floor(p.minutes / 60), p.minutes % 60];
		const shown = list.slice(0, range);
		const s = stats(list, range);
		const spread = (v: number | null) => (v === null ? "" : `<small>±${hm(v)}</small>`);
		const facts: [string, string][] = [
			["平均", hm(s.averageMinutes)],
			["中央値", hm(s.medianMinutes)],
			["最短", hm(s.shortestMinutes)],
			["最長", hm(s.longestMinutes)],
			["平均就寝", (s.averageBedtime ?? "–") + spread(s.bedtimeDeviationMinutes)],
			["平均起床", (s.averageWakeTime ?? "–") + spread(s.wakeTimeDeviationMinutes)],
			["起きていた平均", s.averageAwakeMinutes === null ? "–" : hm(s.averageAwakeMinutes)],
			["起きていた最長", s.longestAwakeMinutes === null ? "–" : hm(s.longestAwakeMinutes)],
		];
		const q = `from=${s.from}&amp;to=${s.to}`;
		const curl = `curl "${SITE}/api/days?from=${s.from}&amp;to=${s.to}"`;
		const mcp = MCP_ADD;
		return `<div class="hero dots"><time datetime="${data.updatedAt}">更新 ${jst(Date.parse(data.updatedAt)).slice(5, 16).replace("T", " ").replace("-", "/")}</time>
<h1>${h}<small>時間</small>${m ? `${m}<small>分</small>` : ""}</h1>
<p>${clock(p.start)}–${clock(p.end)}</p></div>
<div class="panel">
${forecastHtml(forecast(data.sleeps))}<section><div class="head"><h2>睡眠時間</h2>${shown.some((d) => d.sleeps.some((s) => s.estimated)) ? '<span class="key"><i class="est"></i>推定</span>' : ""}<nav class="seg" aria-label="期間">${RANGES.map(([n, label]) => `<a href="/?days=${n}"${n === range ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav></div>
${columns(shown, s.averageMinutes)}</section>
<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
<section><div class="head"><h2>時間帯</h2></div>${hours(s.asleepByHour)}</section>
${rhythmHtml(rhythm(recent(data, range)))}<section><div class="head"><h2>記録</h2></div>
<table><thead><tr><th scope="col"><span class="sr">日付</span></th><th scope="col" class="w">就寝</th><th scope="col" class="w">起床</th><th scope="col"><span class="ticks"><b style="left:0">18</b><b style="left:25%">0</b><b style="left:50%">6</b><b style="left:75%">12</b><b style="left:100%">18</b></span></th><th scope="col">睡眠</th><th scope="col" class="w">起きていた</th></tr></thead>
<tbody>${shown.map((d) => row(d, data)).join("\n")}</tbody></table></section>
<section class="get">
<div class="files"><a class="btn" href="/sleep.csv?${q}" download="sleep.csv">CSV</a><a class="btn" href="/api/days?${q}">JSON</a><a class="btn" href="/api/stats?days=${range}">集計</a><a class="btn" href="/api/rhythm?days=${range}">リズム</a><a class="btn" href="/api/forecast">予想</a><a class="btn" href="webcal://sleep.1zworks.com/sleep.ics">カレンダー</a></div>
<div><code>${curl}</code><button type="button" data-copy='${curl}'>コピー</button></div>
<div><code>${mcp}</code><button type="button" data-copy="${mcp}">コピー</button></div>
<div><code>${CLI_RUN}</code><button type="button" data-copy="${CLI_RUN}">コピー</button></div>
<div><code>${SKILL_ADD}</code><button type="button" data-copy="${SKILL_ADD}">コピー</button></div>
<div><code>${SITE}/openapi.json</code><a class="btn" href="/openapi.json">開く</a></div>
</section></div>`;
	})();
	return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${DESCRIPTION}">
<link rel="canonical" href="${SITE}/">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="alternate" type="text/markdown" href="/index.md">
<link rel="alternate" type="text/calendar" href="/sleep.ics">
<link rel="describedby" type="text/plain" href="/llms.txt">
<link rel="ai-catalog" href="/.well-known/ai-catalog.json">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${last ? `${duration(period(last).minutes)} (${clock(last.start)}–${clock(last.end)})` : DESCRIPTION}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}/">
<meta property="og:image" content="${SITE}/og.png${data ? `?v=${Date.parse(data.updatedAt)}` : ""}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:locale" content="ja_JP">
<meta name="agent:instructions" content="${SEARCH_HELP}">
<meta name="agent:endpoint" content="${SITE}/.well-known/search?q={query}">
<meta name="agent:method" content="GET">
<meta name="agent:documentation" content="${SITE}/docs">
${FONT}
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(ld).replaceAll("<", "\\u003c")}</script>
<script src="/app.js" defer></script>
<script src="/webmcp.js" defer></script>
</head>
<body>
${TOP}
<main>
${main}
</main>
</body>
</html>`;
}

/** /docs。中身は Markdown と同じものを最小限の HTML にする */
export function docsHtml(body: string): string {
	return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>1zsleep API</title>
<meta name="description" content="${DOCS_DESCRIPTION}">
<link rel="canonical" href="${SITE}/docs">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="alternate" type="text/markdown" href="/docs.md">
<link rel="describedby" type="text/plain" href="/llms.txt">
<meta property="og:title" content="1zsleep API">
<meta property="og:description" content="${DOCS_DESCRIPTION}">
<meta property="og:url" content="${SITE}/docs">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "TechArticle", headline: "1zsleep API", dateModified: DOCS_UPDATED, description: DOCS_DESCRIPTION, url: `${SITE}/docs`, inLanguage: "ja" })}</script>
${FONT}
<style>${CSS}
.doc{max-width:50rem}.doc h1{font-size:2rem}.doc h2{margin:2.5rem 0 .75rem}
.doc td,.doc th{text-align:left;white-space:normal;padding:.5rem 1rem .5rem 0;vertical-align:top}.doc code{font:inherit;overflow-wrap:anywhere}
.doc pre{margin:0;padding:1rem;border:1px solid var(--line);white-space:pre-wrap}</style>
</head>
<body>${TOP}<main class="doc">${body}</main></body>
</html>`;
}
