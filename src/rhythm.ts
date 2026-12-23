import type { Sleep } from "./data.ts";

/** ここの計算は時間 (h) で行い、出すときに分や時刻へ直す。t は JST の 0:00 が 24 の倍数になる時間 */
type Span = { a: number; b: number };
const H = 3_600_000;
const JST = 9;
const span = (s: Sleep): Span => ({
	a: Date.parse(s.start) / H + JST,
	b: Date.parse(s.end) / H + JST,
});
const iso = (t: number) => {
	const ms = Math.round(((t - JST) * H) / 600_000) * 600_000;
	return `${new Date(ms + JST * H).toISOString().slice(0, 16)}:00+09:00`;
};
const round = (v: number, digits: number) => +v.toFixed(digits);
const min = (h: number) => Math.round(h * 60);
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const mean = (v: number[]) => sum(v) / v.length;
const mod = (v: number, n: number) => ((v % n) + n) % n;

/** 重みつき分位点。重みが同じなら普通の分位点 */
function quantile(values: number[], q: number, weights: number[] = values.map(() => 1)): number {
	const pairs = values.map((v, i) => [v, weights[i]!] as const).toSorted((x, y) => x[0] - y[0]);
	const goal = sum(weights) * q;
	let seen = 0;
	for (const [v, w] of pairs) if ((seen += w) >= goal) return v;
	return pairs.at(-1)![0];
}
const sd = (v: number[]) => {
	const m = mean(v);
	return Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / (v.length - 1));
};
/** 傾きと相関係数。ばらつきがなければ 0 */
function fit(x: number[], y: number[]): { slope: number; r: number } {
	const [mx, my] = [mean(x), mean(y)];
	const xy = sum(x.map((v, i) => (v - mx) * (y[i]! - my)));
	const xx = sum(x.map((v) => (v - mx) ** 2));
	const yy = sum(y.map((v) => (v - my) ** 2));
	return { slope: xx ? xy / xx : 0, r: xx && yy ? xy / Math.sqrt(xx * yy) : 0 };
}
/** 時刻の平均の向き (h) と集中度 R。R は 1 で毎日同じ時刻、0 でばらばら */
function circle(times: number[]): { at: number; r: number } {
	const k = Math.PI / 12;
	const x = mean(times.map((t) => Math.cos(t * k)));
	const y = mean(times.map((t) => Math.sin(t * k)));
	return { at: mod(Math.atan2(y, x) / k, 24), r: Math.hypot(x, y) };
}
const hhmm = (h: number) => {
	const m = mod(min(h), 1440);
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** 寝ているか (1/0) の波に、周期 p 時間の成分がどれだけあるか。区間ごとに積分するので刻みの誤差がない */
function power(spans: Span[], p: number): number {
	const start = spans[0]!.a;
	const length = spans.at(-1)!.b - start;
	const share = sum(spans.map((s) => s.b - s.a)) / length;
	const w = (2 * Math.PI) / p;
	let [re, im] = [0, 0];
	const add = (a: number, b: number, k: number) => {
		re += (k * (Math.sin(w * b) - Math.sin(w * a))) / w;
		im += (k * (Math.cos(w * b) - Math.cos(w * a))) / w;
	};
	for (const s of spans) add(s.a - start, s.b - start, 1);
	add(0, length, -share);
	return Math.hypot(re, im) / length;
}

/** この件数より少ないと、リズムの値に意味がない */
const MIN_SLEEPS = 10;
/** 睡眠負債の基準 */
const NEED = 8;

export type Rhythm = NonNullable<ReturnType<typeof rhythm>>;

export function rhythm(sleeps: Sleep[]) {
	if (sleeps.length < MIN_SLEEPS) return null;
	const spans = sleeps.map(span);
	const start = spans[0]!.a;
	const end = spans.at(-1)!.b;
	const length = end - start;
	const lengths = spans.map((s) => s.b - s.a);
	const total = sum(lengths);
	const awake = spans.slice(1).map((s, i) => s.a - spans[i]!.b);

	let best = { p: 0, v: -1 };
	for (let i = 0; i <= 200; i++) {
		const p = 20 + i / 20;
		const v = power(spans, p);
		if (v > best.v) best = { p, v };
	}

	// 10分ごとに寝ていたか。24時間後と同じ状態だった割合が規則性
	const bins = Math.floor(length * 6);
	const state = new Uint8Array(bins);
	for (const s of spans)
		state.fill(1, Math.round((s.a - start) * 6), Math.min(bins, Math.round((s.b - start) * 6)));
	let same = 0;
	for (let i = 144; i < bins; i++) if (state[i] === state[i - 144]) same++;

	// 1時間ごとの割合
	const hourly = Array.from(
		{ length: Math.floor(bins / 6) },
		(_, i) => sum([...state.subarray(i * 6, i * 6 + 6)]) / 6,
	);
	const m = mean(hourly);
	const variance = sum(hourly.map((x) => (x - m) ** 2));
	const phase = Array.from({ length: 24 }, (_, h) => hourly.filter((_x, i) => i % 24 === h));
	const stability = (hourly.length * sum(phase.map((v) => (mean(v) - m) ** 2))) / (24 * variance);
	const variability =
		(hourly.length * sum(hourly.slice(1).map((x, i) => (x - hourly[i]!) ** 2))) /
		((hourly.length - 1) * variance);
	const weight = phase.map((v) => sum(v) / sum(hourly));
	const entropy = -sum(weight.map((p) => (p > 0 ? p * Math.log2(p) : 0)));

	const deviation = sd(lengths);
	const average = mean(lengths);
	const mids = spans.map((s) => (s.a + s.b) / 2);
	const mid = circle(mids);
	// 起きた日が土日か。1970-01-01 は木曜
	const isFree = (s: Span) => [0, 6].includes(mod(Math.floor(s.b / 24) + 4, 7));
	const free = mids.filter((_, i) => isFree(spans[i]!));
	const work = mids.filter((_, i) => !isFree(spans[i]!));
	const gap =
		free.length && work.length ? mod(circle(free).at - circle(work).at + 12, 24) - 12 : null;

	return {
		periodHours: round(best.p, 2),
		driftMinutesPerDay: min(best.p - 24),
		periodStrength: round(best.v / power(spans, 24), 2),
		periodogram: Array.from({ length: 29 }, (_, i) => ({
			hours: 18 + i / 2,
			power: round(power(spans, 18 + i / 2), 4),
		})),
		regularityIndex: Math.round((200 * same) / Math.max(1, bins - 144) - 100),
		interdailyStability: round(stability, 3),
		intradailyVariability: round(variability, 3),
		bedtimeConcentration: round(circle(spans.map((s) => s.a)).r, 3),
		wakeTimeConcentration: round(circle(spans.map((s) => s.b)).r, 3),
		midSleepTime: hhmm(mid.at),
		midSleepConcentration: round(mid.r, 3),
		hourEntropyBits: round(entropy, 3),
		asleepShare: round(total / length, 3),
		sleepMinutesPer24h: min((total / length) * 24),
		sleepDebtMinutes: min((length / 24) * NEED - total),
		meanMinutes: min(average),
		standardDeviationMinutes: min(deviation),
		coefficientOfVariation: round(deviation / average, 3),
		interquartileRangeMinutes: min(quantile(lengths, 0.75) - quantile(lengths, 0.25)),
		skewness: round(deviation ? mean(lengths.map((x) => ((x - average) / deviation) ** 3)) : 0, 2),
		lag1Autocorrelation: round(fit(lengths.slice(0, -1), lengths.slice(1)).r, 2),
		trendMinutesPerDay: round(fit(mids, lengths).slope * 60 * 24, 1),
		awakeToSleepCorrelation: round(fit(awake, lengths.slice(1)).r, 2),
		sleepMinutesPerAwakeHour: round(fit(awake, lengths.slice(1)).slope * 60, 1),
		sleepToAwakeCorrelation: round(fit(lengths.slice(0, -1), awake).r, 2),
		weekendShiftMinutes: gap === null ? null : min(gap),
	};
}

// ---- 次の睡眠の予想 ----

/** 起きた時刻、寝た長さ、その後に起きていた長さ、次に寝た長さ */
type Step = { wake: number; slept: number; awake: number; next: number };

/** 起きた時刻と直前の睡眠が今回に近い日ほど重くする。遠い日も少しだけ残す */
function likeness(past: Step[], now: Pick<Step, "wake" | "slept">, clock: number, length: number) {
	return past.map((s) => {
		const d = mod(s.wake - now.wake, 24);
		const x = Math.min(d, 24 - d) / clock;
		const y = (s.slept - now.slept) / length;
		return Math.exp(-(x * x + y * y) / 2) + 0.02;
	});
}
function guess(past: Step[], now: Pick<Step, "wake" | "slept">) {
	const w = likeness(past, now, 4, 1.5);
	const awake = past.map((s) => s.awake);
	const next = past.map((s) => s.next);
	const v = likeness(past, now, 6, 3);
	return {
		awake: [0.1, 0.5, 0.9].map((q) => quantile(awake, q, w)) as [number, number, number],
		next: [0.1, 0.5, 0.9].map((q) => quantile(next, q, v)) as [number, number, number],
	};
}

export type Forecast = NonNullable<ReturnType<typeof forecast>>;

export function forecast(sleeps: Sleep[]) {
	// 答え合わせに要る件数に届くまでは出さない
	if (sleeps.length <= MIN_SLEEPS + 5) return null;
	const spans = sleeps.map(span);
	const steps = spans.slice(1).map((s, i) => ({
		wake: spans[i]!.b,
		slept: spans[i]!.b - spans[i]!.a,
		awake: s.a - spans[i]!.b,
		next: s.b - s.a,
	}));
	const last = spans.at(-1)!;
	const { awake, next } = guess(steps, { wake: last.b, slept: last.b - last.a });

	// その時点までの記録だけで予想し直して、実際と比べる
	const tests = steps.slice(MIN_SLEEPS).map((s, i) => {
		const past = steps.slice(0, MIN_SLEEPS + i);
		const g = guess(past, s);
		return {
			bed: Math.abs(g.awake[1] - s.awake),
			length: Math.abs(g.next[1] - s.next),
			plain: Math.abs(
				quantile(
					past.map((p) => p.awake),
					0.5,
				) - s.awake,
			),
			inside: g.awake[0] <= s.awake && s.awake <= g.awake[2] ? 1 : 0,
		};
	});
	const bed = last.b + awake[1];
	return {
		bedtime: iso(bed),
		bedtimeEarliest: iso(last.b + awake[0]),
		bedtimeLatest: iso(last.b + awake[2]),
		wakeTime: iso(bed + next[1]),
		minutes: Math.round((next[1] * 60) / 10) * 10,
		minutesLow: Math.round((next[0] * 60) / 10) * 10,
		minutesHigh: Math.round((next[2] * 60) / 10) * 10,
		backtest: {
			count: tests.length,
			bedtimeErrorMinutes: min(mean(tests.map((t) => t.bed))),
			plainMedianErrorMinutes: min(mean(tests.map((t) => t.plain))),
			minutesError: min(mean(tests.map((t) => t.length))),
			rangeHitRate: round(mean(tests.map((t) => t.inside)), 2),
		},
	};
}
