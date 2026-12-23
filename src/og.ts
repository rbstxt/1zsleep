import {
	clock,
	type Data,
	type Day,
	DAY,
	dayStart,
	days,
	HOUR,
	jst,
	period,
	recent,
	stats,
} from "./data.ts";
import type { MethodForecast } from "./forecast.ts";
import { rhythm } from "./rhythm.ts";

/** 共有したときの画像。ページごとに中身を変える。文字も点で描き、フォントも画像ライブラリも使わない */
const W = 1200;
const HEIGHT = 630;
const [BG, FG, DIM, DOT] = [12, 250, 150, 44];
const [LEFT, RIGHT] = [64, 1136];

// 5×7。1行を5ビットで持つ
const FONT: Record<string, string> = {
	"0": "0e11131519110e",
	"1": "040c040404040e",
	"2": "0e11010204081f",
	"3": "1f02040201110e",
	"4": "02060a121f0202",
	"5": "1f101e0101110e",
	"6": "0608101e11110e",
	"7": "1f010204080808",
	"8": "0e11110e11110e",
	"9": "0e11110f01020c",
	":": "00040400040400",
	"-": "0000001f000000",
	"/": "00010204081000",
	a: "00000e010f110f",
	b: "10101e1111111e",
	c: "00000e1110110e",
	d: "01010f1111110f",
	e: "00000e111f100e",
	f: "06081e08080808",
	g: "00000f1111110f010e",
	h: "10101619111111",
	i: "04000c0404040e",
	j: "02000602020202120c",
	k: "10101214181412",
	l: "0c04040404040e",
	m: "00001a15151515",
	n: "00001619111111",
	o: "00000e1111110e",
	p: "00001e1111111e1010",
	q: "00000f1111110f0101",
	r: "00001619101010",
	s: "00000e100e011e",
	t: "08081e08080906",
	u: "0000111111130d",
	v: "00001111110a04",
	w: "0000111115150a",
	x: "0000110a040a11",
	y: "0000111111110f010e",
	z: "00001f0204081f",
	E: "1f10101e10101f",
	G: "0e11101711110f",
	I: "0e04040404040e",
	K: "11121418141211",
	L: "1010101010101f",
	M: "111b1515111111",
	S: "0f10100e01011e",
	T: "1f040404040404",
	".": "00000000000c0c",
	",": "000000000c0408",
	_: "0000000000001f",
	"+": "0004041f040400",
	">": "10080402040810",
	$: "040f140e051e04",
	"{": "02040408040402",
	"}": "08040402040408",
	'"': "0a0a0000000000",
};

class Canvas {
	readonly px = new Uint8Array(W * HEIGHT).fill(BG);
	rect(x: number, y: number, w: number, h: number, v: number) {
		for (let j = y; j < y + h; j++) this.px.fill(v, j * W + x, j * W + x + w);
	}
	text(s: string, x: number, y: number, size: number, v: number): number {
		for (const c of s) {
			const g = FONT[c];
			if (g)
				for (let r = 0; r < g.length / 2; r++) {
					const bits = Number.parseInt(g.slice(r * 2, r * 2 + 2), 16);
					for (let i = 0; i < 5; i++)
						if (bits & (16 >> i)) this.rect(x + i * size, y + r * size, size, size, v);
				}
			x += 6 * size;
		}
		return x;
	}
	/** 推定は斜線にする */
	bar(x: number, y: number, w: number, h: number, estimated = false) {
		this.rect(x, y, w, h, FG);
		if (!estimated) return;
		for (let j = y + 2; j < y + h - 2; j++)
			for (let i = x + 2; i < x + w - 2; i++) if ((i - x + j) % 8 < 5) this.px[j * W + i] = BG;
	}
	/** 点の地。文字を載せる所は text の前に rect で抜く */
	dots(y: number, h: number) {
		for (let j = y; j < y + h; j += 12)
			for (let i = LEFT; i < RIGHT; i += 12) this.rect(i, j, 2, 2, DOT);
	}
	/** 地を抜いてから書く */
	label(s: string, x: number, y: number, size: number, v = FG) {
		this.rect(x, y - 12, Math.min(W - x, s.length * 6 * size + 12), size * 7 + 24, BG);
		this.text(s, x, y, size, v);
	}
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c;
});
function chunk(type: string, body: Uint8Array): Uint8Array {
	const out = new Uint8Array(body.length + 12);
	const view = new DataView(out.buffer);
	view.setUint32(0, body.length);
	out.set(new TextEncoder().encode(type), 4);
	out.set(body, 8);
	let c = 0xffffffff;
	for (const b of out.subarray(4, body.length + 8)) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
	view.setUint32(body.length + 8, ~c >>> 0);
	return out;
}
async function png(px: Uint8Array): Promise<Blob> {
	const raw = new Uint8Array((W + 1) * HEIGHT);
	for (let y = 0; y < HEIGHT; y++) raw.set(px.subarray(y * W, (y + 1) * W), y * (W + 1) + 1);
	const packed = new Response(raw).body!.pipeThrough(new CompressionStream("deflate"));
	const head = new Uint8Array(13);
	const view = new DataView(head.buffer);
	view.setUint32(0, W);
	view.setUint32(4, HEIGHT);
	head[8] = 8; // 8ビットのグレースケール
	return new Blob([
		Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
		chunk("IHDR", head),
		chunk("IDAT", new Uint8Array(await new Response(packed).arrayBuffer())),
		chunk("IEND", new Uint8Array()),
	]);
}

