import type { Predict } from "./forecast.ts";
import { mean, mod, quantile, type Span } from "./rhythm.ts";

/**
 * 比べるための手法。どれも i 番目の睡眠から起きた時点で、そこまでの記録だけを使って
 * 「次に寝るまで起きている長さ (h)」を返す
 */

/** 起きた時刻、直前の睡眠の長さ、その後に起きていた長さ */
type Step = { wake: number; slept: number; awake: number };
const steps = (s: Span[]): Step[] =>
	s.map(({ a, b }, i) => ({ wake: b, slept: b - a, awake: s[i + 1] ? s[i + 1]!.a - b : 0 }));
/** まだ記録が足りない時の答え */
const TYPICAL = 16;
const W = Math.PI / 12;

const from =
	(f: (past: Step[], now: Step, spans: Span[]) => number): Predict =>
	(s) => {
		const all = steps(s);
		return all.map((now, i) => (i ? f(all.slice(0, i), now, s.slice(0, i + 1)) : TYPICAL));
	};
/** 新しいものほど重い。half 回前で半分 */
const fading = (n: number, half: number) =>
	Array.from({ length: n }, (_, i) => 0.5 ** ((n - 1 - i) / half));
const apart = (a: number, b: number) => mod(a - b + 12, 24) - 12;
const clamp = (v: number) => Math.min(40, Math.max(3, v));

/** 連立一次方程式。A は正定値の対称行列 */
function solve(A: number[][], y: number[]): number[] {
	const m = A.map((row, i) => [...row, y[i]!]);
	const n = m.length;
	for (let i = 0; i < n; i++)
		for (let j = i + 1; j < n; j++) {
			const k = m[j]![i]! / m[i]![i]!;
			for (let c = i; c <= n; c++) m[j]![c]! -= k * m[i]![c]!;
		}
	const x = Array.from({ length: n }, () => 0);
	for (let i = n - 1; i >= 0; i--) {
		let v = m[i]![n]!;
		for (let c = i + 1; c < n; c++) v -= m[i]![c]! * x[c]!;
		x[i] = v / m[i]![i]!;
	}
	return x;
}
const dot = (a: number[], b: number[]) => a.reduce((n, v, i) => n + v * b[i]!, 0);

const similarDays = from((past, now) =>
	quantile(
		past.map((p) => p.awake),
		0.5,
		past.map(
			(p) =>
				Math.exp(
					-((apart(p.wake, now.wake) / 4) ** 2) / 2 - ((p.slept - now.slept) / 1.5) ** 2 / 2,
				) + 0.02,
		),
	),
);

/** 就寝時刻の平均に、揃っている分だけ引き寄せる */
const meanClock = from((past, now, s) => {
	const w = fading(s.length, 7);
	const total = w.reduce((a, b) => a + b, 0);
	const x =
		dot(
			w,
			s.map((v) => Math.cos(v.a * W)),
		) / total;
	const y =
		dot(
			w,
			s.map((v) => Math.sin(v.a * W)),
		) / total;
	const until = mod(Math.atan2(y, x) / W - now.wake, 24);
	const r = Math.hypot(x, y);
	return (
		r * (until > 5 ? until : until + 24) +
		(1 - r) *
			quantile(
				past.map((p) => p.awake),
				0.5,
			)
	);
});

/** 時刻は sin と cos にして入れる。係数を小さく保ち、大きな外れは軽く数える */
const regression = from((past, now) => {
	const row = (p: Step) => [1, Math.cos(p.wake * W), Math.sin(p.wake * W), (p.slept - 8) / 3];
	const X = past.map(row);
	let b = [TYPICAL, 0, 0, 0];
	for (let round = 0; round < 12; round++) {
		const v = past.map((p, i) => 1 / Math.max(1, Math.abs(p.awake - dot(X[i]!, b)) / 3));
		const A = b.map((_, r) =>
			b.map(
				(__, c) =>
					X.reduce((n, x, i) => n + v[i]! * x[r]! * x[c]!, 0) + (r === c ? (r ? 3 : 0.5) : 0),
			),
		);
		const y = b.map(
			(_, r) =>
				X.reduce((n, x, i) => n + v[i]! * x[r]! * past[i]!.awake, 0) + (r ? 0 : 0.5 * TYPICAL),
		);
		b = solve(A, y);
	}
	return clamp(dot(row(now), b));
});

const gaussianProcess = from((past, now) => {
	const all = [...past, now];
	const k = (i: number, j: number) => {
		const [p, q] = [all[i]!, all[j]!];
		const clock = (Math.sin((Math.PI * (p.wake - q.wake)) / 24) * 24) / Math.PI / 6;
		const near = Math.exp(-(clock ** 2) / 2 - ((p.slept - q.slept) / 2) ** 2 / 2);
		return 9 * near + 4 * Math.exp(-Math.abs(i - j) / 8);
	};
	const n = past.length;
	const middle = quantile(
		past.map((p) => p.awake),
		0.5,
	);
	const y = past.map((p) => Math.min(middle + 9, Math.max(middle - 9, p.awake)));
	const m = (mean(y) * n + TYPICAL * 2) / (n + 2);
	const A = past.map((_, i) => past.map((__, j) => k(i, j) + (i === j ? 16 : 0)));
	const w = solve(
		A,
		y.map((v) => v - m),
	);
	return clamp(
		m +
			dot(
				w,
				past.map((_, i) => k(n, i)),
			),
	);
});

/** 睡眠の中心が1周期ごとに進む。間に寝なかった周期があれば飛ばして数える */
const phaseTracking = from((_, now, s) => {
	const [q, r] = [9, 4];
	let period = 25;
	let x = (s[0]!.a + s[0]!.b) / 2;
	let v = r;
	for (const { a, b } of s.slice(1)) {
		const z = (a + b) / 2;
		const turns = Math.max(1, Math.round((z - x) / period));
		x += turns * period;
		v += turns * q;
		const e = Math.min(10, Math.max(-10, z - x));
		const gain = v / (v + r);
		x += gain * e;
		v *= 1 - gain;
		period = Math.min(27, Math.max(23.5, period + (0.05 * e) / turns));
	}
	const half =
		quantile(
			s.map((p) => p.b - p.a),
			0.5,
		) / 2;
	let awake = x + period - half - now.wake;
	while (awake < 6) awake += period;
	return clamp(awake);
});

export const baselines: [string, Predict][] = [
	["similar-days", similarDays],
	[
		"median",
		from((past) =>
			quantile(
				past.map((p) => p.awake),
				0.5,
			),
		),
	],
	[
		"recent",
		from((past) =>
			quantile(
				past.map((p) => p.awake),
				0.5,
				fading(past.length, 5),
			),
		),
	],
	["same-time", from((_, now) => clamp(24 - now.slept))],
	["mean-clock", meanClock],
	["regression", regression],
	["gaussian-process", gaussianProcess],
	["phase-tracking", phaseTracking],
];
