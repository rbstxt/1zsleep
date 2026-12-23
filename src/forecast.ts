import type { Sleep } from "./data.ts";
import { baselines } from "./methods.ts";
import { iso, mean, min, quantile, round, type Span, span, sum } from "./rhythm.ts";

/**
 * 次の睡眠の予想。2過程モデル (Borbély 1982, Daan et al. 1984) を使う。
 * 眠気 S は起きている間に増え、体内時計で上下する閾値に届くと寝る。寝ている間に減り、下の閾値に届くと起きる。
 * 閾値と体内時計の周期は人によって違うので、1組に決めず、過去に合う組ほど重くして全部の答えを平均する。
 */
const RISE = 24;
const FALL = 4.2;
/** 予想の計算を変えたら増やす。保存してある前の計算結果を使わなくなる */
export const MODEL = 1;
/** この件数の睡眠がたまるまで出さない */
const MIN_SLEEPS = 16;
/** 答え合わせを始める件数。これより前は慣らし */
const WARM_UP = 8;
/** 過去の最長をこの時間まで超えていても、もうすぐ寝るとみなす */
const OVERDUE = 6;
/** 予想を始める件数。これより前は外れ方の幅にも数えない */
export const FIRST = 3;
/** 計算に使う睡眠。計算時間を抑えるため、新しいものだけ */
const MAX_SLEEPS = 60;

const range = (from: number, step: number, n: number) =>
	Array.from({ length: n }, (_, i) => from + step * i);
const bell = (x: number, center: number, width: number) => -(((x - center) / width) ** 2) / 2;
/** 睡眠ごとに、そこまでの記録だけで予想した「次に寝るまで起きている長さ (h)」 */
export type Predict = (s: Span[]) => number[];
type Grid = { h: number[]; a: number[]; p: number[]; t: number[]; prior: Float64Array };
function grid(
	h: number[],
	a: number[],
	t: number[],
	prior: (h: number, a: number, t: number) => number,
): Grid {
	const p = range(0, 2, 12);
	const all = t.flatMap((x) => a.flatMap((y) => p.flatMap(() => h.map((z) => prior(z, y, x)))));
	return { h, a, p, t, prior: Float64Array.from(all) };
}
/** 就寝の閾値。周期 24–28 時間は、時計なしで暮らす人の睡眠の周期から */
const BED = grid(
	range(0.4, 0.04, 13),
	range(0, 0.05, 7),
	range(24, 0.5, 9),
	(h, a, t) => bell(h, 0.62, 0.12) + bell(a, 0.17, 0.1) + bell(t, 25.5, 1),
);
/** 比べるために、体内時計を26時間に決めたもの */
const BED26 = grid(
	range(0.4, 0.04, 13),
	range(0, 0.05, 7),
	[26],
	(h, a) => bell(h, 0.62, 0.12) + bell(a, 0.17, 0.1),
);
const WAKE = grid(
	range(0.04, 0.03, 12),
	range(0, 0.03, 7),
	[24],
	(h, a) => bell(h, 0.15, 0.08) + bell(a, 0.08, 0.05),
);

/** 閾値の組ごとに、時刻 at から何時間後に届くか。up は S が上がって届く向き */
function cross(
	g: Grid,
	at: number,
	s: (t: number) => number,
	up: boolean,
	from: number,
	to: number,
) {
	const STEP = 1 / 3;
	const n = Math.ceil((to - from) / STEP);
	const levels = Float64Array.from({ length: n }, (_, i) => s(from + i * STEP));
	const out = new Float32Array(g.prior.length).fill(to);
	const sign = up ? 1 : -1;
	const h = up ? g.h : g.h.toReversed();
	let k = 0;
	for (const t of g.t) {
		const w = (2 * Math.PI) / t;
		const [dc, ds] = [Math.cos(w * STEP), Math.sin(w * STEP)];
		for (const a of g.a)
			for (const p of g.p) {
				let c = Math.cos(w * (at + from - p));
				let d = Math.sin(w * (at + from - p));
				// 低い閾値から順に届くので、1回の走査で全部の高さがわかる
				for (let i = 0, j = 0; i < n && j < h.length; i++) {
					const v = sign * (levels[i]! - a * c);
					while (j < h.length && v >= sign * h[j]!) {
						out[k + (up ? j : h.length - 1 - j)] = from + i * STEP;
						j++;
					}
					[c, d] = [c * dc - d * ds, d * dc + c * ds];
				}
				k += h.length;
			}
	}
	return out;
}

