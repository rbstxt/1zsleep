import { tools } from "./agents.ts";

/** ブラウザ内のエージェントに、MCP と同じ読み取りツールを渡す */
const PATHS: Record<string, string> = {
	get_latest_sleep: "/api/latest",
	list_sleep_days: "/api/days",
	get_sleep_stats: "/api/stats",
	get_sleep_rhythm: "/api/rhythm",
	forecast_next_sleep: "/api/forecast",
};
const list = tools.map(({ name, title, description, inputSchema, outputSchema }) => ({
	name,
	title,
	description,
	inputSchema,
	outputSchema,
	path: PATHS[name],
}));

export const WEBMCP = `const tools=${JSON.stringify(list)};
for(const{path,name,title,description,inputSchema,outputSchema}of tools){
const annotations={readOnlyHint:true};
const execute=async(input)=>{const u=new URL(path,location.origin);for(const[k,v]of Object.entries(input??{}))if(v!=null)u.searchParams.set(k,v);return(await fetch(u)).json()};
try{
if(window.toolManager)await_(window.toolManager.registerTool({name,title,annotations,naturalLanguageProperties:{description,inputSchema,outputSchema},execute}));
else if(document.modelContext?.registerTool)await_(document.modelContext.registerTool({name,title,description,inputSchema,annotations,execute}));
}catch(e){console.warn("webmcp",e)}
}
function await_(p){Promise.resolve(p).catch(e=>console.warn("webmcp",e))}
`;
