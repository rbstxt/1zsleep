import { env } from "cloudflare:workers";
import { createNotFoundResponse, shouldServeMarkdown } from "@vercel/agent-readability";
import CLI from "../cli/1zsleep.mjs?raw";
import * as agents from "./agents.ts";
import {
	addLights,
	type Data,
	type Day,
	days,
	HOUR,
	isDate,
	load,
	nextUpdateAt,
	parseLights,
	publish,
} from "./data.ts";
import { llms, llmsFull, search, sitemapMd } from "./markdown.ts";
import { ADOPTED } from "./forecast.ts";
import { toPng, toSvg } from "./draw.ts";
import { figure } from "./figures.ts";
import { ogImage } from "./og.ts";
import { APP_JS } from "./page.ts";
import { type Context, find, PAGE_LIST, renderHtml, renderMd, renderMissing } from "./pages.ts";
import { font, FONTS, icon, ICON, ICONS, INDEXNOW, MANIFEST, notify, sitemap } from "./seo.ts";
import { DOCS_UPDATED, SITE } from "./site.ts";
import { WEBMCP } from "./webmcp.js.ts";

const CORS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "GET, HEAD, POST, OPTIONS",
	"access-control-allow-headers":
		"content-type, accept, if-none-match, mcp-protocol-version, mcp-session-id, a2a-version",
	"access-control-expose-headers": "etag",
};
const LINKS = [
	'</llms.txt>; rel="describedby"; type="text/plain"',
	'</.well-known/api-catalog>; rel="api-catalog"',
	'</.well-known/ai-catalog.json>; rel="ai-catalog"',
	'</openapi.json>; rel="service-desc"; type="application/json"',
	'</docs>; rel="service-doc"',
	'</sitemap.xml>; rel="sitemap"',
].join(", ");
const CSP =
	"default-src 'none'; script-src 'self' https://static.cloudflareinsights.com; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** リンクの埋め込みを作るボットには、エージェント扱いせず OGP のある HTML を返す */
const PREVIEW =
	/Discordbot|Twitterbot|Slackbot|facebookexternalhit|TelegramBot|LINE|WhatsApp|Bluesky|Mastodon/i;

const AI_BOTS = [
	"OAI-SearchBot",
	"ChatGPT-User",
	"GPTBot",
	"Claude-SearchBot",
	"Claude-User",
	"ClaudeBot",
	"PerplexityBot",
	"Perplexity-User",
	"Google-Extended",
	"Applebot-Extended",
	"Amzn-SearchBot",
	"Amazonbot",
	"DuckAssistBot",
	"Meta-WebIndexer",
	"Meta-ExternalFetcher",
	"MistralAI-User",
	"CCBot",
	"Bytespider",
];
const RULES = "Content-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /";
const ROBOTS = `User-agent: *\n${RULES}\n\n${AI_BOTS.map((b) => `User-agent: ${b}`).join("\n")}\n${RULES}\n\nSitemap: ${SITE}/sitemap.xml\nAgentmap: ${SITE}/.well-known/ai-catalog.json\n`;

function send(
	body: string,
	type: string,
	headers: Record<string, string> = {},
	status = 200,
): Response {
	return new Response(body, {
		status,
		headers: {
			"content-type": type,
			"cache-control": "public, max-age=300",
			"x-content-type-options": "nosniff",
			"referrer-policy": "no-referrer",
			...CORS,
			...headers,
		},
	});
}
const json = (value: unknown, headers: Record<string, string> = {}, status = 200) =>
	send(
		JSON.stringify(value),
		headers["content-type"] ?? "application/json; charset=utf-8",
		headers,
		status,
	);
const markdown = (body: string, headers: Record<string, string> = {}) =>
	send(body, "text/markdown; charset=utf-8", { vary: "Accept", ...headers });
const plain = (body: string) => send(body, "text/plain; charset=utf-8");

const TITLES: Record<number, string> = {
	400: "Bad Request",
	401: "Unauthorized",
	404: "Not Found",
	405: "Method Not Allowed",
	500: "Internal Server Error",
};
/** RFC 9457 の application/problem+json */
function problem(
	status: number,
	code: string,
	detail: string,
	extra: { parameter?: string; hint?: string } = {},
): Response {
	const body = {
		type: `${SITE}/docs#errors`,
		title: TITLES[status] ?? "Error",
		status,
		detail,
		code,
		...(extra.parameter ? { parameter: extra.parameter } : {}),
		...(extra.hint ? { hint: extra.hint } : {}),
	};
	return send(
		JSON.stringify(body),
		"application/problem+json; charset=utf-8",
		{ "cache-control": "no-store" },
		status,
	);
}
const error = (
	status: number,
	code: string,
	message: string,
	extra: { parameter?: string; hint?: string } = {},
) => problem(status, code, message, extra);

