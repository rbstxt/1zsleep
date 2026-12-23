import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("1zsleep.mjs", import.meta.url));
const AT = "2026-01-02T03:00:00+09:00";
const sleep = {
	start: "2026-01-01T23:30:00+09:00",
	end: "2026-01-02T07:35:00+09:00",
	minutes: 485,
	awakeBefore: null,
	estimated: true,
};
const dated = { date: "2026-01-02", ...sleep };
const updatedAt = "2026-01-02T00:00:00.000Z";
const nextUpdateAt = "2026-01-02T15:00:00.000Z";
const forecast = {
	bedtime: "2026-01-02T23:40:00+09:00",
	bedtimeEarliest: "2026-01-02T23:00:00+09:00",
	bedtimeLatest: "2026-01-03T00:30:00+09:00",
	wakeTime: "2026-01-03T07:50:00+09:00",
	minutes: 490,
	minutesLow: 440,
	minutesHigh: 540,
	backtest: {
		count: 7,
		bedtimeErrorMinutes: 31,
		bedtimeMedianErrorMinutes: 25,
		plainMedianErrorMinutes: 44,
		minutesError: 20,
		rangeHitRate: 0.8,
	},
};
const rhythm = {
	periodHours: 24.1,
	driftMinutesPerDay: 6,
	periodStrength: 1.3,
	regularityIndex: 72,
	interdailyStability: 0.6,
	intradailyVariability: 0.4,
	bedtimeConcentration: 0.71,
	wakeTimeConcentration: 0.66,
	midSleepTime: "03:30",
	midSleepConcentration: 0.8,
	hourEntropyBits: 3.1,
	asleepShare: 0.33,
	sleepMinutesPer24h: 480,
	sleepDebtMinutes: 0,
	meanMinutes: 480,
	standardDeviationMinutes: 30,
	coefficientOfVariation: 0.06,
	interquartileRangeMinutes: 40,
	skewness: 0.1,
	lag1Autocorrelation: 0.2,
	trendMinutesPerDay: 0.5,
	awakeToSleepCorrelation: -0.1,
	sleepMinutesPerAwakeHour: 4,
	sleepToAwakeCorrelation: 0.1,
	weekendShiftMinutes: 20,
};
const days = [
	{ date: "2026-01-02", minutes: 485, sleeps: [sleep] },
	{ date: "2026-01-01", minutes: 0, sleeps: [] },
];
const fixtures = {
	"/api/latest": { updatedAt, nextUpdateAt, sleep },
	"/api/days/2026-01-02": {
		updatedAt,
		nextUpdateAt,
		date: "2026-01-02",
		minutes: 485,
		sleeps: [sleep],
	},
	"/api/overview": {
		updatedAt,
		nextUpdateAt,
		lastSleep: sleep,
		averages: {
			days7: { minutes: 480, bedtime: "23:30", wakeTime: "07:30", sleepCount: 7 },
			days30: { minutes: 470, bedtime: "23:45", wakeTime: "07:40", sleepCount: 28 },
		},
		change: null,
		rhythm: {
			periodHours: 24.1,
			driftMinutesPerDay: 6,
			periodStrength: 1.3,
			bedtimeConcentration: 0.71,
			wakeTimeConcentration: 0.66,
		},
		forecast,
		notes: ["Data is stale."],
	},
	"/api/days": {
		updatedAt,
		nextUpdateAt,
		days,
		hasMore: false,
		next: null,
		nested: { x: 1, y: 2 },
	},
	"/api/stats": {
		updatedAt,
		nextUpdateAt,
		days: 7,
		from: "2025-12-27",
		to: "2026-01-02",
		sleepCount: 7,
		totalMinutes: 3360,
		averageMinutes: 480,
		medianMinutes: 485,
		shortestMinutes: 300,
		longestMinutes: 550,
		averageBedtime: "23:30",
		bedtimeDeviationMinutes: 40,
		averageWakeTime: "07:30",
		wakeTimeDeviationMinutes: 30,
		averageAwakeMinutes: 900,
		longestAwakeMinutes: 1000,
		asleepByHour: [],
		averageByWeekday: [],
	},
	"/api/rhythm": { updatedAt, nextUpdateAt, days: 30, sleepCount: 28, rhythm },
	"/api/forecast": { updatedAt, nextUpdateAt, forecast },
	"/api/forecast/methods": {
		updatedAt,
		nextUpdateAt,
		adopted: "two-process",
		methods: [
			{ method: "two-process", ...forecast, backtest: { ...forecast.backtest } },
			{
				method: "median",
				...forecast,
				backtest: { ...forecast.backtest, bedtimeErrorMinutes: 44, rangeHitRate: 0.7 },
			},
		],
	},
	"/api/forecast/history": {
		updatedAt,
		nextUpdateAt,
		method: "two-process",
		history: [
			{
				predicted: "2026-01-01T23:40:00+09:00",
				actual: "2026-01-02T23:30:00+09:00",
				errorMinutes: -10,
				withinRange: true,
			},
		],
	},
	"/api/sleeps": { updatedAt, nextUpdateAt, total: 1, sleeps: [dated] },
	"/api/at": {
		updatedAt,
		nextUpdateAt,
		time: AT,
		state: "asleep",
		sleep: dated,
		previous: null,
		next: null,
	},
	"/api/health": { status: "ok", updatedAt, nextUpdateAt },
};
const problems = {
	"/api/days/2026-01-09": {
		status: 404,
		body: {
			type: "https://sleep.1zworks.com/docs#errors",
			title: "Not Found",
			status: 404,
			detail: "No record for 2026-01-09",
			code: "not_found",
			parameter: "date",
			hint: "Recorded days are 2026-01-02 to 2026-01-02. Nearest recorded day: /api/days/2026-01-02",
		},
	},
	"/api/days/2026-01-08": {
		status: 400,
		body: {
			type: "https://sleep.1zworks.com/docs#errors",
			title: "Bad Request",
			status: 400,
			detail: "Bad request detail",
			code: "invalid_parameter",
			parameter: "time",
			hint: "Bad request hint",
		},
	},
};
const server = createServer((req, res) => {
	const url = req.url ?? "";
	const path = url.split("?")[0];
	const problem = problems[path];
	if (problem) {
		res.statusCode = problem.status;
		res.setHeader("content-type", "application/problem+json; charset=utf-8");
		res.end(JSON.stringify(problem.body));
	} else if (path === "/sleep.csv") {
		res.end("date,start\r\n");
	} else {
		res.setHeader("content-type", "application/json; charset=utf-8");
		res.end(JSON.stringify({ ...(fixtures[path] ?? { sleep }), url }));
	}
});
before(() => new Promise((ok) => server.listen(0, "127.0.0.1", ok)));
after(() => server.close());

