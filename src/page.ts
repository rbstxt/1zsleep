import COPY from "./copy.json";
import { renderFooter, WORDMARK } from "./footer.ts";
import { imagePath } from "./seo.ts";
import { SEARCH_HELP, SITE } from "./site.ts";

const CSS = `
@font-face{font-family:Geist;src:url(/fonts/geist.woff2) format("woff2");font-weight:400 500;font-display:swap}
@font-face{font-family:"Geist Mono";src:url(/fonts/geist-mono.woff2) format("woff2");font-display:swap}
:root{color-scheme:light dark;--bg:#fff;--fg:#0c0c0c;--dim:#666;--soft:#b4b4b4;--line:#e2e2e2;--fill:#f5f5f5;--side:9.5rem}
@media(prefers-color-scheme:dark){:root{--bg:#0c0c0c;--fg:#fafafa;--dim:#a0a0a0;--soft:#5c5c5c;--line:#2a2a2a;--fill:#181818}}
*{box-sizing:border-box}
html{scroll-padding-top:4rem}
body{margin:0;background:var(--bg);color:var(--fg);font:400 .9375rem/1.6 Geist,"Hiragino Sans","Noto Sans JP",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
@media(hover:hover){a:hover{text-decoration:underline;text-underline-offset:.25em}}
:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
p{margin:0}
small{font-size:.75rem;color:var(--dim)}
.dim{color:var(--dim)}
.top,main,footer{max-width:66rem;margin:0 auto;padding-inline:1.5rem}
.top{display:flex;align-items:center;gap:0 1.5rem;min-height:4rem}
.top nav,.seg{display:flex;gap:1.25rem}.top nav a,.seg a{color:var(--dim);padding:.25rem 0}
.top a:hover,.seg a:hover{text-decoration:none}@media(hover:hover){.top nav a:hover,.seg a:hover{color:var(--fg)}}
.top nav a[aria-current],.seg a[aria-current]{color:var(--fg);box-shadow:0 1px var(--fg)}
.top>a{display:flex;align-items:center;gap:.625rem;margin-right:auto}
.top svg{width:1rem;height:1.25rem}.top .word{width:4.875rem;height:1.5rem;margin-top:.1875rem;fill:currentColor}
main{padding-block:clamp(1.75rem,5vw,3.5rem) 4rem}
h1,h2{margin:0;font-weight:500}
h1{font-size:clamp(1.75rem,5vw,2.25rem);line-height:1.2;letter-spacing:-.03em}
h2{font-size:1rem;line-height:1.5}
.hero{color:var(--dim)}
.hero h1{margin:.25rem 0 .5rem;color:var(--fg);font-size:clamp(3.25rem,13vw,6.5rem);line-height:1.05;letter-spacing:-.05em;font-variant-numeric:normal}
.hero h1 small{font-size:.36em;letter-spacing:0;color:inherit;margin:0 .3em 0 .16em}
.intro{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:.75rem 2rem}
.intro p{margin-top:.25rem;color:var(--dim)}
section{display:grid;grid-template-columns:var(--side) minmax(0,1fr);gap:.75rem 2rem;margin-top:3.5rem}
.wide{display:block;margin-top:2rem}
.text{margin-top:1.25rem}.intro+.panel>.text:first-child{margin-top:2.5rem}
.text p{max-width:42rem;color:var(--dim)}
.side{display:flex;flex-direction:column;align-items:flex-start;gap:.125rem}
.save{display:flex;gap:.75rem;color:var(--dim);font-size:.75rem}.save a{padding:.25rem 0}
.wide>.save{justify-content:flex-end;margin-top:.25rem}
.key{display:flex;align-items:center;gap:.5em;color:var(--dim);font-size:.75rem}.key i{width:.75rem;height:.75rem}
.under{display:flex;justify-content:flex-end;gap:1.25rem;margin-top:.5rem}
dl{display:grid;grid-template-columns:repeat(4,1fr);gap:1.5rem 1rem;margin:0}
dt{color:var(--dim);font-size:.8125rem}
dd{margin:0;font-size:1.5rem;line-height:1.35;letter-spacing:-.03em}
dd small{margin-left:.5em;letter-spacing:0}
.measures{grid-template-columns:repeat(3,1fr);gap:1.75rem 1.5rem}.measures p{color:var(--dim);font-size:.75rem}
.cols{position:relative;display:flex;gap:clamp(1px,.6vw,6px);height:17rem;padding-top:1.5rem}
.cols a{position:relative;flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0;margin-bottom:1.5rem}
.cols a:hover{text-decoration:none}
.bar{position:relative;display:block;background:var(--fg)}
.est{background:var(--soft)!important}
.cols a:hover .bar{opacity:.7}
.bar b{position:absolute;z-index:2;bottom:100%;left:0;right:0;text-align:center;font-weight:400;font-size:.75rem}
.cols a small{position:absolute;top:100%;left:0;right:0;display:flex;justify-content:center;white-space:nowrap;margin-top:.25rem}
.mean{position:absolute;z-index:1;left:0;right:0;bottom:calc(1.5rem + (100% - 3rem)*var(--y));border-top:1px dashed #999;mix-blend-mode:difference;pointer-events:none}
.hours{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:clamp(1px,.4vw,4px)}
.hours small{display:block;height:1.25rem;margin-top:.25rem}
.cell{display:flex;align-items:flex-end;height:7rem}
.cell i{width:100%;background:var(--fg)}.cell .low{background:var(--soft)}
.week{max-width:36rem}.week small{white-space:nowrap}
.next p{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 1rem;color:var(--dim)}.next b{font-weight:500;font-size:2.25rem;line-height:1.2;letter-spacing:-.04em;color:var(--fg)}
table{width:100%;border-collapse:collapse}
th,td{padding:.375rem 0;font-weight:400;text-align:right;white-space:nowrap}
th{text-align:left}
thead th{color:var(--dim);font-size:.75rem;text-align:right}
thead th:first-child{text-align:left}
tbody tr{border-top:1px solid var(--line)}
tbody tr:hover,tr:target{background:var(--fill)}
.w{width:4.5rem}.m{display:none}
.ticks{position:relative;display:block;height:1.125rem;margin:0 0 0 2rem}
.ticks b{position:absolute;transform:translateX(-50%);font-weight:400}
.track{position:relative;width:50%}
.track::before{content:"";position:absolute;inset:0 0 0 2rem;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px 25%);border-right:1px solid var(--line)}
.lane{position:absolute;inset:.5rem 0 .5rem 2rem}
.lane i{position:absolute;top:calc(100%/var(--n,1)*var(--i,0) + var(--gap,0px));height:calc(100%/var(--n,1) - 2*var(--gap,0px));min-width:2px;background:var(--fg)}
.lane[style]{--gap:2.5px}.lane .over{opacity:.35}
.one .track{height:5rem;width:auto}.one .track::before,.one .lane,.one .ticks{left:0;margin-left:0}
.one .ticks{color:var(--dim);font-size:.75rem;margin:.375rem 0 .5rem}.one .ticks b:first-child{transform:none}.one .ticks b:last-child{transform:translateX(-100%)}
.more{margin-top:.5rem;color:var(--dim);font-size:.8125rem}
.note{margin-bottom:1rem;color:var(--dim);font-size:.8125rem}
.links a{display:grid;grid-template-columns:var(--side) 1fr;gap:0 2rem;padding:.375rem 0}.links span{color:var(--dim)}
.links{display:block}
.acto{display:grid;grid-template-columns:3rem 1fr;gap:.25rem .5rem}
.acto svg{width:100%}
.acto rect{fill:var(--fg)}.acto .soft{fill:var(--soft)}.acto path{stroke:var(--line);vector-effect:non-scaling-stroke}.acto .mid{stroke:var(--dim)}
.days{display:flex;flex-direction:column}.days small{flex:1;height:0;line-height:1}
.axis,.scale{position:relative;height:1.25rem}.axis{grid-column:2}.axis small{position:absolute;transform:translateX(-50%)}.axis small:last-child{transform:translateX(-100%)}.axis small:first-child{transform:none}
.compare{--name:10rem;position:relative;padding-top:1.5rem}.compare ul{list-style:none;margin:0;padding:0}
.compare li{position:relative;display:flex;align-items:center;height:2rem;color:var(--dim)}.compare .on{color:var(--fg)}
.compare li>a{width:var(--name);flex:none}.plot{position:relative;flex:1;align-self:stretch}
.plot u{position:absolute;top:50%;border-top:1px solid var(--soft)}.plot i{position:absolute;top:.5rem;bottom:.5rem;background:var(--soft)}.on .plot i{background:var(--fg)}
.scale{position:absolute;inset:0 0 0 var(--name);height:auto}
.scale b{position:absolute;top:0;bottom:0;border-left:1px solid var(--line);font-weight:400}.scale .day{border-color:var(--dim)}.scale small{position:absolute;transform:translateX(-50%)}
.misses{display:flex;gap:clamp(1px,.4vw,4px);height:14rem;margin-bottom:1.5rem;background:linear-gradient(var(--dim),var(--dim)) 0 50%/100% 1px no-repeat}
.misses span{position:relative;flex:1}.misses i{position:absolute;left:0;right:0;min-height:1px;background:var(--fg)}.misses .low{background:var(--soft)}
.misses small{position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:.25rem}
code{font-family:"Geist Mono",ui-monospace,Menlo,"Hiragino Sans",monospace;font-size:.875em}
.code{display:flex;align-items:flex-start;gap:1rem;padding:.75rem 1rem;background:var(--fill)}.code+*{margin-top:.75rem}.code code{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
.left td,.left th{text-align:left;white-space:normal;padding:.5rem 1rem .5rem 0;vertical-align:top}.left code{overflow-wrap:anywhere}.left th{white-space:nowrap}
ul{margin:0;padding-left:1.25em}
.pager{display:flex;justify-content:space-between}
button,.btn{font:inherit;font-size:.8125rem;border:0;border-radius:0;padding:0;background:none;color:var(--fg);text-decoration:underline;text-underline-offset:.25em;cursor:pointer}
button:hover,.btn:hover{opacity:.7}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
footer{padding-bottom:2.5rem;font-size:.875rem}
.map{display:grid;grid-template-columns:1.2fr repeat(4,1fr);gap:2.5rem 1.5rem;padding-top:3rem;border-top:1px solid var(--line)}
.map h2{margin-bottom:.5rem;color:var(--dim);font-size:.8125rem;font-weight:400}
.map ul{padding:0;list-style:none;white-space:nowrap}.map li a{display:inline-flex;align-items:center;gap:.25rem;padding:.1875rem 0}
.map li svg,.end svg{width:.875rem;height:.875rem;fill:none;stroke:var(--dim);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.mark{display:block;width:6.5rem}.mark svg{display:block;fill:currentColor}
.social{display:flex;gap:.25rem;margin:.75rem 0 0 -.5625rem}.social a{display:grid;place-items:center;width:2.25rem;height:2.25rem;color:var(--dim)}.social a:hover{color:var(--fg)}.social svg{width:1.125rem;fill:currentColor}
.end i{font:1em system-ui,sans-serif}.end{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem 1.5rem;margin-top:3rem;color:var(--dim);font-size:.8125rem}
.end a{display:inline-flex;align-items:center;gap:.375rem;margin-left:auto;padding:.25rem 0}.end a:hover{color:var(--fg);text-decoration:none}.end svg{stroke:currentColor}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
@media(max-width:44rem){
.map{grid-template-columns:1fr 1fr;padding-top:2.5rem}.map>:first-child{grid-column:1/-1}.end time{order:-1;width:100%}.map li a{padding:.375rem 0}
.top,main,footer{padding-inline:1rem}.top{flex-wrap:wrap;row-gap:1rem;padding-top:1rem}.top nav{width:100%;padding-bottom:2px;overflow-x:auto;white-space:nowrap}
section,.links a{grid-template-columns:minmax(0,1fr)}section{margin-top:2.5rem}.text{gap:0}
.side{flex-direction:row;flex-wrap:wrap;align-items:center;gap:0 1rem}.side h2{margin-right:auto}
dl,.measures{grid-template-columns:1fr 1fr}
.compare{--name:7.5rem;font-size:.75rem}.left th code{white-space:normal}.compare .plot i{top:.625rem;bottom:.625rem}
.w{display:none}.m{display:block;font-size:.75rem;color:var(--dim)}
.cols .alt{display:none}
tbody .track .lane{top:auto;bottom:.375rem;height:calc(var(--n,1)*1.2rem)}
.track{width:50%}.track::before,.lane{left:1rem}.ticks{margin-left:1rem}
}
`;