const long = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
const date = (iso: string) => iso.slice(5, 10).replace("-", "/");

/** 直近 n 日の長さ。右端が最後の日 */
function columns(c: Canvas, list: Day[], bottom: number, height: number) {
	const max = Math.max(480, ...list.map((d) => d.minutes));
	const step = Math.floor((RIGHT - LEFT) / list.length);
	for (const [i, d] of list.toReversed().entries()) {
		const tall = Math.round((d.minutes / max) * height);
		if (tall)
			c.bar(
				RIGHT - (list.length - i) * step,
				bottom - tall,
				step - 5,
				tall,
				d.sleeps.some((s) => s.estimated),
			);
	}
}

/** from から hours 時間を画面の幅に広げ、寝ていた時間を塗る */
function track(c: Canvas, data: Data, from: number, hours: number, y: number, h: number) {
	const x = (t: number) =>
		Math.round(LEFT + Math.min(1, Math.max(0, (t - from) / (hours * HOUR))) * (RIGHT - LEFT));
	for (const s of data.sleeps) {
		const [a, b] = [x(Date.parse(s.start)), x(Date.parse(s.end))];
		if (b > a) c.bar(a, y, b - a, h, s.estimated && h > 8);
	}
}

type Source = { data: Data; list: Day[]; forecasts: () => MethodForecast[] };
type Draw = (c: Canvas, s: Source) => void;

/** 黒い画面に打ったように見せる。> で始まる行は明るくする */
const lines =
	(size: number, make: (s: Source) => string[]): Draw =>
	(c, s) => {
		const gap = size * 13;
		c.dots(124, 456);
		for (const [i, line] of make(s).entries())
			c.label(
				line.replace(/^>/, ""),
				LEFT,
				(i ? 160 : 148) + i * gap,
				size,
				line.startsWith(">") ? FG : DIM,
			);
	};

const latest: Draw = (c, { data, list }) => {
	const p = period(data.sleeps.at(-1)!);
	c.dots(124, 248);
	c.label(long(p.minutes), LEFT, 136, 20);
	c.label(`${clock(p.start)}-${clock(p.end)}`, LEFT, 312, 7);
	columns(c, list.slice(0, 30), 574, 170);
};

