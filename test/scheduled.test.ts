import {
	createExecutionContext,
	createScheduledController,
	waitOnExecutionContext,
} from "cloudflare:test";
import { expect, it } from "vite-plus/test";
import { addLights, load } from "../src/data.ts";
import worker from "../src/index.ts";

it("publishes at midnight, and not before", async () => {
	await addLights([
		{ at: "2026-01-13T13:43:37.000Z", on: false },
		{ at: "2026-01-14T03:01:11.000Z", on: true },
	]);
	expect(await load()).toBeNull();
	const ctx = createExecutionContext();
	const event = createScheduledController({
		cron: "0 15 * * *",
		scheduledTime: new Date("2026-01-14T15:00:00Z"),
	});
	await worker.scheduled(event);
	await waitOnExecutionContext(ctx);
	expect(await load()).toMatchObject({
		updatedAt: "2026-01-14T15:00:00.000Z",
		sleeps: [{ end: "2026-01-14T03:01:00.000Z" }],
	});
});
