import CLI from "../cli/1zsleep.mjs?raw";
import { tools } from "./agents.ts";
import {
	actogram,
	columns,
	compare,
	hm,
	hours,
	lane,
	md,
	misses,
	periodogram,
	records,
	signed,
	TICKS,
	weekday,
	weekdays,
} from "./charts.ts";
import COPY from "./copy.json";
import {
	clock,
	type Data,
	type Day,
	days,
	duration,
	isDate,
	jst,
	jstIso,
	period,
	recent,
	stats,
} from "./data.ts";
import { ADOPTED, type MethodForecast } from "./forecast.ts";
import { DOCS, docsMd, front, homeMd } from "./markdown.ts";
import { esc, shell } from "./page.ts";
import { type Rhythm, rhythm } from "./rhythm.ts";
import { datasetLd, graph, imagePath } from "./seo.ts";
import { CLI_RUN, DOCS_UPDATED, MCP_ADD, SITE, SKILL_ADD } from "./site.ts";

/** forecasts は採用中の手法が先頭。予想できなければ空 */
export type Context = {
	data: Data | null;
	forecasts: () => MethodForecast[];
	/** ?days= の値 */
	days: string | null;
};
/** seo は検索結果とタブに出す題。なければ title */
type Copy = { title: string; seo?: string; description: string; lead?: string };
type Page = {
	copy: Copy;
	html: (c: Context) => string;
	md: (c: Context) => string;
	/** 中身が記録で変わらないページ */
	fixed?: true;
	ld?: (c: Context) => object;
	/** 中身がなく、検索結果に出さないページ */
	hidden?: boolean;
	summary?: (c: Context) => string | undefined;
};

const { ui } = COPY;
const intro = (title: string, lead = "", extra = "") =>
	`<div class="intro"><div><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ""}</div>${extra}</div>`;
const panel = (...parts: string[]) =>
	`<div class="panel">\n${parts.filter(Boolean).join("\n")}\n</div>`;
const section = (title: string, body: string, extra = "") =>
	`<section><div class="side"><h2>${title}</h2>${extra}</div><div>${body}</div></section>`;
/** 文だけの短い段 */
const text = (title: string, body: string): string =>
	`<section class="text"><h2>${title}</h2><div>${body}</div></section>`;