/** 組ごとの重み (対数)。外れた分だけ減らす。二乗しないので、たまの大きな外れに引きずられない */
class Belief {
	private readonly log: Float64Array;
	private readonly scale: number;
	constructor(g: Grid, scale: number) {
		this.log = g.prior.slice();
		this.scale = scale;
	}
	learn(guesses: Float32Array, actual: number) {
		for (let i = 0; i < guesses.length; i++)
			this.log[i]! -= Math.abs(guesses[i]! - actual) / this.scale;
	}
	mean(guesses: Float32Array): number {
		let max = -Infinity;
		for (const v of this.log) if (v > max) max = v;
		let [total, value] = [0, 0];
		for (let i = 0; i < guesses.length; i++) {
			const w = Math.exp(this.log[i]! - max);
			total += w;
			value += w * guesses[i]!;
		}
		return value / total;
	}
}

/** 過去の外れ方から、8割が入るはずの幅を作る。実際に入った割合が足りなければ広げる (Gibbs & Candès 2021) */
class Errors {
	readonly list: number[] = [];
	private tail = 0.1;
	range(): [number, number] {
		const q = Math.min(0.45, Math.max(0.01, this.tail));
		return [quantile(this.list, q), quantile(this.list, 1 - q)];
	}
	add(error: number): boolean {
		const [low, high] = this.list.length ? this.range() : [0, 0];
		const inside = low <= error && error <= high;
		if (this.list.length >= WARM_UP) this.tail += 0.025 * (0.2 - (inside ? 0 : 1));
		this.list.push(error);
		return inside;
	}
}

const rise = (from: number, t: number) => 1 - (1 - from) * Math.exp(-t / RISE);
/** 各睡眠から起きた時に残っている眠気 */
function pressures(s: Span[]): number[] {
	let p = 0.3;
	return s.map(({ a, b }, i) => {
		if (i) p = rise(p, a - s[i - 1]!.b);
		return (p *= Math.exp(-(b - a) / FALL));
	});
}

/** 2過程モデル。g を変えると体内時計の周期の仮定が変わる */
const twoProcess =
	(g: Grid): Predict =>
	(s) => {
		const left = pressures(s);
		const belief = new Belief(g, 6);
		return s.map(({ b }, i) => {
			const guesses = cross(g, b, (t) => rise(left[i]!, t), true, 2, 44);
			const awake = belief.mean(guesses);
			if (s[i + 1]) belief.learn(guesses, s[i + 1]!.a - b);
			return awake;
		});
	};

export const ADOPTED = "two-process";
/** 先頭が採用している手法。残りは比べるため */
const METHODS: [string, Predict][] = [
	[ADOPTED, twoProcess(BED)],
	["fixed-26h", twoProcess(BED26)],
	...baselines,
];

export const METHOD_IDS = METHODS.map(([id]) => id);

/** 睡眠の長さ。過去は実際の就寝から覚え、次の分は予想の就寝から求める */
function lengthModel(s: Span[]) {
	const left = pressures(s);
	const at = (i: number, awake: number) => {
		const top = rise(left[i]!, awake);
		return cross(WAKE, s[i]!.b + awake, (t) => top * Math.exp(-t / FALL), false, 3, 16);
	};
	const learned = s.slice(1).map((next, i) => at(i, next.a - s[i]!.b));
	return (awakes: number[]) => {
		const belief = new Belief(WAKE, 2.5);
		return awakes.map((awake, i) => {
			const length = belief.mean(at(i, awake));
			const next = s[i + 1];
			if (next) belief.learn(learned[i]!, next.b - next.a);
			return length;
		});
	};
}

const minutes = (h: number) => Math.round(h * 6) * 10;