const DRAW: Record<string, Draw> = {
	"/": latest,
	"/sleep": (c, { data, list }) => {
		const s = stats(list, 30);
		c.dots(124, 100);
		c.label(long(s.averageMinutes), LEFT, 142, 9);
		c.label("30 days avg", 420, 163, 6, DIM);
		const shown = list.slice(0, 14);
		for (const [i, d] of shown.entries()) {
			const y = 252 + i * 24;
			c.rect(LEFT, y + 17, RIGHT - LEFT, 1, DOT);
			track(c, data, dayStart(d.date), 24, y, 16);
		}
	},
	"/rhythm": (c, { data, list }) => {
		const r = rhythm(recent(data, 30));
		c.dots(124, 100);
		if (r) {
			const [h, m] = [Math.abs(r.driftMinutesPerDay) / 60, Math.abs(r.driftMinutesPerDay) % 60];
			const sign = r.driftMinutesPerDay < 0 ? "-" : "+";
			c.label(`${r.periodHours.toFixed(1)}h`, LEFT, 142, 9);
			c.label(`${sign}${Math.floor(h)}:${String(m).padStart(2, "0")}/day`, 400, 163, 6, DIM);
		}
		const shown = list.slice(0, 30).toReversed();
		const row = Math.min(24, Math.floor(336 / shown.length));
		for (const [i, d] of shown.entries())
			track(c, data, Date.parse(`${d.date}T00:00:00+09:00`), 48, 248 + i * row, row - 3);
		c.rect(600, 248, 1, shown.length * row, DIM);
	},
	"/forecast": (c, s) => {
		const list = s.forecasts();
		const [first] = list;
		if (!first) return latest(c, s);
		c.dots(124, 100);
		c.label(`${clock(first.bedtime)}-${clock(first.wakeTime)}`, LEFT, 142, 9);
		c.label(date(first.bedtime), 720, 163, 6, DIM);
		const from = Math.min(...list.map((f) => Date.parse(f.bedtime))) - 2 * HOUR;
		const to = Math.max(...list.map((f) => Date.parse(f.wakeTime))) + 2 * HOUR;
		const x = (iso: string) =>
			Math.round(LEFT + ((Date.parse(iso) - from) / (to - from)) * (RIGHT - LEFT));
		for (const [i, f] of list.entries()) {
			const y = 256 + i * 32;
			c.rect(LEFT, y + 10, RIGHT - LEFT, 1, DOT);
			c.rect(x(f.bedtime), y, x(f.wakeTime) - x(f.bedtime), 22, i ? DIM : FG);
		}
	},
	"/calendar": (c, { list }) => {
		// 5週間。寝た長さだけ下から塗る
		const by = new Map(list.map((d) => [d.date, d]));
		const last = Date.parse(list[0]!.date);
		const end = last + (6 - new Date(last).getUTCDay()) * DAY;
		for (let i = 0; i < 35; i++) {
			const day = new Date(end - (34 - i) * DAY).toISOString().slice(0, 10);
			const [x, y] = [LEFT + (i % 7) * 154, 136 + Math.floor(i / 7) * 90];
			c.rect(x, y, 148, 84, DOT);
			c.rect(x + 1, y + 1, 146, 82, BG);
			const d = by.get(day);
			if (d?.minutes) {
				const tall = Math.min(82, Math.round((d.minutes / 840) * 82));
				c.rect(x + 1, y + 83 - tall, 146, tall, 95);
			}
			c.text(String(+day.slice(8)), x + 10, y + 10, 4, FG);
		}
	},
	"/data": lines(5, ({ list }) => [
		">date,start,end,minutes",
		...list
			.flatMap((d) =>
				d.sleeps.map((s) => [d.date, clock(s.start), clock(s.end), s.minutes].join(",")),
			)
			.slice(0, 6),
	]),
	"/about": (c, { data }) => {
		const p = period(data.sleeps.at(-1)!);
		c.dots(124, 456);
		c.label("off", LEFT, 160, 9, DIM);
		c.label(clock(p.start), LEFT, 250, 13);
		c.label("on", 720, 160, 9, DIM);
		c.label(clock(p.end), 720, 250, 13);
		c.rect(LEFT, 420, RIGHT - LEFT, 120, FG);
	},
	"/docs": lines(6, ({ data }) => {
		const p = period(data.sleeps.at(-1)!);
		return [
			">GET /api/latest",
			"{",
			`  "start": "${clock(p.start)}",`,
			`  "end": "${clock(p.end)}",`,
			`  "minutes": ${p.minutes}`,
			"}",
		].map((s) => s.replaceAll(": ", " : "));
	}),
	"/docs/mcp": lines(6, () => [
		">sleep.1zworks.com/mcp",
		"get_sleep_stats",
		"get_sleep_rhythm",
		"forecast_next_sleep",
	]),
	"/docs/cli": lines(6, ({ data, list }) => {
		const p = period(data.sleeps.at(-1)!);
		return [
			">$ 1zsleep latest",
			`${clock(p.start)}-${clock(p.end)} ${long(p.minutes)}`,
			"",
			">$ 1zsleep stats",
			`average ${long(stats(list, 7).averageMinutes)}`,
		];
	}),
	"/docs/skill": lines(10, () => [">SKILL.md", "name: read-sleep"]),
};

const day =
	(d: Day): Draw =>
	(c, { data }) => {
		c.dots(124, 248);
		c.label(long(d.minutes), LEFT, 136, 20);
		const times = d.sleeps.map((s) => `${clock(s.start)}-${clock(s.end)}`).slice(0, 2);
		if (times.length) c.label(times.join(" "), LEFT, 312, 7);
		for (let i = 0; i <= 4; i++) {
			const x = LEFT + i * 268 - (i === 4 ? 1 : 0);
			c.rect(x, 410, 1, 130, DIM);
			const h = String((18 + i * 6) % 24);
			c.text(h, Math.min(RIGHT - h.length * 18, x), 552, 3, DIM);
		}
		track(c, data, dayStart(d.date), 24, 420, 110);
	};

/** path はページの場所。ないページなら null */
export async function ogImage(
	path: string,
	data: Data | null,
	forecasts: () => MethodForecast[],
): Promise<Blob | null> {
	const list = data ? days(data) : [];
	const one = path.startsWith("/sleep/") ? list.find((d) => path === `/sleep/${d.date}`) : null;
	const draw = one ? day(one) : Object.hasOwn(DRAW, path) ? DRAW[path]! : null;
	if (!draw) return null;
	const c = new Canvas();
	c.rect(74, 56, 35, 13, FG);
	c.rect(64, 73, 33, 13, FG);
	c.rect(81, 90, 28, 13, FG);
	const x = c.text("1zsleep", 132, 61, 5, FG);
	if (path !== "/" && !one) c.text(path, x, 61, 5, DIM);
	const last = data?.sleeps.at(-1);
	if (data && last) {
		const right = date(one ? one.date : jst(Date.parse(last.end)));
		c.text(right, RIGHT - right.length * 30 + 5, 61, 5, DIM);
		draw(c, { data, list, forecasts });
	} else c.dots(124, 456);
	return png(c.px);
}
