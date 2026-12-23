import { env } from "cloudflare:workers";
import { forecastAll, type MethodForecast, MODEL } from "./forecast.ts";

/** 時刻は分単位の UTC (ISO 8601) */
/** estimated = 就寝か起床のどちらかが、電気の操作ではなく推測 */
export type Sleep = { start: string; end: string; estimated?: true };
/** awakeUntil = 更新した時に起きているとわかっていた最後の時刻。予想の計算だけに使い、公開しない */
/** forecasts = 公開する時に済ませた予想。重い計算を、最初に見た人に待たせない */
export type Data = {
	updatedAt: string;
	sleeps: Sleep[];
	awakeUntil?: string;
	forecasts?: { model: number; list: MethodForecast[] };
};
/** awakeBefore = 前に起きてから、この睡眠までの分。最初の記録は null */
export type Period = {
	start: string;
	end: string;
	minutes: number;
	awakeBefore: number | null;
	estimated: boolean;
};
export type Day = { date: string; minutes: number; sleeps: Period[] };

const KEY = "sleep";
const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
const JST = 9 * HOUR;

export const jst = (t: number) => new Date(t + JST).toISOString();
/** 次の更新時刻: updatedAt より後の 0:00 JST。過ぎていれば now より後の 0:00 JST */
export function nextUpdateAt(
	updatedAt: string | null | undefined,
	now = Date.now(),
): string | null {
	if (!updatedAt) return null;
	const t = Date.parse(updatedAt);
	if (Number.isNaN(t)) return null;
	const after = (x: number) => Math.floor((x - 15 * HOUR) / DAY + 1) * DAY + 15 * HOUR;
	return new Date(after(t) > now ? after(t) : after(now)).toISOString();
}
export const jstIso = (t: number) => `${jst(t).slice(0, 16)}:00+09:00`;
export const clock = (iso: string) => jst(Date.parse(iso)).slice(11, 16);
/** 1日は前日の18:00から当日の18:00まで。夜の睡眠が、起きた日の1行に収まる */
export const dayOf = (t: number) => jst(t + 6 * HOUR).slice(0, 10);
export const dayStart = (date: string) => Date.parse(`${date}T00:00:00+09:00`) - 6 * HOUR;
export const isDate = (s: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(s) &&
	!Number.isNaN(Date.parse(s)) &&
	new Date(s).toISOString().startsWith(s);

export async function load(): Promise<Data | null> {
	return env.DATA.get<Data>(KEY, "json");
}

/** 電気の操作。on = つけた、off = 消した、guess = 操作の記録がなく推測した時刻 */
export type Light = { at: string; on: boolean; guess?: true };
const LIGHTS = "lights";
/** 消灯から点灯までがこれより短ければ、睡眠と数えない */
const MIN_SLEEP = 3 * HOUR;
const KEEP = 400 * DAY;

/** 消した時刻から、次につけた時刻まで。続けて消していたら最後の消灯から数える */
export function computeSleeps(lights: Light[]): Sleep[] {
	const out: Sleep[] = [];
	let off: number | null = null;
	let guessed = false;
	for (const { at, on, guess } of lights) {
		const t = Math.floor(Date.parse(at) / MIN) * MIN;
		if (!on) {
			off = t;
			guessed = !!guess;
		} else {
			if (off !== null && t - off >= MIN_SLEEP)
				out.push({
					start: new Date(off).toISOString(),
					end: new Date(t).toISOString(),
					...(guessed || guess ? { estimated: true as const } : {}),
				});
			off = null;
		}
	}
	return out;
}

/** 送られてきた操作を確かめる。おかしければ null */
export function parseLights(input: unknown, now = Date.now()): Light[] | null {
	const list = (input as { lights?: unknown } | null)?.lights;
	if (!Array.isArray(list) || list.length > 5000) return null;
	const out: Light[] = [];
	for (const e of list as (Record<string, unknown> | null)[]) {
		if (typeof e?.at !== "string" || typeof e.on !== "boolean") return null;
		const t = Date.parse(e.at);
		if (Number.isNaN(t) || t > now + 5 * MIN) return null;
		out.push({
			at: new Date(t).toISOString(),
			on: e.on,
			...(e.guess === true ? { guess: true as const } : {}),
		});
	}
	return out;
}

/** 何度送られても同じ操作は増えない。同じ時刻なら届いた順 */
export async function addLights(incoming: Light[]): Promise<number> {
	const old = (await env.DATA.get<Light[]>(LIGHTS, "json")) ?? [];
	const seen = new Map([...old, ...incoming].map((e) => [`${e.at}${e.on}`, e]));
	const all = [...seen.values()]
		.filter((e) => Date.parse(e.at) > Date.now() - KEEP)
		.toSorted((a, b) => a.at.localeCompare(b.at));
	if (all.length !== old.length) await env.DATA.put(LIGHTS, JSON.stringify(all));
	return all.length;
}

/** 貯めた操作から睡眠を計算して公開する（毎日 0:00） */
export async function publish(now = Date.now()): Promise<Data> {
	const lights = (await env.DATA.get<Light[]>(LIGHTS, "json")) ?? [];
	const last = lights.at(-1);
	const data: Data = {
		updatedAt: new Date(now).toISOString(),
		sleeps: computeSleeps(lights),
		// 消したままなら、もう寝ているかもしれない
		...(last ? { awakeUntil: last.on ? new Date(now).toISOString() : last.at } : {}),
	};
	data.forecasts = { model: MODEL, list: forecastAll(data.sleeps, data.awakeUntil) };
	await env.DATA.put(KEY, JSON.stringify(data));
	return data;
}

export function period(s: Sleep, prev?: Sleep): Period {
	const [a, b] = [Date.parse(s.start), Date.parse(s.end)];
	return {
		start: jstIso(a),
		end: jstIso(b),
		minutes: (b - a) / MIN,
		awakeBefore: prev ? (a - Date.parse(prev.end)) / MIN : null,
		estimated: !!s.estimated,
	};
}

/** 記録の始まりから更新時点までの全日。新しい順。眠っていない日も 0 分で入る */
export function days(data: Data): Day[] {
	const first = data.sleeps[0];
	if (!first) return [];
	const map = new Map<string, Day>();
	const last = Math.max(
		Date.parse(`${jst(Date.parse(data.updatedAt) - MIN).slice(0, 10)}T00:00:00Z`),
		Date.parse(dayOf(Date.parse(data.sleeps.at(-1)!.end))),
	);
	for (let t = last; t >= Date.parse(dayOf(Date.parse(first.end))); t -= DAY) {
		const date = new Date(t).toISOString().slice(0, 10);
		map.set(date, { date, minutes: 0, sleeps: [] });
	}
	for (const [i, s] of data.sleeps.entries()) {
		const day = map.get(dayOf(Date.parse(s.end)));
		if (!day) continue;
		const p = period(s, data.sleeps[i - 1]);
		day.sleeps.push(p);
		day.minutes += p.minutes;
	}
	return [...map.values()];
}

const minuteOfDay = (iso: string) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
export const clockOf = (m: number) =>
	`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** 時刻の平均とばらつき。23時と1時の平均が0時になるよう、円の上で計算する */
function meanClock(times: number[]): { time: string | null; deviation: number | null } {
	if (!times.length) return { time: null, deviation: null };
	const rad = (2 * Math.PI) / 1440;
	const x = times.reduce((n, t) => n + Math.cos(t * rad), 0) / times.length;
	const y = times.reduce((n, t) => n + Math.sin(t * rad), 0) / times.length;
	const mean = (Math.round(Math.atan2(y, x) / rad) + 1440) % 1440;
	const r = Math.min(1, Math.hypot(x, y));
	// ばらばらで平均に意味がない時は出さない
	if (r < 0.05) return { time: null, deviation: null };
	return { time: clockOf(mean), deviation: Math.round(Math.sqrt(-2 * Math.log(r)) / rad) };
}

const mean = (list: number[]) =>
	list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null;

/** 直近 n 日に起きた睡眠。古い順 */
export function recent(data: Data, n: number): Sleep[] {
	const from = days(data)[Math.min(n, days(data).length) - 1]?.date ?? "";
	return data.sleeps.filter((s) => dayOf(Date.parse(s.end)) >= from);
}

/** 直近 n 日の集計。長さは分、時刻は JST */
export function stats(list: Day[], n: number) {
	const target = list.slice(0, n);
	const minutes = target.map((d) => d.minutes);
	const sorted = minutes.toSorted((a, b) => a - b);
	const half = sorted.length >> 1;
	const sleeps = target.flatMap((d) => d.sleeps);
	const bed = meanClock(sleeps.map((s) => minuteOfDay(s.start)));
	const wake = meanClock(sleeps.map((s) => minuteOfDay(s.end)));
	const awake = sleeps.flatMap((s) => (s.awakeBefore === null ? [] : [s.awakeBefore]));

	const asleep = Array.from({ length: 24 }, () => 0);
	for (const s of sleeps)
		for (let left = s.minutes, t = minuteOfDay(s.start); left > 0;) {
			const step = Math.min(left, 60 - (t % 60));
			asleep[Math.floor(t / 60)]! += step;
			left -= step;
			t = (t + step) % 1440;
		}

	return {
		days: target.length,
		from: target.at(-1)?.date ?? null,
		to: target[0]?.date ?? null,
		sleepCount: sleeps.length,
		totalMinutes: minutes.reduce((a, b) => a + b, 0),
		averageMinutes: mean(minutes) ?? 0,
		medianMinutes: sorted.length
			? sorted.length % 2
				? sorted[half]!
				: Math.round((sorted[half - 1]! + sorted[half]!) / 2)
			: 0,
		shortestMinutes: sorted[0] ?? 0,
		longestMinutes: sorted.at(-1) ?? 0,
		averageBedtime: bed.time,
		bedtimeDeviationMinutes: bed.deviation,
		averageWakeTime: wake.time,
		wakeTimeDeviationMinutes: wake.deviation,
		averageAwakeMinutes: mean(awake),
		longestAwakeMinutes: awake.length ? Math.max(...awake) : null,
		/** 0時台から23時台まで、寝ていた割合 (0–1) */
		asleepByHour: asleep.map((m) => (target.length ? +(m / 60 / target.length).toFixed(3) : 0)),
		/** 日曜から土曜まで。記録がない曜日は null */
		averageByWeekday: Array.from({ length: 7 }, (_, w) =>
			mean(target.filter((d) => new Date(d.date).getUTCDay() === w).map((d) => d.minutes)),
		),
	};
}

export function duration(minutes: number): string {
	const [h, m] = [Math.floor(minutes / 60), Math.round(minutes % 60)];
	return m ? `${h}時間${m}分` : `${h}時間`;
}
