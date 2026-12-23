import { hm, md } from "./charts.ts";
import COPY from "./copy.json";
import { clock, type Data, DAY, type Day, days, jst, period, recent, stats } from "./data.ts";
import { Drawing, toPng } from "./draw.ts";
import {
	drawActogram,
	drawDay,
	drawLengths,
	drawMethods,
	drawRecords,
	type Box,
} from "./figures.ts";
import type { MethodForecast } from "./forecast.ts";
import { rhythm } from "./rhythm.ts";

/** 共有したときの画像。ページごとに中身を変える */
const [W, H, PAD] = [1200, 630, 64];
const WIDE = W - PAD * 2;

type Source = { data: Data; list: Day[]; forecasts: () => MethodForecast[] };
type Draw = (d: Drawing, s: Source) => void;

/** 大きい数字と、その右の補足。「時間」と「分」は小さくする */
function headline(d: Drawing, big: string, side: string[], size = 150) {
	let x = PAD - size * 0.05;
	for (const part of big.match(/時間|分|[^時分]+/g) ?? []) {
		const unit = /時|分/.test(part);
		x = unit
			? d.text(part, x + size * 0.06, 262, size * 0.36, { font: "bold" }) + size * 0.06
			: d.text(part, x, 262, size, { font: "bold", track: -0.05 });
	}
	for (const [i, s] of side.entries())
		d.text(s, x + 32, 262 - (side.length - 1 - i) * 44, 32, { tone: "dim" });
}
const long = (m: number) => `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ""}`;
const lower: Box = { x: PAD, y: 320, w: WIDE, h: 246 };
const at = (p: { start: string; end: string }) => `${clock(p.start)}–${clock(p.end)}`;

/** 先頭の行だけ明るくする */
const lines =
	(size: number, make: (s: Source) => string[]): Draw =>
	(d, s) => {
		for (const [i, line] of make(s).entries())
			d.text(line, PAD, 214 + i * size * 1.6, size, { font: "mono", tone: i ? "dim" : "fg" });
	};

const latest: Draw = (d, { data, list }) => {
	const p = period(data.sleeps.at(-1)!);
	headline(d, long(p.minutes), [at(p)]);
	drawLengths(d, lower, list.slice(0, 30), false);
};

