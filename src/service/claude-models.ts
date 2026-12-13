import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { configDir, readClaudeSession } from "../harnesses/claude-ident.ts";
import { readClaude, stripAnsi } from "../harnesses/screens.ts";
import type { CommandEntry, ControlResult } from "../http/wire.ts";
import type { Agent } from "../types.ts";
import type { ControlPorts } from "./controls.ts";

type Result = Omit<ControlResult, "agentId">;
async function owns(agent: Agent) {
	if (!agent.pid || !agent.sessionId || agent.meta.subagentOf) return false;
	const s = await readClaudeSession(agent.pid);
	return s?.pid === agent.pid && s.sessionId === agent.sessionId;
}

export async function claudeModels(
	agent: Agent,
	ports: ControlPorts,
): Promise<CommandEntry | null> {
	if (!(await owns(agent)) || !(await ports.pane(agent))) return null;
	const dir = join(configDir(), "cache", "model-catalog");
	const files = (await readdir(dir)).filter((f) => f.endsWith("-cc.json"));
	let newest = 0;
	let choices: { value: string; label: string }[] = [];
	for (const f of files) {
		const data = JSON.parse(await readFile(join(dir, f), "utf8"));
		if (
			data?.catalog?.surface !== "cc" ||
			!Array.isArray(data.catalog.config?.models) ||
			!(data.fetchedAt > newest)
		)
			continue;
		newest = data.fetchedAt;
		choices = [];
		for (const model of data.catalog.config.models) {
			if (
				typeof model?.id !== "string" ||
				!/^claude-[a-z0-9.-]{1,90}$/.test(model.id) ||
				typeof model.name !== "string" ||
				!/^[-A-Za-z0-9. ()]{1,60}$/.test(model.name)
			)
				continue;
			choices.push({ value: model.id, label: model.name });
		}
	}
	if (!choices.length) return null;
	return {
		name: "model",
		source: "agent",
		description: "Change this session’s model",
		argumentChoices: choices,
		currentArgument: choices.find(
			(c) => c.value === agent.model || c.label === agent.model,
		)?.value,
	};
}

export function claudePicker(text: string) {
	const lines = stripAnsi(text)
		.split("\n")
		.map((l) => l.trim());
	const start = lines.lastIndexOf("Select model");
	if (start < 0) return null;
	const rows = lines
		.slice(start + 1)
		.filter((l) => /^(?:❯\s*)?(?:\d+\.|[▸▾]\s+More models)/.test(l));
	const active = rows.findIndex((l) => l.startsWith("❯"));
	const hint = lines.filter(Boolean).at(-1) ?? "";
	if (active < 0 || !hint.includes("esc to cancel")) return null;
	const labels = rows.map((l) =>
		l
			.replace(/^❯\s*/, "")
			.replace(/^\d+\.\s*/, "")
			.split(/\s{2,}|\s*✔/)[0]
			?.trim(),
	);
	return {
		labels,
		active,
		session: hint.includes("s to use this session only"),
		expand: hint.includes("enter to expand"),
	};
}

// /model <name> and Enter on a model both change future chats. Only submit
// the session-only shortcut after checking both the focused row and the footer.
export async function setClaudeModel(
	agent: Agent,
	value: string,
	ports: ControlPorts,
	open: (pane: string) => Promise<Result>,
): Promise<Result> {
	const via = "tmux";
	const choice = (await claudeModels(agent, ports))?.argumentChoices?.find(
		(c) => c.value === value,
	);
	const pane = await ports.pane(agent);
	if (!choice || !pane || !(await owns(agent)))
		return {
			via,
			result: "unsupported",
			detail: "Open Claude Code in tmux with a current model catalog.",
		};
	const opened = await open(pane);
	if (opened.result !== "ok") return opened;
	const current = async () =>
		(await owns(agent)) && (await ports.pane(agent)) === pane;
	const capture = async () => (await ports.capture(pane)) ?? "";
	const fail = async () => {
		if ((await current()) && claudePicker(await capture()))
			await ports.keys(pane, ["Escape"]);
		return {
			via,
			result: "failed" as const,
			detail:
				"Claude Code did not confirm a session-only change. Check its model picker.",
		};
	};
	let movedTo: number | undefined;
	let expanded = false;
	for (let attempt = 0; attempt < 24; attempt++) {
		await ports.sleep(100);
		const picker = claudePicker(await capture());
		if (!picker) continue;
		if (!(await current())) return fail();
		const { labels, active } = picker;
		if (movedTo !== undefined && movedTo !== active) continue;
		movedTo = undefined;
		const index = labels.indexOf(choice.label);
		if (index >= 0 && labels.lastIndexOf(choice.label) !== index) return fail();
		const target =
			index >= 0
				? index
				: labels.findIndex((l) => l === "▸" || l === "▸ More models");
		if (target < 0) return fail();
		if (expanded && index < 0) continue;
		if (target !== active) {
			movedTo = target;
			if (
				!(
					await ports.keys(
						pane,
						Array(Math.abs(target - active)).fill(
							target > active ? "Down" : "Up",
						),
					)
				).ok
			)
				return fail();
			continue;
		}
		const check = claudePicker(await capture());
		if (
			!check ||
			check.active !== active ||
			check.labels[active] !== labels[active]
		)
			return fail();
		if (index < 0 && check.expand) {
			expanded = true;
			if (!(await ports.keys(pane, ["Enter"])).ok) return fail();
			continue;
		}
		if (index < 0 || !check.session || !(await ports.keys(pane, ["s"])).ok)
			return fail();
		for (let i = 0; i < 12; i++) {
			await ports.sleep(100);
			const text = await capture();
			const tail = stripAnsi(text)
				.replace(/\s+/g, " ")
				.split("❯ /model")
				.at(-1);
			if (
				readClaude(text).input === "empty" &&
				tail?.includes(`Set model to ${choice.label} for this session only`) &&
				(await current())
			)
				return { via, result: "ok" };
		}
		return fail();
	}
	return fail();
}
