import SKILL from "../skills/read-sleep/SKILL.md?raw";
import {
	type Data,
	type Day,
	dayOf,
	days,
	isDate,
	nextUpdateAt,
	period,
	recent,
	stats,
} from "./data.ts";
import {
	ADOPTED,
	adopted,
	forecastAll,
	METHOD_IDS,
	type MethodForecast,
	MODEL,
} from "./forecast.ts";
import { rhythm } from "./rhythm.ts";
import { summary } from "./markdown.ts";
import { DESCRIPTION, SITE, VERSION } from "./site.ts";

type Json = Record<string, unknown>;

// ---- 読み取り（REST と MCP が同じものを使う） ----

export class InputError extends Error {
	readonly parameter?: string;
	readonly hint?: string;
	constructor(detail: string, opts: { parameter?: string; hint?: string } = {}) {
		super(detail);
		this.parameter = opts.parameter;
		this.hint = opts.hint;
	}
}

/** 編集距離が一番小さい候補。候補がなければ null */
export function closest(input: string, options: readonly string[]): string | null {
	let best: string | null = null;
	let score = Number.POSITIVE_INFINITY;
	for (const option of options) {
		const d = distance(input, option);
		if (d < score) {
			score = d;
			best = option;
		}
	}
	return best;
}
function distance(a: string, b: string): number {
	const row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		let prev = row[0]!;
		row[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const keep = row[j]!;
			row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
			prev = keep;
		}
	}
	return row[b.length]!;
}

const envelope = (data: Data | null) => ({
	updatedAt: data?.updatedAt ?? null,
	nextUpdateAt: nextUpdateAt(data?.updatedAt),
});
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
function intParam(name: string, value: unknown, min: number, max?: number, hint?: string): number {
	const range = max === undefined ? `${min} or more` : `from ${min} to ${max}`;
	if (!isInt(value) || value < min || (max !== undefined && value > max))
		throw new InputError(`${name} must be an integer ${range}`, {
			parameter: name,
			hint: hint ?? `Pass ${name} as a whole number ${range}.`,
		});
	return value;
}
function dateArg(name: string, value: unknown): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || !isDate(value))
		throw new InputError(`${name} must be a date like 2026-12-21`, {
			parameter: name,
			hint: `Use YYYY-MM-DD with a real calendar date, e.g. ${name}=2026-12-21.`,
		});
	return value;
}
function boolParam(name: string, value: unknown): boolean | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "boolean")
		throw new InputError(`${name} must be true or false`, {
			parameter: name,
			hint: `Pass ${name} as true or false.`,
		});
	return value;
}
const swapHint = (from: string, to: string) =>
	`Swap them so from is earlier, e.g. from=${to}&to=${from}.`;

export function latest(data: Data | null) {
	const last = data?.sleeps.at(-1);
	return {
		...envelope(data),
		sleep: last ? period(last, data?.sleeps.at(-2)) : null,
	};
}

/** from と to で絞った全日。新しい順 */
export function listAllDays(data: Data | null, from?: string, to?: string): Day[] {
	const f = dateArg("from", from);
	const t = dateArg("to", to);
	if (f && t && f > t)
		throw new InputError("from must not be after to", { parameter: "from", hint: swapHint(f, t) });
	return (data ? days(data) : []).filter((d) => (!f || d.date >= f) && (!t || d.date <= t));
}

export function listDays(data: Data | null, from?: string, to?: string, limit = 60) {
	const f = dateArg("from", from);
	const t = dateArg("to", to);
	if (f && t && f > t)
		throw new InputError("from must not be after to", { parameter: "from", hint: swapHint(f, t) });
	const n = intParam("limit", limit, 1, 366, "Use limit from 1 to 366; the default is 60.");
	const list = (data ? days(data) : []).filter((d) => (!f || d.date >= f) && (!t || d.date <= t));
	const page = list.slice(0, n);
	const hasMore = list.length > n;
	const oldest = page.at(-1);
	let next: string | null = null;
	if (hasMore && oldest) {
		const before = new Date(Date.parse(`${oldest.date}T00:00:00Z`) - 86_400_000)
			.toISOString()
			.slice(0, 10);
		const q = new URLSearchParams();
		if (f) q.set("from", f);
		q.set("to", before);
		q.set("limit", String(n));
		next = `${SITE}/api/days?${q.toString()}`;
	}
	return { ...envelope(data), days: page, hasMore, next };
}

type Stats = ReturnType<typeof stats>;
/** 現在 − 前。時刻は符号付きの最短差（分） */
function clockDiff(previous: string | null, current: string | null): number | null {
	if (previous === null || current === null) return null;
	const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
	return ((((m(current) - m(previous) + 720) % 1440) + 1440) % 1440) - 720;
}
function changeOf(cur: Stats, prev: Stats) {
	const d = (current: number | null, previous: number | null) =>
		current === null || previous === null ? null : current - previous;
	return {
		sleepCount: cur.sleepCount - prev.sleepCount,
		totalMinutes: cur.totalMinutes - prev.totalMinutes,
		averageMinutes: cur.averageMinutes - prev.averageMinutes,
		medianMinutes: cur.medianMinutes - prev.medianMinutes,
		shortestMinutes: cur.shortestMinutes - prev.shortestMinutes,
		longestMinutes: cur.longestMinutes - prev.longestMinutes,
		averageAwakeMinutes: d(cur.averageAwakeMinutes, prev.averageAwakeMinutes),
		longestAwakeMinutes: d(cur.longestAwakeMinutes, prev.longestAwakeMinutes),
		averageBedtime: clockDiff(prev.averageBedtime, cur.averageBedtime),
		averageWakeTime: clockDiff(prev.averageWakeTime, cur.averageWakeTime),
	};
}

export type StatsOptions = { days?: number; from?: string; to?: string; compare?: string };

export function getStats(data: Data | null, opts: StatsOptions = {}) {
	const { days: n, compare } = opts;
	const from = dateArg("from", opts.from);
	const to = dateArg("to", opts.to);
	if (n !== undefined && (from !== undefined || to !== undefined))
		throw new InputError("Use either days or from and to, not both", {
			hint: "Pass days=7 for the most recent 7 days, or from=YYYY-MM-DD&to=YYYY-MM-DD, not both.",
		});
	const list = data ? days(data) : [];
	let target: Day[];
	let start = 0;
	if (n !== undefined) {
		intParam("days", n, 1, 365, "Use days as a whole number from 1 to 365, or use from and to.");
		target = list.slice(0, n);
	} else if (from !== undefined || to !== undefined) {
		if (from === undefined || to === undefined)
			throw new InputError("from and to must be given together", {
				hint: `Add ${from === undefined ? "from" : "to"}=YYYY-MM-DD, or use days=N instead.`,
			});
		if (from > to)
			throw new InputError("from must not be after to", {
				parameter: "from",
				hint: swapHint(from, to),
			});
		target = list.filter((d) => d.date >= from && d.date <= to);
		start = target.length ? list.findIndex((d) => d.date === target[0]!.date) : -1;
	} else target = list.slice(0, 7);
	if (compare !== undefined && compare !== "previous")
		throw new InputError('compare must be "previous"', {
			parameter: "compare",
			hint: "Omit compare, or pass compare=previous to also get the same-length period right before.",
		});
	const cur = stats(target, target.length);
	const out = { ...envelope(data), ...cur };
	if (compare !== "previous") return out;
	if (start < 0 || target.length === 0 || list.length < start + 2 * target.length)
		return { ...out, previous: null, change: null };
	const prevList = list.slice(start + target.length, start + 2 * target.length);
	const prev = stats(prevList, prevList.length);
	return { ...out, previous: prev, change: changeOf(cur, prev) };
}