const FONT = `<link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>`;
const NAV = [
	["/sleep", COPY.nav.sleep],
	["/rhythm", COPY.nav.rhythm],
	["/forecast", COPY.nav.forecast],
	["/data", COPY.nav.data],
	["/docs", COPY.nav.docs],
] as const;
const LOGO = `<svg viewBox="0 0 18 22" aria-hidden="true" fill="currentColor"><path d="M4 0h14v6H4zM0 8h13v6H0zM7 16h11v6H7z"/></svg>`;

export const esc = (s: string) =>
	s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/** コピーのボタンと、暗い表示で保存する図の色 */
export const APP_JS = `document.addEventListener("click",(e)=>{
const a=e.target.closest?.('a[href^="/charts/"]');if(!a)return;
const u=new URL(a.href);u.searchParams.set("theme",matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light");a.href=u});
document.addEventListener("click",async(e)=>{
const b=e.target.closest?.("button[data-copy]");if(!b)return;
const t=b.textContent;
try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent=${JSON.stringify(COPY.ui.copied)}}catch{b.textContent=${JSON.stringify(COPY.ui.failed)}}
setTimeout(()=>{b.textContent=t},1500)});
`;

export type Shell = {
	path: string;
	title: string;
	description: string;
	body: string;
	/** Markdown 版の場所 */
	alternate: string;
	ld: object;
	/** 更新のたびに変わる値。貼られた画像が古いまま残らないように付ける */
	version: number | null;
	summary?: string | undefined;
	/** 検索結果に出すか */
	index: boolean;
};

