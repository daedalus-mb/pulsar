import { join } from "node:path";
import { stateDir } from "../paths.ts";
import { parseJsonSafe, writeFileAtomic } from "../util.ts";
import { fin, obj } from "./shared.ts";

export const claudeStatusPath = () => join(stateDir(), "claude-limits.json");

// Match the native /usage cache format. Never persist the rest of the status line
// (workspace paths, transcript, session or account identifiers).
export async function captureClaudeStatus(
	input: string,
	path = claudeStatusPath(),
	now = Date.now(),
) {
	const limits = obj(obj(parseJsonSafe(input))?.rate_limits);
	const utilization: Record<
		string,
		{ utilization: number; resets_at: number | null }
	> = {};
	const parts: string[] = [];
	for (const [key, label] of [
		["five_hour", "5h"],
		["seven_day", "7d"],
	] as const) {
		const window = obj(limits?.[key]);
		const used = fin(window?.used_percentage);
		const reset = fin(window?.resets_at);
		if (used === null || used < 0 || used > 100) continue;
		if (
			reset !== null &&
			(!Number.isSafeInteger(reset) ||
				reset * 1000 <= now ||
				reset * 1000 > now + 8 * 86400000)
		)
			continue;
		utilization[key] = {
			utilization: used,
			resets_at: reset === null ? null : reset * 1000,
		};
		parts.push(`${label} ${Math.round(used)}%`);
	}
	if (parts.length)
		await writeFileAtomic(
			path,
			JSON.stringify({
				cachedUsageUtilization: { fetchedAtMs: now, utilization },
			}),
			{ mode: 0o600, dirMode: 0o700 },
		);
	return parts.join(" · ");
}
