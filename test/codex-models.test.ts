import { expect, test } from "bun:test";
import { codexModels, setCodexModel } from "../src/service/codex-models.ts";
import type { ControlPorts } from "../src/service/controls.ts";
import type { Agent } from "../src/types.ts";

const threadId = "01234567-1234-1234-1234-123456789abc";
const agent = {
	id: `codex:${threadId}`,
	harness: "codex",
	sessionId: threadId,
	status: "idle",
	meta: {},
	model: "stale",
} as Agent;

function fixture() {
	const thread = {
		id: threadId,
		modelProvider: "custom",
		model: "old",
		reasoningEffort: "high",
		status: { type: "idle" },
	};
	const after = { ...thread, model: "new" };
	const calls: Array<[string, unknown]> = [];
	const writes: unknown[] = [];
	const ports = {
		codexReady: async () => true,
		codex: async (batch) =>
			batch.map(([method, params]) => {
				calls.push([method, params]);
				switch (method) {
					case "thread/read":
						return { thread: writes.length ? after : thread };
					case "model/list":
						if ((params as { cursor?: string }).cursor === "next")
							return {
								data: [
									{
										id: "picker-id",
										model: "new",
										displayName: "New",
										supportedReasoningEfforts: [{ reasoningEffort: "high" }],
									},
								],
								nextCursor: null,
							};
						return {
							data: [
								{ model: "old", displayName: "Old" },
								{ model: "hidden", hidden: true },
								{
									model: "low-only",
									defaultReasoningEffort: "low",
									supportedReasoningEfforts: [{ reasoningEffort: "low" }],
								},
							],
							nextCursor: "next",
						};
					case "thread/settings/update":
						writes.push(params);
						return {};
					default:
						throw new Error(method);
				}
			}),
	} as ControlPorts;
	return { thread, after, calls, writes, ports };
}

test("lists visible compatible models from the live provider across pages", async () => {
	const { ports, calls, writes } = fixture();
	expect(await codexModels(agent, ports)).toMatchObject({
		name: "model",
		source: "agent",
		currentArgument: "old",
		argumentChoices: [
			{ value: "old", label: "Old" },
			{ value: "low-only --effort low", label: "low-only · low effort" },
			{ value: "new", label: "New" },
		],
	});
	expect(calls[2]).toEqual([
		"model/list",
		{ modelProvider: "custom", includeHidden: false, cursor: "next" },
	]);
	expect(writes).toHaveLength(0);
});

test("patches only model, leaving mode and effort intact, then reads back", async () => {
	const { ports, writes, calls } = fixture();
	expect(await setCodexModel(agent, "new", ports)).toEqual({
		via: "codex-app-server",
		result: "ok",
	});
	expect(writes).toEqual([{ threadId, model: "new" }]);
	expect(calls.at(-1)).toEqual([
		"thread/read",
		{ threadId, includeTurns: false },
	]);
});

test("rejects stale, hidden and incompatible selections and skips no-op writes", async () => {
	const { ports, writes } = fixture();
	for (const value of ["hidden", "low-only", "picker-id", "unknown"])
		expect((await setCodexModel(agent, value, ports)).result).toBe("blocked");
	expect((await setCodexModel(agent, "old", ports)).result).toBe("ok");
	expect(writes).toHaveLength(0);
});

test("does not update active, unloaded, mismatched or disconnected threads", async () => {
	const { ports, thread, writes } = fixture();
	thread.status.type = "active";
	expect((await setCodexModel(agent, "new", ports)).result).toBe("busy");
	thread.status.type = "notLoaded";
	expect(await codexModels(agent, ports)).toBeNull();
	expect((await setCodexModel(agent, "new", ports)).result).toBe("unsupported");
	thread.status.type = "idle";
	thread.id = "different";
	expect((await setCodexModel(agent, "new", ports)).result).toBe("unsupported");
	thread.id = threadId;
	ports.codexReady = async () => false;
	expect(await codexModels(agent, ports)).toBeNull();
	expect((await setCodexModel(agent, "new", ports)).result).toBe("unsupported");
	expect(writes).toHaveLength(0);
});

test("an empty update acknowledgement cannot prove the model or effort", async () => {
	for (const change of [
		{ model: "old" },
		{ reasoningEffort: "low" },
		{ id: "different" },
	]) {
		const { ports, after, writes } = fixture();
		Object.assign(after, change);
		expect((await setCodexModel(agent, "new", ports)).result).toBe("failed");
		expect(writes).toHaveLength(1);
	}
});

test("a model requiring a different effort needs the explicit advertised pair", async () => {
	const { ports, writes, after } = fixture();
	after.model = "low-only";
	after.reasoningEffort = "low";
	expect(
		(await setCodexModel(agent, "low-only --effort medium", ports)).result,
	).toBe("blocked");
	expect(
		(await setCodexModel(agent, "low-only --effort low", ports)).result,
	).toBe("ok");
	expect(writes).toEqual([{ threadId, model: "low-only", effort: "low" }]);
});
