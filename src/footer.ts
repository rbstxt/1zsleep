import COPY from "./copy.json";
import { jst } from "./data.ts";

const SOCIALS = [
	[
		"GitHub",
		"https://github.com/rbstxt/1zsleep",
		"M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
	],
] as const;

const { footer, pages, ui } = COPY;
const COLUMNS: [string, [string, string][]][] = [
	[
		footer.site,
		[
			["/sleep", pages.sleep.title],
			["/rhythm", pages.rhythm.title],
			["/forecast", pages.forecast.title],
			["/calendar", pages.calendar.title],
			["/about", pages.about.title],
		],
	],
	[
		footer.developers,
		[
			["/docs", "API"],
			["/docs/mcp", pages.mcp.title],
			["/docs/cli", pages.cli.title],
			["/docs/skill", pages.skill.title],
		],
	],
	[
		footer.data,
		[
			["/data", footer.allData],
			["/sleep.json", "JSON"],
			["/sleep.csv", "CSV"],
			["/openapi.json", "OpenAPI"],
			["/llms.txt", "llms.txt"],
		],
	],
	[
		"1zworks",
		[
			["https://1zworks.com", footer.works],
			["https://1z.md/", footer.blog],
			["https://zoidium.1zworks.com", "Zoidium"],
			["https://path.1zworks.com", "OpenPath"],
			["https://agent-shader.1zworks.com", "agent-shader"],
		],
	],
];

const ARROW = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10M7 17 17 7"/></svg>`;
const UP = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 7-7 7 7M12 19V5"/></svg>`;

const updated = (time: number) => {
	const [date, clock] = jst(time).slice(5, 16).split("T") as [string, string];
	return `<time datetime="${new Date(time).toISOString()}">${ui.updated} ${date.replace("-", "/")} ${clock}</time>`;
};

export const renderFooter = (time: number | null) => `<footer>
<div class="map"><div><a class="mark" href="/">1zsleep</a><div class="social">${SOCIALS.map(
	([name, href, path]) =>
		`<a href="${href}" aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></a>`,
).join("")}</div></div>
${COLUMNS.map(
	([title, list]) =>
		`<div><h2>${title}</h2><ul>${list
			.map(
				([href, label]) =>
					`<li><a href="${href}">${label}${href.startsWith("https:") ? ARROW : ""}</a></li>`,
			)
			.join("")}</ul></div>`,
).join("\n")}</div>
<div class="end"><span><i>©</i> 2026 1zworks</span>${time ? updated(time) : ""}<a href="#top">${UP}${footer.top}</a></div>
</footer>`;
