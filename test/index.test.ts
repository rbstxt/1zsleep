import COPY from "../src/copy.json";
import GLYPHS from "../src/glyphs.json";
import { Drawing, toPng } from "../src/draw.ts";
import { env, exports } from "cloudflare:workers";
import {
	addLights,
	computeSleeps,
	type Light,
	nextUpdateAt,
	parseLights,
	publish,
} from "../src/data.ts";
import { beforeEach, expect, it } from "vite-plus/test";

const S = "https://sleep.1zworks.com";
const get = (path: string, headers: Record<string, string> = { accept: "text/html" }) =>
	exports.default.fetch(S + path, { headers });
const rpc = (path: string, method: string, params: object = {}) =>
	exports.default.fetch(S + path, {
		method: "POST",
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
	});
const lights = [
	["2026-01-11T21:47:10Z", false],
	["2026-01-11T21:48:54Z", false],
	["2026-01-12T08:39:23Z", true],
	["2026-01-12T10:56:45Z", false],
	["2026-01-12T13:09:14Z", true],
	["2026-01-13T13:43:37Z", false],
	["2026-01-14T03:01:11Z", true],
	["2026-01-14T13:00:00Z", false],
].map(([at, on]) => ({ at, on }));
const put = (data: unknown, token = env.PUBLISH_TOKEN) =>
	exports.default.fetch(`${S}/lights`, {
		method: "PUT",
		headers: { authorization: `Bearer ${token}` },
		body: JSON.stringify(data),
	});

beforeEach(async () => {
	await addLights(parseLights({ lights }, Date.parse("2026-01-15"))!);
	await publish(Date.parse("2026-01-14T15:00:00Z"));
});

it("accepts lights once, and rejects bad tokens and data", async () => {
	expect((await put({ lights: [] }, "x")).status).toBe(401);
	expect((await put({ lights: [{ at: "x", on: true }] })).status).toBe(400);
	expect((await put({ lights: [{ at: "2999-01-01T00:00:00Z", on: true }] })).status).toBe(400);
	expect((await put(null)).status).toBe(400);
	expect((await put({ lights: lights.slice(0, 1) })).status).toBe(200);
	expect(await addLights([])).toBe(lights.length);
});

it("counts from the last lights-off, and skips short ones and an ongoing sleep", () => {
	expect(computeSleeps(lights as Light[]).map((s) => [s.start, s.end])).toEqual([
		["2026-01-11T21:48:00.000Z", "2026-01-12T08:39:00.000Z"],
		["2026-01-13T13:43:00.000Z", "2026-01-14T03:01:00.000Z"],
	]);
});

it("marks a sleep with a guessed end as estimated", () => {
	const guessed = parseLights({
		lights: [
			{ at: "2025-12-23T00:00:00Z", on: false },
			{ at: "2025-12-23T08:00:00Z", on: true, guess: true },
			{ at: "2025-12-24T00:00:00Z", on: false },
			{ at: "2025-12-24T08:00:00Z", on: true },
		],
	})!;
	expect(computeSleeps(guessed).map((s) => s.estimated)).toEqual([true, undefined]);
});

it("lists every day, including one without sleep", async () => {
	const { days } = await (
		await get("/api/days")
	).json<{ days: { date: string; minutes: number }[] }>();
	expect(days.map((d) => [d.date, d.minutes])).toEqual([
		["2026-01-14", 798],
		["2026-01-13", 0],
		["2026-01-12", 651],
	]);
	expect((await get("/api/days?from=2026-02-31")).status).toBe(400);
	expect((await get("/api/days/2025-12-23")).status).toBe(404);
	expect((await get("/api/stats?days=0")).status).toBe(400);
	expect(await (await get("/api/stats?days=3")).json()).toMatchObject({
		averageMinutes: 483,
		shortestMinutes: 0,
	});
});

it("negotiates HTML and Markdown", async () => {
	const page = await get("/");
	expect(page.headers.get("content-type")).toContain("text/html");
	expect(page.headers.get("vary")).toBe("Accept");
	expect(await page.text()).toContain("22:43–12:01");
	const md = await get("/", { accept: "text/markdown" });
	expect(md.headers.get("content-type")).toContain("text/markdown");
	expect(await md.text()).toContain("| 2026-01-13 | 睡眠なし |");
	const preview = await get("/", {
		"user-agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
		accept: "*/*",
	});
	expect(preview.headers.get("content-type")).toContain("text/html");
	const missing = await get("/nope");
	expect(missing.status).toBe(404);
	const lost = await missing.text();
	expect(lost).toContain("noindex,follow");
	expect(lost).not.toMatch(/canonical|og:image/);
});

it("speaks MCP and A2A", async () => {
	expect(
		await (await rpc("/mcp", "initialize", { protocolVersion: "2025-06-18" })).json(),
	).toMatchObject({ result: { protocolVersion: "2025-06-18" } });
	expect(
		await (await rpc("/mcp", "tools/call", { name: "get_latest_sleep" })).json(),
	).toMatchObject({ result: { structuredContent: { sleep: { minutes: 798 } } } });
	expect(
		await (
			await rpc("/mcp", "tools/call", { name: "list_sleep_days", arguments: { from: "x" } })
		).json(),
	).toMatchObject({ result: { isError: true } });
	const note = await exports.default.fetch(`${S}/mcp`, {
		method: "POST",
		body: '{"jsonrpc":"2.0","method":"notifications/initialized"}',
	});
	expect(note.status).toBe(202);
	expect((await get("/mcp")).status).toBe(405);
	expect(
		await (await rpc("/a2a", "SendMessage", { message: { parts: [{ text: "hi" }] } })).json(),
	).toMatchObject({ result: { message: { role: "ROLE_AGENT" } } });
});

it("publishes a skill whose digest matches", async () => {
	const { skills } = await (
		await get("/.well-known/agent-skills/index.json")
	).json<{ skills: { url: string; digest: string }[] }>();
	const raw = await (await get(skills[0]!.url)).arrayBuffer();
	const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", raw))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
	expect(skills[0]!.digest).toBe(`sha256:${hash}`);
});

it("searches by date and keyword", async () => {
	expect(await (await get("/.well-known/search?q=1/12")).text()).toContain("10時間51分");
	expect(await (await get("/.well-known/search?q=api")).text()).toContain("/api/latest");
	expect((await get("/.well-known/search")).status).toBe(400);
});

it("computes statistics across midnight and filters exports", async () => {
	const s = await (
		await get("/api/stats?days=3")
	).json<Record<string, unknown> & { asleepByHour: number[] }>();
	expect(s).toMatchObject({
		medianMinutes: 651,
		totalMinutes: 1449,
		sleepCount: 2,
		averageAwakeMinutes: 1744,
		averageBedtime: "02:46",
	});
	expect(Math.round(s.asleepByHour.reduce((a, b) => a + b, 0) * 60 * 3)).toBe(1449);
	expect(
		(await (await get("/sleep.csv?from=2026-01-14")).text()).trim().split("\r\n"),
	).toHaveLength(2);
	const page = await (await get("/sleep?days=7")).text();
	expect(page).toContain('href="/sleep?days=7" aria-current="page"');
	expect(await (await get("/sleep?days=%22%3E%3Cx")).text()).not.toContain("<x");
	const all = await (await get("/sleep.json")).text();
	expect(JSON.parse(all)).toMatchObject({ sleeps: [{ date: "2026-01-12" }, { minutes: 798 }] });
	expect(all).not.toContain("awakeUntil");
});

