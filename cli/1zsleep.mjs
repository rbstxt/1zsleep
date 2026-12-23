#!/usr/bin/env node
// sleep.1zworks.com の記録を読む CLI。依存なし。結果は標準出力に JSON、エラーは標準エラーに JSON
import { parseArgs } from "node:util";

const BASE = (process.env.SLEEP_URL || "https://sleep.1zworks.com").replace(/\/$/, "");
const HELP = `1zsleep: read sleep records from sleep.1zworks.com

Usage: 1zsleep <command> [options]

Commands:
  overview                       Start here: last sleep, averages, change, rhythm, forecast, notes
  latest                         Last finished sleep only
  day <YYYY-MM-DD>               One day
  days [--from D] [--to D] [--limit N]
                                 Days in a range, newest first (limit 1-366, default 60)
  sleeps [options]               Individual sleeps: --from D --to D --min-minutes N --max-minutes N
                                 --estimated true|false --sort start|-start|minutes|-minutes
                                 --limit N (1-100, default 20)
  at <ISO time>                  Asleep or awake at a time, e.g. 2026-12-21T23:00:00+09:00 (offset required)
  stats [--days N | --from D --to D] [--compare previous]
                                 Averages (days 1-365, default 7)
  rhythm [--days N] [--include periodogram]
                                 Period, drift, regularity and more (default 30)
  forecast [--methods | --history]
                                 Next sleep; --methods compares methods, --history shows past guesses
  csv [--from D] [--to D]        Same range as CSV (always complete)
  health                         Whether the data is current

Options:
  --fields a,b.c   Keep only these JSON fields (dotted paths, arrays are mapped)
  --text           Short text instead of JSON (every command except csv)
  -h, --help       Show this help

Times are JST, lengths are minutes. A day is the date of waking, 18:00 to 18:00.
Exit codes: 0 ok, 1 request failed, 2 wrong usage.
`;

class Usage extends Error {
	constructor(message, hint) {
		super(message);
		this.hint = hint;
	}
}
class RequestError extends Error {
	constructor(problem) {
		super(problem.detail);
		this.problem = problem;
	}
}

const COMMANDS = {
	overview: [],
	latest: [],
	day: [],
	days: ["from", "to", "limit"],
	sleeps: ["from", "to", "min-minutes", "max-minutes", "estimated", "sort", "limit"],
	at: [],
	stats: ["days", "from", "to", "compare"],
	rhythm: ["days", "include"],
	forecast: ["methods", "history"],
	csv: ["from", "to"],
	health: [],
};
const COMMAND_NAMES = Object.keys(COMMANDS);
const OPTION_NAMES = [
	"from",
	"to",
	"days",
	"limit",
	"min-minutes",
	"max-minutes",
	"estimated",
	"sort",
	"compare",
	"include",
	"methods",
	"history",
	"fields",
	"text",
	"help",
];
const OPTIONS = {
	from: { type: "string" },
	to: { type: "string" },
	days: { type: "string" },
	limit: { type: "string" },
	"min-minutes": { type: "string" },
	"max-minutes": { type: "string" },
	estimated: { type: "string" },
	sort: { type: "string" },
	compare: { type: "string" },
	include: { type: "string" },
	methods: { type: "boolean" },
	history: { type: "boolean" },
	fields: { type: "string" },
	text: { type: "boolean" },
	help: { type: "boolean", short: "h" },
};
const QUERY_NAME = {
	from: "from",
	to: "to",
	days: "days",
	limit: "limit",
	"min-minutes": "minMinutes",
	"max-minutes": "maxMinutes",
	estimated: "estimated",
	sort: "sort",
	compare: "compare",
	include: "include",
};
const SORTS = ["start", "-start", "minutes", "-minutes"];

const distance = (a, b) => {
	const row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		let prev = row[0];
		row[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const keep = row[j];
			row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
			prev = keep;
		}
	}
	return row[b.length];
};
const closest = (input, options) => {
	let best = null;
	let score = Infinity;
	for (const option of options) {
		const d = distance(input, option);
		if (d < score) {
			score = d;
			best = option;
		}
	}
	return best;
};
const isDate = (s) =>
	/^\d{4}-\d{2}-\d{2}$/.test(s) &&
	!Number.isNaN(Date.parse(s)) &&
	new Date(s).toISOString().startsWith(s);
