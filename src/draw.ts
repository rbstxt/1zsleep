import GLYPHS from "./glyphs.json";

/** 図を一度だけ組み立て、SVG と PNG の両方に出す。文字は輪郭で持つので、どちらもフォントなしで同じ見た目になる */
export type Theme = "light" | "dark";
type Tone = "bg" | "fg" | "dim" | "soft" | "line";
type Font = keyof typeof GLYPHS;
type Shape = { tone: Tone; path: string; x: number; y: number; scale: number };
type TextOptions = {
	tone?: Tone;
	font?: Font;
	anchor?: "start" | "middle" | "end";
	/** 字間。文字の大きさに対する割合 */
	track?: number;
};

const TONES: Record<Theme, Record<Tone, number>> = {
	light: { bg: 255, fg: 12, dim: 102, soft: 180, line: 226 },
	dark: { bg: 12, fg: 250, dim: 150, soft: 92, line: 42 },
};
const glyph = (font: Font, c: string) =>
	(GLYPHS[font] as unknown as Record<string, [number, string]>)[c] ??
	([font === "mono" ? 600 : 260, ""] as const);
const n = (v: number) => String(+v.toFixed(2));

export class Drawing {
	shapes: Shape[] = [];
	width: number;
	height: number;
	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
	}
	rect(x: number, y: number, w: number, h: number, tone: Tone = "fg", radius = 0) {
		if (w <= 0 || h <= 0) return;
		const r = Math.min(radius, w / 2, h / 2);
		const [a, b] = [n(w - r), n(h - r)];
		const path = r
			? `M${n(r)} 0H${a}Q${n(w)} 0 ${n(w)} ${n(r)}V${b}Q${n(w)} ${n(h)} ${a} ${n(h)}H${n(r)}Q0 ${n(h)} 0 ${b}V${n(r)}Q0 0 ${n(r)} 0Z`
			: `M0 0H${n(w)}V${n(h)}H0Z`;
		this.shapes.push({ tone, path, x, y, scale: 1 });
	}
	measure(s: string, size: number, font: Font = "text", track = 0) {
		let width = 0;
		for (const c of s) width += (glyph(font, c)[0] / 1000 + track) * size;
		return width - track * size;
	}
	/** y は文字の下の線。返すのは文字の右端 */
	text(s: string, x: number, y: number, size: number, o: TextOptions = {}) {
		const { tone = "fg", font = "text", anchor = "start", track = 0 } = o;
		const width = this.measure(s, size, font, track);
		let at = x - (anchor === "end" ? width : anchor === "middle" ? width / 2 : 0);
		const end = at + width;
		for (const c of s) {
			const g = glyph(font, c);
			if (g[1]) this.shapes.push({ tone, path: g[1], x: at, y, scale: size / 1000 });
			at += (g[0] / 1000 + track) * size;
		}
		return end;
	}
}

export function toSvg(d: Drawing, theme: Theme, title: string): string {
	const color = (t: Tone) => `#${TONES[theme][t].toString(16).padStart(2, "0").repeat(3)}`;
	const shapes = d.shapes.map(
		(s) =>
			`<path fill="${color(s.tone)}" transform="translate(${n(s.x)} ${n(s.y)})${s.scale === 1 ? "" : ` scale(${+s.scale.toFixed(4)})`}" d="${s.path}"/>`,
	);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.width} ${d.height}" width="${d.width}" height="${d.height}" role="img"><title>${title}</title><rect width="100%" height="100%" fill="${color("bg")}"/>${shapes.join("")}</svg>`;
}

type Line = (x0: number, y0: number, x1: number, y1: number) => void;
/** 輪郭を直線に分ける。使う命令は M H V L Q Z だけ */
function trace(s: Shape, zoom: number, line: Line) {
	const k = s.scale * zoom;
	const [ox, oy] = [s.x * zoom, s.y * zoom];
	let [x, y, sx, sy] = [0, 0, 0, 0];
	const to = (a: number, b: number) => {
		line(ox + x * k, oy + y * k, ox + a * k, oy + b * k);
		[x, y] = [a, b];
	};
	for (const [, op, args] of s.path.matchAll(/([MHVLQZ])([^MHVLQZ]*)/g)) {
		const v = (args!.match(/-?[\d.]+/g) ?? []).map(Number);
		if (op === "M") {
			[x, y, sx, sy] = [v[0]!, v[1]!, v[0]!, v[1]!];
			// M に続く組は直線
			for (let i = 2; i < v.length; i += 2) to(v[i]!, v[i + 1]!);
		} else if (op === "Z") to(sx, sy);
		else if (op === "H") for (const a of v) to(a, y);
		else if (op === "V") for (const b of v) to(x, b);
		else if (op === "L") for (let i = 0; i < v.length; i += 2) to(v[i]!, v[i + 1]!);
		else
			for (let i = 0; i < v.length; i += 4) {
				const [px, py] = [x, y];
				const [cx, cy, ex, ey] = [v[i]!, v[i + 1]!, v[i + 2]!, v[i + 3]!];
				const size =
					(Math.abs(cx - px) + Math.abs(cy - py) + Math.abs(ex - cx) + Math.abs(ey - cy)) * k;
				const steps = Math.min(16, Math.max(2, Math.ceil(Math.sqrt(size))));
				for (let j = 1; j <= steps; j++) {
					const t = j / steps;
					const u = 1 - t;
					to(u * u * px + 2 * u * t * cx + t * t * ex, u * u * py + 2 * u * t * cy + t * t * ey);
				}
			}
	}
}

