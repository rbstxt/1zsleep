#!/usr/bin/env node
// sleep.1zworks.com の記録を読む CLI。依存なし。結果は標準出力に JSON、エラーは標準エラーに JSON
import { parseArgs } from "node:util";

const BASE = (process.env.SLEEP_URL || "https://sleep.1zworks.com").replace(/\/$/, "");
const HELP = `1zsleep: read sleep records from sleep.1zworks.com

Usage: 1zsleep <command> [options]

Commands:
  latest                         Last finished sleep
  day <YYYY-MM-DD>               One day
  days [--from D] [--to D]       Every day in a range, newest first
  stats [--days N]               Averages over the last N days (1-365, default 7)
  rhythm [--days N]              Period, drift, regularity, entropy, debt and more (default 30)
  forecast                       Next sleep, with a range and the past average error
  csv [--from D] [--to D]        Same range as CSV
  health                         Whether the data is current

Options:
  --text        Short text instead of JSON (latest, day, days, stats)
  -h, --help    Show this help

Times are JST, lengths are minutes. A day is the date of waking, 18:00 to 18:00.
Exit codes: 0 ok, 1 request failed, 2 wrong usage.
`;

class Usage extends Error {}
const COMMANDS = {
	latest: [],
	day: [],
	days: ["from", "to"],
	stats: ["days"],
	rhythm: ["days"],
	forecast: [],
	csv: ["from", "to"],
	health: [],
};
const TEXT = ["latest", "day", "days", "stats"];

const isDate = (s) =>
	/^\d{4}-\d{2}-\d{2}$/.test(s) &&
	!Number.isNaN(Date.parse(s)) &&
	new Date(s).toISOString().startsWith(s);
const hm = (m) => (m === null ? "-" : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`);
const span = (s) =>
	`${s.start.slice(0, 16).replace("T", " ")} - ${s.end.slice(0, 16).replace("T", " ")}  ${hm(s.minutes)}${s.estimated ? "  (estimated)" : ""}`;
const dayText = (d) =>
	d.sleeps.length ? d.sleeps.map((s) => `${d.date}  ${span(s)}`).join("\n") : `${d.date}  none`;

function text(command, data) {
	if (command === "latest") return data.sleep ? span(data.sleep) : "none";
	if (command === "day") return dayText(data);
	if (command === "days") return data.days.map(dayText).join("\n") || "none";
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

function parse(argv) {
	let parsed;
	try {
		parsed = parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				from: { type: "string" },
				to: { type: "string" },
				days: { type: "string" },
				text: { type: "boolean" },
				help: { type: "boolean", short: "h" },
			},
		});
	} catch (e) {
		throw new Usage(e.message);
	}
	const { values, positionals } = parsed;
	const [command, ...rest] = positionals;
	if (values.help || command === "help") return { help: true };
	if (!command) throw new Usage("Missing command");
	if (!Object.hasOwn(COMMANDS, command)) throw new Usage(`Unknown command: ${command}`);
	if (rest.length !== (command === "day" ? 1 : 0))
		throw new Usage(command === "day" ? "day needs one date" : `Unexpected argument: ${rest[0]}`);
	for (const k of ["from", "to", "days"])
		if (values[k] !== undefined && !COMMANDS[command].includes(k))
			throw new Usage(`--${k} does not work with ${command}`);
	if (values.text && !TEXT.includes(command))
		throw new Usage(`--text does not work with ${command}`);
	for (const d of [values.from, values.to, rest[0]])
		if (d !== undefined && !isDate(d)) throw new Usage(`Not a date (YYYY-MM-DD): ${d}`);
	if (values.from && values.to && values.from > values.to)
		throw new Usage("--from must not be after --to");
	if (
		values.days !== undefined &&
		!(/^\d+$/.test(values.days) && +values.days >= 1 && +values.days <= 365)
	)
		throw new Usage("--days must be 1-365");

	const query = new URLSearchParams(
		COMMANDS[command].filter((k) => values[k] !== undefined).map((k) => [k, values[k]]),
	);
	const path = {
		latest: "/api/latest",
		day: `/api/days/${rest[0]}`,
		days: "/api/days",
		stats: "/api/stats",
		rhythm: "/api/rhythm",
		forecast: "/api/forecast",
		csv: "/sleep.csv",
		health: "/api/health",
	}[command];
	return { command, text: values.text, url: `${BASE}${path}${query.size ? `?${query}` : ""}` };
}

async function main() {
	const args = parse(process.argv.slice(2));
	if (args.help) return HELP;
	const res = await fetch(args.url, { signal: AbortSignal.timeout(15_000) });
	const body = await res.text();
	if (!res.ok) {
		let message = `HTTP ${res.status}`;
		try {
			const { error } = JSON.parse(body);
			message = error?.message ?? message;
		} catch {}
		throw new Error(message);
	}
	if (args.command === "csv") return body;
	const data = JSON.parse(body);
	return `${args.text ? text(args.command, data) : JSON.stringify(data, null, 2)}\n`;
}

try {
	process.stdout.write(await main());
} catch (e) {
	const usage = e instanceof Usage;
	const message = e.cause?.message ? `${e.message}: ${e.cause.message}` : e.message;
	const hint = usage ? { hint: "Run 1zsleep --help" } : {};
	process.stderr.write(`${JSON.stringify({ error: message, ...hint })}\n`);
	process.exitCode = usage ? 2 : 1;
}