const hm = (m) =>
	m === null || m === undefined
		? "-"
		: `${m < 0 ? "-" : ""}${Math.floor(Math.abs(m) / 60)}h${String(Math.abs(m) % 60).padStart(2, "0")}m`;
const span = (s) =>
	`${s.start.slice(0, 16).replace("T", " ")} - ${s.end.slice(0, 16).replace("T", " ")}  ${hm(s.minutes)}${s.estimated ? "  (estimated)" : ""}`;
const dayText = (d) =>
	d.sleeps.length ? d.sleeps.map((s) => `${d.date}  ${span(s)}`).join("\n") : `${d.date}  none`;

// ---- --fields ----

function parseFields(raw) {
	const paths = raw
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	if (!paths.length)
		throw new Usage(
			"--fields needs at least one field",
			"For example: --fields updatedAt,sleep.minutes",
		);
	return paths.map((p) => {
		const parts = p.split(".");
		if (parts.some((s) => !/^[A-Za-z0-9_-]+$/.test(s)))
			throw new Usage(
				`Not a field path: ${p}`,
				"Use names separated by dots, e.g. --fields days.date,days.minutes",
			);
		return parts;
	});
}
const OMIT = Symbol("omit");
function put(value, path) {
	if (!path.length) return value;
	if (Array.isArray(value)) return value.map((v) => put(v, path));
	if (value && typeof value === "object") {
		const [head, ...rest] = path;
		if (!Object.hasOwn(value, head)) return OMIT;
		const child = put(value[head], rest);
		return child === OMIT ? OMIT : { [head]: child };
	}
	return OMIT;
}
function merge(a, b) {
	if (a === OMIT) return b;
	if (b === OMIT) return a;
	if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => merge(v, b[i]));
	if (a && b && typeof a === "object" && typeof b === "object") {
		const out = { ...a };
		for (const k of Object.keys(b)) out[k] = Object.hasOwn(out, k) ? merge(out[k], b[k]) : b[k];
		return out;
	}
	return a;
}
function select(data, paths) {
	let out = OMIT;
	for (const p of paths) out = merge(out, put(data, p));
	return out === OMIT ? {} : out;
}

// ---- --text ----

