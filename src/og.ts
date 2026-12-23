import { type Data, days, jst, period } from "./data.ts";

/** 共有したときの画像。文字も点で描き、フォントも画像ライブラリも使わない */
const W = 1200;
const HEIGHT = 630;
const [BG, FG, DIM, DOT] = [12, 250, 150, 44];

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
	h: "10101619111111",
	m: "00001a15151515",
	z: "00001f0204081f",
	s: "00000e100e011e",
	l: "0c04040404040e",
	e: "00000e111f100e",
	p: "00001e111e1010",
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
				for (let r = 0; r < 7; r++) {
					const bits = Number.parseInt(g.slice(r * 2, r * 2 + 2), 16);
					for (let i = 0; i < 5; i++)
						if (bits & (16 >> i)) this.rect(x + i * size, y + r * size, size, size, v);
				}
			x += 6 * size;
		}
		return x;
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

export async function ogImage(data: Data | null): Promise<Blob> {
	const c = new Canvas();
	for (let y = 124; y < 372; y += 12) for (let x = 64; x < 1136; x += 12) c.rect(x, y, 2, 2, DOT);
	c.rect(74, 56, 35, 13, FG);
	c.rect(64, 73, 33, 13, FG);
	c.rect(81, 90, 28, 13, FG);
	c.text("1zsleep", 132, 61, 5, FG);

	const last = data?.sleeps.at(-1);
	if (data && last) {
		const p = period(last);
		const date = jst(Date.parse(last.end)).slice(5, 10).replace("-", "/");
		c.text(date, 1136 - date.length * 30 + 5, 61, 5, DIM);

		const h = String(Math.floor(p.minutes / 60));
		const m = String(p.minutes % 60).padStart(2, "0");
		const big = `${h}h${m}m`;
		c.rect(64, 124, big.length * 120 + 12, 172, BG);
		c.text(big, 64, 136, 20, FG);
		const range = `${p.start.slice(11, 16)}-${p.end.slice(11, 16)}`;
		c.rect(64, 296, range.length * 42 + 12, 80, BG);
		c.text(range, 64, 312, 7, FG);

		const list = days(data).slice(0, 30).toReversed();
		const max = Math.max(480, ...list.map((d) => d.minutes));
		const step = Math.floor(1072 / 30);
		for (const [i, d] of list.entries()) {
			const x = 1136 - (list.length - i) * step;
			const tall = Math.round((d.minutes / max) * 170);
			if (!tall) continue;
			c.rect(x, 574 - tall, step - 5, tall, FG);
			if (d.sleeps.some((s) => s.estimated))
				for (let y = 576 - tall; y < 572; y++)
					for (let k = 2; k < step - 7; k++) if ((k + y) % 8 < 5) c.px[y * W + x + k] = BG;
		}
	}
	return png(c.px);
}