const run = (...args) =>
	new Promise((ok) => {
		const env = { ...process.env, SLEEP_URL: `http://127.0.0.1:${server.address().port}` };
		execFile(process.execPath, [CLI, ...args], { env }, (e, out, err) =>
			ok({ code: e?.code ?? 0, out, err }),
		);
	});

void test("requests the right URL for every command and option", async () => {
	/** @type {[string[], string][]} */
	const urls = [
		[["overview"], "/api/overview"],
		[["latest"], "/api/latest"],
		[["day", "2026-01-02"], "/api/days/2026-01-02"],
		[
			["days", "--from", "2026-01-01", "--to", "2026-01-02"],
			"/api/days?from=2026-01-01&to=2026-01-02",
		],
		[["days", "--limit", "3"], "/api/days?limit=3"],
		[["sleeps"], "/api/sleeps"],
		[
			[
				"sleeps",
				"--sort",
				"-minutes",
				"--limit",
				"1",
				"--estimated",
				"true",
				"--min-minutes",
				"360",
				"--max-minutes",
				"500",
				"--from",
				"2026-01-01",
				"--to",
				"2026-01-02",
			],
			"/api/sleeps?from=2026-01-01&to=2026-01-02&minMinutes=360&maxMinutes=500&estimated=true&sort=-minutes&limit=1",
		],
		[["at", AT], "/api/at?time=2026-01-02T03%3A00%3A00%2B09%3A00"],
		[["stats", "--days", "30"], "/api/stats?days=30"],
		[
			["stats", "--from", "2026-01-01", "--to", "2026-01-07", "--compare", "previous"],
			"/api/stats?from=2026-01-01&to=2026-01-07&compare=previous",
		],
		[["rhythm", "--days", "60"], "/api/rhythm?days=60"],
		[["rhythm", "--include", "periodogram"], "/api/rhythm?include=periodogram"],
		[["forecast"], "/api/forecast"],
		[["forecast", "--methods"], "/api/forecast/methods"],
		[["forecast", "--history"], "/api/forecast/history"],
		[["health"], "/api/health"],
	];
	for (const [args, url] of urls) {
		const { out, code } = await run(...args);
		assert.equal(code, 0, args.join(" "));
		assert.equal(JSON.parse(out).url, url, args.join(" "));
	}
	assert.equal((await run("csv")).out, "date,start\r\n");
	assert.equal((await run("csv", "--from", "2026-01-01")).out, "date,start\r\n");
});