const note = (s: string) => `<p class="note">${s}</p>`;
const facts = (list: [string, string][]) =>
	`<dl>${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const code = (s: string) =>
	`<div class="code"><code>${esc(s)}</code><button type="button" data-copy="${esc(s)}">${ui.copy}</button></div>`;
const table = (head: string[], rows: string[][]) =>
	`<table class="left"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map(([first, ...rest]) => `<tr><th scope="row">${first}</th>${rest.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const mdTable = (head: string[], rows: string[][]) =>
	[head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const empty = `<div class="hero"><h1>${ui.noRecord}</h1></div>`;

/** 表示する日数。365 は「すべて」 */
const RANGES: [number, string][] = [
	[7, "7日"],
	[30, "30日"],
	[90, "90日"],
	[365, ui.all],
];
const rangeOf = (c: Context) => RANGES.find(([n]) => String(n) === c.days)?.[0] ?? 30;
/** 図の保存。暗い表示のときは app.js が暗い版に変える */
const save = (name: string, range?: number) =>
	`<span class="save">${["svg", "png"].map((type) => `<a href="/charts/${name}.${type}${range ? `?days=${range}` : ""}" download="1zsleep-${name.replace("/", "-")}.${type}" aria-label="${type.toUpperCase()}で保存">${type.toUpperCase()}</a>`).join("")}</span>`;
const seg = (path: string, range: number) =>
	`<nav class="seg" aria-label="期間">${RANGES.map(([n, label]) => `<a href="${path}?days=${n}"${n === range ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
const key = (list: Day[]) =>
	list.some((d) => d.sleeps.some((s) => s.estimated))
		? `<span class="key"><i class="est"></i>${ui.estimated}</span>`
		: "";

const link = (href: string, title: string, text: string) =>
	`<a href="${href}">${title}<span>${text}</span></a>`;
const links = (updated = "") =>
	`<section class="foot">${[
		["/calendar", COPY.pages.calendar.title],
		["/data", COPY.pages.data.title],
		["/docs", "API"],
		["/docs/mcp", COPY.pages.mcp.title],
		["/docs/cli", COPY.pages.cli.title],
		["/docs/skill", COPY.pages.skill.title],
		["/about", COPY.pages.about.title],
	]
		.map(([href, title]) => `<a href="${href}">${title}</a>`)
		.join("")}${updated}</section>`;

// ---- 数値の見せ方 ----

type Metric = keyof typeof COPY.metrics;
const METRICS: [Metric, (r: Rhythm) => string][] = [
	["periodHours", (r) => `${r.periodHours.toFixed(1)}h`],
	["driftMinutesPerDay", (r) => signed(r.driftMinutesPerDay, hm)],
	["regularityIndex", (r) => String(r.regularityIndex)],
	["midSleepTime", (r) => r.midSleepTime],
	["bedtimeConcentration", (r) => r.bedtimeConcentration.toFixed(2)],
	["wakeTimeConcentration", (r) => r.wakeTimeConcentration.toFixed(2)],
	["interdailyStability", (r) => r.interdailyStability.toFixed(2)],
	["intradailyVariability", (r) => r.intradailyVariability.toFixed(2)],
	["hourEntropyBits", (r) => `${r.hourEntropyBits.toFixed(2)}bit`],
	["asleepShare", (r) => `${(r.asleepShare * 100).toFixed(1)}%`],
	["sleepDebtMinutes", (r) => signed(r.sleepDebtMinutes, hm)],
	["trendMinutesPerDay", (r) => `${signed(r.trendMinutesPerDay, (n) => n.toFixed(1))}分/日`],
	["standardDeviationMinutes", (r) => hm(r.standardDeviationMinutes)],
	["coefficientOfVariation", (r) => r.coefficientOfVariation.toFixed(2)],
	["interquartileRangeMinutes", (r) => hm(r.interquartileRangeMinutes)],
	["skewness", (r) => r.skewness.toFixed(2)],
	["lag1Autocorrelation", (r) => r.lag1Autocorrelation.toFixed(2)],
	["awakeToSleepCorrelation", (r) => r.awakeToSleepCorrelation.toFixed(2)],
	["sleepToAwakeCorrelation", (r) => r.sleepToAwakeCorrelation.toFixed(2)],
	[
		"weekendShiftMinutes",
		(r) => (r.weekendShiftMinutes === null ? "–" : signed(r.weekendShiftMinutes, hm)),
	],
];
const metric = (r: Rhythm, k: Metric) => METRICS.find(([m]) => m === k)![1](r);

const methodCopy = (id: string) =>
	(COPY.methods as unknown as Record<string, [string, string]>)[id]!;
const methodName = (id: string) => methodCopy(id)[0];
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** 採用中を先頭に、残りは誤差の小さい順 */
const ranked = ([first, ...rest]: MethodForecast[]) =>
	first
		? [
				first,
				...rest.toSorted((a, b) => a.backtest.bedtimeErrorMinutes - b.backtest.bedtimeErrorMinutes),
			]
		: [];
const at = (iso: string) => `${md(iso)} ${clock(iso)}`;

function nextSleep(f: MethodForecast | undefined, title: string): string {
	if (!f) return section(title, `<p class="note">${COPY.forecast.none}</p>`);
	return `<section class="next"><h2>${title}</h2><div><p><span>${md(f.bedtime)}</span><b>${clock(f.bedtime)}–${clock(f.wakeTime)}</b><span>${hm(f.minutes)}</span></p>
<small>就寝 ${at(f.bedtimeEarliest)}〜${at(f.bedtimeLatest)}、誤差 中央値${hm(f.backtest.bedtimeMedianErrorMinutes)}・平均${hm(f.backtest.bedtimeErrorMinutes)}（${f.backtest.count}回）</small></div></section>`;
}

// ---- ページ ----

const home: Page = {
	copy: COPY.pages.home,
	ld: ({ data }) => datasetLd(data),
	summary: ({ data }) => {
		const last = data?.sleeps.at(-1);
		return last && `${duration(period(last).minutes)} (${clock(last.start)}–${clock(last.end)})`;
	},
	html: (c) => {
		const last = c.data?.sleeps.at(-1);
		if (!c.data || !last) return `${empty}${panel(links())}`;
		const p = period(last);
		const [h, m] = [Math.floor(p.minutes / 60), p.minutes % 60];
		const list = days(c.data);
		const r = rhythm(recent(c.data, 30));
		const keys: Metric[] = ["periodHours", "driftMinutesPerDay", "regularityIndex", "midSleepTime"];
		const shown = list.slice(0, 14);
		return `<div class="hero"><p>${md(p.end)} ${weekday(p.end.slice(0, 10))}</p>
<h1><span class="sr">睡眠時間 </span>${h}<small>時間</small>${m ? `${m}<small>分</small>` : ""}</h1>
<p>${clock(p.start)}–${clock(p.end)}</p></div>
${panel(
	`<section class="wide"><h2 class="sr">${COPY.pages.sleep.title}</h2>${columns(shown, stats(list, 14).averageMinutes)}<div class="under">${key(shown)}${save("lengths", 14)}</div></section>`,
	nextSleep(c.forecasts()[0], `<a href="/forecast">次の睡眠</a>`),
	r
		? section(
				`<a href="/rhythm">${COPY.pages.rhythm.title}</a>`,
				facts(keys.map((k) => [COPY.metrics[k][0]!, metric(r, k)])),
			)
		: "",
	links(
		`<time datetime="${c.data.updatedAt}">${ui.updated} ${jst(Date.parse(c.data.updatedAt)).slice(5, 16).replace("T", " ").replace("-", "/")}</time>`,
	),
)}`;
	},
	md: ({ data }) => homeMd(data),
};

const sleep: Page = {
	copy: COPY.pages.sleep,
	ld: ({ data }) => datasetLd(data),
	html: (c) => {
		if (!c.data?.sleeps.length) return empty;
		const range = rangeOf(c);
		const list = days(c.data);
		const shown = list.slice(0, range);
		const s = stats(list, range);
		const spread = (v: number | null) => (v === null ? "" : `<small>±${hm(v)}</small>`);
		return `${intro(COPY.pages.sleep.title, COPY.pages.sleep.lead, seg("/sleep", range))}${panel(
			section(
				COPY.sleep.lengths,
				columns(shown, s.averageMinutes),
				`${key(shown)}${save("lengths", range)}`,
			),
			section(
				COPY.sleep.facts,
				facts([
					["平均", hm(s.averageMinutes)],
					["中央値", hm(s.medianMinutes)],
					["最短", hm(s.shortestMinutes)],
					["最長", hm(s.longestMinutes)],
					["平均就寝", (s.averageBedtime ?? "–") + spread(s.bedtimeDeviationMinutes)],
					["平均起床", (s.averageWakeTime ?? "–") + spread(s.wakeTimeDeviationMinutes)],
					["起きていた平均", s.averageAwakeMinutes === null ? "–" : hm(s.averageAwakeMinutes)],
					["起きていた最長", s.longestAwakeMinutes === null ? "–" : hm(s.longestAwakeMinutes)],
				]),
			),
			section(COPY.sleep.hours, hours(s.asleepByHour), save("hours", range)),
			section(COPY.sleep.weekdays, weekdays(s.averageByWeekday), save("weekdays", range)),
			section(COPY.sleep.records, records(shown, c.data), save("records", range)),
		)}`;
	},
	md: ({ data }) => homeMd(data, 365, "/sleep", COPY.pages.sleep),
};

const rhythmPage: Page = {
	copy: COPY.pages.rhythm,
	html: (c) => {
		if (!c.data?.sleeps.length) return empty;
		const range = rangeOf(c);
		const r = rhythm(recent(c.data, range));
		return `${intro(COPY.pages.rhythm.title, COPY.pages.rhythm.lead, seg("/rhythm", range))}${panel(
			section(
				COPY.rhythm.actogram,
				note(COPY.rhythm.actogramNote) + actogram(c.data, days(c.data).slice(0, range)),
				save("actogram", range),
			),
			r
				? section(
						COPY.rhythm.period,
						note(COPY.rhythm.periodNote) + periodogram(r),
						save("period", range),
					)
				: "",
			r
				? section(
						COPY.rhythm.measures,
						`<dl class="measures">${METRICS.map(([k, f]) => `<div><dt>${COPY.metrics[k][0]}</dt><dd>${f(r)}</dd><p>${COPY.metrics[k][1]}</p></div>`).join("")}</dl>`,
					)
				: "",
		)}`;
	},
	md: ({ data }) => {
		const r = data && rhythm(recent(data, 30));
		return r
			? `直近30日の値です。\n\n${mdTable(
					[COPY.rhythm.measures, "値", "説明"],
					METRICS.map(([k, f]) => [COPY.metrics[k][0]!, f(r), COPY.metrics[k][1]!]),
				)}`
			: ui.noRecord;
	},
};

const forecastPage: Page = {
	copy: COPY.pages.forecast,
	summary: (c) => {
		const f = c.forecasts()[0];
		return f && `${md(f.bedtime)} ${clock(f.bedtime)}–${clock(f.wakeTime)}`;
	},
	html: (c) => {
		const list = ranked(c.forecasts());
		const [first] = list;
		const head = intro(COPY.pages.forecast.title, COPY.pages.forecast.lead);
		if (!first) return head + panel(nextSleep(undefined, "次の睡眠"));
		const t = COPY.forecast.columns;
		return `${head}${panel(
			nextSleep(first, "次の睡眠"),
			section(
				COPY.forecast.compare,
				note(COPY.forecast.compareNote) + compare(list, methodName, ADOPTED),
				save("forecast"),
			),
			section(
				COPY.forecast.errors,
				`${note(COPY.forecast.errorsNote)}<table><thead><tr><th scope="col">${t.method}</th><th scope="col" class="w">${t.bedtime}</th><th scope="col" class="w">${t.wakeTime}</th><th scope="col">${t.meanError}</th><th scope="col">${t.medianError}</th><th scope="col">${t.hitRate}</th></tr></thead><tbody>${list
					.map(
						(f) =>
							`<tr><th scope="row">${methodName(f.method)}${f.method === ADOPTED ? ` <small>${COPY.forecast.adopted}</small>` : ""}<span class="m">${at(f.bedtime)}–${clock(f.wakeTime)}</span></th><td class="w">${clock(f.bedtime)}</td><td class="w">${clock(f.wakeTime)}</td><td>${hm(f.backtest.bedtimeErrorMinutes)}</td><td>${hm(f.backtest.bedtimeMedianErrorMinutes)}</td><td>${percent(f.backtest.rangeHitRate)}</td></tr>`,
					)
					.join("")}</tbody></table>`,
			),
			section(
				COPY.forecast.history,
				note(COPY.forecast.historyNote) + misses(first),
				save("errors"),
			),
			section(
				COPY.forecast.methods,
				table(
					[t.method, "計算"],
					list.map((f) => [
						`<span id="${f.method}">${methodName(f.method)}</span>`,
						methodCopy(f.method)[1],
					]),
				),
			),
		)}`;
	},
	md: (c) => {
		const list = ranked(c.forecasts());
		const t = COPY.forecast.columns;
		if (!list.length) return COPY.forecast.none;
		return `${mdTable(
			[t.method, t.bedtime, t.wakeTime, t.meanError, t.medianError, t.hitRate],
			list.map((f) => [
				`${methodName(f.method)} (\`${f.method}\`${f.method === ADOPTED ? `、${COPY.forecast.adopted}` : ""})`,
				f.bedtime.slice(0, 16).replace("T", " "),
				f.wakeTime.slice(0, 16).replace("T", " "),
				hm(f.backtest.bedtimeErrorMinutes),
				hm(f.backtest.bedtimeMedianErrorMinutes),
				percent(f.backtest.rangeHitRate),
			]),
		)}

時刻は JST、誤差は時間:分です。${COPY.forecast.compareNote}

## ${COPY.forecast.methods}

${list.map((f) => `- ${methodName(f.method)}: ${methodCopy(f.method)[1]}`).join("\n")}

## API

- ${SITE}/api/forecast
- ${SITE}/api/forecast/methods
- ${SITE}/api/forecast/history?method=${ADOPTED}`;
	},
};

const ICS = `${SITE}/sleep.ics`;
const calendar: Page = {
	copy: COPY.pages.calendar,
	fixed: true,
	html: () =>
		`${intro(COPY.pages.calendar.title, COPY.pages.calendar.lead)}${panel(
			`<section class="wide">${code(ICS)}<a class="btn" href="${ICS.replace("https", "webcal")}">${COPY.calendar.subscribe}</a></section>`,
			text(`Apple`, `<p>${COPY.calendar.apple}</p>`),
			text(`Google`, `<p>${COPY.calendar.google}</p>`),
			text("", `<p>${COPY.calendar.note}</p>`),
		)}`,
	md: () =>
		`\`${ICS}\`\n\n- ${COPY.calendar.apple}\n- ${COPY.calendar.google}\n\n${COPY.calendar.note}`,
};

const dataPage: Page = {
	copy: COPY.pages.data,
	ld: ({ data }) => datasetLd(data),
	fixed: true,
	html: () =>
		`${intro(COPY.pages.data.title, COPY.pages.data.lead)}${panel(
			text(
				`CSV`,
				`<p>${COPY.data.csv}</p><a class="btn" href="/sleep.csv" download="sleep.csv">${ui.download}</a>`,
			),
			text(
				`JSON`,
				`<p>${COPY.data.json}</p><a class="btn" href="/sleep.json" download="sleep.json">${ui.download}</a>`,
			),
			section(
				"列",
				table(
					["名前", "内容"],
					Object.entries(COPY.data.columns).map(([k, v]) => [`<code>${k}</code>`, v]),
				),
			),
		)}`,
	md: () =>
		`- [CSV](${SITE}/sleep.csv): ${COPY.data.csv}\n- [JSON](${SITE}/sleep.json): ${COPY.data.json}\n\n${mdTable(
			["列", "内容"],
			Object.entries(COPY.data.columns).map(([k, v]) => [`\`${k}\``, v]),
		)}`,
};

const about: Page = {
	copy: COPY.pages.about,
	fixed: true,
	html: () =>
		`${intro(COPY.pages.about.title, COPY.pages.about.lead)}${panel(
			...COPY.about.sections.map(([h, p]) => text(h!, `<p>${p}</p>`)),
		)}`,
	md: () => COPY.about.sections.map(([h, p]) => `## ${h}\n\n${p}`).join("\n\n"),
};

