import { type Data, days, isDate, period, stats } from "./data.ts";
import { summary } from "./markdown.ts";
import { DESCRIPTION, SITE, VERSION } from "./site.ts";

type Json = Record<string, unknown>;

// ---- 読み取り（REST と MCP が同じものを使う） ----

export class InputError extends Error {}

export function latest(data: Data | null) {
	const last = data?.sleeps.at(-1);
	return {
		updatedAt: data?.updatedAt ?? null,
		sleep: last ? period(last, data?.sleeps.at(-2)) : null,
	};
}

export function listDays(data: Data | null, from?: string | null, to?: string | null) {
	for (const [k, v] of [
		["from", from],
		["to", to],
	])
		if (v && !isDate(v)) throw new InputError(`${k} must be a date like 2026-12-21`);
	if (from && to && from > to) throw new InputError("from must not be after to");
	const list = (data ? days(data) : []).filter(
		(d) => (!from || d.date >= from) && (!to || d.date <= to),
	);
	return { updatedAt: data?.updatedAt ?? null, days: list };
}

export function getStats(data: Data | null, n: number) {
	if (!Number.isInteger(n) || n < 1 || n > 365)
		throw new InputError("days must be an integer from 1 to 365");
	return { updatedAt: data?.updatedAt ?? null, ...stats(data ? days(data) : [], n) };
}

// ---- 仕様 ----

const obj = (properties: Json, required = Object.keys(properties)) => ({
	type: "object",
	properties,
	required,
});
const nullable = (type: string, format?: string) => ({
	type: [type, "null"],
	...(format ? { format } : {}),
});
const int = { type: "integer" };
const schemas = {
	Sleep: obj({
		start: { type: "string", format: "date-time", description: "電気を消した時刻 (JST)" },
		end: { type: "string", format: "date-time", description: "電気をつけた時刻 (JST)" },
		minutes: int,
		awakeBefore: { ...nullable("integer"), description: "前に起きてからの分" },
		estimated: { type: "boolean", description: "就寝か起床の時刻が推測なら true" },
	}),
	Day: obj({
		date: { type: "string", format: "date", description: "起きた日。前日18:00から当日18:00 (JST)" },
		minutes: int,
		sleeps: { type: "array", items: { $ref: "#/components/schemas/Sleep" } },
	}),
	Error: obj({
		error: obj({
			code: { type: "string" },
			message: { type: "string" },
			docs: { type: "string", format: "uri" },
		}),
	}),
};
const updatedAt = nullable("string", "date-time");
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description: string, schema: Json, type = "application/json") => ({
	description,
	content: { [type]: { schema } },
});
const bad = { description: "エラー", content: { "application/json": { schema: ref("Error") } } };
const statsSchema = obj({
	updatedAt,
	days: int,
	from: nullable("string", "date"),
	to: nullable("string", "date"),
	sleepCount: int,
	totalMinutes: int,
	averageMinutes: int,
	medianMinutes: int,
	shortestMinutes: int,
	longestMinutes: int,
	averageBedtime: { ...nullable("string"), description: "平均の就寝時刻 HH:MM (JST)" },
	bedtimeDeviationMinutes: { ...nullable("integer"), description: "就寝時刻の標準偏差" },
	averageWakeTime: { ...nullable("string"), description: "平均の起床時刻 HH:MM (JST)" },
	wakeTimeDeviationMinutes: { ...nullable("integer"), description: "起床時刻の標準偏差" },
	averageAwakeMinutes: { ...nullable("integer"), description: "睡眠と睡眠の間に起きていた平均" },
	longestAwakeMinutes: nullable("integer"),
	asleepByHour: {
		type: "array",
		items: { type: "number" },
		description: "0時台から23時台まで、寝ていた割合 (0–1)",
	},
	averageByWeekday: {
		type: "array",
		items: nullable("integer"),
		description: "日曜から土曜までの平均",
	},
});
const op = (
	operationId: string,
	summaryText: string,
	responses: Json,
	parameters: Json[] = [],
) => ({
	get: { operationId, summary: summaryText, tags: ["sleep"], security: [], parameters, responses },
});
const dateParam = (name: string, where: string, description: string) => ({
	name,
	in: where,
	required: where === "path",
	description,
	schema: { type: "string", format: "date" },
	example: "2026-12-21",
});