const digest = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
const hex = (b: ArrayBuffer) =>
	[...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** 自宅の Mac から電気の操作を受け取る。公開するのは毎日 0:00 で、まだ何もない時だけすぐ公開する */
async function receive(req: Request): Promise<Response> {
	const given = await digest(req.headers.get("authorization") ?? "");
	if (!crypto.subtle.timingSafeEqual(given, await digest(`Bearer ${env.PUBLISH_TOKEN}`)))
		return error(401, "unauthorized", "Unauthorized", {
			hint: "Send Authorization: Bearer <PUBLISH_TOKEN>.",
		});
	const lights = parseLights(await req.json().catch(() => null));
	if (!lights)
		return error(400, "invalid_data", "Invalid data", {
			hint: 'Send {"lights":[{"at":"2026-12-21T15:00:00Z","on":false}]} with at not in the future.',
		});
	const total = await addLights(lights);
	if (new URL(req.url).searchParams.has("publish") || !(await load())) await publish();
	return json({ ok: true, total }, { "cache-control": "no-store" });
}

function csv(list: Day[]): string {
	const rows = list
		.toReversed()
		.flatMap((d) =>
			d.sleeps.map((s) =>
				[d.date, s.start, s.end, s.minutes, s.awakeBefore ?? "", s.estimated].join(","),
			),
		);
	return ["date,start,end,minutes,awake_before_minutes,estimated", ...rows].join("\r\n") + "\r\n";
}

/** CSV と同じ列の JSON。古い順 */
const records = (data: Data | null) =>
	(data ? days(data) : []).toReversed().flatMap((d) =>
		d.sleeps.map((s) => ({
			date: d.date,
			start: s.start,
			end: s.end,
			minutes: s.minutes,
			awake_before_minutes: s.awakeBefore,
			estimated: s.estimated,
		})),
	);

function ics(data: Data | null): string {
	const f = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d+/g, "");
	const events = (data?.sleeps ?? []).flatMap((s) => [
		"BEGIN:VEVENT",
		`UID:${f(s.start)}@sleep.1zworks.com`,
		`DTSTAMP:${f(data!.updatedAt)}`,
		`DTSTART:${f(s.start)}`,
		`DTEND:${f(s.end)}`,
		"SUMMARY:睡眠",
		"TRANSP:TRANSPARENT",
		"END:VEVENT",
	]);
	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//1zworks//sleep//JA",
		"X-WR-CALNAME:1zsleep",
		"REFRESH-INTERVAL;VALUE=DURATION:P1D",
		...events,
		"END:VCALENDAR",
		"",
	].join("\r\n");
}

/** HTML と Markdown のどちらかを、Accept とエージェント判定で選ぶ */
function negotiate(req: Request, path: string, page: () => string, md: () => string): Response {
	const preview = PREVIEW.test(req.headers.get("user-agent") ?? "");
	if (!preview && shouldServeMarkdown(req).serve)
		return markdown(md(), { link: `<${SITE}${path}>; rel="canonical", ${LINKS}` });
	const alt = path === "/" ? "/index.md" : `${path}.md`;
	return send(page(), "text/html; charset=utf-8", {
		vary: "Accept",
		link: `<${alt}>; rel="alternate"; type="text/markdown", ${LINKS}`,
		"content-security-policy": CSP,
		"strict-transport-security": "max-age=31536000",
	});
}

/** 人が読むページと、その Markdown 版 (.md)。なければ null */
async function human(req: Request, url: URL): Promise<Response | null> {
	const asMd = url.pathname.endsWith(".md");
	const path = asMd ? url.pathname.slice(0, -3).replace(/^\/index$/, "/") : url.pathname;
	const data = await load();
	const c: Context = {
		data,
		days: url.searchParams.get("days"),
		forecasts: () => agents.forecasts(data),
	};
	const page = find(path, c);
	if (!page) return null;
	const md = () => renderMd(path, page, c);
	if (asMd) return markdown(md(), { link: `<${SITE}${path}>; rel="canonical"` });
	return negotiate(req, path, () => renderHtml(path, page, c), md);
}

