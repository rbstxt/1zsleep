import { hm, md, weekday } from "./charts.ts";
import COPY from "./copy.json";
import {
	clock,
	type Data,
	type Day,
	dayOf,
	dayStart,
	days,
	HOUR,
	jst,
	recent,
	stats,
} from "./data.ts";
import { Drawing } from "./draw.ts";
import type { MethodForecast } from "./forecast.ts";
import { rhythm, type Rhythm } from "./rhythm.ts";

/** 図を描く場所。軸の文字はこの中に入れる */
export type Box = { x: number; y: number; w: number; h: number };
const estimated = (d: Day) => d.sleeps.some((s) => s.estimated);
const LABEL = 18;
const AXIS = 34;

/** 日ごとの長さ。右端が最後の日 */
export function drawLengths(d: Drawing, b: Box, list: Day[], labels = true) {
	const max = Math.max(480, ...list.map((v) => v.minutes));
	const step = b.w / list.length;
	const gap = Math.min(10, step * 0.22);
	const [top, bottom] = labels ? [b.y + 26, b.y + b.h - AXIS] : [b.y, b.y + b.h];
	const every = Math.ceil(list.length / 14);
	for (const [i, v] of list.toReversed().entries()) {
		const x = b.x + i * step;
		const h = (v.minutes / max) * (bottom - top);
		d.rect(x, bottom - h, step - gap, h, estimated(v) ? "soft" : "fg");
		if (!labels) continue;
		const mid = x + (step - gap) / 2;
		if ((list.length - 1 - i) % every === 0)
			d.text(md(v.date), mid, b.y + b.h - 6, LABEL, { tone: "dim", anchor: "middle" });
		if (h && list.length <= 14)
			d.text(hm(v.minutes), mid, bottom - h - 9, LABEL, { anchor: "middle" });
	}
}

/** 目盛り。x の割合と文字の組 */
function axis(d: Drawing, b: Box, ticks: [number, string][]) {
	for (const [at, s] of ticks) {
		const x = b.x + at * b.w;
		d.rect(Math.min(x, b.x + b.w - 1), b.y, 1, b.h - AXIS, "line");
		const anchor = at === 0 ? "start" : at === 1 ? "end" : "middle";
		d.text(s, x, b.y + b.h - 6, LABEL, { tone: "dim", anchor });
	}
}

/** from から hours 時間を幅いっぱいに広げ、寝ていた時間を塗る。date があれば、その日の記録に入らない睡眠は薄い線にする */
function band(d: Drawing, b: Box, data: Data, from: number, hours: number, date?: string) {
	for (const s of data.sleeps) {
		const [p, q] = [s.start, s.end].map((t) =>
			Math.min(1, Math.max(0, (Date.parse(t) - from) / (hours * HOUR))),
		);
		if (q! <= p!) continue;
		const own = !date || dayOf(Date.parse(s.end)) === date;
		const tone = own ? (s.estimated ? "soft" : "fg") : "line";
		d.rect(b.x + p! * b.w, b.y, (q! - p!) * b.w, b.h, tone);
	}
}
const quarter: [number, string][] = [
	[0, "18"],
	[0.25, "0"],
	[0.5, "6"],
	[0.75, "12"],
	[1, "18"],
];

/** 1行が1日。18時から24時間 */
export function drawRecords(d: Drawing, b: Box, data: Data, list: Day[], labels = true) {
	const inner = labels ? { ...b, x: b.x + 90, w: b.w - 180 } : b;
	if (labels) axis(d, inner, quarter);
	const row = (b.h - (labels ? AXIS : 0)) / list.length;
	for (const [i, v] of list.entries()) {
		const y = b.y + i * row;
		band(d, { ...inner, y: y + row * 0.18, h: row * 0.64 }, data, dayStart(v.date), 24, v.date);
		if (!labels) continue;
		const base = y + row / 2 + 6;
		d.text(md(v.date), b.x, base, LABEL, { tone: "dim" });
		d.text(hm(v.minutes), b.x + b.w, base, LABEL, { anchor: "end" });
	}
}

/** 1行が1日、横は48時間。上が古い日 */
export function drawActogram(d: Drawing, b: Box, data: Data, list: Day[], labels = true) {
	const inner = labels ? { ...b, x: b.x + 70, w: b.w - 70 } : b;
	if (labels)
		axis(
			d,
			inner,
			[0, 12, 24, 36, 48].map((h) => [h / 48, String(h % 24)]),
		);
	const row = (b.h - (labels ? AXIS : 0)) / list.length;
	const every = Math.ceil(24 / row);
	for (const [i, v] of list.toReversed().entries()) {
		const y = b.y + i * row;
		band(
			d,
			{ ...inner, y: y + row * 0.12, h: row * 0.76 },
			data,
			Date.parse(`${v.date}T00:00:00+09:00`),
			48,
		);
		if (labels && i % every === 0) d.text(md(v.date), b.x, y + row / 2 + 6, LABEL, { tone: "dim" });
	}
}