function text(command, data, variant) {
	if (command === "latest") return data.sleep ? span(data.sleep) : "none";
	if (command === "day") return dayText(data);
	if (command === "days") return data.days.map(dayText).join("\n") || "none";
	if (command === "sleeps")
		return data.sleeps.length
			? data.sleeps.map((s) => `${s.date}  ${span(s)}`).join("\n")
			: `none (total ${data.total})`;
	if (command === "at") {
		const sl = (s) => (s ? span(s) : "-");
		return [
			`time       ${data.time}`,
			`state      ${data.state}`,
			`sleep      ${sl(data.sleep)}`,
			`previous   ${sl(data.previous)}`,
			`next       ${sl(data.next)}`,
		].join("\n");
	}
	if (command === "overview") {
		const a7 = data.averages.days7;
		const a30 = data.averages.days30;
		const f = data.forecast;
		const lines = [
			`last sleep ${data.lastSleep ? span(data.lastSleep) : "none"}`,
			`7 days     ${hm(a7.minutes)} avg, ${a7.sleepCount} sleeps, bedtime ${a7.bedtime ?? "-"}, wake ${a7.wakeTime ?? "-"}`,
			`30 days    ${hm(a30.minutes)} avg, ${a30.sleepCount} sleeps, bedtime ${a30.bedtime ?? "-"}, wake ${a30.wakeTime ?? "-"}`,
			f
				? `forecast   ${f.bedtime.slice(0, 16).replace("T", " ")} - ${f.wakeTime.slice(11, 16)}  ${hm(f.minutes)}  error ${hm(f.backtest.bedtimeErrorMinutes)}`
				: "forecast   none",
		];
		if (data.rhythm)
			lines.push(
				`rhythm     period ${data.rhythm.periodHours}h, drift ${data.rhythm.driftMinutesPerDay} min/day`,
			);
		for (const note of data.notes) lines.push(`note       ${note}`);
		return lines.join("\n");
	}
	if (command === "rhythm") {
		const r = data.rhythm;
		if (!r) return `range      ${data.days} days, ${data.sleepCount} sleeps\nrhythm     none`;
		return [
			`range      ${data.days} days, ${data.sleepCount} sleeps`,
			`period     ${r.periodHours}h, drift ${r.driftMinutesPerDay} min/day (strength ${r.periodStrength})`,
			`regularity ${r.regularityIndex}, stability ${r.interdailyStability}, variability ${r.intradailyVariability}`,
			`sleep      ${hm(r.meanMinutes)} mean, ${hm(r.sleepMinutesPer24h)} per 24h, debt ${hm(r.sleepDebtMinutes)}`,
			`clock      mid-sleep ${r.midSleepTime}, concentration ${r.bedtimeConcentration} / ${r.wakeTimeConcentration}`,
		].join("\n");
	}
	if (command === "health")
		return `${data.status}  updated ${data.updatedAt ?? "-"}  next ${data.nextUpdateAt ?? "-"}`;
	if (command === "forecast") {
		if (variant.methods)
			return (
				data.methods
					.map(
						(m) =>
							`${m.method === data.adopted ? "*" : " "} ${m.method}  ${m.bedtime.slice(0, 16).replace("T", " ")} - ${m.wakeTime.slice(11, 16)}  ${hm(m.minutes)}  error ${hm(m.backtest.bedtimeErrorMinutes)}`,
					)
					.join("\n") || "none"
			);
		if (variant.history)
			return (
				data.history
					.map(
						(h) =>
							`${h.predicted.slice(0, 16).replace("T", " ")}  predicted, actual ${h.actual.slice(11, 16)}  error ${h.errorMinutes} min${h.withinRange ? "" : "  (out of range)"}`,
					)
					.join("\n") || "none"
			);
		const f = data.forecast;
		if (!f) return "none";
		return [
			`bedtime    ${f.bedtime.slice(0, 16).replace("T", " ")} (${f.bedtimeEarliest.slice(11, 16)} - ${f.bedtimeLatest.slice(11, 16)})`,
			`wake time  ${f.wakeTime.slice(0, 16).replace("T", " ")}`,
			`length     ${hm(f.minutes)} (${hm(f.minutesLow)} - ${hm(f.minutesHigh)})`,
			`error      ${hm(f.backtest.bedtimeErrorMinutes)} mean, ${hm(f.backtest.bedtimeMedianErrorMinutes)} median, range hit ${Math.round(f.backtest.rangeHitRate * 100)}%`,
		].join("\n");
	}
	return [
		`range      ${data.from ?? "-"} - ${data.to ?? "-"} (${data.days} days)`,
		`average    ${hm(data.averageMinutes)}`,
		`median     ${hm(data.medianMinutes)}`,
		`shortest   ${hm(data.shortestMinutes)}`,
		`longest    ${hm(data.longestMinutes)}`,
		`bedtime    ${data.averageBedtime ?? "-"}`,
		`wake time  ${data.averageWakeTime ?? "-"}`,
	].join("\n");
}

// ---- コマンド ----

// parseArgs は "--sort -minutes" をオプションと誤解するので "--sort=-minutes" に直す
function normalize(argv) {
	const out = [];
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		const next = argv[i + 1];
		if (
			next !== undefined &&
			((a === "--sort" && next.startsWith("-") && !next.startsWith("--")) ||
				(/^--(min-minutes|max-minutes|days|limit)$/.test(a) && /^-\d/.test(next)))
		) {
			out.push(`${a}=${next}`);
			i++;
		} else out.push(a);
	}
	return out;
}

