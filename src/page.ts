import COPY from "./copy.json";
import { SEARCH_HELP, SITE } from "./site.ts";

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#0c0c0c;--dim:#666;--line:#dedede;--dot:#d2d2d2;--fill:#f3f3f3}
@media(prefers-color-scheme:dark){:root{--bg:#0c0c0c;--fg:#fafafa;--dim:#a0a0a0;--line:#2b2b2b;--dot:#303030;--fill:#1b1b1b}}
*{box-sizing:border-box}
html{scroll-padding-top:4rem}
body{margin:0;background:var(--bg);color:var(--fg);font:400 .875rem/1.5 "JetBrains Mono",ui-monospace,Menlo,"Hiragino Sans","Noto Sans JP",monospace;font-variant-ligatures:none}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:.25em}
:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
small{font-size:.75rem;color:var(--dim)}
.dim{color:var(--dim)}
.top{display:flex;align-items:center;gap:0 1.5rem;min-height:3.5rem;padding:0 1.5rem;border-bottom:1px solid var(--line)}
.top nav{display:flex;gap:1.5rem}.top nav a{color:var(--dim);padding:.5rem 0}.top nav a[aria-current]{color:var(--fg);box-shadow:inset 0 -1px var(--fg)}
.top>a{display:flex;align-items:center;gap:.75rem;margin-right:auto}
.top svg{width:1.125rem;height:1.375rem}
main{max-width:70rem;margin:0 auto;padding:clamp(2rem,6vw,5rem) 1.5rem 4rem}
.dots{background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.hero{display:flex;flex-direction:column;align-items:flex-start;min-height:clamp(11rem,24vw,16rem)}
.hero>*{background:var(--bg)}
.hero time{padding:.125rem .5rem;background:var(--fill);color:var(--dim);font-size:.8125rem}
h1{margin:0;padding:.75rem 1rem .5rem 0;font-size:clamp(2.25rem,9vw,4rem);line-height:1.15;font-weight:400;letter-spacing:-.03em}
h1 small{font-size:.5em;letter-spacing:0;color:inherit;margin:0 .1em}
.hero p{margin:auto 0 0 auto;padding:.5rem 0 0 1rem;font-size:1rem}
.panel{border:1px solid var(--line);margin-top:1.5rem}
section{padding:clamp(1.25rem,3.5vw,2.5rem)}
section+section{border-top:1px solid var(--line)}
.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.5rem}
h2{margin:0;font-size:1.25rem;font-weight:400}
.seg{display:flex;border:1px solid var(--line);padding:2px}
.seg a{padding:.25rem .625rem;color:var(--dim);font-size:.8125rem}
.seg a[aria-current]{background:var(--fg);color:var(--bg)}
dl{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;margin:0;overflow:hidden;border-block:1px solid var(--line)}
dl:last-child{border-bottom:0}dl+dl,dl+section{border-top:0}
dl div{box-shadow:0 0 0 1px var(--line);padding:1rem clamp(1rem,3.5vw,2.5rem)}
dt{color:var(--dim);font-size:.75rem}
dd{margin:0;font-size:1.375rem;line-height:1.4}
dd small{margin-left:.5em}
.cols{position:relative;display:flex;gap:clamp(1px,.5vw,4px);height:17rem;padding-top:1.5rem}
.cols a{position:relative;flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0;margin-bottom:1.5rem;background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.cols a:hover{text-decoration:none}
.bar{position:relative;display:block;background:var(--fg)}
.est{background:repeating-linear-gradient(135deg,var(--fg) 0 2px,transparent 2px 4px) var(--bg)!important;box-shadow:inset 0 0 0 1px var(--fg)}
.key{display:flex;align-items:center;gap:.5em;margin:0 0 0 auto;color:var(--dim);font-size:.75rem}.key i{width:.75rem;height:.75rem}
.cols a:hover .bar{background:var(--dim)}
.bar b{position:absolute;z-index:2;bottom:100%;left:0;right:0;text-align:center;font-weight:400;font-size:.75rem;background:var(--bg)}
.cols a small{position:absolute;top:100%;left:0;right:0;display:flex;justify-content:center;white-space:nowrap;margin-top:.25rem}
.mean{position:absolute;z-index:1;left:0;right:0;bottom:calc(1.5rem + (100% - 3rem)*var(--y));border-top:1px dashed var(--fg);mix-blend-mode:difference;border-color:#999;pointer-events:none}
.hours{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:clamp(1px,.4vw,3px)}
.hours small{display:block;height:1.25rem;margin-top:.25rem}
.cell{display:flex;align-items:flex-end;height:6rem;background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.cell i{width:100%;background:var(--fg)}.cell .low{background:var(--dim)}
.next p{display:flex;align-items:baseline;gap:1rem;margin:.75rem 0 .25rem;font-size:1.375rem}.next b{font-weight:400;font-size:2rem}.next span{color:var(--dim)}
table{width:100%;border-collapse:collapse}
th,td{padding:.375rem 0;font-weight:400;text-align:right;white-space:nowrap}
th{text-align:left}
thead th{color:var(--dim);font-size:.75rem;text-align:right}
thead th:first-child{text-align:left}
tbody tr{border-top:1px solid var(--line)}
tbody tr:hover,tr:target{background:var(--fill)}
.w{width:5.5rem}.m{display:none}
.ticks{position:relative;display:block;height:1.125rem;margin:0 0 0 2rem}
.ticks b{position:absolute;transform:translateX(-50%);font-weight:400}
.track{position:relative;width:52%}
.track::before{content:"";position:absolute;inset:0 0 0 2rem;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px 25%);border-right:1px solid var(--line)}
.lane{position:absolute;inset:.375rem 0 .375rem 2rem}
.lane i{position:absolute;top:calc(100%/var(--n,1)*var(--i,0) + var(--gap,0px));height:calc(100%/var(--n,1) - 2*var(--gap,0px));min-width:2px;background:var(--fg)}
.lane[style]{--gap:1.5px}.lane .over{opacity:.35}
.intro{margin-bottom:1.5rem}.intro h1{font-size:clamp(1.75rem,6vw,2.5rem);padding:0}.intro p{margin:.25rem 0 0;color:var(--dim)}
.more{color:var(--dim);font-size:.8125rem}
.next h2 a::after,.head h2 a::after{content:" ›";color:var(--dim)}
.links{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:1px;padding:0;overflow:hidden}
.links a{display:block;box-shadow:0 0 0 1px var(--line);padding:1rem clamp(1rem,3.5vw,2.5rem)}.links a:hover{background:var(--fill);text-decoration:none}
.links span{display:block;color:var(--dim);font-size:.75rem}
.measures{grid-template-columns:repeat(3,1fr)}.measures p{margin:.25rem 0 0;color:var(--dim);font-size:.75rem}
.note{margin:-1rem 0 1.5rem;color:var(--dim);font-size:.8125rem}
.week{max-width:36rem}.week small{color:var(--dim);white-space:nowrap}
.acto{display:grid;grid-template-columns:3rem 1fr;gap:.25rem .5rem}
.acto svg{width:100%;background:radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.acto rect{fill:var(--fg)}.acto .soft{fill:var(--dim)}.acto path{stroke:var(--line);vector-effect:non-scaling-stroke}.acto .mid{stroke:var(--dim)}
.days{display:flex;flex-direction:column}.days small{flex:1;height:0;line-height:1}
.axis,.scale{position:relative;height:1.25rem}.axis{grid-column:2}.axis small{position:absolute;transform:translateX(-50%)}.axis small:last-child{transform:translateX(-100%)}
.compare{--name:11rem;position:relative}.compare ul{list-style:none;margin:0;padding:0}
.compare li{position:relative;display:flex;align-items:center;height:2rem;color:var(--dim)}.compare .on{color:var(--fg)}
.compare li>a{width:var(--name);flex:none}.plot{position:relative;flex:1;align-self:stretch}
.plot u{position:absolute;top:50%;border-top:1px solid var(--dim)}.plot i{position:absolute;top:.5rem;bottom:.5rem;background:var(--dim)}.on .plot i{background:var(--fg)}
.scale{position:absolute;inset:0 0 0 var(--name);height:auto}.compare{padding-top:1.5rem}
.scale b{position:absolute;top:0;bottom:0;border-left:1px solid var(--line);font-weight:400}.scale .day{border-color:var(--dim)}.scale small{position:absolute;transform:translateX(-50%)}
.misses{display:flex;gap:clamp(1px,.4vw,4px);height:14rem;margin-bottom:1.5rem;background:linear-gradient(var(--dim),var(--dim)) 0 50%/100% 1px no-repeat,radial-gradient(circle,var(--dot) .75px,transparent 1px) 0 0/6px 6px}
.misses span{position:relative;flex:1}.misses i{position:absolute;left:0;right:0;min-height:1px;background:var(--fg)}.misses .low{background:repeating-linear-gradient(135deg,var(--fg) 0 2px,transparent 2px 4px) var(--bg);box-shadow:inset 0 0 0 1px var(--fg)}
.misses small{position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:.25rem}
.one .track{display:block;width:auto;height:4rem;margin-bottom:.5rem}.one .track::before,.one .lane,.one .ticks{left:0;margin-left:0}
.text h2{margin:0 0 .5rem}.text p{margin:0;max-width:44rem}
.code{display:flex;align-items:flex-start;gap:1rem;margin:0 0 1rem;padding:1rem;border:1px solid var(--line)}.code code{flex:1;min-width:0;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
.left td,.left th{text-align:left;white-space:normal;padding:.5rem 1rem .5rem 0;vertical-align:top}.left code{font:inherit;overflow-wrap:anywhere}.left th code{white-space:nowrap}
.title{padding-bottom:1.25rem}.title .head{margin:0}
.on td,.on th{color:var(--fg)}.pager{display:flex;justify-content:space-between}
button,.btn{font:inherit;font-size:.8125rem;border:0;border-radius:0;padding:.375rem .75rem;background:var(--fg);color:var(--bg);cursor:pointer}
button:hover{opacity:.8}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:44rem){
main{padding-inline:1rem}.top{padding:.75rem 1rem 0}
dl,.measures{grid-template-columns:1fr 1fr}.top{flex-wrap:wrap}.top nav{width:100%;overflow-x:auto;gap:1.25rem;white-space:nowrap}.compare{--name:7.5rem;font-size:.75rem}.left th code{white-space:normal}.compare .plot i{top:.625rem;bottom:.625rem}
.w{display:none}.m{display:block;font-size:.75rem;color:var(--dim)}
.cols .alt{display:none}
tbody .track .lane{top:auto;bottom:.375rem;height:calc(var(--n,1)*1.125rem)}
.track{width:50%}.track::before,.lane{left:1rem}.ticks{margin-left:1rem}
}
`;

const FONT = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400&display=swap">`;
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

/** コピーのボタンだけ */
export const APP_JS = `document.addEventListener("click",async(e)=>{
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
};

export function shell(p: Shell): string {
	const title = p.title === "1zsleep" ? p.title : `${p.title} | 1zsleep`;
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
<link rel="canonical" href="${SITE}${p.path}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="alternate" type="text/markdown" href="${p.alternate}">
<link rel="alternate" type="text/calendar" href="/sleep.ics">
<link rel="describedby" type="text/plain" href="/llms.txt">
<link rel="ai-catalog" href="/.well-known/ai-catalog.json">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(p.summary ?? p.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${p.path}">
<meta property="og:image" content="${SITE}${p.path === "/" ? "/og" : `/og${p.path}`}.png${p.version ? `?v=${p.version}` : ""}">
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
<header class="top"><a href="/">${LOGO}1zsleep</a><nav>${nav}</nav></header>
<main>
${p.body}
</main>
</body>
</html>`;
}