export const openapi = {
	openapi: "3.1.0",
	info: { title: "1zsleep API", version: VERSION, description: DESCRIPTION },
	servers: [{ url: SITE }],
	externalDocs: { url: `${SITE}/docs` },
	tags: [{ name: "sleep", description: "睡眠の記録" }],
	paths: {
		"/api/latest": op("getLatestSleep", "最後の睡眠", {
			200: ok("最後の睡眠", obj({ updatedAt, sleep: { anyOf: [ref("Sleep"), { type: "null" }] } })),
		}),
		"/api/days": op(
			"listSleepDays",
			"日ごとの記録（新しい順）",
			{
				200: ok("日ごとの記録", obj({ updatedAt, days: { type: "array", items: ref("Day") } })),
				400: bad,
			},
			[dateParam("from", "query", "この日から"), dateParam("to", "query", "この日まで")],
		),
		"/api/days/{date}": op(
			"getSleepDay",
			"1日分の記録",
			{ 200: ok("1日分", ref("Day")), 400: bad, 404: bad },
			[dateParam("date", "path", "起きた日")],
		),
		"/api/stats": op(
			"getSleepStats",
			"平均、中央値、就寝と起床の時刻、時間帯と曜日の集計",
			{ 200: ok("集計", statsSchema), 400: bad },
			[
				{
					name: "days",
					in: "query",
					required: false,
					description: "直近の日数",
					schema: { ...int, minimum: 1, maximum: 365, default: 7 },
				},
			],
		),
		"/api/health": op("getHealth", "稼働状況", {
			200: ok(
				"稼働状況",
				obj({ status: { type: "string", enum: ["ok", "stale", "empty"] }, updatedAt }),
			),
		}),
		"/sleep.csv": op("getSleepCsv", "全記録の CSV", {
			200: ok("CSV", { type: "string" }, "text/csv"),
		}),
		"/sleep.ics": op("getSleepCalendar", "カレンダー", {
			200: ok("iCalendar", { type: "string" }, "text/calendar"),
		}),
	},
	components: { schemas },
};

// ---- 発見用の文書 ----

export const apiCatalog = {
	linkset: [
		{
			anchor: `${SITE}/api`,
			"service-desc": [{ href: `${SITE}/openapi.json`, type: "application/json" }],
			"service-doc": [
				{ href: `${SITE}/docs`, type: "text/html" },
				{ href: `${SITE}/docs.md`, type: "text/markdown" },
			],
			status: [{ href: `${SITE}/api/health`, type: "application/json" }],
		},
	],
};

export const serverCard = {
	$schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
	name: "com.1zworks/sleep",
	version: VERSION,
	title: "1zsleep",
	description: "Daily sleep records: when the person slept, woke up, and averages.",
	websiteUrl: `${SITE}/docs`,
	remotes: [{ type: "streamable-http", url: `${SITE}/mcp` }],
};

