import { boundedArgumentChoices } from "../command-choices.ts";
import { CODEX_THREAD_ID } from "../harnesses/codex-spawn.ts";
import type { CommandEntry, ControlResult } from "../http/wire.ts";
import { type Agent, isFolderGuess } from "../types.ts";
import type { ControlPorts } from "./controls.ts";

type Thread = {
	id: string;
	status: { type: string };
	model: string;
	modelProvider: string;
	reasoningEffort: string | null;
};
type ModelPage = {
	data: {
		model: string;
		displayName: string;
		hidden: boolean;
		supportedReasoningEfforts: { reasoningEffort: string }[];
	}[];
	nextCursor: string | null;
};

async function readThread(threadId: string, ports: ControlPorts) {
	const [read] = (await ports.codex([
		["thread/read", { threadId, includeTurns: false }],
	])) as [{ thread?: Thread }];
	const t = read?.thread;
	// A stored, unloaded thread can report a stale model.
	if (
		t?.id !== threadId ||
		!["idle", "active"].includes(t.status?.type) ||
		typeof t.model !== "string" ||
		!t.model ||
		(t.reasoningEffort !== null && typeof t.reasoningEffort !== "string")
	)
		return null;
	return t;
}

async function selection(agent: Agent, ports: ControlPorts) {
	const threadId = agent.sessionId;
	if (
		agent.harness !== "codex" ||
		!threadId ||
		!CODEX_THREAD_ID.test(threadId) ||
		agent.id !== `codex:${threadId}` ||
		agent.status === "gone" ||
		agent.meta.acp === "1" ||
		isFolderGuess(agent) ||
		!(await ports.codexReady())
	)
		return null;
	const thread = await readThread(threadId, ports);
	if (!thread) return null;
	const choices = new Map<string, string>();
	const seen = new Set<string>();
	let cursor: string | null = null;
	do {
		const [page] = (await ports.codex([
			[
				"model/list",
				{
					modelProvider: thread.modelProvider,
					includeHidden: false,
					...(cursor && { cursor }),
				},
			],
		])) as [ModelPage];
		for (const m of page.data) {
			if (m.hidden || typeof m.model !== "string" || !m.model.trim()) continue;
			if (
				thread.reasoningEffort &&
				m.supportedReasoningEfforts?.length &&
				!m.supportedReasoningEfforts.some(
					(e) => e.reasoningEffort === thread.reasoningEffort,
				)
			)
				continue;
			choices.set(m.model, m.displayName?.trim() || m.model);
		}
		cursor = page.nextCursor;
		if (cursor) {
			if (seen.has(cursor) || seen.size >= 50) return null;
			seen.add(cursor);
		}
	} while (cursor);
	return { thread, choices };
}

export async function codexModels(
	agent: Agent,
	ports: ControlPorts,
): Promise<CommandEntry | null> {
	const s = await selection(agent, ports).catch(() => null);
	if (!s?.choices.size) return null;
	return {
		name: "model",
		source: "agent",
		description: "Switch model",
		currentArgument: s.thread.model,
		argumentChoices: boundedArgumentChoices(
			Array.from(s.choices, ([value, label]) => ({
				value,
				label,
			})),
			s.thread.model,
		),
	};
}

export async function setCodexModel(
	agent: Agent,
	value: string,
	ports: ControlPorts,
): Promise<Omit<ControlResult, "agentId">> {
	const via = "codex-app-server";
	try {
		const s = await selection(agent, ports);
		if (!s)
			return {
				via,
				result: "unsupported",
				detail: "No live Codex thread is available.",
			};
		const { thread, choices } = s;
		if (agent.status === "busy" || thread.status.type !== "idle")
			return {
				via,
				result: "busy",
				detail: "Switch models when Codex is idle.",
			};
		if (!choices.has(value))
			return {
				via,
				result: "blocked",
				detail: "That model is unavailable at the current reasoning effort.",
			};
		if (thread.model === value) return { via, result: "ok" };
		// Patch only the model. Sending collaborationMode would replace mode instructions.
		await ports.codex([
			["thread/settings/update", { threadId: thread.id, model: value }],
		]);
		const after = await readThread(thread.id, ports);
		if (
			after?.model !== value ||
			after.reasoningEffort !== thread.reasoningEffort
		)
			return {
				via,
				result: "failed",
				detail:
					"Codex did not confirm the requested model and original reasoning effort.",
			};
		return { via, result: "ok" };
	} catch (error) {
		return {
			via,
			result: "failed",
			detail: error instanceof Error ? error.message : String(error),
		};
	}
}