const DRAW: Record<string, Draw> = {
	"/": latest,
	"/sleep": (d, { data, list }) => {
		headline(d, long(stats(list, 30).averageMinutes), ["30日の平均"]);
		drawRecords(d, lower, data, list.slice(0, 14), false);
	},
	"/rhythm": (d, { data, list }) => {
		const r = rhythm(recent(data, 30));
		if (r) {
			const drift = r.driftMinutesPerDay;
			headline(d, `${r.periodHours.toFixed(1)}h`, [
				`毎日${hm(Math.abs(drift))}${drift < 0 ? "早く" : "遅く"}なる`,
			]);
		}
		drawActogram(d, lower, data, list.slice(0, 30), false);
	},
	"/forecast": (d, s) => {
		const list = s.forecasts();
		const [first] = list;
		if (!first) return latest(d, s);
		headline(d, `${clock(first.bedtime)}–${clock(first.wakeTime)}`, [md(first.bedtime)], 124);
		drawMethods(d, lower, list, false);
	},
	"/calendar": (d, { list }) => {
		// 5週間。寝た長さだけ下から塗る
		const by = new Map(list.map((v) => [v.date, v]));
		const last = Date.parse(list[0]!.date);
		const end = last + (6 - new Date(last).getUTCDay()) * DAY;
		const [w, h, gap] = [WIDE / 7, 86, 8];
		for (let i = 0; i < 35; i++) {
			const date = new Date(end - (34 - i) * DAY).toISOString().slice(0, 10);
			const [x, y] = [PAD + (i % 7) * w, 142 + Math.floor(i / 7) * h];
			d.rect(x, y, w - gap, h - gap, "line");
			const tall = Math.min(1, (by.get(date)?.minutes ?? 0) / 840) * (h - gap);
			d.rect(x, y + h - gap - tall, w - gap, tall, "soft");
			d.text(String(+date.slice(8)), x + 14, y + 32, 24);
		}
	},
	"/data": lines(31, ({ list }) => [
		"date,start,end,minutes",
		...list
			.flatMap((v) => v.sleeps.map((s) => [v.date, clock(s.start), clock(s.end), s.minutes].join()))
			.slice(0, 7),
	]),
	"/about": (d, { data }) => {
		const p = period(data.sleeps.at(-1)!);
		const right = W - PAD;
		d.text("消灯", PAD, 236, 34, { tone: "dim" });
		d.text("点灯", right, 236, 34, { tone: "dim", anchor: "end" });
		d.text(clock(p.start), PAD - 6, 376, 140, { font: "bold", track: -0.05 });
		d.text(clock(p.end), right, 376, 140, { font: "bold", track: -0.05, anchor: "end" });
		d.rect(PAD, 440, WIDE, 126);
	},
	"/docs": lines(38, ({ data }) => {
		const p = period(data.sleeps.at(-1)!);
		return [
			"GET /api/latest",
			"{",
			`  "start": "${clock(p.start)}",`,
			`  "end": "${clock(p.end)}",`,
			`  "minutes": ${p.minutes}`,
			"}",
		];
	}),
	"/docs/mcp": lines(42, () => [
		"sleep.1zworks.com/mcp",
		"get_sleep_stats",
		"get_sleep_rhythm",
		"forecast_next_sleep",
	]),
	"/docs/cli": lines(42, ({ data, list }) => {
		const p = period(data.sleeps.at(-1)!);
		return [
			"$ 1zsleep latest",
			`${at(p)}  ${hm(p.minutes)}`,
			"",
			"$ 1zsleep stats",
			hm(stats(list, 7).averageMinutes),
		];
	}),
	"/docs/skill": lines(72, () => ["SKILL.md", "read-sleep"]),
};
const TITLES: Record<string, string> = {
	"/": "",
	"/sleep": COPY.pages.sleep.title,
	"/rhythm": COPY.pages.rhythm.title,
	"/forecast": COPY.pages.forecast.title,
	"/calendar": COPY.pages.calendar.title,
	"/data": COPY.pages.data.title,
	"/about": COPY.pages.about.title,
	"/docs": COPY.pages.docs.title,
	"/docs/mcp": COPY.pages.mcp.title,
	"/docs/cli": COPY.pages.cli.title,
	"/docs/skill": COPY.pages.skill.title,
};

const day =
	(v: Day): Draw =>
	(d, { data }) => {
		headline(d, long(v.minutes), v.sleeps.slice(0, 2).map(at));
		drawDay(d, lower, data, v.date);
	};

/** path はページの場所。ないページなら null */
export async function ogImage(
	path: string,
	data: Data | null,
	forecasts: () => MethodForecast[],
): Promise<Blob | null> {
	const list = data ? days(data) : [];
	const one = path.startsWith("/sleep/") ? list.find((v) => path === `/sleep/${v.date}`) : null;
	const draw = one ? day(one) : Object.hasOwn(DRAW, path) ? DRAW[path]! : null;
	if (!draw) return null;
	const d = new Drawing(W, H);
	d.rect(PAD + 7, 56, 25, 10);
	d.rect(PAD, 70, 23, 10);
	d.rect(PAD + 12, 84, 20, 10);
	d.text("1zsleep", PAD + 50, 87, 34);
	const last = data?.sleeps.at(-1);
	const title = one ? md(one.date) : TITLES[path] || (last ? md(jst(Date.parse(last.end))) : "");
	d.text(title, W - PAD, 87, 30, { tone: "dim", anchor: "end" });
	if (data && last) draw(d, { data, list, forecasts });
	return toPng(d, "dark");
}
