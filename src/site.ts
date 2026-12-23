export const SITE = "https://sleep.1zworks.com";
export const DESCRIPTION =
	"毎日の睡眠時間と生活リズムの記録。部屋の電気を消してからつけるまでを睡眠として数え、毎日0:00 (JST) に更新。";
export const DOCS_DESCRIPTION =
	"睡眠時間を読み取る API、CLI、SKILL、MCP サーバーの使い方。認証は不要で、JSON、CSV、カレンダー、Markdown で取得できる。";
export const MCP_ADD = `claude mcp add --transport http sleep ${SITE}/mcp`;
export const CLI_RUN = `curl -fsSL ${SITE}/cli.mjs | node - latest`;
export const SKILL_ADD = "npx skills add rbstxt/1zsleep";
/** /docs の内容を変えた日 */
export const DOCS_UPDATED = "2026-12-23";
export const SEARCH_HELP =
	"Use this search API to look up sleep records by date (2026-12-21) or keyword (latest, average, API), instead of crawling individual pages. Results are returned in Markdown.";
export const VERSION = "1.0.0";
