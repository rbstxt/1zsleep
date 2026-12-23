import { tools } from "./agents.ts";

/** ブラウザ内のエージェントに、MCP と同じ読み取りツールを渡す */
const PATHS: Record<string, string> = {
	get_sleep_overview: "/api/overview",
	find_sleeps: "/api/sleeps",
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
const get=async(path,params)=>(await fetch(path+(params.size?"?"+params:""))).json();
for(const{path,name,title,description,inputSchema,outputSchema}of tools){
const annotations={readOnlyHint:true};
const execute=async(input)=>{
const v=input??{};
if(name==="find_sleeps"&&v.at!=null)return get("/api/at",new URLSearchParams({time:v.at}));
if(name==="forecast_next_sleep"&&v.compare_methods){
const[f,m]=await Promise.all([get(path,new URLSearchParams()),get("/api/forecast/methods",new URLSearchParams())]);
return{...f,adopted:m.adopted,methods:m.methods};
}
const p=new URLSearchParams();
for(const[k,x]of Object.entries(v))if(x!=null){
if(name==="get_sleep_rhythm"&&k==="include_periodogram"){if(x)p.set("include","periodogram");continue}
if(name==="forecast_next_sleep"&&k==="compare_methods")continue;
if(name==="find_sleeps"&&k==="at")continue;
p.set(k,x)
}
return get(path,p)
};
try{
if(window.toolManager)await_(window.toolManager.registerTool({name,title,annotations,naturalLanguageProperties:{description,inputSchema,outputSchema},execute}));
else if(document.modelContext?.registerTool)await_(document.modelContext.registerTool({name,title,description,inputSchema,annotations,execute}));
}catch(e){console.warn("webmcp",e)}
}
function await_(p){Promise.resolve(p).catch(e=>console.warn("webmcp",e))}
`;