/** 1つの形を塗る。線が各マスを横切った面積を足していき、縁のマスは覆った割合だけ混ぜる */
function fill(px: Uint8Array, W: number, H: number, s: Shape, zoom: number, tone: number) {
	const lines: number[] = [];
	let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
	trace(s, zoom, (ax, ay, bx, by) => {
		lines.push(ax, ay, bx, by);
		x0 = Math.min(x0, ax, bx);
		x1 = Math.max(x1, ax, bx);
		y0 = Math.min(y0, ay, by);
		y1 = Math.max(y1, ay, by);
	});
	const [left, top] = [Math.floor(x0), Math.max(0, Math.floor(y0))];
	const w = Math.ceil(x1) - left + 2;
	const h = Math.min(H, Math.ceil(y1)) - top;
	if (!(w > 0 && h > 0)) return;
	const area = new Float32Array(w * h);
	for (let i = 0; i < lines.length; i += 4) {
		let [ax, ay, bx, by] = [
			lines[i]! - left,
			lines[i + 1]! - top,
			lines[i + 2]! - left,
			lines[i + 3]! - top,
		];
		if (ay === by) continue;
		const dir = ay < by ? 1 : -1;
		if (dir < 0) [ax, ay, bx, by] = [bx, by, ax, ay];
		const slope = (bx - ax) / (by - ay);
		for (let r = Math.max(0, Math.floor(ay)); r < Math.min(h, Math.ceil(by)); r++) {
			const [from, until] = [Math.max(ay, r), Math.min(by, r + 1)];
			const cover = (until - from) * dir;
			const [p, q] = [ax + (from - ay) * slope, ax + (until - ay) * slope];
			const [lo, hi] = p < q ? [p, q] : [q, p];
			const [c0, c1] = [Math.floor(lo), Math.max(Math.floor(lo) + 1, Math.ceil(hi))];
			// 通った列ごとに、その列より右が覆われる分を割り振る
			let before = 0;
			for (let c = c0; c < c1; c++) {
				const [a, b] = [Math.max(lo, c), Math.min(hi, c + 1)];
				const part = hi > lo ? (b - a) / (hi - lo) : 1;
				const inside = part * (c + 1 - (a + b) / 2);
				area[r * w + c]! += cover * (inside + before);
				before = part - inside;
			}
			area[r * w + c1]! += cover * before;
		}
	}
	for (let r = 0; r < h; r++) {
		let sum = 0;
		for (let c = 0; c < w; c++) {
			sum += area[r * w + c]!;
			const x = left + c;
			if (x < 0 || x >= W) continue;
			const alpha = Math.min(1, Math.abs(sum));
			if (alpha < 0.004) continue;
			const at = (top + r) * W + x;
			px[at] = Math.round(px[at]! + (tone - px[at]!) * alpha);
		}
	}
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
	let c = i;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(data.length + 12);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(new TextEncoder().encode(type), 4);
	out.set(data, 8);
	let c = 0xffffffff;
	for (const b of out.subarray(4, data.length + 8)) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
	view.setUint32(data.length + 8, ~c >>> 0);
	return out;
}

export async function toPng(d: Drawing, theme: Theme, zoom = 1): Promise<Blob> {
	const [W, H] = [Math.round(d.width * zoom), Math.round(d.height * zoom)];
	const px = new Uint8Array(W * H).fill(TONES[theme].bg);
	for (const s of d.shapes) fill(px, W, H, s, zoom, TONES[theme][s.tone]);
	const raw = new Uint8Array((W + 1) * H);
	for (let y = 0; y < H; y++) raw.set(px.subarray(y * W, (y + 1) * W), y * (W + 1) + 1);
	const packed = new Response(raw).body!.pipeThrough(new CompressionStream("deflate"));
	const head = new Uint8Array(13);
	const view = new DataView(head.buffer);
	view.setUint32(0, W);
	view.setUint32(4, H);
	head[8] = 8; // 8ビットのグレースケール
	return new Blob([
		Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
		chunk("IHDR", head),
		chunk("IDAT", new Uint8Array(await new Response(packed).arrayBuffer())),
		chunk("IEND", new Uint8Array()),
	]);
}