const DOC_LINKS = `<section class="links">${[
	link("/docs/mcp", COPY.pages.mcp.title, COPY.cards.mcp),
	link("/docs/cli", COPY.pages.cli.title, COPY.cards.cli),
	link("/docs/skill", COPY.pages.skill.title, COPY.cards.skill),
	link("/openapi.json", "OpenAPI", ui.open),
].join("")}</section>`;
const CURL = `curl ${SITE}/api/overview`;
const docs: Page = {
	copy: COPY.pages.docs,
	fixed: true,
	ld: () => ({ "@type": "TechArticle", headline: "1zsleep API", dateModified: DOCS_UPDATED }),
	html: () =>
		`${intro(COPY.pages.docs.title, COPY.pages.docs.lead)}${panel(
			section(
				"API",
				code(CURL) +
					table(
						["パス", "内容"],
						DOCS.map(([, p, d]) => [`<a href="${esc(p)}"><code>${esc(p)}</code></a>`, d]),
					),
			),
			text(
				"エラー",
				`<p id="errors"><code>application/problem+json</code> で返ります。直し方は <code>hint</code> にあります。</p>`,
			),
			DOC_LINKS,
		)}`,
	md: docsMd,
};

const mcp: Page = {
	copy: COPY.pages.mcp,
	fixed: true,
	html: () =>
		`${intro(COPY.pages.mcp.title, COPY.pages.mcp.lead)}${panel(
			section(COPY.mcp.connect, code(MCP_ADD)),
			section(COPY.mcp.url, code(`${SITE}/mcp`)),
			section(COPY.mcp.ask, `<ul>${COPY.mcp.examples.map((e) => `<li>${e}</li>`).join("")}</ul>`),
			section(
				"ツール",
				table(
					["名前", "内容"],
					tools.map((t) => [`<code>${t.name}</code>`, esc(t.description)]),
				),
			),
		)}`,
	md: () =>
		`## ${COPY.mcp.connect}\n\n\`\`\`sh\n${MCP_ADD}\n\`\`\`\n\n## ${COPY.mcp.url}\n\n\`${SITE}/mcp\`\n\n## ツール\n\n${tools.map((t) => `- \`${t.name}\`: ${t.description}`).join("\n")}`,
};

/** 使い方は CLI 自身の --help と同じものを出す */
const HELP = CLI.match(/^Commands:\n([\s\S]*?)\n\nOptions:/m)![1]!.replaceAll(/^ {2}/gm, "");
const cli: Page = {
	copy: COPY.pages.cli,
	fixed: true,
	html: () =>
		`${intro(COPY.pages.cli.title, COPY.pages.cli.lead)}${panel(
			section(COPY.cli.run, `${code(CLI_RUN)}<p class="more">${COPY.cli.note}</p>`),
			section(COPY.cli.commands, `<div class="code"><code>${esc(HELP)}</code></div>`),
		)}`,
	md: () =>
		`\`\`\`sh\n${CLI_RUN}\n\`\`\`\n\n${COPY.cli.note}\n\n## ${COPY.cli.commands}\n\n\`\`\`text\n${HELP}\n\`\`\``,
};