type Bar = { share: number; label: string; soft?: boolean };
function drawBars(d: Drawing, b: Box, bars: Bar[]) {
	const step = b.w / bars.length;
	const gap = Math.min(10, step * 0.2);
	const bottom = b.y + b.h - AXIS;
	for (const [i, v] of bars.entries()) {
		const x = b.x + i * step;
		const h = v.share * (bottom - b.y);
		d.rect(x, bottom - h, step - gap, h, v.soft ? "soft" : "fg");
		d.text(v.label, x + (step - gap) / 2, b.y + b.h - 6, LABEL, {
			tone: "dim",
			anchor: "middle",
		});
	}
}
const hourBars = (share: number[]): Bar[] =>
	share.map((v, h) => ({ share: v, label: h % 3 ? "" : String(h) }));
function weekdayBars(average: (number | null)[]): Bar[] {
	const max = Math.max(480, ...average.map((v) => v ?? 0));
	// 2026-01-04 は日曜
	return average.map((v, i) => ({
		share: (v ?? 0) / max,
		label: `${weekday(`2026-01-0${4 + i}`)} ${v === null ? "–" : hm(v)}`,
	}));
}
function periodBars(r: Rhythm): Bar[] {
	const max = Math.max(...r.periodogram.map((p) => p.power));
	return r.periodogram.map((p) => ({
		share: p.power / max,
		label: p.hours % 2 ? "" : String(p.hours),
		soft: p.power !== max,
	}));
}

const methodName = (id: string) =>
	(COPY.methods as unknown as Record<string, [string, string]>)[id]![0];
/** 各手法の予想。先頭が採用中 */
export function drawMethods(d: Drawing, b: Box, list: MethodForecast[], labels = true) {
	const inner = labels ? { ...b, x: b.x + 230, w: b.w - 230 } : b;
	const times = list.flatMap((f) => [
		...(labels ? [f.bedtimeEarliest, f.bedtimeLatest] : []),
		f.bedtime,
		f.wakeTime,
	]);
	const at = times.map((t) => Date.parse(t));
	const from = Math.min(...at);
	const span = Math.max(...at) - from;
	const x = (iso: string) => inner.x + ((Date.parse(iso) - from) / span) * inner.w;
	if (labels) {
		const ticks: [number, string][] = [];
		for (let t = Math.ceil(from / HOUR) * HOUR; t <= from + span; t += HOUR) {
			const h = +jst(t).slice(11, 13);
			if (h % 6 === 0) ticks.push([(t - from) / span, h ? String(h) : md(jst(t))]);
		}
		axis(d, inner, ticks);
	}
	const row = (b.h - (labels ? AXIS : 0)) / list.length;
	for (const [i, f] of list.entries()) {
		const y = b.y + i * row;
		const tone = i ? "soft" : "fg";
		if (labels) {
			d.text(methodName(f.method), b.x, y + row / 2 + 7, LABEL, { tone: i ? "dim" : "fg" });
			d.rect(
				x(f.bedtimeEarliest),
				y + row / 2 - 1,
				x(f.bedtimeLatest) - x(f.bedtimeEarliest),
				2,
				tone,
			);
		}
		d.rect(x(f.bedtime), y + row * 0.2, x(f.wakeTime) - x(f.bedtime), row * 0.6, tone);
	}
}

/** 過去の予想のずれ。上が予想より遅く寝た時 */
function drawErrors(d: Drawing, b: Box, f: MethodForecast) {
	const max = Math.max(60, ...f.history.map((h) => Math.abs(h.errorMinutes)));
	const step = b.w / f.history.length;
	const gap = Math.min(8, step * 0.2);
	const half = (b.h - AXIS) / 2;
	const zero = b.y + half;
	const every = Math.ceil(f.history.length / 12);
	d.rect(b.x, zero, b.w, 1, "dim");
	for (const [i, h] of f.history.entries()) {
		const size = (Math.abs(h.errorMinutes) / max) * half;
		const x = b.x + i * step;
		const top = h.errorMinutes > 0 ? zero - size : zero + 1;
		d.rect(x, top, step - gap, size, h.withinRange ? "fg" : "soft");
		if (i % every === 0)
			d.text(md(h.actual), x + (step - gap) / 2, b.y + b.h - 6, LABEL, {
				tone: "dim",
				anchor: "middle",
			});
	}
}