function parse(argv) {
	let parsed;
	try {
		parsed = parseArgs({ args: normalize(argv), allowPositionals: true, options: OPTIONS });
	} catch (e) {
		const long = /Unknown option '--([^']+)'/.exec(e.message);
		const short = /Unknown option '(-[^-][^']*)'/.exec(e.message);
		if (long) {
			const near = closest(long[1], OPTION_NAMES);
			throw new Usage(
				`Unknown option: --${long[1]}`,
				near ? `Did you mean --${near}? Run 1zsleep --help` : "Run 1zsleep --help",
			);
		}
		if (short) throw new Usage(`Unknown option: ${short[1]}`, "Run 1zsleep --help");
		throw new Usage(e.message, "Run 1zsleep --help");
	}
	const { values, positionals } = parsed;
	const [command, ...rest] = positionals;
	if (values.help || command === "help") return { help: true };
	if (!command) throw new Usage("Missing command", "Run 1zsleep --help");
	if (!Object.hasOwn(COMMANDS, command)) {
		const near = closest(command, COMMAND_NAMES);
		throw new Usage(
			`Unknown command: ${command}`,
			near ? `Did you mean ${near}? Run 1zsleep --help` : "Run 1zsleep --help",
		);
	}
	const allowed = COMMANDS[command];
	const takesOne = command === "day" || command === "at";
	if (rest.length !== (takesOne ? 1 : 0))
		throw new Usage(
			takesOne
				? `${command} needs one ${command === "day" ? "date" : "time"}`
				: `Unexpected argument: ${rest[0]}`,
			`Run 1zsleep --help to see how to use ${command}`,
		);
	for (const k of OPTION_NAMES) {
		if (k === "fields" || k === "text" || k === "help") continue;
		if (values[k] !== undefined && !allowed.includes(k))
			throw new Usage(
				`--${k} does not work with ${command}`,
				`Run 1zsleep --help to see the options for ${command}`,
			);
	}
	if (values.text && command === "csv") throw new Usage("--text does not work with csv");
	if (values.fields !== undefined && command === "csv")
		throw new Usage("--fields does not work with csv");
	if (values.text && values.fields !== undefined)
		throw new Usage("--fields and --text cannot be used together");
	const fields = values.fields === undefined ? undefined : parseFields(values.fields);
	const variant = { methods: !!values.methods, history: !!values.history };
	if (variant.methods && variant.history)
		throw new Usage(
			"--methods and --history cannot be used together",
			"Use one: --methods compares methods, --history shows past guesses",
		);

	const checkDate = (label, d) => {
		if (!isDate(d))
			throw new Usage(
				`Not a date (YYYY-MM-DD): ${d}`,
				`${label} needs a real date like 2026-12-21`,
			);
	};
	if (command === "day") checkDate("day", rest[0]);
	for (const k of ["from", "to"]) if (values[k] !== undefined) checkDate(`--${k}`, values[k]);
	if (values.from && values.to && values.from > values.to)
		throw new Usage(
			"--from must not be after --to",
			`Swap them: --from ${String(values.to)} --to ${String(values.from)}`,
		);
	const int = (name, raw, min, max) => {
		if (raw === undefined) return;
		const range = max === undefined ? `${min} or more` : `${min}-${max}`;
		if (!/^-?\d+$/.test(raw) || +raw < min || (max !== undefined && +raw > max))
			throw new Usage(
				`--${name} must be an integer ${range}`,
				`Use --${name} with a whole number ${range}`,
			);
	};
	int("days", values.days, 1, 365);
	int("limit", values.limit, 1, command === "sleeps" ? 100 : 366);
	int("min-minutes", values["min-minutes"], 0);
	int("max-minutes", values["max-minutes"], 0);
	if (command === "sleeps") {
		if (
			values["min-minutes"] !== undefined &&
			values["max-minutes"] !== undefined &&
			+values["min-minutes"] > +values["max-minutes"]
		)
			throw new Usage(
				"--min-minutes must not be greater than --max-minutes",
				"Use --min-minutes <= --max-minutes",
			);
		if (
			values.estimated !== undefined &&
			values.estimated !== "true" &&
			values.estimated !== "false"
		)
			throw new Usage(
				"--estimated must be true or false",
				"Use --estimated true or --estimated false",
			);
		if (values.sort !== undefined && !SORTS.includes(values.sort))
			throw new Usage(
				`--sort must be one of: ${SORTS.join(", ")}`,
				"Use --sort -start (newest first), start, minutes or -minutes (longest first)",
			);
	}
	if (command === "stats") {
		if (values.days !== undefined && (values.from !== undefined || values.to !== undefined))
			throw new Usage(
				"Use either --days or --from/--to, not both",
				"For example: --days 7, or --from 2026-12-17 --to 2026-12-23",
			);
		if ((values.from === undefined) !== (values.to === undefined))
			throw new Usage(
				"--from and --to must be used together",
				"Add the missing bound, or use --days N",
			);
		if (values.compare !== undefined && values.compare !== "previous")
			throw new Usage("--compare must be previous", "Omit --compare, or use --compare previous");
	}
	if (command === "rhythm" && values.include !== undefined && values.include !== "periodogram")
		throw new Usage("--include must be periodogram", "Use --include periodogram, or omit it");
	if (command === "at") {
		const t = rest[0];
		const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
		const offset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
		if (local.test(t)) throw new Usage("time must include a UTC offset", `Add +09:00: ${t}+09:00`);
		if (!offset.test(t) || Number.isNaN(Date.parse(t)))
			throw new Usage(
				`Not an ISO 8601 time with offset: ${t}`,
				"Use e.g. 2026-12-21T23:00:00+09:00",
			);
	}

	const params = new URLSearchParams();
	for (const k of allowed) {
		if (QUERY_NAME[k] === undefined || values[k] === undefined) continue;
		params.set(QUERY_NAME[k], values[k]);
	}
	if (command === "at") params.set("time", rest[0]);
	const path = {
		overview: "/api/overview",
		latest: "/api/latest",
		day: `/api/days/${rest[0]}`,
		days: "/api/days",
		sleeps: "/api/sleeps",
		at: "/api/at",
		stats: "/api/stats",
		rhythm: "/api/rhythm",
		forecast: variant.methods
			? "/api/forecast/methods"
			: variant.history
				? "/api/forecast/history"
				: "/api/forecast",
		csv: "/sleep.csv",
		health: "/api/health",
	}[command];
	return {
		command,
		variant,
		text: !!values.text,
		fields,
		url: `${BASE}${path}${params.size ? `?${params}` : ""}`,
	};
}

