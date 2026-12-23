import { env, exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { addLights, publish, type Sleep } from "../src/data.ts";
import { ADOPTED, forecast, forecastAll, METHOD_IDS } from "../src/forecast.ts";
import { rhythm } from "../src/rhythm.ts";

const H = 3_600_000;
const T0 = Date.parse("2026-01-01T15:00:00Z"); // JST 0:00
/** 周期 p 時間ごとに len 時間眠る人 */
const regular = (n: number, p: number, len = 8): Sleep[] =>
	Array.from({ length: n }, (_, i) => ({
		start: new Date(T0 + i * p * H).toISOString(),
		end: new Date(T0 + (i * p + len) * H).toISOString(),
	}));

it("finds a perfect 24-hour rhythm", () => {
	const r = rhythm(regular(30, 24))!;
	expect(r).toMatchObject({
		periodHours: 24,
		driftMinutesPerDay: 0,
		regularityIndex: 100,
		bedtimeConcentration: 1,
		midSleepTime: "04:00",
		hourEntropyBits: 3,
		standardDeviationMinutes: 0,
		weekendShiftMinutes: 0,
	});
	expect(r.interdailyStability).toBeCloseTo(1, 1);
});

it("finds a drifting rhythm, and ignores too little data", () => {
	const r = rhythm(regular(40, 25.5))!;
	expect(r.periodHours).toBeCloseTo(25.5, 1);
	expect(Math.abs(r.driftMinutesPerDay - 90)).toBeLessThanOrEqual(3);
	expect(r.bedtimeConcentration).toBeLessThan(0.2);
	expect(rhythm(regular(9, 24))).toBeNull();
	expect(forecast(regular(15, 24))).toBeNull();
});

const near = (iso: string, expected: number, hours: number) =>
	expect(Math.abs(Date.parse(iso) - expected) / H).toBeLessThanOrEqual(hours);

it("forecasts a regular and a drifting sleeper", () => {
	for (const p of [24, 25.5]) {
		const f = forecast(regular(40, p))!;
		near(f.bedtime, T0 + 40 * p * H, 1);
		near(f.wakeTime, T0 + (40 * p + 8) * H, 1.5);
		expect(f.backtest).toMatchObject({ count: 31 });
		expect(f.backtest.bedtimeErrorMinutes).toBeLessThan(75);
		expect(f.bedtimeEarliest <= f.bedtime && f.bedtime <= f.bedtimeLatest).toBe(true);
	}
});

it("never forecasts a bedtime the person has already stayed up past", () => {
	// 寝る間隔がばらつく人。同じ入力なら同じ結果になるよう、乱数は使わない
	const sleeps = regular(40, 24).map((s, i) => {
		const shift = Math.sin(i * 2.4) * 3 * H;
		const move = (t: string) => new Date(Date.parse(t) + shift).toISOString();
		return { start: move(s.start), end: move(s.end) };
	});
	const plain = forecast(sleeps)!;
	const until = new Date(Date.parse(plain.bedtime) + H).toISOString();
	const later = forecast(sleeps, until)!;
	expect(Date.parse(later.bedtime)).toBeGreaterThanOrEqual(Date.parse(until) - 10 * 60_000);
	expect(Date.parse(later.bedtimeEarliest)).toBeGreaterThanOrEqual(Date.parse(until) - 10 * 60_000);
	// 起きていた長さが過去のどの外れ方でも説明できなければ、出さない
	expect(forecast(sleeps, new Date(Date.parse(plain.bedtime) + 48 * H).toISOString())).toBeNull();
});

it("runs every method on the same nights", () => {
	const list = forecastAll(regular(30, 24));
	expect(list.map((f) => f.method)).toEqual(METHOD_IDS);
	expect(list[0]!.method).toBe(ADOPTED);
	for (const f of list) {
		expect(f.history, f.method).toHaveLength(21);
		// 毎日同じ時刻に寝る人なら、どの手法でも大きくは外れない
		expect(f.backtest.bedtimeErrorMinutes, f.method).toBeLessThan(100);
	}
	// 後の記録を足しても、過去の時点の予想は変わらない
	const longer = forecastAll(regular(31, 24));
	for (const [i, f] of list.entries())
		expect(longer[i]!.history.slice(0, 21), f.method).toEqual(f.history);
});

const get = (path: string) => exports.default.fetch(`https://sleep.1zworks.com${path}`);

it("serves rhythm, forecast and a valid PNG, with and without data", async () => {
	expect(await (await get("/api/forecast")).json()).toMatchObject({ forecast: null });
	expect((await get("/og.png")).status).toBe(200);
	await env.DATA.delete("lights");
	await addLights(
		regular(20, 24).flatMap((s) => [
			{ at: s.start, on: false },
			{ at: s.end, on: true },
		]),
	);
	const saved = await publish(Date.parse("2026-01-21T15:00:00Z"));
	// 保存した予想は、その場で計算したものと同じ
	const fresh = await (await get("/api/forecast/methods")).json();
	await env.DATA.put("sleep", JSON.stringify({ ...saved, forecasts: undefined }));
	expect(await (await get("/api/forecast/methods")).json()).toEqual(fresh);
	await env.DATA.put("sleep", JSON.stringify(saved));
	expect(await (await get("/api/rhythm")).json()).toMatchObject({
		sleepCount: 20,
		rhythm: { periodHours: 24 },
	});
	expect((await get("/api/rhythm?days=0")).status).toBe(400);
	for (const path of ["/", "/forecast"])
		expect(await (await get(path)).text()).toContain('class="next"');
	expect(await (await get("/api/forecast/methods")).json()).toMatchObject({ adopted: ADOPTED });
	const past = await (await get("/api/forecast/history?method=median")).json<{ history: [] }>();
	expect(past.history).toHaveLength(11);
	expect((await get("/api/forecast/history?method=x")).status).toBe(400);

	const res = await get("/og.png");
	expect(res.headers.get("content-type")).toBe("image/png");
	const png = new Uint8Array(await res.arrayBuffer());
	expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
	const view = new DataView(png.buffer);
	expect([view.getUint32(16), view.getUint32(20)]).toEqual([1200, 630]);
});