export const agentCard = {
	name: "1zsleep",
	description: "Answers with the site owner's latest sleep record and averages. Read only.",
	version: VERSION,
	documentationUrl: `${SITE}/docs`,
	provider: { organization: "1zworks", url: "https://1zworks.com" },
	supportedInterfaces: [{ url: `${SITE}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
	capabilities: { streaming: false, pushNotifications: false },
	defaultInputModes: ["text/plain"],
	defaultOutputModes: ["text/markdown", "application/json"],
	skills: [
		{
			id: "sleep-summary",
			name: "Sleep summary",
			description: "Returns the latest sleep and 7 and 30 day averages.",
			tags: ["sleep", "health"],
			examples: ["How long was the last sleep?"],
		},
	],
};

export const aiCatalog = {
	specVersion: "0.9",
	host: { displayName: "1zsleep", identifier: "did:web:sleep.1zworks.com" },
	entries: [
		[
			"mcp",
			"Sleep MCP server",
			"application/mcp-server-card+json",
			"/mcp/server-card",
			["how long was the last sleep", "average sleep this week"],
		],
		[
			"a2a",
			"Sleep agent",
			"application/a2a-agent-card+json",
			"/.well-known/agent-card.json",
			["summarize recent sleep", "when was the last wake-up time"],
		],
		[
			"api",
			"Sleep REST API",
			"application/openapi+json",
			"/openapi.json",
			["sleep records as JSON", "sleep on 2026-12-21"],
		],
		[
			"skill",
			"Read sleep records",
			"text/markdown",
			"/.well-known/agent-skills/read-sleep/SKILL.md",
			["how do I read the sleep data", "which sleep endpoint should I call"],
		],
	].map(([kind, displayName, type, path, representativeQueries]) => ({
		identifier: `urn:air:sleep.1zworks.com:sleep:${kind as string}`,
		displayName,
		type,
		url: `${SITE}${path as string}`,
		representativeQueries,
	})),
};

export const poppy = {
	protocol_version: "1.0",
	organization: { name: "1zworks", domain: "sleep.1zworks.com" },
	web: {},
};

export const SKILL = `---
name: read-sleep
description: Read daily sleep records from sleep.1zworks.com. Use when asked how long the site owner slept, when they slept or woke up, or about their sleep averages.
---

# Read sleep records

No authentication. Times are ISO 8601 in JST, lengths are minutes. Data changes once a day at 0:00 JST.

- Last sleep: \`GET ${SITE}/api/latest\`
- By day: \`GET ${SITE}/api/days?from=YYYY-MM-DD&to=YYYY-MM-DD\`
- Statistics (average, median, bedtime, wake time, by hour, by weekday): \`GET ${SITE}/api/stats?days=7\`

A day is named after the date of waking and runs from 18:00 the day before to 18:00.
A sleep runs from lights off to the next lights on, so it is approximate. \`minutes: 0\` means none was recorded.
An ongoing sleep is not listed until it ends. Check \`updatedAt\` before calling a record current.
`;

export const SKILL_DESCRIPTION =
	"Read daily sleep records from sleep.1zworks.com. Use when asked how long the site owner slept, when they slept or woke up, or about their sleep averages.";

// ---- MCP（Streamable HTTP、状態なし、読み取りだけ） ----

const readOnly = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false,
};
const none = { type: "object", properties: {}, additionalProperties: false };
const date = { type: "string", format: "date", description: "YYYY-MM-DD" };
/** MCP の outputSchema は単体で読めるよう $ref を展開する */
const sleepOut = schemas.Sleep;
const dayOut = {
	...schemas.Day,
	properties: { ...schemas.Day.properties, sleeps: { type: "array", items: sleepOut } },
};
export const tools = [
	{
		name: "get_latest_sleep",
		title: "Latest sleep",
		description: "Get the most recent finished sleep: start, end (JST) and minutes.",
		inputSchema: none,
		outputSchema: obj({ updatedAt, sleep: { anyOf: [sleepOut, { type: "null" }] } }),
		annotations: readOnly,
	},
	{
		name: "list_sleep_days",
		title: "Sleep by day",
		description:
			"List sleep per day, newest first. A day is the date of waking and runs 18:00 to 18:00 JST. 0 minutes means none recorded.",
		inputSchema: {
			type: "object",
			properties: { from: date, to: date },
			additionalProperties: false,
		},
		outputSchema: obj({ updatedAt, days: { type: "array", items: dayOut } }),
		annotations: readOnly,
	},
	{
		name: "get_sleep_stats",
		title: "Sleep averages",
		description:
			"Get statistics over the most recent days: average, median, shortest and longest sleep, average bedtime and wake time with deviation, time awake between sleeps, share asleep by hour, and average by weekday.",
		inputSchema: {
			type: "object",
			properties: { days: { type: "integer", minimum: 1, maximum: 365, default: 7 } },
			additionalProperties: false,
		},
		outputSchema: statsSchema,
		annotations: readOnly,
	},
];

const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
type Rpc = { jsonrpc?: unknown; id?: string | number | null; method?: unknown; params?: Json };
const result = (id: Rpc["id"], value: unknown) => ({ jsonrpc: "2.0", id, result: value });
const failure = (id: Rpc["id"], code: number, message: string) => ({
	jsonrpc: "2.0",
	id: id ?? null,
	error: { code, message },
});

export const parseError = failure(null, -32700, "Parse error");

/** 返事のいらない通知なら null */
export function mcp(msg: unknown, data: Data | null): Json | null {
	const { jsonrpc, id, method, params = {} } = (msg ?? {}) as Rpc;
	if (jsonrpc !== "2.0" || typeof method !== "string")
		return failure(null, -32600, "Invalid Request");
	if (id === undefined) return null;
	switch (method) {
		case "initialize":
			return result(id, {
				protocolVersion: MCP_VERSIONS.includes(params.protocolVersion as string)
					? params.protocolVersion
					: MCP_VERSIONS[0],
				capabilities: { tools: {} },
				serverInfo: {
					name: serverCard.name,
					title: serverCard.title,
					version: VERSION,
					websiteUrl: serverCard.websiteUrl,
				},
				instructions:
					"Read-only sleep records, updated daily at 0:00 JST. An ongoing sleep is not listed until it ends.",
			});
		case "ping":
			return result(id, {});
		case "tools/list":
			return result(id, { tools });
		case "tools/call": {
			const args = (params.arguments ?? {}) as Json;
			const str = (v: unknown) => (v === undefined ? null : typeof v === "string" ? v : "?");
			try {
				let value: Json;
				if (params.name === "get_latest_sleep") value = latest(data);
				else if (params.name === "list_sleep_days")
					value = listDays(data, str(args.from), str(args.to));
				else if (params.name === "get_sleep_stats")
					value = getStats(data, (args.days as number | undefined) ?? 7);
				else return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
				return result(id, {
					content: [{ type: "text", text: JSON.stringify(value) }],
					structuredContent: value,
				});
			} catch (e) {
				if (!(e instanceof InputError)) throw e;
				return result(id, { content: [{ type: "text", text: e.message }], isError: true });
			}
		}
		default:
			return failure(id, -32601, `Method not found: ${method}`);
	}
}

// ---- A2A（聞かれたら要約を返すだけ） ----

export function a2a(msg: unknown, data: Data | null): Json {
	const { jsonrpc, id, method, params } = (msg ?? {}) as Rpc;
	if (jsonrpc !== "2.0" || typeof method !== "string")
		return failure(null, -32600, "Invalid Request");
	if (method === "SendMessage") {
		const message = params?.message as Json | undefined;
		if (!Array.isArray(message?.parts)) return failure(id, -32602, "message.parts is required");
		return result(id, {
			message: {
				messageId: crypto.randomUUID(),
				...(message.contextId ? { contextId: message.contextId } : {}),
				role: "ROLE_AGENT",
				parts: [
					{ text: summary(data), mediaType: "text/markdown" },
					{ data: latest(data), mediaType: "application/json" },
				],
			},
		});
	}
	if (method === "GetTask" || method === "CancelTask") return failure(id, -32001, "Task not found");
	return failure(id, -32601, `Method not found: ${method}`);
}