export function getRhythm(data: Data | null, n: number, includePeriodogram = false) {
	intParam("days", n, 1, 365, "Use days as a whole number from 1 to 365.");
	const sleeps = data ? recent(data, n) : [];
	const r = rhythm(sleeps);
	let value: Json | null = null;
	if (r) {
		const { periodogram: _periodogram, ...rest } = r;
		value = includePeriodogram ? r : rest;
	}
	return { ...envelope(data), days: n, sleepCount: sleeps.length, rhythm: value };
}

export type SleepsOptions = {
	from?: string;
	to?: string;
	minMinutes?: number;
	maxMinutes?: number;
	estimated?: boolean;
	sort?: string;
	limit?: number;
};
const SORTS = ["start", "-start", "minutes", "-minutes"] as const;

export function getSleeps(data: Data | null, opts: SleepsOptions = {}) {
	const from = dateArg("from", opts.from);
	const to = dateArg("to", opts.to);
	if (from && to && from > to)
		throw new InputError("from must not be after to", {
			parameter: "from",
			hint: swapHint(from, to),
		});
	const minMinutes =
		opts.minMinutes === undefined
			? undefined
			: intParam(
					"minMinutes",
					opts.minMinutes,
					0,
					undefined,
					"Pass minMinutes as a whole number of minutes, 0 or more, e.g. minMinutes=420.",
				);
	const maxMinutes =
		opts.maxMinutes === undefined
			? undefined
			: intParam(
					"maxMinutes",
					opts.maxMinutes,
					0,
					undefined,
					"Pass maxMinutes as a whole number of minutes, 0 or more, e.g. maxMinutes=540.",
				);
	if (minMinutes !== undefined && maxMinutes !== undefined && minMinutes > maxMinutes)
		throw new InputError("minMinutes must not be greater than maxMinutes", {
			parameter: "minMinutes",
			hint: `Use minMinutes <= maxMinutes, e.g. minMinutes=${maxMinutes}&maxMinutes=${minMinutes}.`,
		});
	const estimated = boolParam("estimated", opts.estimated);
	const sort = opts.sort ?? "-start";
	if (!SORTS.includes(sort as (typeof SORTS)[number]))
		throw new InputError(`sort must be one of: ${SORTS.join(", ")}`, {
			parameter: "sort",
			hint: "Use sort=-start (default, newest first), start, minutes (shortest first) or -minutes (longest first).",
		});
	const limit = intParam("limit", opts.limit ?? 20, 1, 100);
	const all = data?.sleeps ?? [];
	const rows = all.map((s, i) => ({
		date: dayOf(Date.parse(s.end)),
		...period(s, all[i - 1]),
		t: Date.parse(s.start),
		i,
	}));
	const filtered = rows.filter(
		(r) =>
			(!from || r.date >= from) &&
			(!to || r.date <= to) &&
			(minMinutes === undefined || r.minutes >= minMinutes) &&
			(maxMinutes === undefined || r.minutes <= maxMinutes) &&
			(estimated === undefined || r.estimated === estimated),
	);
	const desc = sort.startsWith("-");
	const by = sort.replace("-", "");
	filtered.sort((a, b) => {
		const d = by === "minutes" ? a.minutes - b.minutes : a.t - b.t;
		return (desc ? -d : d) || a.t - b.t || a.i - b.i;
	});
	const sleeps = filtered
		.slice(0, limit)
		.map(({ date, start, end, minutes, awakeBefore, estimated }) => ({
			date,
			start,
			end,
			minutes,
			awakeBefore,
			estimated,
		}));
	return { ...envelope(data), total: filtered.length, sleeps };
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
function isoTime(time: string): { ok: boolean; offset: boolean } {
	const m = ISO.exec(time);
	if (!m) return { ok: false, offset: false };
	const [y, mo, d, h, mi, s] = [
		Number(m[1]),
		Number(m[2]),
		Number(m[3]),
		Number(m[4]),
		Number(m[5]),
		m[6] === undefined ? 0 : Number(m[6]),
	];
	const offset = m[7] !== undefined;
	const maxDay = mo >= 1 && mo <= 12 ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 0;
	if (d < 1 || d > maxDay || h > 23 || mi > 59 || s > 59) return { ok: false, offset };
	if (m[7] && m[7] !== "Z") {
		const oh = Number(m[7].slice(1, 3));
		const om = Number(m[7].slice(-2));
		if (oh > 23 || om > 59) return { ok: false, offset };
	}
	return { ok: true, offset };
}

export function getAt(data: Data | null, given: unknown) {
	if (given === undefined || given === null || given === "")
		throw new InputError("time is required", {
			parameter: "time",
			hint: "Pass time as ISO 8601 with an offset, e.g. time=2026-12-21T23:00:00%2B09:00.",
		});
	if (typeof given !== "string")
		throw new InputError("time must be a string", {
			parameter: "time",
			hint: "Pass time as ISO 8601 with an offset, e.g. time=2026-12-21T23:00:00%2B09:00.",
		});
	// URL にそのまま書いた + は空白になって届く
	const time = given.replace(/ (?=\d{2}:?\d{2}$)/, "+");
	const parsed = isoTime(time);
	if (parsed.ok && !parsed.offset)
		throw new InputError("time must include a UTC offset", {
			parameter: "time",
			hint: `Add +09:00 (JST): ${time}+09:00. In a URL, write + as %2B: time=${time}%2B09:00`,
		});
	const t = parsed.ok ? Date.parse(time) : Number.NaN;
	if (Number.isNaN(t))
		throw new InputError("time must be an ISO 8601 date and time with an offset", {
			parameter: "time",
			hint: "Use a form like 2026-12-21T23:00:00+09:00 or 2026-12-21T14:00:00Z (URL-encode + as %2B).",
		});
	const sleeps = data?.sleeps ?? [];
	const out = {
		...envelope(data),
		time,
		state: "unknown",
		sleep: null,
		previous: null,
		next: null,
	};
	if (!data || !sleeps.length) return out;
	const at = (i: number) =>
		i >= 0 && i < sleeps.length
			? { date: dayOf(Date.parse(sleeps[i]!.end)), ...period(sleeps[i]!, sleeps[i - 1]) }
			: null;
	const first = sleeps[0]!;
	const last = sleeps.at(-1)!;
	if (t < Date.parse(first.start) || t > Date.parse(data.updatedAt) || t > Date.parse(last.end))
		return out;
	for (let i = 0; i < sleeps.length; i++) {
		const s = sleeps[i]!;
		if (t >= Date.parse(s.start) && t < Date.parse(s.end))
			return { ...out, state: "asleep", sleep: at(i), previous: at(i - 1), next: at(i + 1) };
	}
	let before = -1;
	let after = -1;
	for (let i = 0; i < sleeps.length; i++) {
		const s = sleeps[i]!;
		if (Date.parse(s.end) <= t) before = i;
		else if (Date.parse(s.start) > t && after < 0) after = i;
	}
	return { ...out, state: "awake", sleep: null, previous: at(before), next: at(after) };
}

export function getOverview(data: Data | null, now = Date.now()) {
	const list = data ? days(data) : [];
	const sleeps = data?.sleeps ?? [];
	const last = sleeps.at(-1);
	const lastSleep = last ? period(last, sleeps.at(-2)) : null;
	const avg = (s: Stats) => ({
		minutes: s.averageMinutes,
		bedtime: s.averageBedtime,
		wakeTime: s.averageWakeTime,
		sleepCount: s.sleepCount,
	});
	const s7 = stats(list, 7);
	const s30 = stats(list, 30);
	let change: ReturnType<typeof changeOf> | null = null;
	if (list.length >= 14) {
		const prev = stats(list.slice(7, 14), 7);
		change = changeOf(s7, prev);
	}
	const r = data ? rhythm(recent(data, 30)) : null;
	const forecast = getForecast(data).forecast;
	const notes: string[] = [];
	if (lastSleep?.estimated) notes.push("The last sleep includes estimated times.");
	const window = list.slice(0, 7);
	const missing = window.filter((d) => d.minutes === 0).map((d) => d.date);
	if (missing.length)
		notes.push(
			`No sleep recorded on ${missing.length} ${missing.length === 1 ? "day" : "days"} in the last 7 days: ${missing.join(", ")}.`,
		);
	if (data && now - Date.parse(data.updatedAt) > 26 * 3_600_000)
		notes.push(`Data is stale: updatedAt is ${data.updatedAt}, more than 26 hours ago.`);
	if (!data || !sleeps.length)
		notes.push("No sleep records yet; the forecast needs at least 16 sleeps.");
	else if (!forecast)
		notes.push(
			sleeps.length < 16
				? `Forecast is missing: it needs at least 16 sleeps (${sleeps.length} recorded).`
				: "Forecast is missing: there are not enough recent records to predict.",
		);
	return {
		...envelope(data),
		lastSleep,
		averages: { days7: avg(s7), days30: avg(s30) },
		change,
		rhythm: r
			? {
					periodHours: r.periodHours,
					driftMinutesPerDay: r.driftMinutesPerDay,
					periodStrength: r.periodStrength,
					bedtimeConcentration: r.bedtimeConcentration,
					wakeTimeConcentration: r.wakeTimeConcentration,
				}
			: null,
		forecast,
		notes,
	};
}

/** 計算が重いので、記録が変わるまで使い回す */
let memo: { key: string; list: MethodForecast[] } | null = null;
export function forecasts(data: Data | null): MethodForecast[] {
	if (!data) return [];
	if (data.forecasts?.model === MODEL) return data.forecasts.list;
	const key = JSON.stringify([data.updatedAt, data.awakeUntil, data.sleeps]);
	if (memo?.key !== key) memo = { key, list: forecastAll(data.sleeps, data.awakeUntil) };
	return memo.list;
}
export function getForecast(data: Data | null) {
	return { ...envelope(data), forecast: adopted(forecasts(data)) };
}
/** 全手法の予想。採用中が先頭 */
export function getForecastMethods(data: Data | null) {
	return {
		...envelope(data),
		adopted: ADOPTED,
		methods: forecasts(data).map((f) => {
			const { history: _, ...rest } = f;
			return rest;
		}),
	};
}
/** 過去の時点で出していたはずの予想と、実際の就寝。新しい順 */
export function getForecastHistory(data: Data | null, method: string) {
	if (!METHOD_IDS.includes(method))
		throw new InputError(`method must be one of: ${METHOD_IDS.join(", ")}`, {
			parameter: "method",
			hint: `Use method=${ADOPTED} or one of: ${METHOD_IDS.join(", ")}.`,
		});
	return {
		...envelope(data),
		method,
		history: (forecasts(data).find((f) => f.method === method)?.history ?? []).toReversed(),
	};
}
/** compare_methods が true なら全手法の予想も足す */
export function getForecastTool(data: Data | null, compareMethods = false) {
	const f = getForecast(data);
	if (!compareMethods) return f;
	const m = getForecastMethods(data);
	return { ...f, adopted: m.adopted, methods: m.methods };
}

// ---- 仕様 ----

const obj = (properties: Json, required = Object.keys(properties)) => ({
	type: "object",
	properties,
	required,
	additionalProperties: false,
});
const nullable = (type: string, format?: string) => ({
	type: [type, "null"],
	...(format ? { format } : {}),
});
const int = { type: "integer" };
const num = { type: "number" };
const bool = { type: "boolean" };
const str = { type: "string" };
const updatedAt = nullable("string", "date-time");
const nextUpdate = {
	...nullable("string", "date-time"),
	description: "次の更新予定 (0:00 JST)。updatedAt より後の 0:00 JST、過ぎていれば今より後",
};
const dateField = {
	type: "string",
	format: "date",
	description: "起きた日。前日18:00から当日18:00 (JST)",
};
const at = (description: string) => ({ type: "string", format: "date-time", description });

const sleepOut = obj({
	start: at("電気を消した時刻 (JST)"),
	end: at("電気をつけた時刻 (JST)"),
	minutes: int,
	awakeBefore: { ...nullable("integer"), description: "前に起きてからの分" },
	estimated: { type: "boolean", description: "就寝か起床の時刻が推測なら true" },
});
const datedSleepOut = obj({ date: dateField, ...sleepOut.properties });
const dayOut = obj({
	date: dateField,
	minutes: int,
	sleeps: { type: "array", items: sleepOut },
});
const dayEnvelopeSchema = obj({ updatedAt, nextUpdateAt: nextUpdate, ...dayOut.properties });
const changeSchema = obj({
	sleepCount: int,
	totalMinutes: int,
	averageMinutes: int,
	medianMinutes: int,
	shortestMinutes: int,
	longestMinutes: int,
	averageAwakeMinutes: nullable("integer"),
	longestAwakeMinutes: nullable("integer"),
	averageBedtime: {
		...nullable("integer"),
		description: "平均就寝時刻の差（分）。現在 − 前の期間。符号付きの最短差 (−720〜719)",
	},
	averageWakeTime: {
		...nullable("integer"),
		description: "平均起床時刻の差（分）。現在 − 前の期間。符号付きの最短差 (−720〜719)",
	},
});
const statsCore = {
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
		items: num,
		description: "0時台から23時台まで、寝ていた割合 (0–1)",
	},
	averageByWeekday: {
		type: "array",
		items: nullable("integer"),
		description: "日曜から土曜までの平均",
	},
};
const statsCoreSchema = obj(statsCore);
const statsSchema = obj(
	{
		updatedAt,
		nextUpdateAt: nextUpdate,
		...statsCore,
		previous: {
			anyOf: [statsCoreSchema, { type: "null" }],
			description: "compare=previous の時だけ。同じ長さの直前の期間の集計。記録が足りないと null",
		},
		change: {
			anyOf: [changeSchema, { type: "null" }],
			description: "compare=previous の時だけ。現在 − 直前（時刻は符号付きの最短差の分）",
		},
	},
	["updatedAt", "nextUpdateAt", ...Object.keys(statsCore)],
);
const rhythmValueSchema = obj(
	{
		periodHours: {
			type: "number",
			description: "最も強い周期 (h)。24 より長いと毎日後ろへずれる。20–30 で探す",
		},
		driftMinutesPerDay: { type: "integer", description: "周期から求めた1日あたりのずれ" },
		periodStrength: {
			type: "number",
			description: "24時間の成分に対する、最も強い周期の強さの比",
		},
		regularityIndex: {
			type: "integer",
			description:
				"24時間後も同じ状態だった割合 (Sleep Regularity Index)。100 で毎日同じ、0 で半々",
		},
		interdailyStability: { type: "number", description: "日ごとの安定度 IS (0–1)" },
		intradailyVariability: { type: "number", description: "1日の中の切り替わりの多さ IV" },
		bedtimeConcentration: { type: "number", description: "就寝時刻の集中度 R (0–1)" },
		wakeTimeConcentration: { type: "number", description: "起床時刻の集中度 R (0–1)" },
		midSleepTime: { type: "string", description: "睡眠の真ん中の平均時刻 HH:MM (JST)" },
		midSleepConcentration: { type: "number", description: "睡眠の真ん中の集中度 R (0–1)" },
		hourEntropyBits: {
			type: "number",
			description: "寝る時間帯のエントロピー。最大 4.585 で、どの時間も同じだけ寝ている",
		},
		asleepShare: { type: "number", description: "寝ていた時間の割合 (0–1)" },
		sleepMinutesPer24h: { type: "integer", description: "24時間あたりの睡眠" },
		sleepDebtMinutes: { type: "integer", description: "1日8時間に対する不足の合計。負なら余り" },
		meanMinutes: { type: "integer", description: "1回の睡眠の平均" },
		standardDeviationMinutes: { type: "integer", description: "1回の睡眠の標準偏差" },
		coefficientOfVariation: { type: "number", description: "変動係数" },
		interquartileRangeMinutes: { type: "integer", description: "四分位範囲" },
		skewness: { type: "number", description: "歪度" },
		lag1Autocorrelation: { type: "number", description: "前回と今回の睡眠の長さの相関" },
		trendMinutesPerDay: { type: "number", description: "睡眠の長さが1日あたりに増える分" },
		awakeToSleepCorrelation: {
			type: "number",
			description: "起きていた長さと、その後の睡眠の長さの相関",
		},
		sleepMinutesPerAwakeHour: {
			type: "number",
			description: "1時間長く起きると増える睡眠の分",
		},
		sleepToAwakeCorrelation: {
			type: "number",
			description: "睡眠の長さと、その後に起きていた長さの相関",
		},
		weekendShiftMinutes: {
			...nullable("integer"),
			description: "平日に対する土日の睡眠の真ん中のずれ",
		},
		periodogram: {
			type: "array",
			items: obj({ hours: num, power: num }),
			description: "include=periodogram の時だけ。18時間から32時間まで、周期ごとの強さ",
		},
	},
	Object.keys({
		periodHours: 1,
		driftMinutesPerDay: 1,
		periodStrength: 1,
		regularityIndex: 1,
		interdailyStability: 1,
		intradailyVariability: 1,
		bedtimeConcentration: 1,
		wakeTimeConcentration: 1,
		midSleepTime: 1,
		midSleepConcentration: 1,
		hourEntropyBits: 1,
		asleepShare: 1,
		sleepMinutesPer24h: 1,
		sleepDebtMinutes: 1,
		meanMinutes: 1,
		standardDeviationMinutes: 1,
		coefficientOfVariation: 1,
		interquartileRangeMinutes: 1,
		skewness: 1,
		lag1Autocorrelation: 1,
		trendMinutesPerDay: 1,
		awakeToSleepCorrelation: 1,
		sleepMinutesPerAwakeHour: 1,
		sleepToAwakeCorrelation: 1,
		weekendShiftMinutes: 1,
	}),
);
const rhythmSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	days: int,
	sleepCount: int,
	rhythm: {
		description: "10回分より少ないと null",
		anyOf: [rhythmValueSchema, { type: "null" }],
	},
});
const forecastOut = obj({
	bedtime: at("予想の就寝 (JST)"),
	bedtimeEarliest: at("早い場合 (10%点)"),
	bedtimeLatest: at("遅い場合 (90%点)"),
	wakeTime: at("予想の起床 (JST)"),
	minutes: int,
	minutesLow: int,
	minutesHigh: int,
	backtest: obj({
		count: { ...int, description: "過去にさかのぼって答え合わせした回数" },
		bedtimeErrorMinutes: { ...int, description: "就寝の平均誤差" },
		bedtimeMedianErrorMinutes: { ...int, description: "就寝の誤差の中央値" },
		plainMedianErrorMinutes: { ...int, description: "中央値だけで予想した時の平均誤差" },
		minutesError: { ...int, description: "長さの平均誤差" },
		rangeHitRate: { type: "number", description: "早い場合と遅い場合の間に入った割合" },
	}),
});
const forecastSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	forecast: {
		description: "次の睡眠の予想。記録が足りないと null",
		anyOf: [forecastOut, { type: "null" }],
	},
});
const methodId = {
	type: "string",
	enum: METHOD_IDS,
	description: `予想の手法。採用しているのは ${ADOPTED}`,
};
const methodItem = obj({
	method: methodId,
	bedtime: at("予想の就寝 (JST)"),
	bedtimeEarliest: at("早い場合 (10%点)"),
	bedtimeLatest: at("遅い場合 (90%点)"),
	wakeTime: at("予想の起床 (JST)。長さはどの手法も2過程モデルで求める"),
	minutes: int,
	minutesLow: int,
	minutesHigh: int,
	backtest: obj({
		count: int,
		bedtimeErrorMinutes: { ...int, description: "就寝の平均誤差" },
		bedtimeMedianErrorMinutes: { ...int, description: "就寝の誤差の中央値" },
		minutesError: { ...int, description: "長さの平均誤差" },
		rangeHitRate: { type: "number", description: "幅に入った割合" },
	}),
});
const methodsSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	adopted: { type: "string" },
	methods: {
		type: "array",
		description: "採用中の手法が先頭。記録が足りないと空",
		items: methodItem,
	},
});
const historySchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	method: methodId,
	history: {
		type: "array",
		description:
			"新しい順。その時点までの記録だけで計算し直した予想で、実際に出していた予想ではない",
		items: obj({
			predicted: at("予想の就寝 (JST)"),
			actual: at("実際の就寝 (JST)"),
			errorMinutes: { ...int, description: "正なら予想より遅く寝た" },
			withinRange: { type: "boolean", description: "その時点の幅に入ったか" },
		}),
	},
});
const forecastToolSchema = obj(
	{
		...forecastSchema.properties,
		adopted: { type: "string", description: "compare_methods=true の時だけ" },
		methods: {
			type: "array",
			items: methodItem,
			description: "compare_methods=true の時だけ。全手法の予想と誤差",
		},
	},
	Object.keys(forecastSchema.properties),
);
const latestSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	sleep: {
		description: "最後に終わった睡眠。記録がなければ null",
		anyOf: [sleepOut, { type: "null" }],
	},
});
const averagesSchema = obj({
	minutes: { ...int, description: "1日あたりの平均睡眠時間（分）" },
	bedtime: { ...nullable("string"), description: "平均の就寝時刻 HH:MM (JST)" },
	wakeTime: { ...nullable("string"), description: "平均の起床時刻 HH:MM (JST)" },
	sleepCount: int,
});
const overviewRhythmSchema = obj({
	periodHours: { type: "number", description: "直近30日の最も強い周期 (h)" },
	driftMinutesPerDay: { type: "integer", description: "周期から求めた1日あたりのずれ" },
	periodStrength: { type: "number", description: "24時間の成分に対する強さの比" },
	bedtimeConcentration: { type: "number", description: "就寝時刻の集中度 R (0–1)" },
	wakeTimeConcentration: { type: "number", description: "起床時刻の集中度 R (0–1)" },
});
const overviewSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	lastSleep: {
		description: "最後に終わった睡眠。記録がなければ null",
		anyOf: [sleepOut, { type: "null" }],
	},
	averages: obj({
		days7: averagesSchema,
		days30: averagesSchema,
	}),
	change: {
		description:
			"直近7日と、その前の7日の差（現在 − 前）。時刻は符号付きの最短差の分。14日分の記録がなければ null",
		anyOf: [changeSchema, { type: "null" }],
	},
	rhythm: {
		description: "直近30日の周期とドリフトなど。10回分より少ないと null",
		anyOf: [overviewRhythmSchema, { type: "null" }],
	},
	forecast: {
		description: "次の睡眠の予想。/api/forecast と同じ形。記録が足りないと null",
		anyOf: [forecastOut, { type: "null" }],
	},
	notes: {
		type: "array",
		items: str,
		description: "この応答に当てはまる注意だけ。当てはまらなければ空配列",
	},
});
const sleepsOutSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	total: { ...int, description: "limit で切る前の件数" },
	sleeps: { type: "array", items: datedSleepOut },
});
const atOutSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	time: { type: "string", description: "問い合わせた時刻（そのまま）" },
	state: { type: "string", enum: ["asleep", "awake", "unknown"] },
	sleep: {
		description: "その時刻を含む睡眠。awake と unknown では null",
		anyOf: [datedSleepOut, { type: "null" }],
	},
	previous: {
		description: "その前の睡眠（asleep なら含む睡眠の前）",
		anyOf: [datedSleepOut, { type: "null" }],
	},
	next: { anyOf: [datedSleepOut, { type: "null" }] },
});
const daysListSchema = obj({
	updatedAt,
	nextUpdateAt: nextUpdate,
	days: { type: "array", items: dayOut },
	hasMore: { type: "boolean", description: "limit より後ろにも日がある" },
	next: {
		...nullable("string", "uri"),
		description: "続きの絶対 URL。from はそのままで to を前に詰める。続きがなければ null",
	},
});
const problemSchema = obj(
	{
		type: { type: "string", format: "uri", description: `${SITE}/docs#errors` },
		title: { type: "string", description: "HTTP ステータスの短い名前" },
		status: int,
		detail: { type: "string", description: "何がおかしいか" },
		code: { type: "string", description: "機械向けのエラー種別" },
		parameter: { type: "string", description: "関係するパラメータ名" },
		hint: { type: "string", description: "呼び出し側が次にできること" },
	},
	["type", "title", "status", "detail", "code"],
);

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const etagHeader = {
	description: "本文の SHA-256 から作る強い ETag。If-None-Match にこれを返すと 304",
	schema: { type: "string" },
	example: '"9b2c4f1a"',
};
const ok = (description: string, schema: Json, type = "application/json") => ({
	description,
	headers: { ETag: etagHeader },
	content: { [type]: { schema } },
});
const bad = (description = "エラー (RFC 9457 problem+json)") => ({
	description,
	content: { "application/problem+json": { schema: ref("Problem") } },
});
const notModified = {
	description: "If-None-Match が ETag と一致した。本文なし",
	headers: { ETag: etagHeader },
};
const ifNoneMatch = {
	name: "If-None-Match",
	in: "header",
	required: false,
	description: "前回の ETag。一致すれば 304 を本文なしで返す。* とカンマ区切りの一覧、W/ 付きも可",
	schema: { type: "string" },
	example: '"9b2c4f1a"',
};
const op = (
	operationId: string,
	summaryText: string,
	description: string,
	responses: Json,
	parameters: Json[] = [],
) => ({
	get: {
		operationId,
		summary: summaryText,
		description,
		tags: ["sleep"],
		security: [],
		parameters: [...parameters, ifNoneMatch],
		responses: { ...responses, 304: notModified },
	},
});
const q = (name: string, description: string, schema: Json, example: unknown) => ({
	name,
	in: "query",
	required: false,
	description,
	schema,
	example,
});
const dateParam = (name: string, where: string, description: string) => ({
	name,
	in: where,
	required: where === "path",
	description,
	schema: { type: "string", format: "date" },
	example: "2026-12-21",
});
const daysParam = (value: number, hint = "直近の日数") =>
	q("days", hint, { ...int, minimum: 1, maximum: 365, default: value }, value);

