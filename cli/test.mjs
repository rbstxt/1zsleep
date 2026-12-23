import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("1zsleep.mjs", import.meta.url));
const sleep = {
	start: "2026-01-01T23:30:00+09:00",
	end: "2026-01-02T07:35:00+09:00",
	minutes: 485,
	awakeBefore: null,
	estimated: true,
};
const server = createServer((req, res) => {
	const missing = req.url === "/api/days/2026-01-09";
	res.statusCode = missing ? 404 : 200;
	if (missing) res.end(JSON.stringify({ error: { message: "No record" } }));
	else if (req.url.startsWith("/sleep.csv")) res.end("date,start\r\n");
	else res.end(JSON.stringify({ url: req.url, sleep }));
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

void test("requests the right URL", async () => {
	const urls = [
		[["latest"], "/api/latest"],
		[["day", "2026-01-02"], "/api/days/2026-01-02"],
		[
			["days", "--from", "2026-01-01", "--to", "2026-01-02"],
			"/api/days?from=2026-01-01&to=2026-01-02",
		],
		[["stats", "--days", "30"], "/api/stats?days=30"],
		[["rhythm", "--days", "60"], "/api/rhythm?days=60"],
		[["forecast"], "/api/forecast"],
	];
	for (const [args, url] of urls) {
		const { out } = await run.apply(null, args);
		assert.equal(JSON.parse(out).url, url);
	}
	assert.equal((await run("csv")).out, "date,start\r\n");
});

void test("prints short text", async () => {
	assert.equal(
		(await run("latest", "--text")).out,
		"2026-01-01 23:30 - 2026-01-02 07:35  8h05m  (estimated)\n",
	);
});

void test("exits 2 on wrong usage and 1 on a failed request", async () => {
	const wrong = [
		[],
		["x"],
		["toString"],
		["day"],
		["day", "2026-02-30"],
		["latest", "--days", "3"],
		["stats", "--days", "0"],
		["days", "--from", "2026-01-03", "--to", "2026-01-01"],
		["latest", "--nope"],
	];
	for (const args of wrong) {
		const r = await run(...args);
		assert.equal(r.code, 2, args.join(" "));
		assert.ok(JSON.parse(r.err).error);
		assert.equal(r.out, "");
	}
	const missing = await run("day", "2026-01-09");
	assert.equal(missing.code, 1);
	assert.equal(JSON.parse(missing.err).error, "No record");
});
