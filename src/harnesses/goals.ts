import { open } from "node:fs/promises";
import { join } from "node:path";
import type { AgentModes } from "../http/wire.ts";
import { withReadOnlyDb } from "../sqlite.ts";
import { BoundedMap } from "../util.ts";
import { claudeTranscript } from "./claude.ts";
import { codexHome } from "./codex-rpc.ts";
import { opencodeRequest } from "./opencode-api.ts";
import { locatePiStyle } from "./pi-sessions.ts";
import type { SessionRef } from "./types.ts";

type Goal = NonNullable<AgentModes["goal"]>;
function object(value: unknown) {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)
		: undefined;
}
export function normalizeGoal(value: unknown): Goal | undefined {
	const row = object(value);
	if (typeof row?.objective !== "string" || !row.objective.trim()) return;
	const status =
		row.status === "budget-limited" ? "budget_limited" : row.status;
	if (
		status !== "active" &&
		status !== "paused" &&
		status !== "blocked" &&
		status !== "budget_limited" &&
		status !== "usage_limited"
	)
		return;
	const goal: Goal = {
		objective: row.objective.trim().slice(0, 16000),
		status,
	};
	for (const key of [
		"tokensUsed",
		"tokenBudget",
		"timeUsedSeconds",
		"checks",
	] as const) {
		const n = key === "checks" ? row.rounds : row[key];
		if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0)
			goal[key] = n;
	}
	if (typeof row.reason === "string")
		goal.lastCheck = row.reason.slice(0, 2000);
	return goal;
}

function update(
	goal: Goal | undefined,
	line: string,
	claude: boolean,
): Goal | undefined {
	let row: Record<string, unknown> | undefined;
	try {
		row = object(JSON.parse(line));
	} catch {
		return goal;
	}
	if (!row || row.isSidechain) return goal;
	if (!claude) {
		if (row.type !== "mode_change") return goal;
		if (row.mode === "none") return undefined;
		return row.mode === "goal" || row.mode === "goal_paused"
			? normalizeGoal(object(row.data)?.goal)
			: goal;
	}
	const check = object(row.attachment);
	if (
		row.type === "attachment" &&
		check?.type === "goal_status" &&
		typeof check.met === "boolean"
	) {
		return normalizeGoal({
			objective: check.condition,
			status: check.met ? "complete" : "active",
			reason: check.reason,
		});
	}
	const content = object(row.message)?.content;
	if (row.type !== "user" || typeof content !== "string") return goal;
	const arg =
		/^<command-name>\/goal<\/command-name>\s*<command-message>goal<\/command-message>\s*<command-args>([\s\S]*?)<\/command-args>\s*$/
			.exec(content)?.[1]
			?.trim();
	if (!arg || arg === "status") return goal;
	if (arg === "clear" || arg === "stop" || arg === "off") return undefined;
	if (arg === "pause" || arg === "resume")
		return (
			goal && {
				...goal,
				status: arg === "pause" ? "paused" : "active",
			}
		);
	return normalizeGoal({ status: "active", objective: arg });
}

// Only advance past complete records. A long turn can outlive any fixed tail window.
const cache = new BoundedMap<
	string,
	{ ino: number; size: number; mtime: number; offset: number; goal?: Goal }
>(64);
export async function fileGoal(path: string, claude: boolean) {
	const file = await open(path, "r");
	try {
		const { ino, size, mtimeMs: mtime } = await file.stat();
		const key = String(claude) + path;
		const old = cache.get(key);
		const same = old?.ino === ino;
		if (same && old.size === size && old.mtime === mtime) return old.goal;
		const previous = same && old.size < size ? old : undefined;
		let goal = previous?.goal;
		let offset = previous?.offset ?? 0;
		if (offset < size) {
			// Keep byte offsets even across split UTF-8 characters. Decode only
			// matching lines, and skip oversized records such as embedded media.
			const buffer = Buffer.allocUnsafe(Math.min(size - offset, 1024 * 1024));
			const maxRecord = 256 * 1024;
			let pending = Buffer.alloc(0);
			let skip = false;
			for (let position = offset; position < size; ) {
				const { bytesRead } = await file.read(
					buffer,
					0,
					Math.min(size - position, buffer.length),
					position,
				);
				if (!bytesRead) break;
				const chunk = buffer.subarray(0, bytesRead);
				let start = 0;
				for (
					let end = chunk.indexOf(10);
					end >= 0;
					end = chunk.indexOf(10, start)
				) {
					if (!skip && pending.length + end - start <= maxRecord) {
						const bytes = chunk.subarray(start, end);
						const line = pending.length
							? Buffer.concat([pending, bytes])
							: bytes;
						if (
							claude
								? line.includes("goal_status") ||
									line.includes("<command-name>/goal<")
								: line.includes("mode_change")
						)
							goal = update(goal, line.toString(), claude);
					}
					skip = false;
					if (pending.length) pending = Buffer.alloc(0);
					start = end + 1;
					offset = position + start;
				}
				const rest = chunk.subarray(start);
				if (pending.length + rest.length > maxRecord) skip = true;
				if (!skip && rest.length) pending = Buffer.concat([pending, rest]);
				position += bytesRead;
			}
		}
		cache.set(key, { ino, size, mtime, offset, goal });
		return goal;
	} finally {
		await file.close();
	}
}

export async function sessionGoal(
	agent: SessionRef,
	session?: Record<string, unknown> | null,
) {
	if (agent.meta?.acp === "1") return;
	const id = agent.sessionId;
	switch (agent.harness) {
		case "codex":
			if (!id) return;
			return withReadOnlyDb(join(codexHome(), "goals_1.sqlite"), (db) =>
				normalizeGoal(
					db
						.prepare(
							"SELECT objective,status,token_budget AS tokenBudget,tokens_used AS tokensUsed,time_used_seconds AS timeUsedSeconds FROM thread_goals WHERE thread_id=?",
						)
						.get(id),
				),
			);
		case "claude": {
			const path = id && (await claudeTranscript(agent.cwd, id));
			return path ? fileGoal(path, true) : undefined;
		}
		case "omp":
		case "pi": {
			const source = await locatePiStyle(
				agent.harness,
				agent,
				undefined,
				undefined,
				true,
			);
			return source?.kind === "file" && !source.guess
				? fileGoal(source.path, false)
				: undefined;
		}
		case "opencode": {
			if (!id || session?.id !== id) return;
			const dir = object(session.location)?.directory ?? session.directory;
			if (typeof dir !== "string") return;
			const query = new URLSearchParams({ "location[directory]": dir });
			const result = await opencodeRequest(
				new Map(),
				"POST",
				`/api/rpc/opencode.goal/get?${query}`,
				{ body: { input: { sessionID: id } }, httpOnly: true, timeoutMs: 1200 },
			);
			return result.ok ? normalizeGoal(object(result.body)?.output) : undefined;
		}
	}
}