async function main() {
	const args = parse(process.argv.slice(2));
	if (args.help) return HELP;
	const res = await fetch(args.url, { signal: AbortSignal.timeout(15_000) });
	const body = await res.text();
	if (!res.ok) {
		let p = {};
		try {
			p = JSON.parse(body) ?? {};
		} catch {}
		const detail =
			typeof p.detail === "string"
				? p.detail
				: typeof p.error?.message === "string"
					? p.error.message
					: `HTTP ${res.status}`;
		throw new RequestError({
			detail,
			status: typeof p.status === "number" ? p.status : res.status,
			...(typeof p.code === "string" ? { code: p.code } : {}),
			...(typeof p.parameter === "string" ? { parameter: p.parameter } : {}),
			...(typeof p.hint === "string" ? { hint: p.hint } : {}),
		});
	}
	if (args.command === "csv") return body;
	const data = JSON.parse(body);
	const out = args.fields ? select(data, args.fields) : data;
	return `${args.text ? text(args.command, data, args.variant) : JSON.stringify(out, null, 2)}\n`;
}

try {
	process.stdout.write(await main());
} catch (e) {
	if (e instanceof Usage) {
		process.stderr.write(
			`${JSON.stringify({ error: e.message, hint: e.hint ?? "Run 1zsleep --help" })}\n`,
		);
		process.exitCode = 2;
	} else if (e instanceof RequestError) {
		process.stderr.write(`${JSON.stringify(e.problem)}\n`);
		process.exitCode = 1;
	} else {
		process.stderr.write(`${JSON.stringify({ error: e.message })}\n`);
		process.exitCode = 1;
	}
}
