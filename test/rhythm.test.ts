import { env, exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { addLights, publish, type Sleep } from "../src/data.ts";
import { forecast, rhythm } from "../src/rhythm.ts";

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

it("forecasts a regular sleeper exactly", () => {
	expect(forecast(regular(20, 24))).toMatchObject({
		bedtime: "2026-01-22T00:00:00+09:00",
		wakeTime: "2026-01-22T08:00:00+09:00",
		minutes: 480,
		backtest: { count: 9, bedtimeErrorMinutes: 0, rangeHitRate: 1 },
	});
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
	await publish(Date.parse("2026-01-21T15:00:00Z"));
	expect(await (await get("/api/rhythm")).json()).toMatchObject({
		sleepCount: 20,
		rhythm: { periodHours: 24 },
	});
	expect((await get("/api/rhythm?days=0")).status).toBe(400);
	expect(await (await get("/")).text()).toContain("次の睡眠");

	const res = await get("/og.png");
	expect(res.headers.get("content-type")).toBe("image/png");
	const png = new Uint8Array(await res.arrayBuffer());
	expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
	const view = new DataView(png.buffer);
	expect([view.getUint32(16), view.getUint32(20)]).toEqual([1200, 630]);
});