void test("prints short text for every JSON command", async () => {
	assert.equal(
		(await run("latest", "--text")).out,
		"2026-01-01 23:30 - 2026-01-02 07:35  8h05m  (estimated)\n",
	);
	const overview = (await run("overview", "--text")).out;
	assert.match(overview, /last sleep/);
	assert.match(overview, /7 days/);
	assert.match(overview, /Data is stale\./);
	assert.match((await run("at", AT, "--text")).out, /asleep/);
	assert.match((await run("health", "--text")).out, /ok/);
	assert.match((await run("sleeps", "--text")).out, /2026-01-02/);
	assert.match((await run("rhythm", "--text")).out, /period/);
	assert.match((await run("forecast", "--text")).out, /bedtime/);
	assert.match((await run("forecast", "--methods", "--text")).out, /two-process/);
	assert.match((await run("forecast", "--history", "--text")).out, /predicted/);
	assert.match((await run("stats", "--text")).out, /average/);
	assert.match((await run("day", "2026-01-02", "--text")).out, /2026-01-02/);
	for (const args of [
		["overview"],
		["latest"],
		["day", "2026-01-02"],
		["days"],
		["sleeps"],
		["at", AT],
		["stats"],
		["rhythm"],
		["forecast"],
		["forecast", "--methods"],
		["forecast", "--history"],
		["health"],
	]) {
		const r = await run(...args, "--text");
		assert.equal(r.code, 0, args.join(" "));
		assert.equal(r.err, "", args.join(" "));
		assert.ok(r.out.trim().length > 0, args.join(" "));
		assert.ok(!r.out.trimStart().startsWith("{"), args.join(" "));
	}
});

void test("selects fields with --fields, including dotted paths and arrays", async () => {
	const pick = async (...args) => JSON.parse((await run(...args)).out);
	assert.deepEqual(await pick("days", "--fields", "updatedAt,days.date,days.minutes,nested.x"), {
		updatedAt,
		days: [
			{ date: "2026-01-02", minutes: 485 },
			{ date: "2026-01-01", minutes: 0 },
		],
		nested: { x: 1 },
	});
	assert.deepEqual(await pick("days", "--fields", "days.date"), {
		days: [{ date: "2026-01-02" }, { date: "2026-01-01" }],
	});
	assert.deepEqual(await pick("days", "--fields", "days.sleeps.minutes"), {
		days: [{ sleeps: [{ minutes: 485 }] }, { sleeps: [] }],
	});
	assert.deepEqual(await pick("latest", "--fields", "sleep.minutes,sleep.start"), {
		sleep: { minutes: 485, start: sleep.start },
	});
	assert.deepEqual(await pick("day", "2026-01-02", "--fields", "date,sleeps.minutes"), {
		date: "2026-01-02",
		sleeps: [{ minutes: 485 }],
	});
	assert.deepEqual(await pick("overview", "--fields", "averages.days7.minutes,notes"), {
		averages: { days7: { minutes: 480 } },
		notes: ["Data is stale."],
	});
	assert.deepEqual(await pick("days", "--fields", "nope.missing"), {});
	for (const args of [
		["latest", "--fields", "sleep..minutes"],
		["latest", "--fields", ""],
		["latest", "--fields", "sleep.minutes", "--text"],
		["csv", "--fields", "date"],
	]) {
		const r = await run(...args);
		assert.equal(r.code, 2, args.join(" "));
		assert.equal(r.out, "");
		assert.ok(JSON.parse(r.err).error);
	}
});