export const openapi = {
	openapi: "3.1.0",
	info: { title: "1zsleep API", version: VERSION, description: DESCRIPTION },
	servers: [{ url: SITE }],
	externalDocs: { url: `${SITE}/docs` },
	tags: [{ name: "sleep", description: "睡眠の記録" }],
	paths: {
		"/api/overview": op(
			"getSleepOverview",
			"睡眠の概要",
			"まず最初に使う。最後の睡眠、7日と30日の平均、直近7日とその前の7日の差、周期と1日のずれ、次の睡眠の予想、この応答に当てはまる注意 (notes) を1回で返す。個別の睡眠や日、別の期間の集計、リズムの詳細、手法の比較が要る時だけ他のエンドポイントを使う。",
			{ 200: ok("概要", ref("Overview")), 400: bad() },
		),
		"/api/latest": op(
			"getLatestSleep",
			"最後の睡眠",
			"最後に終わった睡眠1つだけが欲しい時。平均や予想も要るなら /api/overview、複数の睡眠は /api/sleeps、日ごとなら /api/days。",
			{ 200: ok("最後の睡眠", ref("Latest")), 400: bad() },
		),
		"/api/days": op(
			"listSleepDays",
			"日ごとの記録（新しい順）",
			"日ごとの睡眠時間の一覧が欲しい時。新しい順で limit 件まで返し、続きは next。1日だけなら /api/days/{date}、睡眠1回ずつや最長の睡眠は /api/sleeps、平均は /api/stats、まず全体なら /api/overview。",
			{
				200: ok("日ごとの記録", ref("Days")),
				304: notModified,
				400: bad(),
			},
			[
				dateParam("from", "query", "この日から（この日を含む）"),
				dateParam("to", "query", "この日まで（この日を含む）"),
				q(
					"limit",
					"返す日数の上限。続きは next の URL を呼ぶ",
					{ ...int, minimum: 1, maximum: 366, default: 60 },
					30,
				),
			],
		),
		"/api/days/{date}": op(
			"getSleepDay",
			"1日分の記録",
			"特定の1日の睡眠が欲しい時。日付は起きた日。範囲なら /api/days、睡眠1回ずつは /api/sleeps。記録がない日は 404 で、記録のある範囲を hint に返す。",
			{
				200: ok("1日分", ref("DayEnvelope")),
				304: notModified,
				400: bad(),
				404: bad("その日の記録がない"),
			},
			[dateParam("date", "path", "起きた日")],
		),
		"/api/sleeps": op(
			"findSleeps",
			"睡眠1回ずつを絞り込み、並べ替える",
			"個々の睡眠を長さや推測の有無で絞り、長さや就寝時刻で並べ替える時。最長の睡眠は sort=-minutes&limit=1 で、total は絞り込んだ総数。日ごとの一覧は /api/days、平均は /api/stats、ある時刻の状態は /api/at。",
			{
				200: ok("睡眠の一覧", ref("Sleeps")),
				304: notModified,
				400: bad(),
			},
			[
				dateParam("from", "query", "この日以降に起きた睡眠"),
				dateParam("to", "query", "この日までに起きた睡眠"),
				q("minMinutes", "最短の長さ（分）以上", { ...int, minimum: 0 }, 420),
				q("maxMinutes", "最長の長さ（分）以下", { ...int, minimum: 0 }, 540),
				q(
					"estimated",
					"true なら推測を含む睡眠だけ、false なら推測なしだけ",
					{ type: "string", enum: ["true", "false"] },
					"true",
				),
				q(
					"sort",
					"並び順。start は古い順、-start は新しい順、minutes は短い順、-minutes は長い順",
					{
						type: "string",
						enum: ["start", "-start", "minutes", "-minutes"],
						default: "-start",
					},
					"-minutes",
				),
				q(
					"limit",
					"返す件数の上限。total は絞り込んだ総数",
					{ ...int, minimum: 1, maximum: 100, default: 20 },
					1,
				),
			],
		),
		"/api/at": op(
			"getSleepAt",
			"ある時刻の状態",
			"ある時刻に寝ていたか (asleep)、起きていたか (awake)、わからないか (unknown) と、その睡眠・前後の睡眠を知りたい時。睡眠の一覧は /api/sleeps、最後の睡眠は /api/latest。ongoing の睡眠は終わるまで記録にないので、最後に記録された起床より後は unknown。",
			{
				200: ok("その時刻の状態", ref("At")),
				304: notModified,
				400: bad(),
			},
			[
				q(
					"time",
					"ISO 8601 の時刻。オフセット必須（+09:00 など）。URL では + を %2B にする。オフセットがないと 400 で +09:00 を付けた形を hint に返す",
					{ type: "string", format: "date-time" },
					"2026-12-21T23:00:00+09:00",
				),
			],
		),
		"/api/stats": op(
			"getSleepStats",
			"平均、中央値、就寝と起床の時刻、時間帯と曜日の集計",
			"ある期間の平均や中央値、就寝・起床時刻、時間帯や曜日の集計が欲しい時。直近 N 日は days、日付の範囲は from と to（days とは併用しない）。compare=previous で同じ長さの直前の期間と差を足す。まず全体の概要なら /api/overview。",
			{
				200: ok("集計", ref("Stats")),
				304: notModified,
				400: bad(),
			},
			[
				daysParam(7, "直近の日数。from と to とは併用しない"),
				dateParam("from", "query", "この日から（to と一緒に使う）"),
				dateParam("to", "query", "この日まで（from と一緒に使う）"),
				q(
					"compare",
					"previous の時だけ、直前に同じ長さの期間を previous と change に足す。前の期間が記録に収まらなければ両方 null",
					{ type: "string", enum: ["previous"] },
					"previous",
				),
			],
		),
		"/api/rhythm": op(
			"getSleepRhythm",
			"周期、ずれ、規則性、相関などの数理指標",
			"周期や1日のずれ、規則性、集中度、エントロピー、睡眠負債などの数理指標が欲しい時。periodogram は include=periodogram の時だけ返す。周期とずれだけなら /api/overview、平均は /api/stats。",
			{
				200: ok("リズム", ref("Rhythm")),
				304: notModified,
				400: bad(),
			},
			[
				daysParam(30, "直近の日数"),
				q(
					"include",
					"periodogram を付けると周期ごとの強さ (periodogram) も返す",
					{ type: "string", enum: ["periodogram"] },
					"periodogram",
				),
			],
		),
		"/api/forecast": op(
			"getSleepForecast",
			"次の睡眠の予想と、過去の当たり具合",
			"採用中の手法の次の睡眠の予想1つが欲しい時。他の手法とも比べるなら /api/forecast/methods、過去の予想と実際の差なら /api/forecast/history、予想を含む全体なら /api/overview。",
			{ 200: ok("予想", ref("Forecast")), 400: bad() },
		),
		"/api/forecast/methods": op(
			"compareForecastMethods",
			"全手法の次の睡眠の予想と、それぞれの過去の誤差",
			"全手法の予想と誤差を比べたい時。採用中の予想だけなら /api/forecast、1つの手法の過去の答え合わせは /api/forecast/history。",
			{ 200: ok("手法ごとの予想", ref("Methods")), 400: bad() },
		),
		"/api/forecast/history": op(
			"getForecastHistory",
			"1つの手法について、過去の予想と実際の就寝の差",
			"ある手法が過去の各時点で出していたはずの予想と実際の就寝を比べたい時。今の予想は /api/forecast、全手法の比較は /api/forecast/methods。",
			{ 200: ok("答え合わせ", ref("History")), 400: bad() },
			[q("method", "予想の手法", { ...methodId, default: ADOPTED }, ADOPTED)],
		),
		"/api/health": op(
			"getHealth",
			"稼働状況",
			"データが空か、古いか、新しいかだけを知りたい時。睡眠の中身は /api/overview。",
			{ 200: ok("稼働状況", ref("Health")), 400: bad() },
		),
		"/sleep.csv": op(
			"getSleepCsv",
			"全記録の CSV",
			"全記録を CSV で欲しい時。limit はなく全件。from と to で絞れる。日ごとの JSON は /api/days、同じ列の JSON は /sleep.json。",
			{
				200: ok("CSV", { type: "string" }, "text/csv"),
				304: notModified,
				400: bad(),
			},
			[dateParam("from", "query", "この日以降"), dateParam("to", "query", "この日まで")],
		),
		"/sleep.json": op(
			"getSleepJson",
			"CSV と同じ列の全記録",
			"CSV と同じ列の全記録を JSON で欲しい時。日ごとにまとめた入れ子は /api/days、CSV そのものは /sleep.csv。",
			{ 200: ok("全記録", ref("SleepFile")), 400: bad() },
		),
		"/sleep.ics": op(
			"getSleepCalendar",
			"カレンダー",
			"カレンダーに購読させたい時。睡眠1回ずつは /api/sleeps、CSV は /sleep.csv。",
			{
				200: ok("iCalendar", { type: "string" }, "text/calendar"),
				304: notModified,
				400: bad(),
			},
		),
	},
	components: {
		schemas: {
			Sleep: sleepOut,
			DatedSleep: datedSleepOut,
			Day: dayOut,
			DayEnvelope: dayEnvelopeSchema,
			Problem: problemSchema,
			Stats: statsSchema,
			Rhythm: rhythmSchema,
			Forecast: forecastSchema,
			Methods: methodsSchema,
			History: historySchema,
			Overview: overviewSchema,
			Sleeps: sleepsOutSchema,
			At: atOutSchema,
			Latest: latestSchema,
			Days: daysListSchema,
			Health: obj({
				status: { type: "string", enum: ["ok", "stale", "empty"] },
				updatedAt,
				nextUpdateAt: nextUpdate,
			}),
			SleepFile: obj({
				updatedAt,
				nextUpdateAt: nextUpdate,
				sleeps: {
					type: "array",
					items: obj({
						date: { type: "string", format: "date" },
						start: at("電気を消した時刻 (JST)"),
						end: at("電気をつけた時刻 (JST)"),
						minutes: int,
						awake_before_minutes: nullable("integer"),
						estimated: bool,
					}),
				},
			}),
		},
	},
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
	description:
		"Daily sleep records: overview, individual sleeps, when the person was asleep, and averages.",
	websiteUrl: `${SITE}/docs`,
	remotes: [{ type: "streamable-http", url: `${SITE}/mcp` }],
};