const SKILL_PATH = "/.well-known/agent-skills/read-sleep/SKILL.md";
const skill: Page = {
	copy: COPY.pages.skill,
	fixed: true,
	html: () =>
		`${intro(COPY.pages.skill.title, COPY.pages.skill.lead)}${panel(
			section(COPY.skill.install, code(SKILL_ADD)),
			section(COPY.skill.what, `<a class="btn" href="${SKILL_PATH}">SKILL.md</a>`),
		)}`,
	md: () => `\`\`\`sh\n${SKILL_ADD}\n\`\`\`\n\n- [SKILL.md](${SITE}${SKILL_PATH})`,
};

const PAGES: Record<string, Page> = {
	"/": home,
	"/sleep": sleep,
	"/rhythm": rhythmPage,
	"/forecast": forecastPage,
	"/calendar": calendar,
	"/data": dataPage,
	"/about": about,
	"/docs": docs,
	"/docs/mcp": mcp,
	"/docs/cli": cli,
	"/docs/skill": skill,
};
export const PAGE_LIST = Object.entries(PAGES).map(([path, { copy, fixed }]) => ({
	path,
	title: path === "/docs" ? "API" : copy.title,
	description: copy.description,
	fixed: !!fixed,
}));

/** 1日分。記録の範囲の外なら null */
function dayPage(date: string, c: Context): Page | null {
	if (!isDate(date) || !c.data) return null;
	const list = days(c.data);
	const i = list.findIndex((d) => d.date === date);
	const day = list[i];
	if (!day) return null;
	const ja = `${+date.slice(0, 4)}年${+date.slice(5, 7)}月${+date.slice(8)}日`;
	const average = stats(list, 30).averageMinutes;
	const title = `${md(date)}（${weekday(date)}）`;
	const go = (d: Day | undefined, label: string) =>
		d ? `<a href="/sleep/${d.date}">${label} ${md(d.date)}</a>` : "<span></span>";
	const rows = day.sleeps.map((s): [string, string][] => [
		["就寝", clock(s.start)],
		["起床", clock(s.end)],
		["睡眠", hm(s.minutes) + (s.estimated ? `<small>${ui.estimated}</small>` : "")],
		["その前に起きていた", s.awakeBefore === null ? "–" : hm(s.awakeBefore)],
	]);
	return {
		copy: {
			title,
			seo: `${ja}の睡眠時間${day.minutes ? ` ${duration(day.minutes)}` : ""}`,
			description: day.minutes
				? `${ja}は${day.sleeps.map((s) => `${clock(s.start)}に寝て${clock(s.end)}に起き`).join("、")}、睡眠時間は${duration(day.minutes)}でした。直近30日の平均${duration(average)}より${duration(Math.abs(day.minutes - average))}${day.minutes < average ? "短め" : "長め"}です。`
				: `${ja}に起きた睡眠の記録はありません。`,
		},
		hidden: !day.minutes,
		html: () =>
			`${intro(title, day.minutes ? duration(day.minutes) : ui.noRecord)}${panel(
				`<section class="wide one"><div class="track">${lane(date, c.data!)}</div>${TICKS}${save(`day/${date}`)}</section>`,
				...rows.map((row) => `<section class="wide">${facts(row)}</section>`),
				`<section class="pager">${go(list[i + 1], ui.previous)}${go(list[i - 1], ui.next)}</section>`,
			)}`,
		md: () =>
			day.sleeps.length
				? mdTable(
						["就寝", "起床", "分", ui.estimated],
						day.sleeps.map((s) => [
							s.start,
							s.end,
							String(s.minutes),
							s.estimated ? "はい" : "いいえ",
						]),
					)
				: ui.noRecord,
	};
}