async function rpc(
	req: Request,
	handle: (msg: unknown, data: Data | null) => unknown,
): Promise<Response> {
	if (req.method !== "POST")
		return error(405, "method_not_allowed", "Use POST with a JSON-RPC message", {
			hint: "POST one JSON-RPC 2.0 message to /mcp or /a2a.",
		});
	let msg: unknown;
	try {
		msg = await req.json();
	} catch {
		return json(agents.parseError, { "cache-control": "no-store" }, 400);
	}
	const reply = handle(msg, await load());
	if (reply === null) return new Response(null, { status: 202, headers: CORS });
	return json(reply, { "cache-control": "no-store" });
}

// ---- クエリの検証 ----

const API_PARAMS: Record<string, string[]> = {
	"/api/overview": [],
	"/api/latest": [],
	"/api/days": ["from", "to", "limit"],
	"/api/stats": ["days", "from", "to", "compare"],
	"/api/rhythm": ["days", "include"],
	"/api/sleeps": ["from", "to", "minMinutes", "maxMinutes", "estimated", "sort", "limit"],
	"/api/at": ["time"],
	"/api/forecast": [],
	"/api/forecast/methods": [],
	"/api/forecast/history": ["method"],
	"/api/health": [],
};
const DAY_PATH = /^\/api\/days\/[^/]+$/;
function allowedFor(path: string): string[] | null {
	if (Object.hasOwn(API_PARAMS, path)) return API_PARAMS[path]!;
	if (DAY_PATH.test(path)) return [];
	return null;
}
function validateQuery(q: URLSearchParams, allowed: string[]) {
	const allowedText = allowed.length
		? allowed.join(", ")
		: "none (this endpoint takes no query parameters)";
	for (const name of new Set(q.keys())) {
		if (!allowed.includes(name)) {
			const near = agents.closest(name, allowed);
			throw new agents.InputError(`Unknown query parameter "${name}". Allowed: ${allowedText}.`, {
				parameter: name,
				hint: allowed.length
					? near
						? `Did you mean "${near}"? Allowed: ${allowedText}.`
						: `Remove "${name}"; allowed: ${allowedText}.`
					: `This endpoint takes no query parameters; remove "${name}".`,
			});
		}
		if (q.getAll(name).length > 1)
			throw new agents.InputError(
				`Query parameter "${name}" was given more than once. Allowed: ${allowedText}.`,
				{ parameter: name, hint: `Pass ${name} once.` },
			);
	}
}
function numberParam(
	q: URLSearchParams,
	name: string,
	min: number,
	max?: number,
	fallback?: number,
): number | undefined {
	const raw = q.get(name);
	if (raw === null) return fallback;
	const range = max === undefined ? `of ${min} or more` : `from ${min} to ${max}`;
	if (!/^-?\d+$/.test(raw))
		throw new agents.InputError(`${name} must be an integer ${range}`, {
			parameter: name,
			hint: `Pass ${name} as a whole number${fallback !== undefined ? `, e.g. ${name}=${fallback}` : ""}.`,
		});
	const n = Number(raw);
	if (!Number.isSafeInteger(n) || n < min || (max !== undefined && n > max))
		throw new agents.InputError(`${name} must be an integer ${range}`, {
			parameter: name,
			hint:
				max === undefined
					? `Use ${name} as a whole number of ${min} or more.`
					: `Use ${name} from ${min} to ${max}.`,
		});
	return n;
}

/** 不明なパスに、一番近い実在のパスを出す */
const API_PATHS = [
	"/api/overview",
	"/api/latest",
	"/api/days",
	"/api/stats",
	"/api/rhythm",
	"/api/sleeps",
	"/api/at",
	"/api/forecast",
	"/api/forecast/methods",
	"/api/forecast/history",
	"/api/health",
	"/sleep.csv",
	"/sleep.json",
	"/sleep.ics",
	"/docs",
	"/openapi.json",
	"/llms.txt",
];
const WELL_KNOWN = [
	"/.well-known/search",
	"/.well-known/api-catalog",
	"/.well-known/ai-catalog.json",
	"/.well-known/agent-card.json",
	"/.well-known/agent-skills/index.json",
	"/.well-known/agent-skills/read-sleep/SKILL.md",
	"/.well-known/poppy.json",
];