export function shell(p: Shell): string {
	const title = p.title.startsWith("1zsleep") ? p.title : `${p.title} | 1zsleep`;
	const nav = NAV.map(
		([href, label]) =>
			`<a href="${href}"${p.path === href || p.path.startsWith(`${href}/`) ? ' aria-current="page"' : ""}>${label}</a>`,
	).join("");
	return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${esc(p.description)}">
<meta name="robots" content="${p.index ? "index,follow,max-image-preview:large,max-snippet:-1" : "noindex,follow"}">
<link rel="canonical" href="${SITE}${p.path}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/icon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme:light)">
<meta name="theme-color" content="#0c0c0c" media="(prefers-color-scheme:dark)">
<link rel="alternate" type="text/markdown" href="${p.alternate}">
<link rel="alternate" type="text/calendar" href="/sleep.ics">
<link rel="describedby" type="text/plain" href="/llms.txt">
<link rel="ai-catalog" href="/.well-known/ai-catalog.json">
<meta property="og:site_name" content="1zsleep">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(p.summary ?? p.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${p.path}">
<meta property="og:image" content="${SITE}${imagePath(p.path)}${p.version ? `?v=${p.version}` : ""}">
<meta property="og:image:alt" content="${title}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:locale" content="ja_JP">
<meta name="agent:instructions" content="${SEARCH_HELP}">
<meta name="agent:endpoint" content="${SITE}/.well-known/search?q={query}">
<meta name="agent:method" content="GET">
<meta name="agent:documentation" content="${SITE}/docs">
${FONT}
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(p.ld).replaceAll("<", "\\u003c")}</script>
<script src="/app.js" defer></script>
<script src="/webmcp.js" defer></script>
</head>
<body>
<header class="top"><a href="/" aria-label="1zsleep">${LOGO}${WORDMARK}</a><nav aria-label="メイン">${nav}</nav></header>
<main>
${p.body}
</main>
${renderFooter(p.version)}
</body>
</html>`;
}
