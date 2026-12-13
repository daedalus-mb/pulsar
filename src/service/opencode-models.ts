import { boundedArgumentChoices } from "../command-choices.ts";
import type { CommandEntry, ControlResult } from "../http/wire.ts";
import { type Agent, isFolderGuess } from "../types.ts";
import type { ControlPorts } from "./controls.ts";

type Model = { providerID: string; id: string };

function key(model: Model | null | undefined) {
	if (
		typeof model?.providerID !== "string" ||
		!model.providerID ||
		model.providerID.includes("/") ||
		typeof model.id !== "string" ||
		!model.id
	)
		return undefined;
	return `${model.providerID}/${model.id}`;
}

async function get<T>(ports: ControlPorts, path: string) {
	const response = await ports.opencode("GET", path);
	if (!response.ok) return null;
	const body = response.body as { data?: T } | null;
	return (body?.data ?? body) as T | null;
}

async function session(agent: Agent, ports: ControlPorts) {
	const id = agent.sessionId;
	if (
		agent.harness !== "opencode" ||
		!id ||
		agent.status === "gone" ||
		isFolderGuess(agent)
	)
		return null;
	const path = `/api/session/${encodeURIComponent(id)}`;
	const info = await get<{
		id: string;
		parentID?: string;
		location?: { directory?: string };
		directory?: string;
		model?: Model;
	}>(ports, path);
	if (info?.id !== id) return null;
	const directory = info.location?.directory ?? info.directory;
	if (
		agent.meta.subagentOf &&
		(!agent.meta.openCodeChildParent ||
			info.parentID !== agent.meta.openCodeChildParent ||
			directory !== agent.cwd)
	)
		return null;
	const cwd = directory ?? agent.cwd;
	if (typeof cwd !== "string" || !cwd) return null;
	return {
		path,
		query: `?location[directory]=${encodeURIComponent(cwd)}`,
		current: key(info.model),
	};
}

async function catalog(agent: Agent, ports: ControlPorts) {
	const live = await session(agent, ports);
	if (!live) return null;
	const models = await get<
		(Model & { name: string; enabled: boolean; type?: string })[]
	>(ports, `/api/model${live.query}`);
	if (!Array.isArray(models)) return null;
	const choices = new Map<string, { label: string; model: Model }>();
	for (const model of models) {
		const value = key(model);
		if (
			!value ||
			model.enabled !== true ||
			(model.type && model.type !== "chat")
		)
			continue;
		choices.set(value, {
			model: { providerID: model.providerID, id: model.id },
			label:
				typeof model.name === "string" && model.name
					? `${model.name} (${model.providerID})`
					: value,
		});
	}
	return choices.size ? { ...live, choices } : null;
}

export async function opencodeModels(
	agent: Agent,
	ports: ControlPorts,
): Promise<CommandEntry | null> {
	const live = await catalog(agent, ports);
	if (!live) return null;
	const currentArgument =
		live.current ??
		key(await get<Model>(ports, `/api/model/default${live.query}`));
	const argumentChoices = boundedArgumentChoices(
		Array.from(live.choices, ([value, { label }]) => ({ value, label })),
		currentArgument,
	);
	if (!argumentChoices.length) return null;
	return {
		name: "model",
		description: "Select the session model",
		source: "agent",
		argumentChoices,
		currentArgument,
	};
}

export async function setOpencodeModel(
	agent: Agent,
	value: string,
	ports: ControlPorts,
): Promise<Omit<ControlResult, "agentId">> {
	const via = "opencode-api";
	const live = await catalog(agent, ports);
	if (!live)
		return {
			result: "unsupported",
			via,
			detail: "OpenCode session or models unavailable.",
		};
	const choice = live.choices.get(value);
	if (!choice)
		return {
			result: "blocked",
			via,
			detail: "Select an available OpenCode model.",
		};
	// Reapplying a selection can reset its reasoning variant.
	if (live.current === value) return { result: "ok", via };
	const response = await ports.opencode("POST", `${live.path}/model`, {
		model: choice.model,
	});
	if (!response.ok) return { result: "failed", via, detail: response.error };
	const back = await session(agent, ports);
	return back?.current === value
		? { result: "ok", via }
		: {
				result: "failed",
				via,
				detail: "OpenCode did not confirm the selected model.",
			};
}