async function route(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const path = url.pathname;
	if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
	if (path === "/lights" && req.method === "PUT") return receive(req);
	if (path === "/mcp") return rpc(req, agents.mcp);
	if (path === "/a2a") return rpc(req, agents.a2a);
	if (req.method !== "GET" && req.method !== "HEAD")
		return error(405, "method_not_allowed", "Use GET");
	// 同じ中身を2つの URL で出さない
	const tidy = path === "/index.html" ? "/" : path.replace(/(?<=.)\/+$/, "");
	const insecure = url.protocol === "http:" && url.hostname === new URL(SITE).hostname;
	if (insecure || tidy !== path)
		return new Response(null, {
			status: 301,
			headers: { location: `${insecure ? SITE : url.origin}${tidy}${url.search}`, ...CORS },
		});
	const allowed = allowedFor(path);
	if (allowed) validateQuery(url.searchParams, allowed);

	const card = { "cache-control": "public, max-age=3600" };
	switch (path) {
		case "/sitemap.md":
			return markdown(sitemapMd(PAGE_LIST));
		case "/llms.txt":
			return plain(llms(await load()));
		case "/llms-full.txt":
			return plain(llmsFull(await load()));
		case "/robots.txt":
			return plain(ROBOTS);
		case "/sitemap.xml": {
			const data = await load();
			return send(sitemap(PAGE_LIST, data, DOCS_UPDATED), "application/xml; charset=utf-8");
		}
		case "/icon.svg":
			return send(ICON, "image/svg+xml", { "cache-control": "public, max-age=86400" });
		case "/manifest.webmanifest":
			return json(MANIFEST, { ...card, "content-type": "application/manifest+json" });
		case `/${INDEXNOW}.txt`:
			return plain(INDEXNOW);
		case "/app.js":
			return send(APP_JS, "text/javascript; charset=utf-8");
		case "/webmcp.js":
			return send(WEBMCP, "text/javascript; charset=utf-8");
		case "/cli.mjs":
			return send(CLI, "text/javascript; charset=utf-8");
		case "/openapi.json":
			return json(agents.openapi);
		case "/api/overview":
			return json(agents.getOverview(await load()));
		case "/api/latest":
			return json(agents.latest(await load()));
		case "/api/days": {
			const q = url.searchParams;
			const limit = numberParam(q, "limit", 1, 366, 60)!;
			return json(
				agents.listDays(await load(), q.get("from") ?? undefined, q.get("to") ?? undefined, limit),
			);
		}
		case "/api/sleeps": {
			const q = url.searchParams;
			const estimated = q.get("estimated");
			if (estimated !== null && estimated !== "true" && estimated !== "false")
				throw new agents.InputError("estimated must be true or false", {
					parameter: "estimated",
					hint: "Use estimated=true or estimated=false, or omit it.",
				});
			return json(
				agents.getSleeps(await load(), {
					from: q.get("from") ?? undefined,
					to: q.get("to") ?? undefined,
					minMinutes: numberParam(q, "minMinutes", 0),
					maxMinutes: numberParam(q, "maxMinutes", 0),
					estimated: estimated === null ? undefined : estimated === "true",
					sort: q.get("sort") ?? undefined,
					limit: numberParam(q, "limit", 1, 100, 20),
				}),
			);
		}
		case "/api/at":
			return json(agents.getAt(await load(), url.searchParams.get("time") ?? undefined));
		case "/api/stats": {
			const q = url.searchParams;
			const rawDays = q.get("days");
			return json(
				agents.getStats(await load(), {
					days: rawDays === null ? undefined : numberParam(q, "days", 1, 365),
					from: q.get("from") ?? undefined,
					to: q.get("to") ?? undefined,
					compare: q.get("compare") ?? undefined,
				}),
			);
		}
		case "/api/rhythm": {
			const q = url.searchParams;
			const rawDays = q.get("days");
			const include = q.get("include");
			if (include !== null && include !== "periodogram")
				throw new agents.InputError('include must be "periodogram"', {
					parameter: "include",
					hint: "Use include=periodogram to add the periodogram, or omit include.",
				});
			return json(
				agents.getRhythm(
					await load(),
					rawDays === null ? 30 : numberParam(q, "days", 1, 365)!,
					include === "periodogram",
				),
			);
		}
		case "/api/forecast":
			return json(agents.getForecast(await load()));
		case "/api/forecast/methods":
			return json(agents.getForecastMethods(await load()));
		case "/api/forecast/history":
			return json(
				agents.getForecastHistory(await load(), url.searchParams.get("method") ?? ADOPTED),
			);
		case "/api/health": {
			const data = await load();
			const status = !data
				? "empty"
				: Date.now() - Date.parse(data.updatedAt) > 26 * HOUR
					? "stale"
					: "ok";
			return json(
				{ status, updatedAt: data?.updatedAt ?? null, nextUpdateAt: nextUpdateAt(data?.updatedAt) },
				{ "cache-control": "no-store" },
			);
		}
		case "/sleep.csv": {
			const q = url.searchParams;
			const list = agents.listAllDays(
				await load(),
				q.get("from") ?? undefined,
				q.get("to") ?? undefined,
			);
			return send(csv(list), "text/csv; charset=utf-8");
		}
		case "/sleep.json": {
			const data = await load();
			return json({
				updatedAt: data?.updatedAt ?? null,
				nextUpdateAt: nextUpdateAt(data?.updatedAt),
				sleeps: records(data),
			});
		}
		case "/sleep.ics":
			return send(ics(await load()), "text/calendar; charset=utf-8");
		case "/.well-known/search": {
			const q = url.searchParams.get("q")?.slice(0, 200).trim();
			if (!q)
				return error(400, "missing_query", "q is required", {
					parameter: "q",
					hint: "Pass q, e.g. ?q=latest or ?q=2026-12-21.",
				});
			return markdown(search(q, await load()), { "accept-query": "q", "x-robots-tag": "noindex" });
		}
		case "/.well-known/api-catalog":
			return json(agents.apiCatalog, { "content-type": "application/linkset+json" });
		case "/.well-known/ai-catalog.json":
			return json(agents.aiCatalog, { "content-type": "application/ai-catalog+json" });
		case "/mcp/server-card":
			return json(agents.serverCard, {
				"content-type": "application/mcp-server-card+json",
				...card,
			});
		case "/.well-known/agent-card.json":
			return json(agents.agentCard, card);
		case "/.well-known/poppy.json":
			return json(agents.poppy, card);
		case "/.well-known/agent-skills/index.json":
			return json({
				$schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
				skills: [
					{
						name: "read-sleep",
						type: "skill-md",
						description: agents.SKILL_DESCRIPTION,
						url: "/.well-known/agent-skills/read-sleep/SKILL.md",
						digest: `sha256:${hex(await digest(agents.SKILL))}`,
					},
				],
			});
		case "/.well-known/agent-skills/read-sleep/SKILL.md":
			return markdown(agents.SKILL);
	}
	const forever = { "cache-control": "public, max-age=31536000, immutable", ...CORS };
	if (Object.hasOwn(FONTS, path))
		return new Response(font(FONTS[path]!), {
			headers: { "content-type": "font/woff2", ...forever },
		});
	if (Object.hasOwn(ICONS, path)) {
		const ico = path.endsWith(".ico");
		return new Response(await icon(ICONS[path]!, ico), {
			headers: {
				"content-type": ico ? "image/x-icon" : "image/png",
				"cache-control": "public, max-age=86400",
				...CORS,
			},
		});
	}
	const og = path.match(/^\/og(\/.+)?\.png$/);
	if (og) {
		const data = await load();
		const image = await ogImage(og[1] ?? "/", data, () => agents.forecasts(data));
		if (!image) return error(404, "not_found", `Not found. See ${SITE}/llms.txt`);
		return new Response(image, {
			headers: { "content-type": "image/png", "cache-control": "public, max-age=3600", ...CORS },
		});
	}
	const chart = path.match(/^\/charts\/(.+)\.(svg|png)$/);
	if (chart) {
		const data = await load();
		const count = Number(url.searchParams.get("days") ?? 30);
		const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
		if (!Number.isInteger(count) || count < 1 || count > 365)
			return error(400, "invalid_days", "days must be an integer from 1 to 365");
		const made = data && figure(chart[1]!, data, count, () => agents.forecasts(data));
		if (!made) return error(404, "not_found", `Not found. See ${SITE}/llms.txt`);
		const svg = chart[2] === "svg";
		return new Response(
			svg ? toSvg(made.drawing, theme, made.title) : await toPng(made.drawing, theme, 2),
			{
				headers: {
					"content-type": svg ? "image/svg+xml; charset=utf-8" : "image/png",
					"cache-control": "public, max-age=300",
					...CORS,
				},
			},
		);
	}
	const page = await human(req, url);
	if (page) return page;
	const day = path.match(/^\/api\/days\/([^/]+)$/)?.[1];
	if (day) {
		if (!isDate(day))
			return error(400, "invalid_date", "Use a date like 2026-12-21", {
				parameter: "date",
				hint: "Pass a real calendar date as YYYY-MM-DD, e.g. 2026-12-21.",
			});
		const data = await load();
		const found = agents.listDays(data, day, day, 1).days[0];
		if (found)
			return json({
				updatedAt: data?.updatedAt ?? null,
				nextUpdateAt: nextUpdateAt(data?.updatedAt),
				...found,
			});
		const list = data ? days(data) : [];
		const hint = list.length
			? `Recorded days are ${list.at(-1)!.date} to ${list[0]!.date}. Nearest recorded day: /api/days/${day < list.at(-1)!.date ? list.at(-1)!.date : day > list[0]!.date ? list[0]!.date : day}`
			: "No sleep has been recorded yet. Data is published at 0:00 JST after a night of sleep.";
		return error(404, "not_found", `No record for ${day}`, { parameter: "date", hint });
	}
	if (path.startsWith("/api/") || path.startsWith("/.well-known/")) {
		const options = path.startsWith("/api/") ? API_PATHS : WELL_KNOWN;
		const near = agents.closest(path, options);
		return error(404, "not_found", `Not found: ${path}`, {
			hint: near
				? `Did you mean ${near}? See ${SITE}/llms.txt for every endpoint.`
				: `See ${SITE}/llms.txt for every endpoint.`,
		});
	}
	if (req.headers.get("accept")?.includes("text/html") && !shouldServeMarkdown(req).serve)
		return send(
			renderMissing(),
			"text/html; charset=utf-8",
			{ vary: "Accept", "cache-control": "no-store", "content-security-policy": CSP },
			404,
		);
	return createNotFoundResponse(path, { baseUrl: SITE });
}