void test("exits 2 on wrong usage and 1 on a failed request", async () => {
	const wrong = [
		[],
		["x"],
		["toString"],
		["day"],
		["day", "2026-02-30"],
		["day", "2026-01-02", "extra"],
		["at"],
		["at", "2026-01-02T03:00:00"],
		["at", "not-a-time"],
		["overview", "--from", "2026-01-01"],
		["latest", "--days", "3"],
		["stats", "--days", "0"],
		["stats", "--days", "366"],
		["stats", "--days", "7", "--from", "2026-01-01", "--to", "2026-01-02"],
		["stats", "--from", "2026-01-01"],
		["stats", "--from", "2026-01-03", "--to", "2026-01-01"],
		["stats", "--compare", "next"],
		["days", "--from", "2026-01-03", "--to", "2026-01-01"],
		["days", "--limit", "367"],
		["sleeps", "--limit", "0"],
		["sleeps", "--limit", "101"],
		["sleeps", "--min-minutes", "500", "--max-minutes", "400"],
		["sleeps", "--sort", "newest"],
		["sleeps", "--estimated", "yes"],
		["rhythm", "--days", "0"],
		["rhythm", "--include", "all"],
		["forecast", "--methods", "--history"],
		["latest", "--nope"],
		["csv", "--text"],
	];
	for (const args of wrong) {
		const r = await run(...args);
		assert.equal(r.code, 2, args.join(" "));
		assert.ok(JSON.parse(r.err).error, args.join(" "));
		assert.equal(r.out, "");
	}
	const missing = await run("day", "2026-01-09");
	assert.equal(missing.code, 1);
	assert.equal(missing.out, "");
	const problem = JSON.parse(missing.err);
	assert.equal(problem.detail, "No record for 2026-01-09");
	assert.equal(problem.status, 404);
	assert.equal(problem.code, "not_found");
	assert.equal(problem.parameter, "date");
	assert.match(problem.hint, /2026-01-02/);
	const badRequest = await run("day", "2026-01-08");
	assert.equal(badRequest.code, 1);
	const p2 = JSON.parse(badRequest.err);
	assert.equal(p2.detail, "Bad request detail");
	assert.equal(p2.hint, "Bad request hint");
	assert.equal(p2.status, 400);
	assert.equal(p2.code, "invalid_parameter");
	assert.equal(p2.parameter, "time");
});

void test("suggests the closest command or option", async () => {
	const command = await run("statsx", "--days", "7");
	assert.equal(command.code, 2);
	assert.match(JSON.parse(command.err).error, /Unknown command: statsx/);
	assert.match(JSON.parse(command.err).hint, /stats/);
	const overview = await run("overviw");
	assert.equal(overview.code, 2);
	assert.match(JSON.parse(overview.err).hint, /overview/);
	const option = await run("latest", "--dayz", "3");
	assert.equal(option.code, 2);
	assert.match(JSON.parse(option.err).error, /Unknown option: --dayz/);
	assert.match(JSON.parse(option.err).hint, /--days/);
	const option2 = await run("sleeps", "--sortt", "start");
	assert.equal(option2.code, 2);
	assert.match(JSON.parse(option2.err).hint, /--sort/);
	const noOffset = await run("at", "2026-01-02T03:00:00");
	assert.equal(noOffset.code, 2);
	assert.match(JSON.parse(noOffset.err).hint, /2026-01-02T03:00:00\+09:00/);
});
