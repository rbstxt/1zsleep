import { clock, type Data, type Day, DAY, dayOf, dayStart, duration, HOUR, jst } from "./data.ts";
import type { MethodForecast } from "./forecast.ts";
import type { Rhythm } from "./rhythm.ts";

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
export const weekday = (date: string) => WEEK[new Date(date).getUTCDay()]!;
export const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
export const signed = (v: number, f: (n: number) => string) =>
	`${v < 0 ? "−" : "+"}${f(Math.abs(v))}`;
export const pct = (n: number) => `${+(n * 100).toFixed(2)}%`;
/** 2026-12-24T04:30 → 12/24 */
export const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

/** 1日を18:00から24時間の帯にして、寝ていた時間を塗る。翌日の記録に入る睡眠は薄くする。lines なら1回ごとに段を分け、時刻の行とそろえる */
export function lane(date: string, data: Data, lines = false): string {
	const from = dayStart(date);
	const own = data.sleeps.filter((s) => dayOf(Date.parse(s.end)) === date);
	const n = lines ? Math.max(1, own.length) : 1;
	const bars = data.sleeps
		.map((s) => {
			const a = Math.max(Date.parse(s.start), from);
			const b = Math.min(Date.parse(s.end), from + DAY);
			if (b <= a) return "";
			const at = own.indexOf(s);
			const cls = [s.estimated && "est", at < 0 && "over"].filter(Boolean).join(" ");
			const line = n > 1 ? `;--i:${at < 0 ? n - 1 : at}` : "";
			return `<i${cls ? ` class="${cls}"` : ""}${s.estimated ? ' title="推定"' : ""} style="left:${pct((a - from) / DAY)};width:${pct((b - a) / DAY)}${line}"></i>`;
		})
		.join("");
	return `<span class="lane"${n > 1 ? ` style="--n:${n}"` : ""}>${bars}</span>`;
}
export const TICKS = `<span class="ticks"><b style="left:0">18</b><b style="left:25%">0</b><b style="left:50%">6</b><b style="left:75%">12</b><b style="left:100%">18</b></span>`;

function row(day: Day, data: Data): string {
	const cell = (f: (s: Day["sleeps"][number]) => string) => day.sleeps.map(f).join("<br>") || "–";
	return `<tr><th scope="row"><a href="/sleep/${day.date}"><time datetime="${day.date}">${md(day.date)} <small>${weekday(day.date)}</small></time></a><span class="m">${cell((s) => `${clock(s.start)}–${clock(s.end)}`)}</span></th><td class="w">${cell((s) => clock(s.start))}</td><td class="w">${cell((s) => clock(s.end))}</td><td class="track">${lane(day.date, data, true)}</td><td>${day.minutes ? hm(day.minutes) : "0"}</td><td class="w dim">${cell((s) => (s.awakeBefore === null ? "–" : hm(s.awakeBefore)))}</td></tr>`;
}
export const records = (list: Day[], data: Data) =>
	`<table><thead><tr><th scope="col"><span class="sr">日付</span></th><th scope="col" class="w">就寝</th><th scope="col" class="w">起床</th><th scope="col">${TICKS}</th><th scope="col">睡眠</th><th scope="col" class="w">起きていた</th></tr></thead>
<tbody>${list.map((d) => row(d, data)).join("\n")}</tbody></table>`;

/** 日ごとの棒グラフ。左が古い日 */
export function columns(list: Day[], average: number): string {
	const max = Math.max(480, ...list.map((d) => d.minutes));
	const every = Math.ceil(list.length / 12);
	const cols = list
		.toReversed()
		.map((d, i) => {
			const back = list.length - 1 - i;
			const label = back % every ? "" : md(d.date);
			// 狭い画面では日付を1つおきに隠す
			const sparse = list.length > 14 && (back / every) % 2 === 1;
			return `<a href="/sleep/${d.date}" title="${md(d.date)} ${duration(d.minutes)}"><span class="bar${d.sleeps.some((s) => s.estimated) ? " est" : ""}" style="height:${pct(d.minutes / max)}">${list.length <= 14 ? `<b>${hm(d.minutes)}</b>` : ""}</span><small${sparse ? ' class="alt"' : ""}>${label}</small></a>`;
		})
		.join("");
	return `<div class="cols"><span class="mean" style="--y:${+(average / max).toFixed(4)}"></span>${cols}</div>`;
}

const cells = (items: { title: string; share: number; label: string; low?: boolean }[], cls = "") =>
	`<div class="hours${cls}" style="--n:${items.length}">${items
		.map(
			(c) =>
				`<span title="${c.title}"><span class="cell"><i${c.low ? ' class="low"' : ""} style="height:${pct(c.share)}"></i></span><small>${c.label}</small></span>`,
		)
		.join("")}</div>`;
export const hours = (share: number[]) =>
	cells(
		share.map((v, h) => ({
			title: `${h}時台 ${Math.round(v * 100)}%`,
			share: v,
			label: h % 6 ? "" : String(h),
		})),
	);
