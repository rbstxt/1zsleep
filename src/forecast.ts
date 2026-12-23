import type { Sleep } from "./data.ts";
import { iso, mean, min, quantile, round, type Span, span, sum } from "./rhythm.ts";

/**
 * 次の睡眠の予想。2過程モデル (Borbély 1982, Daan et al. 1984) を使う。
 * 眠気 S は起きている間に増え、体内時計で上下する閾値に届くと寝る。寝ている間に減り、下の閾値に届くと起きる。
 * 閾値と体内時計の周期は人によって違うので、1組に決めず、過去に合う組ほど重くして全部の答えを平均する。
 */
const RISE = 24;
const FALL = 4.2;
/** この件数の睡眠がたまるまで出さない */
const MIN_SLEEPS = 16;
/** 答え合わせを始める件数。これより前は慣らし */
const WARM_UP = 8;
/** 計算に使う睡眠。計算時間を抑えるため、新しいものだけ */
const MAX_SLEEPS = 60;

const range = (from: number, step: number, n: number) =>
	Array.from({ length: n }, (_, i) => from + step * i);
const bell = (x: number, center: number, width: number) => -(((x - center) / width) ** 2) / 2;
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

export type Forecast = NonNullable<ReturnType<typeof forecast>>;

/** until = 確実に起きていた最後の時刻。予想はそれより後になる */
export function forecast(sleeps: Sleep[], until?: string) {
	if (sleeps.length < MIN_SLEEPS) return null;
	const spans = sleeps.slice(-MAX_SLEEPS).map(span);
	// 位相の基準を日の境目に合わせ、大きな数の三角関数を避ける
	const day = Math.floor(spans[0]!.a / 24) * 24;
	const s = spans.map(({ a, b }): Span => ({ a: a - day, b: b - day }));

	const [bed, wake] = [new Belief(BED, 6), new Belief(WAKE, 2.5)];
	const [bedErrors, lengthErrors] = [new Errors(), new Errors()];
	const tests: { bed: number; plain: number; length: number; inside: boolean }[] = [];
	const awakes: number[] = [];
	let pressure = 0.3;
	const upTo = (from: number) => (t: number) => 1 - (1 - from) * Math.exp(-t / RISE);
	const lengths = (at: number, awake: number) => {
		const top = upTo(pressure)(awake);
		return cross(WAKE, at, (t) => top * Math.exp(-t / FALL), false, 3, 16);
	};

	for (const [i, now] of s.entries()) {
		pressure *= Math.exp(-(now.b - now.a) / FALL);
		const guesses = cross(BED, now.b, upTo(pressure), true, 2, 44);
		const awake = bed.mean(guesses);
		const next = s[i + 1];
		if (!next) {
			// まだ起きているとわかっている分より後だけを残す
			const known = until ? Date.parse(until) / 3_600_000 + 9 - day - now.b : 0;
			const [low, high] = bedErrors.range();
			const later = bedErrors.list.map((e) => awake + e).filter((t) => t > known);
			if (!later.length) return null;
			const at = known > 0 ? quantile(later, 0.5) : awake;
			const length = wake.mean(lengths(now.b + at, at));
			const [short, long] = lengthErrors.range();
			const minutes = (h: number) => Math.round(h * 6) * 10;
			const time = (h: number) => iso(day + now.b + h);
			return {
				bedtime: time(at),
				bedtimeEarliest: time(Math.min(at, Math.max(known, 2, awake + low))),
				bedtimeLatest: time(Math.max(at, awake + high)),
				wakeTime: time(at + length),
				minutes: minutes(length),
				minutesLow: minutes(Math.min(length, Math.max(3, length + short))),
				minutesHigh: minutes(Math.max(length, length + long)),
				backtest: {
					count: tests.length,
					bedtimeErrorMinutes: min(mean(tests.map((t) => t.bed))),
					bedtimeMedianErrorMinutes: min(
						quantile(
							tests.map((t) => t.bed),
							0.5,
						),
					),
					plainMedianErrorMinutes: min(mean(tests.map((t) => t.plain))),
					minutesError: min(mean(tests.map((t) => t.length))),
					rangeHitRate: round(sum(tests.map((t) => (t.inside ? 1 : 0))) / tests.length, 2),
				},
			};
		}
		// 今回を使う前に予想し、実際と比べてから覚える
		const actual = next.a - now.b;
		const slept = next.b - next.a;
		const length = wake.mean(lengths(now.b + awake, awake));
		const counted = i >= WARM_UP;
		const inside = i >= 3 && bedErrors.add(actual - awake);
		if (i >= 3) lengthErrors.add(slept - length);
		if (counted)
			tests.push({
				bed: Math.abs(actual - awake),
				plain: Math.abs(actual - quantile(awakes, 0.5)),
				length: Math.abs(slept - length),
				inside,
			});
		bed.learn(guesses, actual);
		wake.learn(lengths(next.a, actual), slept);
		awakes.push(actual);
		pressure = upTo(pressure)(actual);
	}
	return null;
}