it("serves the CLI and the same skill as the repository", async () => {
	expect(await (await get("/cli.mjs")).text()).toMatch(/^#!\/usr\/bin\/env node/);
	const skill = await (await get("/.well-known/agent-skills/read-sleep/SKILL.md")).text();
	expect(skill).toMatch(/^---\nname: read-sleep\ndescription: Read /);
	expect(skill).toContain("curl -fsSL https://sleep.1zworks.com/cli.mjs | node - latest");
});

it("serves every page as HTML and Markdown, with one title each", async () => {
	const map = await (await get("/sitemap.xml")).text();
	const paths = [...map.matchAll(/<loc>https:\/\/[^/]+([^<]*)<\/loc>/g)].map((m) => m[1]!);
	// 記録のある日も載る
	expect(paths).toContain("/sleep/2026-01-14");
	expect(paths).not.toContain("/sleep/2026-01-13");
	const titles = new Set<string>();
	const images = new Set<string>();
	for (const path of [
		...paths.filter((p) => !/^\/sleep\/./.test(p)),
		"/sleep/2026-01-14",
		"/sleep/2026-01-13",
	]) {
		const res = await get(path);
		expect(res.status, path).toBe(200);
		const page = await res.text();
		expect(page.match(/<h1[ >]/g), path).toHaveLength(1);
		expect(page, path).not.toMatch(/undefined|NaN|\[object/);
		titles.add(page.match(/<title>(.*?)<\/title>/)![1]!);
		// API の例にある日付は、このテストの記録にはない
		for (const [, href] of page.matchAll(/href="(\/(?!api\/days\/)[^"#]*)"/g))
			expect((await get(href!.replaceAll("&amp;", "&"))).status, `${path} → ${href}`).toBe(200);
		const image = page.match(/property="og:image" content="https:\/\/[^/]+([^"]+)"/)![1]!;
		const png = await get(image);
		expect(png.headers.get("content-type"), image).toBe("image/png");
		images.add(JSON.stringify([...new Uint8Array(await png.arrayBuffer())]));
		const md = await get(path === "/" ? "/index.md" : `${path}.md`);
		expect(md.headers.get("content-type"), path).toContain("text/markdown");
		expect(await md.text(), path).toMatch(/^---\ntitle: [\s\S]*\n# /);
	}
	expect(titles.size).toBe(13);
	expect(images.size).toBe(13);
	for (const name of ["lengths", "hours", "weekdays", "records", "actogram", "day/2026-01-14"]) {
		const svg = await (await get(`/charts/${name}.svg?days=7&theme=dark`)).text();
		expect(svg, name).toMatch(/^<svg [^>]*width="1200"[\s\S]*<\/svg>$/);
		expect(svg, name).not.toMatch(/NaN|undefined/);
		const png = await get(`/charts/${name}.png?days=7`);
		expect(png.headers.get("content-type"), name).toBe("image/png");
		// 保存する PNG は2倍の大きさ
		expect(new DataView(await png.arrayBuffer()).getUint32(16), name).toBe(2400);
	}
	// 画像に出す日本語の字形がそろっている
	const drawn = [
		...Object.values(COPY.pages).map((p) => ("title" in p ? p.title : "")),
		...Object.values(COPY.methods).map((m) => m[0]!),
		COPY.sleep.lengths,
		COPY.sleep.hours,
		COPY.sleep.weekdays,
		COPY.sleep.records,
		COPY.rhythm.actogram,
		COPY.rhythm.period,
		"各手法の予想",
		"予想のずれ",
		"推定",
		"毎日遅く早くなる",
		"30日の平均",
		"消灯点灯",
		"時間分",
		"日月火水木金土",
	].join("");
	expect(Array.from(drawn).filter((c) => !(c in GLYPHS.text))).toEqual([]);
	// 斜めの線だけの文字も描く
	const slash = new Drawing(20, 20);
	slash.text("/", 4, 16, 18);
	const blank = await toPng(new Drawing(20, 20), "light");
	expect((await toPng(slash, "light")).size).toBeGreaterThan(blank.size);
	expect((await get("/charts/x.svg")).status).toBe(404);
	expect((await get("/charts/lengths.svg?days=0")).status).toBe(400);
	for (const path of ["/og/x.png", "/og/sleep/2026-02-31.png"])
		expect((await get(path)).status, path).toBe(404);
	for (const path of ["/sleep/2026-01-15", "/sleep/2026-02-31", "/sleep/x", "/forecast/x"])
		expect((await get(path)).status, path).toBe(404);
});

it("ends every page with a footer whose own links all open", async () => {
	for (const path of ["/", "/docs/mcp", "/nope"]) {
		const footer = (await (await get(path)).text()).split("<footer>")[1]!;
		expect(footer, path).toContain('href="https://github.com/rbstxt/1zsleep" aria-label="GitHub"');
		const own = [...footer.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]!);
		expect(own.length).toBeGreaterThan(10);
		const bad = (await Promise.all(own.map(async (p) => [p, (await get(p)).status]))).filter(
			([, status]) => status !== 200,
		);
		expect(bad).toEqual([]);
	}
});

it("tells search engines what to index, once per page", async () => {
	for (const [path, to] of [
		["/sleep/", "/sleep"],
		["/index.html?a=1", "/?a=1"],
	] as const) {
		const res = await exports.default.fetch(S + path, { redirect: "manual" });
		expect([res.status, res.headers.get("location")], path).toEqual([301, S + to]);
	}
	const http = await exports.default.fetch("http://sleep.1zworks.com/sleep", {
		redirect: "manual",
	});
	expect(http.headers.get("location")).toBe(`${S}/sleep`);

	const day = await (await get("/sleep/2026-01-14")).text();
	expect(day).toContain("index,follow");
	expect(day).toMatch(/<title>2026年1月14日の睡眠時間 [^<]+ \| 1zsleep<\/title>/);
	const { "@graph": nodes } = JSON.parse(day.match(/ld\+json">([\s\S]*?)<\/script>/)![1]!);
	const crumbs = nodes.find((n: { "@type": string }) => n["@type"] === "BreadcrumbList");
	expect(crumbs.itemListElement.map((i: { item: string }) => i.item)).toEqual([
		`${S}/`,
		`${S}/sleep`,
		`${S}/sleep/2026-01-14`,
	]);
	expect(await (await get("/sleep/2026-01-13")).text()).toContain("noindex,follow");
	expect((await get("/api/latest")).headers.get("x-robots-tag")).toBe("noindex");
	expect((await get("/nope")).status).toBe(404);
	expect(await (await get("/docs")).text()).toContain('id="errors"');
	const at = async (q: string) => (await get(`/api/at?time=2026-01-14T${q}`)).json();
	expect(await at("05:00:00+09:00")).toEqual(await at("05:00:00%2B09:00"));

	for (const [path, type, magic] of [
		["/favicon.ico", "image/x-icon", [0, 0, 1, 0]],
		["/apple-touch-icon.png", "image/png", [137, 80, 78, 71]],
		["/fonts/geist.woff2", "font/woff2", [119, 79, 70, 50]],
	] as const) {
		const res = await get(path);
		expect(res.headers.get("content-type"), path).toBe(type);
		expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 4)], path).toEqual(magic);
	}
	expect(await (await get("/manifest.webmanifest")).json()).toMatchObject({ name: "1zsleep" });
});

// ---- 追加の読み取り API ----

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (t: number) => new Date(t).toISOString();
const shiftDate = (date: string, days: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type SeedSleep = { start: string; end: string; estimated?: true };
type SeedData = { updatedAt: string; awakeUntil?: string; sleeps: SeedSleep[] };

async function call(path: string, init: RequestInit = {}) {
	const headers = { accept: "text/html", ...(init.headers as Record<string, string> | undefined) };
	const res = await exports.default.fetch(S + path, { ...init, headers });
	const text = await res.text();
	let json: Loose;
	try {
		json = text ? JSON.parse(text) : undefined;
	} catch {
		json = undefined;
	}
	return { res, text, json, type: res.headers.get("content-type") ?? "" };
}

async function problemOf(path: string, init: RequestInit = {}): Promise<Loose> {
	const r = await call(path, init);
	expect(r.res.status, path).toBeGreaterThanOrEqual(400);
	expect(r.type, path).toBe("application/problem+json; charset=utf-8");
	expect(r.json, path).toMatchObject({
		type: `${S}/docs#errors`,
		status: r.res.status,
		title: expect.any(String),
		detail: expect.any(String),
		code: expect.any(String),
	});
	return r.json;
}

const putSleepData = (data: SeedData) => env.DATA.put("sleep", JSON.stringify(data));

/** 2025-02-02 00:00 JST から1日ごとに 23:30–07:30 の合成データ。updatedAt は最後の起床の4時間後 */
function fixedData(n: number, opts: { skip?: number[]; estimatedLast?: boolean } = {}): SeedData {
	const base = Date.UTC(2025, 1, 1, 15, 0);
	const sleeps: SeedSleep[] = [];
	for (let i = 0; i < n; i++) {
		if (opts.skip?.includes(i)) continue;
		const end = base + i * DAY + 7.5 * HOUR;
		sleeps.push({
			start: iso(end - 8 * HOUR),
			end: iso(end),
			...(opts.estimatedLast && i === n - 1 ? { estimated: true as const } : {}),
		});
	}
	const updatedAt = iso(base + (n - 1) * DAY + 11.5 * HOUR);
	return { updatedAt, awakeUntil: updatedAt, sleeps };
}

/** 今から n 日分、23:30–07:30 の合成データ。age は新しい方からの日数 */
function recentData(
	n: number,
	opts: {
		skipAges?: number[];
		estimatedLast?: boolean;
		lastAgoHours?: number;
		updateAgeHours?: number;
	} = {},
): SeedData {
	const now = Date.now();
	const anchorEnd = Math.floor((now - (opts.lastAgoHours ?? 2) * HOUR) / MINUTE) * MINUTE;
	const sleeps: SeedSleep[] = [];
	for (let age = n - 1; age >= 0; age--) {
		if (opts.skipAges?.includes(age)) continue;
		const end = anchorEnd - age * DAY;
		sleeps.push({
			start: iso(end - 8 * HOUR),
			end: iso(end),
			...(opts.estimatedLast && age === 0 ? { estimated: true as const } : {}),
		});
	}
	const updatedAt = iso(now - (opts.updateAgeHours ?? 1) * HOUR);
	return { updatedAt, awakeUntil: updatedAt, sleeps };
}

/** 古い7日は 01:00–08:30 (450分)、新しい7日は 23:00–07:00 (480分) */
function compareData(): SeedData {
	const day0 = Date.UTC(2025, 2, 1, 15, 0);
	const sleeps: SeedSleep[] = [];
	for (let i = 0; i < 7; i++)
		sleeps.push({
			start: iso(day0 + i * DAY + 1 * HOUR),
			end: iso(day0 + i * DAY + 8.5 * HOUR),
		});
	for (let i = 7; i < 14; i++) {
		const end = day0 + i * DAY + 7 * HOUR;
		sleeps.push({ start: iso(end - 8 * HOUR), end: iso(end) });
	}
	const updatedAt = iso(day0 + 13 * DAY + 12 * HOUR);
	return { updatedAt, awakeUntil: updatedAt, sleeps };
}

it("computes nextUpdateAt as the next 0:00 JST, rolling past old updates", () => {
	expect(nextUpdateAt("2026-01-14T15:00:00.000Z", Date.parse("2026-01-15T10:00:00Z"))).toBe(
		"2026-01-15T15:00:00.000Z",
	);
	expect(nextUpdateAt("2026-01-14T15:00:01.000Z", Date.parse("2026-01-14T16:00:00Z"))).toBe(
		"2026-01-15T15:00:00.000Z",
	);
	expect(nextUpdateAt("2026-01-14T14:59:59.000Z", Date.parse("2026-01-14T14:59:59Z"))).toBe(
		"2026-01-14T15:00:00.000Z",
	);
	expect(nextUpdateAt("2026-01-14T15:00:00.000Z", Date.parse("2026-03-01T10:00:00Z"))).toBe(
		"2026-03-01T15:00:00.000Z",
	);
	expect(nextUpdateAt("2026-01-14T15:00:00.000Z", Date.parse("2026-03-01T15:00:00Z"))).toBe(
		"2026-03-02T15:00:00.000Z",
	);
	expect(nextUpdateAt(null)).toBeNull();
});

it("returns RFC 9457 problems with actionable hints", async () => {
	const misspelled = await problemOf("/api/stats?day=7");
	expect(misspelled).toMatchObject({ status: 400, code: "invalid_parameter", parameter: "day" });
	expect(misspelled.detail).toContain('"day"');
	expect(misspelled.detail).toContain("days, from, to, compare");
	expect(misspelled.hint).toContain('"days"');

	const repeated = await problemOf("/api/days?from=2026-01-01&from=2026-01-02");
	expect(repeated).toMatchObject({ status: 400, parameter: "from" });
	expect(repeated.detail).toContain("more than once");
	expect(repeated.detail).toContain("from, to, limit");

	const none = await problemOf("/api/overview?days=7");
	expect(none).toMatchObject({ status: 400, parameter: "days" });
	expect(none.detail).toContain("takes no query parameters");
	expect(none.hint).toContain("days");
	expect((await problemOf("/api/latest?x=1")).status).toBe(400);
	expect((await problemOf("/api/days/2026-01-14?x=1")).parameter).toBe("x");

	const badDate = await problemOf("/api/days?from=2026-02-31");
	expect(badDate).toMatchObject({ status: 400, parameter: "from" });
	expect(badDate.hint).toContain("YYYY-MM-DD");

	const absent = await problemOf("/api/days/2025-12-23");
	expect(absent).toMatchObject({ status: 404, code: "not_found", parameter: "date" });
	expect(absent.detail).toContain("2025-12-23");
	expect(absent.hint).toContain("2026-01-12 to 2026-01-14");
	expect(absent.hint).toContain("/api/days/2026-01-12");
	const later = await problemOf("/api/days/2026-02-01");
	expect(later.hint).toContain("2026-01-12 to 2026-01-14");
	expect(later.hint).toContain("/api/days/2026-01-14");
	const invalidDay = await problemOf("/api/days/2026-02-31");
	expect(invalidDay).toMatchObject({ status: 400, code: "invalid_date", parameter: "date" });
	expect(invalidDay.hint).toBeTruthy();

	const unknownApi = await problemOf("/api/dayz");
	expect(unknownApi.code).toBe("not_found");
	expect(unknownApi.hint).toContain("/api/days");
	const unknownForecast = await problemOf("/api/forecast/method");
	expect(unknownForecast.hint).toContain("/api/forecast/methods");
	const unknownWellKnown = await problemOf("/.well-known/searchh");
	expect(unknownWellKnown.hint).toContain("/.well-known/search");

	const method = await problemOf("/api/overview", { method: "POST" });
	expect(method).toMatchObject({
		status: 405,
		title: "Method Not Allowed",
		code: "method_not_allowed",
	});
	expect((await problemOf("/mcp")).code).toBe("method_not_allowed");
	const unauthorized = await problemOf("/lights", { method: "PUT", body: "{}" });
	expect(unauthorized).toMatchObject({ status: 401, code: "unauthorized" });
	expect(unauthorized.hint).toContain("Authorization");
	const badLights = await problemOf("/lights", {
		method: "PUT",
		headers: { authorization: `Bearer ${env.PUBLISH_TOKEN}` },
		body: JSON.stringify({ lights: [{ at: "x", on: true }] }),
	});
	expect(badLights).toMatchObject({ status: 400, code: "invalid_data" });
	expect(badLights.hint).toContain("lights");
	const noQuery = await problemOf("/.well-known/search");
	expect(noQuery).toMatchObject({ status: 400, code: "missing_query", parameter: "q" });
	expect(noQuery.hint).toContain("q=");
});

it("puts nextUpdateAt next to updatedAt in every envelope", async () => {
	const paths = [
		"/api/overview",
		"/api/latest",
		"/api/days",
		"/api/days/2026-01-14",
		"/api/stats",
		"/api/rhythm",
		"/api/forecast",
		"/api/forecast/methods",
		"/api/forecast/history",
		"/api/sleeps",
		"/api/at?time=2026-01-12T00:00:00Z",
		"/api/health",
		"/sleep.json",
	];
	const now = Date.now();
	for (const path of paths) {
		const { res, json } = await call(path);
		expect(res.status, path).toBe(200);
		expect(json.updatedAt, path).toBe("2026-01-14T15:00:00.000Z");
		expect(json.nextUpdateAt, path).toMatch(/^\d{4}-\d{2}-\d{2}T15:00:00\.000Z$/);
		expect(Date.parse(json.nextUpdateAt), path).toBeGreaterThan(now - 1000);
		expect(Date.parse(json.nextUpdateAt) - Date.parse(json.updatedAt), path).toBeGreaterThan(0);
	}
});

it("tags REST, CSV and ICS responses and answers If-None-Match with 304", async () => {
	for (const path of [
		"/api/overview",
		"/api/latest",
		"/api/forecast",
		"/api/forecast/methods",
		"/api/forecast/history",
		"/api/days",
		"/api/stats",
		"/api/rhythm",
		"/api/sleeps",
		"/api/at?time=2026-01-12T00:00:00Z",
		"/sleep.csv",
		"/sleep.json",
		"/sleep.ics",
	]) {
		const first = await call(path);
		const etag = first.res.headers.get("etag");
		expect(etag, path).toMatch(/^"[0-9a-f]{64}"$/);
		expect(first.res.headers.get("access-control-expose-headers"), path).toContain("etag");
		for (const value of [etag!, `"other", ${etag}`, `W/${etag}`, "*", `"a", W/${etag} , "b"`]) {
			const r = await call(path, { headers: { "if-none-match": value } });
			expect(r.res.status, `${path} ${value}`).toBe(304);
			expect(r.text, path).toBe("");
			expect(r.res.headers.get("etag"), path).toBe(etag);
		}
		const miss = await call(path, { headers: { "if-none-match": '"nope"' } });
		expect(miss.res.status, path).toBe(200);
		expect(miss.res.headers.get("etag"), path).toBe(etag);
		const head = await call(path, { method: "HEAD" });
		expect(head.res.status, path).toBe(200);
		expect(head.text, path).toBe("");
		expect(head.res.headers.get("etag"), path).toBe(etag);
		const head304 = await call(path, { method: "HEAD", headers: { "if-none-match": etag! } });
		expect(head304.res.status, path).toBe(304);
		expect(head304.text, path).toBe("");
	}
	const preflight = await call("/api/overview", { method: "OPTIONS" });
	expect(preflight.res.headers.get("access-control-allow-headers")).toContain("if-none-match");
	expect(preflight.res.headers.get("access-control-expose-headers")).toContain("etag");

	const before = (await call("/api/latest")).res.headers.get("etag");
	await publish(Date.parse("2026-01-14T16:00:00Z"));
	const after = (await call("/api/latest")).res.headers.get("etag");
	expect(after).not.toBe(before);
	const nf = await call("/api/days/2025-12-23", { headers: { "if-none-match": "*" } });
	expect(nf.res.status).toBe(404);
	expect(nf.res.headers.get("etag")).toBeNull();
});

it("pages /api/days with limit, hasMore and next, while CSV stays complete", async () => {
	await putSleepData(fixedData(70));
	const all = (await call("/api/days?limit=366")).json;
	expect(all.days).toHaveLength(70);
	expect(all.hasMore).toBe(false);
	expect(all.next).toBeNull();
	const def = (await call("/api/days")).json;
	expect(def.days).toHaveLength(60);
	expect(def.hasMore).toBe(true);
	const first = (await call("/api/days?limit=10")).json;
	expect(first.days).toHaveLength(10);
	expect(first.hasMore).toBe(true);
	expect(first.next).toMatch(/^https:\/\/sleep\.1zworks\.com\/api\/days\?/);
	const nextUrl = new URL(first.next);
	expect(nextUrl.searchParams.get("limit")).toBe("10");
	expect(nextUrl.searchParams.get("to")).toBe(shiftDate(first.days.at(-1).date, -1));

	const oldest = all.days.at(-1).date;
	const newest = all.days[0].date;
	const range = (await call(`/api/days?from=${oldest}&to=${newest}&limit=10`)).json;
	expect(range.next).toContain(`from=${oldest}`);
	expect(range.next).toContain("limit=10");
	const dates: string[] = [];
	let url: string | null = "/api/days?limit=10";
	while (url) {
		const page: Loose = (await call(url.startsWith("http") ? url.slice(S.length) : url)).json;
		dates.push(...page.days.map((d: Loose) => d.date));
		if (page.hasMore) expect(page.next).not.toBeNull();
		url = page.next;
	}
	expect(dates).toEqual(all.days.map((d: Loose) => d.date));
	expect(new Set(dates).size).toBe(70);

	const csv = await call("/sleep.csv");
	expect(csv.text.trim().split("\r\n")).toHaveLength(71);
	const csvRange = await call(`/sleep.csv?from=${all.days[0].date}`);
	expect(csvRange.text.trim().split("\r\n")).toHaveLength(2);

	for (const bad of ["0", "367", "x", "1.5", "-1"]) {
		const p = await problemOf(`/api/days?limit=${bad}`);
		expect(p.parameter).toBe("limit");
		expect(p.hint).toBeTruthy();
	}
	expect((await call("/api/days?limit=1")).json.days).toHaveLength(1);
});

it("answers most questions in one /api/overview call", async () => {
	await putSleepData(recentData(20));
	const ov = (await call("/api/overview")).json;
	const latest = (await call("/api/latest")).json;
	expect(ov.lastSleep).toEqual(latest.sleep);
	expect(ov.lastSleep).not.toBeNull();
	const s7 = (await call("/api/stats?days=7")).json;
	const s30 = (await call("/api/stats?days=30")).json;
	expect(ov.averages).toEqual({
		days7: {
			minutes: s7.averageMinutes,
			bedtime: s7.averageBedtime,
			wakeTime: s7.averageWakeTime,
			sleepCount: s7.sleepCount,
		},
		days30: {
			minutes: s30.averageMinutes,
			bedtime: s30.averageBedtime,
			wakeTime: s30.averageWakeTime,
			sleepCount: s30.sleepCount,
		},
	});
	expect(ov.averages.days7.sleepCount).toBeGreaterThan(0);
	const cmp = (await call("/api/stats?days=7&compare=previous")).json;
	expect(cmp.change).not.toBeNull();
	expect(ov.change).toEqual(cmp.change);
	const rhythm = (await call("/api/rhythm?days=30")).json.rhythm;
	expect(rhythm).not.toBeNull();
	expect(ov.rhythm).toEqual({
		periodHours: rhythm.periodHours,
		driftMinutesPerDay: rhythm.driftMinutesPerDay,
		periodStrength: rhythm.periodStrength,
		bedtimeConcentration: rhythm.bedtimeConcentration,
		wakeTimeConcentration: rhythm.wakeTimeConcentration,
	});
	const forecast = (await call("/api/forecast")).json.forecast;
	expect(forecast).not.toBeNull();
	expect(ov.forecast).toEqual(forecast);
	expect(ov.notes).toEqual([]);
});

it("lists only the caveats that apply in overview notes", async () => {
	await putSleepData(recentData(5, { skipAges: [2] }));
	const small = (await call("/api/overview")).json;
	expect(small.forecast).toBeNull();
	expect(small.rhythm).toBeNull();
	const text = small.notes.join("\n");
	expect(text).toContain("No sleep recorded on 1 day in the last 7 days");
	expect(text).toContain("at least 16 sleeps (4 recorded)");
	const daysList = (await call("/api/days")).json.days;
	const missing = daysList.find((d: Loose) => d.minutes === 0);
	expect(missing).toBeTruthy();
	expect(text).toContain(missing.date);
	expect(text).not.toContain("estimated");
	expect(text).not.toContain("stale");

	await putSleepData(fixedData(16, { estimatedLast: true }));
	const estimated = (await call("/api/overview")).json;
	expect(estimated.forecast).not.toBeNull();
	expect(estimated.notes.join("\n")).toContain("last sleep includes estimated times");
	expect(estimated.notes.join("\n")).not.toContain("at least 16");
	await putSleepData(fixedData(16, { estimatedLast: true, skip: [12] }));
	const gap = (await call("/api/overview")).json;
	expect(gap.notes.join("\n")).toContain("No sleep recorded on 1 day in the last 7 days");
	expect(gap.notes.join("\n")).toContain("2025-02-14");

	await putSleepData(recentData(20, { lastAgoHours: 32, updateAgeHours: 30 }));
	const stale = (await call("/api/overview")).json;
	expect(stale.forecast).not.toBeNull();
	expect(stale.notes).toHaveLength(1);
	expect(stale.notes[0]).toContain("stale");

	await putSleepData(fixedData(16));
	const full = (await call("/api/overview")).json;
	expect(full.forecast).not.toBeNull();
	expect(full.rhythm).not.toBeNull();
	expect(full.notes).toEqual([expect.stringContaining("stale")]);
	await putSleepData(fixedData(15));
	const few = (await call("/api/overview")).json;
	expect(few.forecast).toBeNull();
	expect(few.notes.join("\n")).toContain("at least 16 sleeps (15 recorded)");
});

it("works on an empty KV", async () => {
	await env.DATA.delete("sleep");
	const latest = (await call("/api/latest")).json;
	expect(latest).toEqual({ updatedAt: null, nextUpdateAt: null, sleep: null });
	const ov = (await call("/api/overview")).json;
	expect(ov).toMatchObject({
		updatedAt: null,
		nextUpdateAt: null,
		lastSleep: null,
		change: null,
		rhythm: null,
		forecast: null,
	});
	expect(ov.averages.days7).toEqual({
		minutes: 0,
		bedtime: null,
		wakeTime: null,
		sleepCount: 0,
	});
	expect(ov.averages.days30).toEqual({
		minutes: 0,
		bedtime: null,
		wakeTime: null,
		sleepCount: 0,
	});
	expect(ov.notes.length).toBeGreaterThan(0);
	const days = (await call("/api/days")).json;
	expect(days).toMatchObject({
		updatedAt: null,
		nextUpdateAt: null,
		days: [],
		hasMore: false,
		next: null,
	});
	const stats = (await call("/api/stats?days=7&compare=previous")).json;
	expect(stats).toMatchObject({
		updatedAt: null,
		nextUpdateAt: null,
		days: 0,
		sleepCount: 0,
		averageMinutes: 0,
		previous: null,
		change: null,
	});
	const rhythm = (await call("/api/rhythm?days=30")).json;
	expect(rhythm).toMatchObject({
		updatedAt: null,
		nextUpdateAt: null,
		rhythm: null,
		sleepCount: 0,
	});
	const sleeps = (await call("/api/sleeps")).json;
	expect(sleeps).toEqual({
		updatedAt: null,
		nextUpdateAt: null,
		total: 0,
		sleeps: [],
	});
	const at = (await call("/api/at?time=2026-01-12T09:00:00%2B09:00")).json;
	expect(at).toMatchObject({
		updatedAt: null,
		nextUpdateAt: null,
		time: "2026-01-12T09:00:00+09:00",
		state: "unknown",
		sleep: null,
		previous: null,
		next: null,
	});
	const forecast = (await call("/api/forecast")).json;
	expect(forecast).toEqual({ updatedAt: null, nextUpdateAt: null, forecast: null });
	const methods = (await call("/api/forecast/methods")).json;
	expect(methods).toMatchObject({ updatedAt: null, nextUpdateAt: null, methods: [] });
	const history = (await call("/api/forecast/history")).json;
	expect(history).toMatchObject({ updatedAt: null, nextUpdateAt: null, history: [] });
	const health = (await call("/api/health")).json;
	expect(health).toEqual({ status: "empty", updatedAt: null, nextUpdateAt: null });
	const nf = await problemOf("/api/days/2026-01-12");
	expect(nf.code).toBe("not_found");
	expect(nf.hint).toContain("No sleep");
	expect((await call("/sleep.csv")).text.trim().split("\r\n")).toHaveLength(1);
	expect((await call("/sleep.ics")).text).toContain("BEGIN:VCALENDAR");
});

it("finds individual sleeps with filters, sorting and a limit", async () => {
	const all = (await call("/api/sleeps")).json;
	expect(all.total).toBe(2);
	expect(all.sleeps.map((s: Loose) => [s.date, s.minutes])).toEqual([
		["2026-01-14", 798],
		["2026-01-12", 651],
	]);
	expect(all.sleeps[0]).toEqual({
		date: "2026-01-14",
		start: "2026-01-13T22:43:00+09:00",
		end: "2026-01-14T12:01:00+09:00",
		minutes: 798,
		awakeBefore: 1744,
		estimated: false,
	});
	expect(all.sleeps[1].awakeBefore).toBeNull();
	const longest = (await call("/api/sleeps?sort=-minutes&limit=1")).json;
	expect(longest.total).toBe(2);
	expect(longest.sleeps).toHaveLength(1);
	expect(longest.sleeps[0]).toMatchObject({ date: "2026-01-14", minutes: 798 });
	expect((await call("/api/sleeps?sort=minutes&limit=1")).json.sleeps[0].minutes).toBe(651);
	expect((await call("/api/sleeps?sort=start")).json.sleeps[0].date).toBe("2026-01-12");
	expect((await call("/api/sleeps?sort=-start")).json.sleeps[0].date).toBe("2026-01-14");
	expect((await call("/api/sleeps?from=2026-01-14&to=2026-01-14")).json.total).toBe(1);
	expect((await call("/api/sleeps?from=2026-01-13")).json.total).toBe(1);
	expect((await call("/api/sleeps?to=2026-01-12")).json.sleeps[0].date).toBe("2026-01-12");
	expect((await call("/api/sleeps?minMinutes=700")).json.total).toBe(1);
	expect((await call("/api/sleeps?maxMinutes=700")).json.sleeps[0].minutes).toBe(651);
	expect((await call("/api/sleeps?minMinutes=660&maxMinutes=800")).json.total).toBe(1);
	expect((await call("/api/sleeps?minMinutes=800")).json.total).toBe(0);
	expect((await call("/api/sleeps?estimated=true")).json.total).toBe(0);
	expect((await call("/api/sleeps?estimated=false")).json.total).toBe(2);

	for (const [query, param] of [
		["sort=newest", "sort"],
		["estimated=yes", "estimated"],
		["limit=0", "limit"],
		["limit=101", "limit"],
		["minMinutes=-1", "minMinutes"],
		["minMinutes=x", "minMinutes"],
		["minMinutes=800&maxMinutes=700", "minMinutes"],
		["from=2026-02-31", "from"],
		["from=2026-01-14&to=2026-01-01", "from"],
		["minMinutes=1&minMinutes=2", "minMinutes"],
		["sortx=minutes", "sortx"],
	] as const) {
		const p = await problemOf(`/api/sleeps?${query}`);
		expect(p.status, query).toBe(400);
		expect(p.parameter, query).toBe(param);
		expect(p.hint, query).toBeTruthy();
	}

	await putSleepData({
		updatedAt: "2025-02-04T00:00:00.000Z",
		sleeps: [
			{ start: "2025-02-01T15:00:00.000Z", end: "2025-02-01T23:00:00.000Z", estimated: true },
			{ start: "2025-02-02T15:00:00.000Z", end: "2025-02-02T23:00:00.000Z" },
		],
	});
	expect((await call("/api/sleeps?estimated=true")).json).toMatchObject({
		total: 1,
		sleeps: [{ minutes: 480, estimated: true }],
	});
	expect((await call("/api/sleeps?estimated=false")).json).toMatchObject({
		total: 1,
		sleeps: [{ estimated: false }],
	});
});

it("tells what was happening at a time with /api/at", async () => {
	const at = (time: string) => call(`/api/at?time=${encodeURIComponent(time)}`);
	const s1 = {
		date: "2026-01-12",
		start: "2026-01-12T06:48:00+09:00",
		end: "2026-01-12T17:39:00+09:00",
		minutes: 651,
		wave: 0,
	};
	const s2 = {
		date: "2026-01-14",
		start: "2026-01-13T22:43:00+09:00",
		end: "2026-01-14T12:01:00+09:00",
		minutes: 798,
	};
	const shape = (p: Loose) => ({
		date: p.date,
		start: p.start,
		end: p.end,
		minutes: p.minutes,
	});

	const asleep = (await at("2026-01-12T00:00:00Z")).json;
	expect(asleep).toMatchObject({ time: "2026-01-12T00:00:00Z", state: "asleep", previous: null });
	expect(shape(asleep.sleep)).toEqual(shape(s1));
	expect(shape(asleep.next)).toEqual(shape(s2));

	const offset = (await at("2026-01-12T09:00:00+09:00")).json;
	expect(offset.state).toBe("asleep");
	expect(shape(offset.sleep)).toEqual(shape(s1));

	expect((await at("2026-01-11T21:48:00Z")).json).toMatchObject({
		state: "asleep",
		previous: null,
	});
	expect(shape((await at("2026-01-11T21:48:00Z")).json.sleep)).toEqual(shape(s1));

	const gap = (await at("2026-01-13T00:00:00Z")).json;
	expect(gap).toMatchObject({ state: "awake", sleep: null });
	expect(shape(gap.previous)).toEqual(shape(s1));
	expect(shape(gap.next)).toEqual(shape(s2));

	const s1end = (await at("2026-01-12T08:39:00Z")).json;
	expect(s1end).toMatchObject({ state: "awake", sleep: null });
	expect(shape(s1end.previous)).toEqual(shape(s1));
	expect(shape(s1end.next)).toEqual(shape(s2));

	const s2start = (await at("2026-01-13T13:43:00Z")).json;
	expect(s2start).toMatchObject({ state: "asleep", next: null });
	expect(shape(s2start.sleep)).toEqual(shape(s2));
	expect(shape(s2start.previous)).toEqual(shape(s1));

	const s2end = (await at("2026-01-14T03:01:00Z")).json;
	expect(s2end).toMatchObject({ state: "awake", sleep: null, next: null });
	expect(shape(s2end.previous)).toEqual(shape(s2));

	for (const time of [
		"2026-01-11T21:47:59Z",
		"2026-01-14T15:00:00Z",
		"2026-01-14T10:00:00Z",
		"2026-01-14T15:00:01Z",
		"2026-02-01T00:00:00Z",
	]) {
		const u = (await at(time)).json;
		expect(u, time).toMatchObject({
			time,
			state: "unknown",
			sleep: null,
			previous: null,
			next: null,
		});
	}

	const missing = await problemOf("/api/at");
	expect(missing).toMatchObject({ status: 400, parameter: "time" });
	expect(missing.detail).toContain("time is required");
	expect(missing.hint).toContain("time=");
	for (const raw of ["2026-01-12T09:00", "2026-01-12T09:00:00"]) {
		const p = await problemOf(`/api/at?time=${encodeURIComponent(raw)}`);
		expect(p).toMatchObject({ status: 400, parameter: "time" });
		expect(p.detail).toContain("offset");
		expect(p.hint).toContain(`${raw}+09:00`);
	}
	expect((await problemOf("/api/at?time=hello")).hint).toContain("2026-12-21T23:00:00+09:00");
	expect((await problemOf("/api/at?time=2026-02-31T00:00:00Z")).status).toBe(400);
	// URL にそのまま書いた + は空白になって届くが、読み取れる
	expect((await call("/api/at?time=2026-01-12T09:00:00+09:00")).json.state).toBe("asleep");
});

it("supports from/to and compare=previous on /api/stats", async () => {
	await putSleepData(compareData());
	const byDays = (await call("/api/stats?days=7")).json;
	expect(byDays).toMatchObject({
		days: 7,
		from: "2025-03-09",
		to: "2025-03-15",
		averageMinutes: 480,
		averageBedtime: "23:00",
		averageWakeTime: "07:00",
		sleepCount: 7,
		totalMinutes: 3360,
	});
	expect("previous" in byDays).toBe(false);
	expect("change" in byDays).toBe(false);
	const byRange = (await call("/api/stats?from=2025-03-09&to=2025-03-15")).json;
	expect(byRange).toEqual(byDays);
	const partial = (await call("/api/stats?from=2025-03-13&to=2025-03-15")).json;
	expect(partial).toMatchObject({
		days: 3,
		from: "2025-03-13",
		to: "2025-03-15",
		averageMinutes: 480,
		sleepCount: 3,
	});
	const empty = (await call("/api/stats?from=2024-01-01&to=2024-01-07")).json;
	expect(empty).toMatchObject({ days: 0, sleepCount: 0, averageMinutes: 0, from: null, to: null });

	const cmp = (await call("/api/stats?days=7&compare=previous")).json;
	expect(cmp.previous).toMatchObject({
		days: 7,
		from: "2025-03-02",
		to: "2025-03-08",
		averageMinutes: 450,
		averageBedtime: "01:00",
		averageWakeTime: "08:30",
		sleepCount: 7,
		totalMinutes: 3150,
		averageAwakeMinutes: 990,
	});
	expect(cmp.change).toMatchObject({
		sleepCount: 0,
		totalMinutes: 210,
		averageMinutes: 30,
		medianMinutes: 30,
		shortestMinutes: 30,
		longestMinutes: 30,
		averageAwakeMinutes: cmp.averageAwakeMinutes - 990,
		averageBedtime: -120,
		averageWakeTime: -90,
	});
	const rangeCmp = (await call("/api/stats?from=2025-03-09&to=2025-03-15&compare=previous")).json;
	expect(rangeCmp.previous).toEqual(cmp.previous);
	expect(rangeCmp.change).toEqual(cmp.change);
	const notEnough = (await call("/api/stats?days=14&compare=previous")).json;
	expect(notEnough.previous).toBeNull();
	expect(notEnough.change).toBeNull();
	const oldest = (await call("/api/stats?from=2025-03-02&to=2025-03-08&compare=previous")).json;
	expect(oldest.days).toBe(7);
	expect(oldest.previous).toBeNull();
	expect(oldest.change).toBeNull();
	const partialCmp = (await call("/api/stats?from=2025-03-13&to=2025-03-15&compare=previous")).json;
	expect(partialCmp.previous).toMatchObject({ days: 3, from: "2025-03-10", to: "2025-03-12" });
	expect(partialCmp.change).toMatchObject({ averageMinutes: 0, averageBedtime: 0 });
	await putSleepData(fixedData(10));
	const short = (await call("/api/stats?days=7&compare=previous")).json;
	expect(short.previous).toBeNull();
	expect(short.change).toBeNull();

	const mixed = await problemOf("/api/stats?days=7&from=2025-03-09");
	expect(mixed.status).toBe(400);
	expect(mixed.detail).toContain("not both");
	expect(mixed.hint).toContain("from=YYYY-MM-DD");
	expect((await problemOf("/api/stats?days=7&to=2025-03-09")).detail).toContain("not both");
	const onlyFrom = await problemOf("/api/stats?from=2025-03-09");
	expect(onlyFrom.detail).toContain("together");
	expect(onlyFrom.hint).toContain("to=YYYY-MM-DD");
	const onlyTo = await problemOf("/api/stats?to=2025-03-09");
	expect(onlyTo.hint).toContain("from=YYYY-MM-DD");
	const swapped = await problemOf("/api/stats?from=2025-03-15&to=2025-03-09");
	expect(swapped).toMatchObject({ status: 400, parameter: "from" });
	expect(swapped.hint).toContain("from=2025-03-09&to=2025-03-15");
	const badCompare = await problemOf("/api/stats?days=7&compare=next");
	expect(badCompare).toMatchObject({ status: 400, parameter: "compare" });
	expect(badCompare.hint).toContain("previous");
	const badText = await problemOf("/api/stats?days=x");
	expect(badText.parameter).toBe("days");
	expect(badText.hint).toContain("whole number");
	for (const bad of ["days=0", "days=366"]) {
		const p = await problemOf(`/api/stats?${bad}`);
		expect(p.parameter).toBe("days");
		expect(p.detail).toContain("1 to 365");
		expect(p.hint).toContain("1 to 365");
	}
	const badFrom = await problemOf("/api/stats?from=2025-02-31&to=2025-03-01");
	expect(badFrom).toMatchObject({ status: 400, parameter: "from" });
	expect(badFrom.hint).toContain("YYYY-MM-DD");
});

it("leaves periodogram out of /api/rhythm unless include=periodogram", async () => {
	await putSleepData(fixedData(20));
	const plain = (await call("/api/rhythm?days=30")).json;
	expect(plain.sleepCount).toBe(20);
	expect(plain.rhythm).not.toBeNull();
	expect("periodogram" in plain.rhythm).toBe(false);
	expect(plain.rhythm.periodHours).toBeGreaterThan(0);
	const full = (await call("/api/rhythm?days=30&include=periodogram")).json;
	expect(full.rhythm.periodogram).toHaveLength(29);
	expect(full.rhythm.periodogram[0]).toMatchObject({ hours: 18 });
	expect(full.rhythm.periodogram[28]).toMatchObject({ hours: 32 });
	expect({ ...full.rhythm, periodogram: undefined }).toEqual({
		...plain.rhythm,
		periodogram: undefined,
	});
	const few = (await call("/api/rhythm?days=5")).json;
	expect(few).toMatchObject({ days: 5, sleepCount: 5, rhythm: null });
	const badInclude = await problemOf("/api/rhythm?include=all");
	expect(badInclude).toMatchObject({ status: 400, parameter: "include" });
	expect(badInclude.hint).toContain("periodogram");
	expect((await problemOf("/api/rhythm?days=0")).parameter).toBe("days");
	expect((await problemOf("/api/rhythm?day=3")).parameter).toBe("day");
});

// ---- MCP と仕様 ----

function validate(schema: Loose, value: unknown, path = "$", root: Loose = schema): string[] {
	if (schema.$ref) {
		const name = String(schema.$ref).replace("#/components/schemas/", "");
		return validate(root.components.schemas[name], value, path, root);
	}
	if (schema.anyOf) {
		if (!schema.anyOf.some((s: Loose) => validate(s, value, path, root).length === 0))
			return [`${path}: does not match anyOf`];
		return [];
	}
	const errors: string[] = [];
	if (schema.type) {
		const types = Array.isArray(schema.type) ? schema.type : [schema.type];
		const ok = types.some((t: string) => {
			if (t === "null") return value === null;
			if (t === "integer") return typeof value === "number" && Number.isInteger(value);
			if (t === "number") return typeof value === "number";
			if (t === "string") return typeof value === "string";
			if (t === "boolean") return typeof value === "boolean";
			if (t === "array") return Array.isArray(value);
			if (t === "object")
				return typeof value === "object" && value !== null && !Array.isArray(value);
			return true;
		});
		if (!ok) return [`${path}: expected ${types.join("|")}, got ${JSON.stringify(value)}`];
	}
	if (typeof value === "string" && schema.enum && !schema.enum.includes(value))
		errors.push(`${path}: ${value} not in enum`);
	if (typeof value === "number") {
		if (schema.minimum !== undefined && value < schema.minimum)
			errors.push(`${path}: below minimum`);
		if (schema.maximum !== undefined && value > schema.maximum)
			errors.push(`${path}: above maximum`);
	}
	if (Array.isArray(value) && schema.items)
		value.forEach((v, i) => errors.push(...validate(schema.items, v, `${path}[${i}]`, root)));
	if (
		value &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		(schema.properties || schema.required || schema.additionalProperties === false)
	) {
		const props = schema.properties ?? {};
		for (const req of schema.required ?? [])
			if (!(req in value)) errors.push(`${path}: missing required ${req}`);
		for (const [k, v] of Object.entries(value)) {
			if (k in props) errors.push(...validate(props[k], v, `${path}.${k}`, root));
			else if (schema.additionalProperties === false)
				errors.push(`${path}: unexpected property ${k}`);
		}
	}
	return errors;
}

const tool = async (name: string, args?: unknown) => {
	const res = await rpc(
		"/mcp",
		"tools/call",
		args === undefined ? { name } : { name, arguments: args },
	);
	return (await res.json()) as Loose;
};

it("lists six MCP tools with distinct purposes and keeps answering get_latest_sleep", async () => {
	const list = ((await (await rpc("/mcp", "tools/list")).json()) as Loose).result.tools as Loose[];
	expect(list.map((t) => t.name)).toEqual([
		"get_sleep_overview",
		"find_sleeps",
		"list_sleep_days",
		"get_sleep_stats",
		"get_sleep_rhythm",
		"forecast_next_sleep",
	]);
	expect(list[0].description.toLowerCase()).toContain("start here");
	expect(list.every((t) => t.description.length > 40)).toBe(true);
	expect(new Set(list.map((t) => t.description)).size).toBe(6);
	const legacy = await tool("get_latest_sleep");
	expect(legacy.result.structuredContent).toMatchObject({
		updatedAt: "2026-01-14T15:00:00.000Z",
		sleep: { minutes: 798 },
	});
	expect(legacy.result.structuredContent.nextUpdateAt).toMatch(/T15:00:00\.000Z$/);
	const docs = (await call("/docs")).text;
	expect(docs).not.toContain("get_latest_sleep");
});

it("matches every MCP outputSchema against real output with synthetic data", async () => {
	const data = recentData(20, { estimatedLast: true });
	await putSleepData(data);
	const list = ((await (await rpc("/mcp", "tools/list")).json()) as Loose).result.tools as Loose[];
	const atTime = iso(Date.parse(data.sleeps[0].start) + HOUR);
	const samples: [string, unknown, Loose][] = [
		["get_sleep_overview", {}, (await call("/api/overview")).json],
		["find_sleeps", { limit: 3 }, (await call("/api/sleeps?limit=3")).json],
		[
			"find_sleeps",
			{ at: atTime },
			(await call(`/api/at?time=${encodeURIComponent(atTime)}`)).json,
		],
		["list_sleep_days", { limit: 5 }, (await call("/api/days?limit=5")).json],
		["get_sleep_stats", {}, (await call("/api/stats")).json],
		[
			"get_sleep_stats",
			{ days: 7, compare: "previous" },
			(await call("/api/stats?days=7&compare=previous")).json,
		],
		["get_sleep_rhythm", {}, (await call("/api/rhythm")).json],
		[
			"get_sleep_rhythm",
			{ include_periodogram: true },
			(await call("/api/rhythm?include=periodogram")).json,
		],
		["forecast_next_sleep", {}, (await call("/api/forecast")).json],
		["forecast_next_sleep", { compare_methods: true }, (await call("/api/forecast")).json],
	];
	const seen = new Set<string>();
	for (const [name, args, rest] of samples) {
		const res = await tool(name, args);
		expect(res.result.isError, name).toBeUndefined();
		const sc = res.result.structuredContent;
		const def = list.find((t) => t.name === name)!;
		expect(validate(def.outputSchema, sc), `${name} ${JSON.stringify(args)}`).toEqual([]);
		expect(JSON.parse(res.result.content[0].text), name).toEqual(sc);
		if (!(name === "forecast_next_sleep" && (args as Loose).compare_methods)) {
			expect(sc, `${name} ${JSON.stringify(args)}`).toEqual(rest);
			seen.add(name);
		} else {
			expect(sc.forecast, name).toEqual(rest.forecast);
			expect(sc.adopted).toBe("two-process");
			expect(Array.isArray(sc.methods)).toBe(true);
			expect(sc.methods.length).toBeGreaterThan(0);
			seen.add(name);
		}
	}
	const sorted = (a: string, b: string) => a.localeCompare(b);
	expect([...seen].toSorted(sorted)).toEqual(list.map((t) => t.name).toSorted(sorted));
	expect(validate(list[0].outputSchema, { nonsense: true }).length).toBeGreaterThan(0);
});

it("answers MCP tools with the same data as the REST endpoints", async () => {
	const data = recentData(20);
	await putSleepData(data);
	const sc = async (name: string, args?: unknown) => {
		const r = await tool(name, args);
		expect(r.result.isError, name).toBeUndefined();
		return r.result.structuredContent;
	};
	expect(await sc("get_sleep_overview")).toEqual((await call("/api/overview")).json);
	expect(await sc("find_sleeps", { sort: "-minutes", limit: 2 })).toEqual(
		(await call("/api/sleeps?sort=-minutes&limit=2")).json,
	);
	const atTime = iso(Date.parse(data.sleeps[0].start) + HOUR);
	expect(await sc("find_sleeps", { at: atTime })).toEqual(
		(await call(`/api/at?time=${encodeURIComponent(atTime)}`)).json,
	);
	expect(await sc("list_sleep_days", { limit: 5 })).toEqual((await call("/api/days?limit=5")).json);
	expect(await sc("get_sleep_stats", { days: 7, compare: "previous" })).toEqual(
		(await call("/api/stats?days=7&compare=previous")).json,
	);
	const from = data.sleeps[0].start.slice(0, 10);
	const to = data.sleeps.at(-1)!.start.slice(0, 10);
	expect(await sc("get_sleep_stats", { from, to })).toEqual(
		(await call(`/api/stats?from=${from}&to=${to}`)).json,
	);
	expect(await sc("get_sleep_rhythm", { days: 30 })).toEqual(
		(await call("/api/rhythm?days=30")).json,
	);
	expect(await sc("get_sleep_rhythm", { days: 30, include_periodogram: true })).toEqual(
		(await call("/api/rhythm?days=30&include=periodogram")).json,
	);
	expect(await sc("forecast_next_sleep")).toEqual((await call("/api/forecast")).json);
	const methods = (await call("/api/forecast/methods")).json;
	const withMethods = await sc("forecast_next_sleep", { compare_methods: true });
	expect(withMethods).toMatchObject({ adopted: methods.adopted, methods: methods.methods });
	expect(withMethods.forecast).toEqual((await call("/api/forecast")).json.forecast);
	expect(withMethods.nextUpdateAt).toBe(methods.nextUpdateAt);
});

it("validates MCP arguments strictly and returns the same detail and hint as text", async () => {
	const bad = async (name: string, args: unknown): Promise<Loose> => {
		const r = await tool(name, args);
		expect(r.result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
		const problem = JSON.parse(r.result.content[0].text);
		expect(problem.detail, name).toEqual(expect.any(String));
		expect(problem.hint, name).toEqual(expect.any(String));
		return problem;
	};
	const noArgs = await bad("get_sleep_overview", { days: 7 });
	expect(noArgs.detail).toContain('Unknown argument "days"');
	expect(noArgs.detail).toContain("takes no arguments");
	expect(noArgs.hint).toContain("remove");
	const near = await bad("get_sleep_stats", { dayz: 7 });
	expect(near.detail).toContain("days, from, to, compare");
	expect(near.hint).toContain('"days"');
	const wrongType = await bad("get_sleep_stats", { days: "7" });
	expect(wrongType.detail).toContain("days");
	expect(wrongType.hint).toContain("whole number");
	expect((await bad("get_sleep_stats", { days: 0 })).detail).toContain("1 to 365");
	expect(
		(await bad("get_sleep_stats", { days: 7, from: "2025-03-01", to: "2025-03-07" })).hint,
	).toContain("not both");
	expect((await bad("get_sleep_stats", { compare: "next" })).hint).toContain("previous");
	expect((await bad("get_sleep_rhythm", { include_periodogram: "yes" })).detail).toContain(
		"true or false",
	);
	expect((await bad("forecast_next_sleep", { compare_methods: "yes" })).detail).toContain(
		"true or false",
	);
	expect((await bad("find_sleeps", { sort: "newest" })).hint).toContain("-minutes");
	expect((await bad("find_sleeps", { limit: 101 })).detail).toContain("1 to 100");
	expect((await bad("find_sleeps", { at: "2026-01-12T09:00:00", limit: 5 })).detail).toContain(
		"at cannot be combined",
	);
	expect((await bad("find_sleeps", { at: 20260112 })).detail).toContain("at must be");
	expect((await bad("list_sleep_days", { from: "2026-02-31" })).detail).toContain(
		"from must be a date",
	);
	expect((await bad("get_latest_sleep", { x: 1 })).detail).toContain("takes no arguments");
	expect((await bad("find_sleeps", "nope")).detail).toContain("must be an object");
	const atErr = await bad("find_sleeps", { at: "2026-01-12T09:00" });
	expect(atErr.detail).toContain("UTC offset");
	expect(atErr.hint).toContain("2026-01-12T09:00+09:00");
	const rest = await problemOf("/api/at?time=2026-01-12T09:00");
	expect(atErr.detail).toBe(rest.detail);
	expect(atErr.hint).toBe(rest.hint);
});

it("describes every endpoint in OpenAPI with descriptions, examples, problems, 304 and ETag", async () => {
	const doc = (await call("/openapi.json")).json;
	for (const path of [
		"/api/overview",
		"/api/latest",
		"/api/days",
		"/api/days/{date}",
		"/api/sleeps",
		"/api/at",
		"/api/stats",
		"/api/rhythm",
		"/api/forecast",
		"/api/forecast/methods",
		"/api/forecast/history",
		"/api/health",
		"/sleep.csv",
		"/sleep.json",
		"/sleep.ics",
	]) {
		const g = doc.paths[path]?.get;
		expect(g, path).toBeTruthy();
		expect(g.description.length, path).toBeGreaterThan(10);
		expect(g.responses["304"], path).toBeTruthy();
		expect(g.responses["200"].headers.ETag, path).toBeTruthy();
		expect(g.responses["200"].headers.ETag.description, path).toContain("ETag");
		expect(g.responses["400"].content["application/problem+json"].schema, path).toEqual({
			$ref: "#/components/schemas/Problem",
		});
		expect(
			g.parameters.some((p: Loose) => p.name === "If-None-Match" && p.in === "header"),
			path,
		).toBe(true);
		for (const p of g.parameters) {
			expect(p.description, `${path} ${p.name}`).toBeTruthy();
			expect(p.example, `${path} ${p.name}`).toBeDefined();
		}
	}
	expect(doc.components.schemas.Problem.required).toEqual(
		expect.arrayContaining(["type", "title", "status", "detail", "code"]),
	);
	expect(doc.paths["/api/days/{date}"].get.responses["404"]).toBeTruthy();
	expect(doc.paths["/api/overview"].get.description).toContain("まず最初");
	expect(doc.paths["/api/sleeps"].get.description).toContain("/api/days");
	expect(doc.paths["/api/at"].get.description).toContain("/api/sleeps");

	const fixed = fixedData(20);
	await putSleepData(fixed);
	const dayDate = (await call("/api/days?limit=1")).json.days[0].date;
	const atTime = iso(Date.parse(fixed.sleeps[0].start) + HOUR);
	const samples: [string, string][] = [
		["/api/overview", "/api/overview"],
		["/api/latest", "/api/latest"],
		["/api/days?limit=5", "/api/days"],
		[`/api/days/${dayDate}`, "/api/days/{date}"],
		["/api/sleeps?sort=-minutes&limit=2", "/api/sleeps"],
		[`/api/at?time=${encodeURIComponent(atTime)}`, "/api/at"],
		["/api/stats?days=7&compare=previous", "/api/stats"],
		["/api/rhythm?days=10&include=periodogram", "/api/rhythm"],
		["/api/forecast", "/api/forecast"],
		["/api/forecast/methods", "/api/forecast/methods"],
		["/api/forecast/history", "/api/forecast/history"],
		["/api/health", "/api/health"],
		["/sleep.json", "/sleep.json"],
	];
	for (const [reqPath, key] of samples) {
		const r = await call(reqPath);
		expect(r.res.status, reqPath).toBe(200);
		const schema = doc.paths[key].get.responses["200"].content["application/json"].schema;
		expect(validate(schema, r.json, "$", doc), reqPath).toEqual([]);
	}
	const problem = await call("/api/days/1999-01-01");
	expect(validate(doc.components.schemas.Problem, problem.json, "$", doc)).toEqual([]);
	expect(
		validate(
			doc.paths["/api/latest"].get.responses["200"].content["application/json"].schema,
			{ updatedAt: null },
			"$",
			doc,
		).length,
	).toBeGreaterThan(0);
});

it("keeps docs, llms.txt, sitemap, search and WebMCP in step with the API", async () => {
	const html = (await call("/docs")).text;
	expect(html).toContain(`curl ${S}/api/overview`);
	for (const p of [
		"/api/overview",
		"/api/sleeps",
		"/api/at?time=2026-12-21T23:00:00%2B09:00",
		"/api/stats?days=7&amp;compare=previous",
	])
		expect(html, p).toContain(p);
	const md = (await call("/docs.md")).text;
	expect(md).toContain("application/problem+json");
	expect(md).toContain("If-None-Match");
	expect(md).toContain("get_sleep_overview");
	expect(md).not.toContain("`get_latest_sleep`");
	const llms = (await call("/llms.txt")).text;
	for (const p of ["/api/overview", "/api/sleeps", "/api/at", "/api/stats"])
		expect(llms, p).toContain(p);
	const sitemap = (await call("/sitemap.md")).text;
	for (const p of ["/api/overview", "/api/sleeps", "/api/at"]) expect(sitemap, p).toContain(p);
	expect((await call("/.well-known/search?q=longest")).text).toContain(
		"/api/sleeps?sort=-minutes&limit=1",
	);
	expect((await call("/.well-known/search?q=overview")).text).toContain("/api/overview");
	expect((await call("/.well-known/search?q=api")).text).toContain("/api/sleeps");
	const webmcp = (await call("/webmcp.js")).text;
	for (const name of [
		"get_sleep_overview",
		"find_sleeps",
		"list_sleep_days",
		"get_sleep_stats",
		"get_sleep_rhythm",
		"forecast_next_sleep",
	])
		expect(webmcp, name).toContain(name);
	expect(webmcp).toContain("/api/overview");
	expect(webmcp).not.toContain("get_latest_sleep");
	// eslint-disable-next-line @typescript-eslint/no-implied-eval
	expect(() => new Function(webmcp)).not.toThrow();
	const skill = (await call("/.well-known/agent-skills/read-sleep/SKILL.md")).text;
	expect(skill).toContain("overview");
	expect(skill.trim().split("\n").length).toBeLessThan(60);
	const card = (await call("/.well-known/agent-card.json")).json;
	expect(card.description).toContain("overview");
	const ai = (await call("/.well-known/ai-catalog.json")).text;
	expect(ai).toContain("longest sleep");
});