export function weekdays(average: (number | null)[]): string {
	const max = Math.max(480, ...average.map((v) => v ?? 0));
	return cells(
		average.map((v, i) => ({
			title: `${WEEK[i]} ${v === null ? "–" : duration(v)}`,
			share: (v ?? 0) / max,
			label: `${WEEK[i]} ${v === null ? "–" : hm(v)}`,
		})),
		" week",
	);
}
export function periodogram(r: Rhythm): string {
	const max = Math.max(...r.periodogram.map((p) => p.power));
	return cells(
		r.periodogram.map((p) => ({
			title: `${p.hours}時間`,
			share: p.power / max,
			label: p.hours % 2 ? "" : String(p.hours),
			low: p.power !== max,
		})),
	);
}

/** 1行が1日、横軸は48時間。同じ日が右半分と次の行の左半分に出るので、ずれが斜めの線に見える */
export function actogram(data: Data, list: Day[]): string {
	const dates = list.map((d) => d.date).toReversed();
	const ROW = 10;
	const height = dates.length * ROW;
	const rects = dates
		.flatMap((date, i) => {
			const from = Date.parse(`${date}T00:00:00+09:00`);
			return data.sleeps.map((s) => {
				const a = Math.max(0, (Date.parse(s.start) - from) / HOUR);
				const b = Math.min(48, (Date.parse(s.end) - from) / HOUR);
				if (b <= a) return "";
				return `<rect x="${(a * 10).toFixed(1)}" y="${i * ROW + 1}" width="${((b - a) * 10).toFixed(1)}" height="${ROW - 2}"${s.estimated ? ' class="soft"' : ""}/>`;
			});
		})
		.join("");
	const lines = [120, 240, 360]
		.map((x) => `<path d="M${x} 0V${height}"${x === 240 ? ' class="mid"' : ""}/>`)
		.join("");
	const every = Math.ceil(dates.length / 12);
	return `<div class="acto"><div class="days">${dates.map((d, i) => `<small>${i % every ? "" : md(d)}</small>`).join("")}</div><svg viewBox="0 0 480 ${height}" preserveAspectRatio="none" style="height:${Math.min(36, Math.max(12, dates.length * 0.9))}rem" role="img" aria-label="${md(dates[0]!)}から${md(dates.at(-1)!)}まで、寝ていた時間">${lines}${rects}</svg><div class="axis">${[0, 12, 24, 36, 48].map((h) => `<small style="left:${pct(h / 48)}">${h % 24}</small>`).join("")}</div></div>`;
}

/** 全手法の予想を同じ時間軸に並べる。細い線が就寝の幅、太い帯が予想の睡眠 */
export function compare(
	list: MethodForecast[],
	name: (id: string) => string,
	adopted: string,
): string {
	const times = list.flatMap((f) => [Date.parse(f.bedtimeEarliest), Date.parse(f.wakeTime)]);
	const ends = [...times, ...list.map((f) => Date.parse(f.bedtimeLatest))];
	const from = Math.floor(Math.min(...ends) / HOUR) * HOUR;
	const span = Math.ceil(Math.max(...ends) / HOUR) * HOUR - from;
	const x = (iso: string) => (Date.parse(iso) - from) / span;
	const ticks: string[] = [];
	for (let t = from; t <= from + span; t += HOUR) {
		const s = jst(t);
		const h = +s.slice(11, 13);
		if (h % 6 === 0)
			ticks.push(
				`<b class="${h ? "" : "day"}" style="left:${pct((t - from) / span)}"><small>${h || md(s)}</small></b>`,
			);
	}
	const rows = list
		.map((f) => {
			const [a, b, c, d] = [f.bedtimeEarliest, f.bedtimeLatest, f.bedtime, f.wakeTime].map(x);
			return `<li${f.method === adopted ? ' class="on"' : ""}><a href="#${f.method}">${name(f.method)}</a><span class="plot" title="${md(f.bedtime)} ${clock(f.bedtime)}–${clock(f.wakeTime)}"><u style="left:${pct(a!)};width:${pct(b! - a!)}"></u><i style="left:${pct(c!)};width:${pct(d! - c!)}"></i></span></li>`;
		})
		.join("");
	return `<div class="compare"><div class="scale" aria-hidden="true">${ticks.join("")}</div><ul>${rows}</ul></div>`;
}

/** 過去の予想のずれ。上が予想より遅く寝た時、下が早く寝た時 */
export function misses(f: MethodForecast): string {
	const max = Math.max(60, ...f.history.map((h) => Math.abs(h.errorMinutes)));
	const every = Math.ceil(f.history.length / 10);
	return `<div class="misses">${f.history
		.map((h, i) => {
			const size = pct(Math.abs(h.errorMinutes) / max / 2);
			const side = h.errorMinutes >= 0 ? "bottom" : "top";
			return `<span title="${md(h.actual)} ${clock(h.actual)}（予想 ${clock(h.predicted)}、${signed(h.errorMinutes, hm)}）"><i${h.withinRange ? "" : ' class="low"'} style="${side}:50%;height:${size}"></i><small>${i % every ? "" : md(h.actual)}</small></span>`;
		})
		.join("")}</div>`;
}
