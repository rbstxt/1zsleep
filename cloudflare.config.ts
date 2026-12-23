import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "sleep-1zworks-com",
		compatibilityDate: "2026-12-07",
		entrypoint,
		domains: ["sleep.1zworks.com"],
		// 0:00 JST
		triggers: [triggers.scheduled({ schedule: "0 15 * * *" })],
		workersDev: false,
		observability: { enabled: true },
		env: {
			DATA: bindings.kv(),
			PUBLISH_TOKEN: bindings.secret(),
		},
	},
});