export const agentCard = {
	name: "1zsleep",
	description:
		"Answers with the site owner's sleep overview, latest sleep, averages, individual sleeps and forecast. Read only.",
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
			description:
				"Returns the sleep overview: last sleep, 7 and 30 day averages, change, rhythm, forecast and notes.",
			tags: ["sleep", "health"],
			examples: ["How long was the last sleep?", "Was I asleep at 23:00?"],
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
			["how long was the last sleep", "average sleep this week", "when did I sleep longest"],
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
			["sleep overview as JSON", "longest sleep", "was asleep at a time", "sleep on 2026-12-21"],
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

export { SKILL };
export const SKILL_DESCRIPTION = SKILL.match(/^description: (.+)$/m)![1]!;

// ---- MCP（Streamable HTTP、状態なし、読み取りだけ） ----

const readOnly = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false,
};
const none = { type: "object", properties: {}, additionalProperties: false };
const date = { type: "string", format: "date", description: "YYYY-MM-DD（起きた日）" };
export const tools = [
	{
		name: "get_sleep_overview",
		title: "Sleep overview",
		description:
			"Start here. One call with the last sleep, 7 and 30 day averages (minutes, bedtime, wake time, sleep count), the change from the 7 days before, the period and daily drift, the next-sleep forecast, and notes that apply to this response. Use other tools only for individual sleeps, a range of days, other statistics, rhythm details or forecast methods.",
		inputSchema: none,
		outputSchema: overviewSchema,
		annotations: readOnly,
	},
	{
		name: "find_sleeps",
		title: "Find sleeps",
		description:
			'Find individual sleeps with filters, sorting and a limit; total is the count before the limit, so {"sort":"-minutes","limit":1} answers the longest sleep. With at (an ISO 8601 time with offset, e.g. +09:00) instead of filters, returns whether that time was asleep, awake or unknown with the containing, previous and next sleep. For per-day totals use list_sleep_days; for averages use get_sleep_stats.',
		inputSchema: {
			type: "object",
			properties: {
				from: date,
				to: date,
				minMinutes: { type: "integer", minimum: 0, description: "最短の長さ（分）以上" },
				maxMinutes: { type: "integer", minimum: 0, description: "最長の長さ（分）以下" },
				estimated: {
					type: "boolean",
					description: "true なら推測を含む睡眠だけ、false なら推測なしだけ",
				},
				sort: {
					type: "string",
					enum: ["start", "-start", "minutes", "-minutes"],
					default: "-start",
					description: "start は古い順、-start は新しい順、minutes は短い順、-minutes は長い順",
				},
				limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
				at: {
					type: "string",
					description:
						"ISO 8601 の時刻。オフセット必須（例 2026-12-21T23:00:00+09:00）。他の引数とは併用しない",
				},
			},
			additionalProperties: false,
		},
		outputSchema: {
			description: "一覧か、at を指定した時の状態",
			anyOf: [sleepsOutSchema, atOutSchema],
		},
		annotations: readOnly,
	},
	{
		name: "list_sleep_days",
		title: "Sleep by day",
		description:
			"List sleep per day, newest first, with limit (1-366, default 60) and next for older days. A day is the date of waking and runs 18:00 to 18:00 JST. 0 minutes means none recorded. For individual sleeps with sorting use find_sleeps; for averages use get_sleep_stats; for an overview start with get_sleep_overview.",
		inputSchema: {
			type: "object",
			properties: {
				from: date,
				to: date,
				limit: { type: "integer", minimum: 1, maximum: 366, default: 60 },
			},
			additionalProperties: false,
		},
		outputSchema: daysListSchema,
		annotations: readOnly,
	},
	{
		name: "get_sleep_stats",
		title: "Sleep averages",
		description:
			'Aggregates over a range: average, median, shortest and longest sleep, average bedtime and wake time with deviation, time awake between sleeps, share asleep by hour, and average by weekday. Use days=N for the most recent N days, or from and to (not both). compare="previous" adds the same-length period right before and the change (clock times as signed shortest minutes); both are null unless the earlier period is fully inside the records. For one quick summary use get_sleep_overview.',
		inputSchema: {
			type: "object",
			properties: {
				days: { type: "integer", minimum: 1, maximum: 365, default: 7 },
				from: date,
				to: date,
				compare: {
					type: "string",
					enum: ["previous"],
					description: "previous で直前の同じ長さの期間 (previous) と差 (change) を足す",
				},
			},
			additionalProperties: false,
		},
		outputSchema: statsSchema,
		annotations: readOnly,
	},
	{
		name: "get_sleep_rhythm",
		title: "Sleep rhythm",
		description:
			"Get mathematical measures of the sleep rhythm: dominant period and daily drift, regularity index, interdaily stability, circular concentration, entropy, sleep debt against 8 hours, variability, autocorrelation, trend and awake-sleep correlation. periodogram is left out unless include_periodogram is true. null with fewer than 10 sleeps. For just period and drift use get_sleep_overview.",
		inputSchema: {
			type: "object",
			properties: {
				days: { type: "integer", minimum: 1, maximum: 365, default: 30 },
				include_periodogram: {
					type: "boolean",
					default: false,
					description: "true なら periodogram（18–32時間の周期ごとの強さ）も返す",
				},
			},
			additionalProperties: false,
		},
		outputSchema: rhythmSchema,
		annotations: readOnly,
	},
	{
		name: "forecast_next_sleep",
		title: "Next sleep forecast",
		description:
			"Forecast the next bedtime, wake time and length from past sleeps, with an 80% range and the average error measured on past data. compare_methods=true also returns every method's forecast and error (adopted and methods). A guess, not a record. For the forecast together with averages and history use get_sleep_overview.",
		inputSchema: {
			type: "object",
			properties: {
				compare_methods: {
					type: "boolean",
					default: false,
					description: "true なら全手法の予想と誤差 (adopted, methods) も足す",
				},
			},
			additionalProperties: false,
		},
		outputSchema: forecastToolSchema,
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

const TOOL_ARGS: Record<string, string[]> = {
	get_sleep_overview: [],
	find_sleeps: ["from", "to", "minMinutes", "maxMinutes", "estimated", "sort", "limit", "at"],
	list_sleep_days: ["from", "to", "limit"],
	get_sleep_stats: ["days", "from", "to", "compare"],
	get_sleep_rhythm: ["days", "include_periodogram"],
	forecast_next_sleep: ["compare_methods"],
	get_latest_sleep: [],
};

function checkArgs(tool: string, raw: unknown): Json {
	if (raw === undefined) return {};
	if (typeof raw !== "object" || raw === null || Array.isArray(raw))
		throw new InputError(`Arguments for ${tool} must be an object`, {
			hint: `Pass arguments as a JSON object using only: ${TOOL_ARGS[tool]!.join(", ") || "no arguments"}.`,
		});
	const allowed = TOOL_ARGS[tool]!;
	for (const key of Object.keys(raw)) {
		if (allowed.includes(key)) continue;
		if (!allowed.length)
			throw new InputError(`Unknown argument "${key}" for ${tool}. This tool takes no arguments.`, {
				parameter: key,
				hint: `Call ${tool} with {} or no arguments; remove "${key}".`,
			});
		const near = closest(key, allowed);
		throw new InputError(
			`Unknown argument "${key}" for ${tool}. Allowed arguments: ${allowed.join(", ")}.`,
			{
				parameter: key,
				hint: near
					? `Did you mean "${near}"? Use only: ${allowed.join(", ")}.`
					: `Remove "${key}"; use only: ${allowed.join(", ")}.`,
			},
		);
	}
	return raw as Json;
}

function callTool(name: string, raw: unknown, data: Data | null): Json {
	const args = checkArgs(name, raw);
	switch (name) {
		case "get_latest_sleep":
			return latest(data);
		case "get_sleep_overview":
			return getOverview(data);
		case "find_sleeps": {
			if (args.at !== undefined) {
				for (const key of Object.keys(args))
					if (key !== "at")
						throw new InputError(`at cannot be combined with "${key}"`, {
							parameter: key,
							hint: "Call find_sleeps with at alone, or remove at to list sleeps.",
						});
				if (typeof args.at !== "string")
					throw new InputError("at must be an ISO 8601 time with an offset", {
						parameter: "at",
						hint: 'Pass at as a string like "2026-12-21T23:00:00+09:00".',
					});
				return getAt(data, args.at);
			}
			return getSleeps(data, {
				from: args.from as string | undefined,
				to: args.to as string | undefined,
				minMinutes: args.minMinutes as number | undefined,
				maxMinutes: args.maxMinutes as number | undefined,
				estimated: boolParam("estimated", args.estimated),
				sort: args.sort as string | undefined,
				limit: args.limit as number | undefined,
			});
		}
		case "list_sleep_days":
			return listDays(
				data,
				args.from as string | undefined,
				args.to as string | undefined,
				args.limit === undefined ? 60 : (args.limit as number),
			);
		case "get_sleep_stats":
			return getStats(data, {
				days: args.days as number | undefined,
				from: args.from as string | undefined,
				to: args.to as string | undefined,
				compare: args.compare as string | undefined,
			});
		case "get_sleep_rhythm":
			return getRhythm(
				data,
				args.days === undefined ? 30 : (args.days as number),
				boolParam("include_periodogram", args.include_periodogram) ?? false,
			);
		case "forecast_next_sleep":
			return getForecastTool(data, boolParam("compare_methods", args.compare_methods) ?? false);
		default:
			throw new InputError(`Unknown tool: ${name}`, { hint: "Call tools/list to see the tools." });
	}
}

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
					"Read-only sleep records, updated daily at 0:00 JST. Start with get_sleep_overview. An ongoing sleep is not listed until it ends.",
			});
		case "ping":
			return result(id, {});
		case "tools/list":
			return result(id, { tools });
		case "tools/call": {
			const name = typeof params.name === "string" ? params.name : "";
			if (!Object.hasOwn(TOOL_ARGS, name))
				return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
			try {
				const value = callTool(name, params.arguments, data);
				return result(id, {
					content: [{ type: "text", text: JSON.stringify(value) }],
					structuredContent: value,
				});
			} catch (e) {
				if (!(e instanceof InputError)) throw e;
				const problem = {
					detail: e.message,
					...(e.parameter ? { parameter: e.parameter } : {}),
					...(e.hint ? { hint: e.hint } : {}),
				};
				return result(id, {
					content: [{ type: "text", text: JSON.stringify(problem) }],
					isError: true,
				});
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
