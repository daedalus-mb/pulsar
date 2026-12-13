import { expect, test } from "bun:test";
import type { ControlPorts } from "../src/service/controls.ts";
import {
	opencodeModels,
	setOpencodeModel,
} from "../src/service/opencode-models.ts";
import type { Agent } from "../src/types.ts";

const agent = {
	harness: "opencode",
	sessionId: "ses_1",
	status: "idle",
	cwd: "/a b",
	meta: {},
} as Agent;
const path = "/api/session/ses_1";
const query = "?location[directory]=%2Fa%20b";
const selected = { providerID: "local", id: "org/chat" };
const session = {
	id: agent.sessionId,
	location: { directory: agent.cwd },
	model: selected,
};
const models = [
	{
		...selected,
		name: "Chat",
		enabled: true,
		modelID: "remote",
		settings: { apiKey: "private" },
	},
	{ ...selected, providerID: "cloud", name: "Chat", enabled: true },
	{ ...selected, id: "hidden", enabled: false },
	{ ...selected, id: "audio", type: "audio", enabled: true },
	null,
];

function fixture(...responses: unknown[]) {
	const calls: unknown[] = [];
	const opencode: ControlPorts["opencode"] = async (...args) => {
		calls.push(args);
		if (!responses.length) throw new Error("Unexpected request");
		const data = responses.shift();
		if (data instanceof Error)
			return { ok: false, status: 400, error: data.message };
		return { ok: true, body: { data } };
	};
	return { ports: { opencode } as ControlPorts, calls };
}

test("lists enabled session models and reads the directory default when unset", async () => {
	const { ports, calls } = fixture(
		{ ...session, model: undefined },
		models,
		selected,
	);
	const entry = await opencodeModels(agent, ports);
	expect(entry).toMatchObject({
		source: "agent",
		name: "model",
		currentArgument: "local/org/chat",
	});
	expect(entry?.argumentChoices).toEqual([
		{ value: "local/org/chat", label: "Chat (local)" },
		{ value: "cloud/org/chat", label: "Chat (cloud)" },
	]);
	expect(calls).toEqual([
		["GET", path],
		["GET", `/api/model${query}`],
		["GET", `/api/model/default${query}`],
	]);
});

test("sets only the session model and verifies provider and id", async () => {
	const model = { ...selected, providerID: "cloud" };
	const { ports, calls } = fixture(session, models, null, {
		...session,
		model,
	});
	expect(await setOpencodeModel(agent, "cloud/org/chat", ports)).toEqual({
		result: "ok",
		via: "opencode-api",
	});
	expect(calls).toEqual([
		["GET", path],
		["GET", `/api/model${query}`],
		["POST", `${path}/model`, { model }],
		["GET", path],
	]);
});

test("rejects a failed write or stale readback", async () => {
	for (const response of [new Error("rejected"), null]) {
		const { ports } = fixture(session, models, response, session);
		expect(
			(await setOpencodeModel(agent, "cloud/org/chat", ports)).result,
		).toBe("failed");
	}
});

test("skips writes for an unchanged selection, disabled model or wrong session", async () => {
	for (const [value, result] of [
		["local/org/chat", "ok"],
		["local/hidden", "blocked"],
	] as const) {
		const { ports } = fixture(session, models);
		expect((await setOpencodeModel(agent, value, ports)).result).toBe(result);
	}
	const { ports } = fixture({ ...session, id: "ses_other" });
	expect(await opencodeModels(agent, ports)).toBeNull();
});
