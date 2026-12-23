import MONO from "../assets/geist-mono.woff2?inline";
import GEIST from "../assets/geist.woff2?inline";
import COPY from "./copy.json";
import { type Data, DAY, type Day, days } from "./data.ts";
import { Drawing, toPng } from "./draw.ts";
import { SITE } from "./site.ts";

/** 検索エンジン向けのもの。サイトマップ、アイコン、構造化データ、更新の通知 */
const ORG = {
	"@type": "Organization",
	"@id": `${SITE}/#org`,
	name: "1zworks",
	url: "https://1zworks.com/",
};
const WEBSITE = {
	"@type": "WebSite",
	"@id": `${SITE}/#site`,
	name: "1zsleep",
	alternateName: ["1z sleep", "sleep.1zworks.com"],
	url: `${SITE}/`,
	inLanguage: "ja",
	description: COPY.pages.home.description,
	publisher: { "@id": ORG["@id"] },
};

/** 上の階層から順に並べたパンくず */
function crumbs(path: string, name: string) {
	const parents: [string, string][] = [["1zsleep", "/"]];
	if (path.startsWith("/sleep/")) parents.push([COPY.pages.sleep.title, "/sleep"]);
	if (path.startsWith("/docs/")) parents.push([COPY.pages.docs.title, "/docs"]);
	return {
		"@type": "BreadcrumbList",
		"@id": `${SITE}${path}#crumbs`,
		itemListElement: [...parents, [name, path] as const].map(([name, at], i) => ({
			"@type": "ListItem",
			position: i + 1,
			name,
			item: SITE + at,
		})),
	};
}

export function datasetLd(data: Data | null) {
	const list = data ? days(data) : [];
	return {
		"@type": "Dataset",
		"@id": `${SITE}/data#dataset`,
		name: "1zsleep 睡眠時間の記録",
		alternateName: "1zsleep daily sleep records",
		description: `${COPY.pages.home.description}${COPY.pages.data.description}`,
		url: `${SITE}/data`,
		isAccessibleForFree: true,
		inLanguage: "ja",
		keywords: [
			"睡眠時間",
			"睡眠リズム",
			"就寝時刻",
			"起床時刻",
			"非24時間睡眠",
			"sleep log",
			"actogram",
		],
		measurementTechnique: COPY.about.sections[0]![1],
		variableMeasured: Object.entries(COPY.data.columns).map(([name, description]) => ({
			"@type": "PropertyValue",
			name,
			description,
		})),
		creator: ORG,
		...(data && list.length
			? {
					dateModified: data.updatedAt,
					temporalCoverage: `${list.at(-1)!.date}/${list[0]!.date}`,
				}
			: {}),
		distribution: [
			["application/json", "/sleep.json"],
			["text/csv", "/sleep.csv"],
			["text/calendar", "/sleep.ics"],
		].map(([encodingFormat, path]) => ({
			"@type": "DataDownload",
			encodingFormat,
			contentUrl: SITE + path,
		})),
	};
}

export const graph = (p: {
	path: string;
	name: string;
	description: string;
	image: string;
	modified: string | null;
	/** ページの主役。データ集や記事 */
	about?: object | undefined;
}) => ({
	"@context": "https://schema.org",
	"@graph": [
		ORG,
		WEBSITE,
		{
			"@type": "WebPage",
			"@id": `${SITE}${p.path}#page`,
			url: SITE + p.path,
			name: p.name,
			description: p.description,
			inLanguage: "ja",
			isPartOf: { "@id": WEBSITE["@id"] },
			primaryImageOfPage: { "@type": "ImageObject", url: p.image, width: 1200, height: 630 },
			...(p.modified ? { dateModified: p.modified } : {}),
			...(p.path === "/" ? {} : { breadcrumb: { "@id": `${SITE}${p.path}#crumbs` } }),
		},
		...(p.path === "/" ? [] : [crumbs(p.path, p.name)]),
		...(p.about ? [p.about] : []),
	],
});

export const imagePath = (path: string) => (path === "/" ? "/og.png" : `/og${path}.png`);

/** 記録のある日はすべて載せる。日別の更新日は、その日が公開された 0:00 */
export function sitemap(
	pages: { path: string; fixed: boolean }[],
	data: Data | null,
	docsUpdated: string,
): string {
	const url = (path: string, mod: string) =>
		`<url><loc>${SITE}${path}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ""}<image:image><image:loc>${SITE}${imagePath(path)}</image:loc></image:image></url>`;
	const published = (d: Day) => {
		const at = new Date(Date.parse(`${d.date}T00:00:00+09:00`) + DAY).toISOString();
		return data && at < data.updatedAt ? at : (data?.updatedAt ?? "");
	};
	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[
	...pages.map((p) => url(p.path, p.fixed ? docsUpdated : (data?.updatedAt ?? ""))),
	...(data ? days(data) : [])
		.filter((d) => d.minutes)
		.map((d) => url(`/sleep/${d.date}`, published(d))),
].join("\n")}
</urlset>
`;
}

export const FONTS: Record<string, string> = {
	"/fonts/geist.woff2": GEIST,
	"/fonts/geist-mono.woff2": MONO,
};
export const font = (inline: string) =>
	Uint8Array.from(atob(inline.slice(inline.indexOf(",") + 1)), (c) => c.charCodeAt(0));

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0c0c0c"/><g fill="#fafafa"><rect x="9" y="7" width="13" height="5"/><rect x="6" y="14" width="16" height="5"/><rect x="12" y="21" width="14" height="5"/></g></svg>`;
export const ICONS: Record<string, number> = {
	"/favicon.ico": 48,
	"/apple-touch-icon.png": 180,
	"/icon-192.png": 192,
	"/icon-512.png": 512,
};
export async function icon(size: number, ico: boolean): Promise<Blob> {
	const d = new Drawing(32, 32);
	d.rect(9, 7, 13, 5);
	d.rect(6, 14, 16, 5);
	d.rect(12, 21, 14, 5);
	const png = await toPng(d, "dark", size / 32);
	if (!ico) return png;
	// ICO は PNG に22バイトの頭を付けたもの
	const head = new DataView(new ArrayBuffer(22));
	head.setUint16(2, 1, true);
	head.setUint16(4, 1, true);
	head.setUint8(6, size);
	head.setUint8(7, size);
	head.setUint16(10, 1, true);
	head.setUint16(12, 8, true);
	head.setUint32(14, png.size, true);
	head.setUint32(18, 22, true);
	return new Blob([head.buffer, png]);
}
export const MANIFEST = {
	name: "1zsleep",
	short_name: "1zsleep",
	description: COPY.pages.home.description,
	lang: "ja",
	start_url: "/",
	display: "minimal-ui",
	background_color: "#0c0c0c",
	theme_color: "#0c0c0c",
	icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })),
};

/** IndexNow の鍵。持ち主の確認に使うだけで、公開してよい値 */
export const INDEXNOW = "7d1f0c52b9e84a6fa3c6e0d94b718e25";
/** 記録で変わるページの更新を検索エンジン (Bing など) に知らせる。失敗しても公開は止めない */
export async function notify(paths: string[]) {
	try {
		const res = await fetch("https://api.indexnow.org/indexnow", {
			method: "POST",
			headers: { "content-type": "application/json; charset=utf-8" },
			body: JSON.stringify({
				host: new URL(SITE).hostname,
				key: INDEXNOW,
				keyLocation: `${SITE}/${INDEXNOW}.txt`,
				urlList: paths.map((p) => SITE + p),
			}),
		});
		console.log("indexnow", res.status);
	} catch (e) {
		console.warn("indexnow failed", e);
	}
}