export function find(path: string, c: Context): Page | null {
	if (Object.hasOwn(PAGES, path)) return PAGES[path]!;
	const date = path.match(/^\/sleep\/([\d-]+)$/)?.[1];
	return date ? dayPage(date, c) : null;
}

export function renderHtml(path: string, page: Page, c: Context) {
	const { description, title, seo } = page.copy;
	return shell({
		path,
		title: seo ?? title,
		description,
		body: page.html(c),
		alternate: path === "/" ? "/index.md" : `${path}.md`,
		version: c.data ? Date.parse(c.data.updatedAt) : null,
		summary: page.summary?.(c),
		index: !page.hidden,
		ld: graph({
			path,
			name: title,
			description,
			image: SITE + imagePath(path),
			modified: page.fixed ? DOCS_UPDATED : (c.data?.updatedAt ?? null),
			about: page.ld?.(c),
		}),
	});
}

export const renderMissing = () =>
	shell({
		path: "/404",
		title: "ページが見つかりません",
		description: "このURLのページはありません。",
		body:
			intro("ページが見つかりません", "URLを確かめるか、下のページから探してください。") + links(),
		alternate: "/sitemap.md",
		version: null,
		index: false,
		ld: { "@context": "https://schema.org", "@type": "WebPage", name: "404" },
	})
		// ない場所を正規の URL や画像として示さない
		.replace(/<link rel="canonical"[^>]*>\n|<meta property="og:(?:url|image)[^>]*>\n/g, "");

/** 自分で全文を作るページ (トップ、記録、API) はそのまま、ほかは見出しを付ける */
export function renderMd(path: string, page: Page, c: Context): string {
	const body = page.md(c);
	if (body.startsWith("---\n")) return body;
	const updated = page.fixed || !c.data ? DOCS_UPDATED : jstIso(Date.parse(c.data.updatedAt));
	const { title, description, lead } = page.copy;
	return `${front(title, description, path, updated)}
# ${title}

${lead ? `${lead}\n\n` : ""}${body}
`;
}
