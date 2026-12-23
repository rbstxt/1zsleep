import COPY from "../src/copy.json";
import GLYPHS from "../src/glyphs.json";
import { Drawing, toPng } from "../src/draw.ts";
import { env, exports } from "cloudflare:workers";
import { addLights, computeSleeps, type Light, parseLights, publish } from "../src/data.ts";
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