export function drawDay(d: Drawing, b: Box, data: Data, date: string) {
	axis(d, b, quarter);
	band(d, { ...b, y: b.y + 12, h: b.h - AXIS - 24 }, data, dayStart(date), 24, date);
}

const range = (list: Day[]) => `${md(list.at(-1)!.date)}–${md(list[0]!.date)}`;
type Source = { data: Data; list: Day[]; range: number; forecasts: () => MethodForecast[] };
type Figure = {
	title: string;
	/** 図だけの高さ */
	height: (s: Source) => number;
	/** 描く材料がなければ false */
	draw: (d: Drawing, b: Box, s: Source) => boolean | void;
	note?: (s: Source) => string;
	/** 推定の記録を薄く描く図 */
	legend?: boolean;
};
const FIGURES: Record<string, Figure> = {
	lengths: {
		title: COPY.sleep.lengths,
		height: () => 440,
		draw: (d, b, s) => drawLengths(d, b, s.list),
		legend: true,
	},
	hours: {
		title: COPY.sleep.hours,
		height: () => 340,
		draw: (d, b, s) => drawBars(d, b, hourBars(stats(s.list, s.range).asleepByHour)),
	},
	weekdays: {
		title: COPY.sleep.weekdays,
		height: () => 340,
		draw: (d, b, s) => drawBars(d, b, weekdayBars(stats(s.list, s.range).averageByWeekday)),
	},
	records: {
		title: COPY.sleep.records,
		height: (s) => s.list.length * 34 + AXIS,
		draw: (d, b, s) => drawRecords(d, b, s.data, s.list),
		legend: true,
	},
	actogram: {
		title: COPY.rhythm.actogram,
		height: (s) => Math.min(900, Math.max(240, s.list.length * 20)) + AXIS,
		draw: (d, b, s) => drawActogram(d, b, s.data, s.list),
		legend: true,
	},
	period: {
		title: COPY.rhythm.period,
		height: () => 380,
		draw: (d, b, s) => {
			const r = rhythm(recent(s.data, s.range));
			if (!r) return false;
			drawBars(d, b, periodBars(r));
		},
	},
	forecast: {
		title: "各手法の予想",
		height: () => 480,
		draw: (d, b, s) => {
			const list = s.forecasts();
			if (!list.length) return false;
			drawMethods(d, b, list);
		},
		note: () => "",
	},
	errors: {
		title: "予想のずれ",
		height: () => 440,
		draw: (d, b, s) => {
			const first = s.forecasts()[0];
			if (!first?.history.length) return false;
			drawErrors(d, b, first);
		},
		note: () => "",
	},
};

export const FIGURE_WIDTH = 1200;
const PAD = 48;
/** 1枚で意味が通るように、題と期間を付ける。ない図なら null */
export function figure(
	name: string,
	data: Data,
	dayCount: number,
	forecasts: () => MethodForecast[],
): { drawing: Drawing; title: string } | null {
	const every = days(data);
	const one = every.find((v) => name === `day/${v.date}`);
	const f: Figure | undefined = one
		? {
				title: `${md(one.date)} ${weekday(one.date)}`,
				height: () => 180,
				draw: (d, b) => drawDay(d, b, data, one.date),
				note: () => one.sleeps.map((s) => `${clock(s.start)}–${clock(s.end)}`).join("  ") || "–",
				legend: estimated(one),
			}
		: Object.hasOwn(FIGURES, name)
			? FIGURES[name]
			: undefined;
	if (!f || !every.length) return null;
	const source = { data, list: every.slice(0, dayCount), range: dayCount, forecasts };
	const h = f.height(source);
	const top = 112;
	const d = new Drawing(FIGURE_WIDTH, top + h + PAD - 12);
	const after = d.text(f.title, PAD, 66, 30, { font: "bold" });
	d.text(f.note ? f.note(source) : range(source.list), after + 18, 66, 20, { tone: "dim" });
	let right = d.width - PAD;
	const brand = d.measure("1zsleep", 20);
	d.text("1zsleep", right - brand, 66, 20, { tone: "dim" });
	right -= brand + 28;
	if (f.legend && source.list.some(estimated)) {
		const w = d.measure("推定", 18);
		d.text("推定", right - w, 66, 18, { tone: "dim" });
		d.rect(right - w - 24, 51, 16, 16, "soft");
	}
	const drawn = f.draw(d, { x: PAD, y: top, w: d.width - PAD * 2, h }, source);
	return drawn === false ? null : { drawing: d, title: f.title };
}