/** 1つの手法を、過去の全時点で答え合わせしてから次を予想する */
function evaluate(
	method: string,
	awakes: number[],
	lengths: number[],
	s: Span[],
	day: number,
	until?: string,
) {
	const [bedErrors, lengthErrors] = [new Errors(), new Errors()];
	const tests: { at: number; actual: number; error: number; length: number; inside: boolean }[] =
		[];
	for (let i = FIRST; i < s.length - 1; i++) {
		const [now, next] = [s[i]!, s[i + 1]!];
		const error = next.a - now.b - awakes[i]!;
		const length = next.b - next.a - lengths[i]!;
		const inside = bedErrors.add(error);
		lengthErrors.add(length);
		if (i >= WARM_UP) tests.push({ at: now.b + awakes[i]!, actual: next.a, error, length, inside });
	}
	const off = tests.map((t) => Math.abs(t.error));
	const now = s.at(-1)!.b;
	const awake = awakes.at(-1)!;
	const time = (h: number) => iso(day + h);
	// まだ起きているとわかっている分より後だけを残す
	const known = until ? Date.parse(until) / 3_600_000 + 9 - day - now : 0;
	const later = bedErrors.list.map((e) => awake + e).filter((t) => t > known);
	const longest = Math.max(...bedErrors.list.map((e) => awake + e));
	// 過去のどの外れ方よりずっと長く起きているなら、記録が途切れている
	if (known > longest + OVERDUE) return null;
	const at = known <= 0 ? awake : later.length ? quantile(later, 0.5) : known + 1;
	const length = lengths.at(-1)!;
	const [low, high] = bedErrors.range();
	const [short, long] = lengthErrors.range();
	return {
		method,
		bedtime: time(now + at),
		bedtimeEarliest: time(now + Math.min(at, Math.max(known, 2, awake + low))),
		bedtimeLatest: time(now + Math.max(at, awake + high)),
		wakeTime: time(now + at + length),
		minutes: minutes(length),
		minutesLow: minutes(Math.min(length, Math.max(3, length + short))),
		minutesHigh: minutes(Math.max(length, length + long)),
		backtest: {
			count: tests.length,
			bedtimeErrorMinutes: min(mean(off)),
			bedtimeMedianErrorMinutes: min(quantile(off, 0.5)),
			minutesError: min(mean(tests.map((t) => Math.abs(t.length)))),
			rangeHitRate: round(sum(tests.map((t) => (t.inside ? 1 : 0))) / tests.length, 2),
		},
		/** 古い順。errorMinutes が正なら、予想より遅く寝た */
		history: tests.map((t) => ({
			predicted: time(t.at),
			actual: time(t.actual),
			errorMinutes: min(t.error),
			withinRange: t.inside,
		})),
	};
}

export type MethodForecast = NonNullable<ReturnType<typeof evaluate>>;
export type Forecast = NonNullable<ReturnType<typeof adopted>>;

function prepare(sleeps: Sleep[]) {
	const spans = sleeps.slice(-MAX_SLEEPS).map(span);
	// 位相の基準を日の境目に合わせ、大きな数の三角関数を避ける
	const day = Math.floor(spans[0]!.a / 24) * 24;
	return { day, s: spans.map(({ a, b }): Span => ({ a: a - day, b: b - day })) };
}

/** until = 確実に起きていた最後の時刻。予想はそれより後になる。使える手法だけを、採用中のものから順に返す */
export function forecastAll(sleeps: Sleep[], until?: string, methods = METHODS): MethodForecast[] {
	if (sleeps.length < MIN_SLEEPS) return [];
	const { day, s } = prepare(sleeps);
	const lengthsOf = lengthModel(s);
	return methods.flatMap(([method, predict]) => {
		const awakes = predict(s);
		return evaluate(method, awakes, lengthsOf(awakes), s, day, until) ?? [];
	});
}

/** 一覧から、採用している手法の予想だけを取り出す */
export function adopted(list: MethodForecast[]) {
	const first = list[0];
	if (first?.method !== ADOPTED) return null;
	const { method: _, history: __, backtest, ...rest } = first;
	const plain = list.find((f) => f.method === "median") ?? first;
	return {
		...rest,
		backtest: { ...backtest, plainMedianErrorMinutes: plain.backtest.bedtimeErrorMinutes },
	};
}
export const forecast = (sleeps: Sleep[], until?: string) =>
	adopted(
		forecastAll(
			sleeps,
			until,
			METHODS.filter(([m]) => m === ADOPTED || m === "median"),
		),
	);