/** REST・CSV・ICS の成功応答に、本文から作る強い ETag と If-None-Match の 304 を付ける */
const TAGGED = /^(?:application\/(?:json|problem\+json)|text\/(?:csv|calendar))(?:;|$)/;
async function tag(req: Request, res: Response): Promise<Response> {
	const type = res.headers.get("content-type") ?? "";
	if ((req.method !== "GET" && req.method !== "HEAD") || res.status !== 200 || !TAGGED.test(type))
		return res;
	const body = await res.text();
	const etag = `"${hex(await digest(body))}"`;
	const headers = new Headers(res.headers);
	headers.set("etag", etag);
	const compared = req.headers.get("if-none-match");
	const matched = compared?.split(",").some((part) => {
		const t = part.trim();
		return t === "*" || t.replace(/^W\//i, "") === etag;
	});
	if (matched) {
		headers.delete("content-type");
		headers.delete("content-length");
		return new Response(null, { status: 304, headers });
	}
	return new Response(body, { status: res.status, statusText: res.statusText, headers });
}

export default {
	async fetch(req): Promise<Response> {
		try {
			const routed = await route(req);
			const res = await tag(req, routed);
			// JSON は読むためのもので、検索結果には出さない
			if (new URL(req.url).pathname.startsWith("/api/")) res.headers.set("x-robots-tag", "noindex");
			return req.method === "HEAD" ? new Response(null, res) : res;
		} catch (e) {
			if (e instanceof agents.InputError)
				return problem(400, "invalid_parameter", e.message, {
					parameter: e.parameter,
					hint: e.hint,
				});
			console.error("request failed", e);
			return problem(500, "internal", "Internal error", {
				hint: "Retry later; if it keeps failing, check /api/health.",
			});
		}
	},
	async scheduled(event) {
		const data = await publish(event.scheduledTime);
		console.log("published", data.sleeps.length);
		const latest = days(data).find((d) => d.minutes);
		await notify([
			...PAGE_LIST.filter((p) => !p.fixed).map((p) => p.path),
			...(latest ? [`/sleep/${latest.date}`] : []),
		]);
	},
} satisfies ExportedHandler;
