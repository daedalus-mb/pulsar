import { basename, join, sep } from "node:path";
import { freshProcessSnapshot, processStart } from "../processes.ts";
import { headAsync } from "../util.ts";
import { codexRolloutIdentity } from "./codex-child-ident.ts";
import { codexHome } from "./codex-rpc.ts";
import { CODEX_THREAD_ID, rolloutThreadId } from "./codex-spawn.ts";
import { piAgentDir } from "./pi-paths.ts";
import { openFilesSource, readNativeJournal } from "./pi-sessions.ts";
import { ompWorkerKind } from "./simple-ident.ts";
import type { Scanned } from "./types.ts";

// Discover only sessions whose own process holds an unambiguous journal.
// Existing registrations own their status and are never replaced by this fallback.
export async function standaloneSessions(
	harness: "pi" | "omp" | "codex",
	known: readonly number[] = [],
) {
	const sessions: Scanned[] = [];
	const table = await freshProcessSnapshot();
	if (!table || process.platform === "win32") return sessions;
	const root =
		join(harness === "codex" ? codexHome() : piAgentDir(harness), "sessions") +
		sep;
	const skip = new Set(known);
	for (const { pid, args } of table.values()) {
		const [exe, command] = args.split(/\s+/, 2);
		if (
			skip.has(pid) ||
			basename(exe ?? "") !== harness ||
			ompWorkerKind(args) ||
			command === "app-server" ||
			command === "acp"
		)
			continue;
		const files = await openFilesSource.fn(pid).catch(() => []);
		const held = [...new Set(files)].filter(
			(file) => file.startsWith(root) && file.endsWith(".jsonl"),
		);
		if (held.length !== 1) continue;
		const file = held[0]!;
		const id =
			harness === "codex"
				? rolloutThreadId(file)
				: basename(file, ".jsonl").slice(-36);
		if (!id || !CODEX_THREAD_ID.test(id)) continue;
		const birth = await processStart(pid, "background");
		if (!birth) continue;
		if (harness === "codex") {
			const header = await headAsync(file, 1024 * 1024).catch(() => "");
			const thread = codexRolloutIdentity(id, header.split("\n", 1)[0] ?? "");
			if (!thread?.cwd || thread.parentId) continue;
			sessions.push({
				harness,
				sessionId: id,
				pid,
				cwd: thread.cwd,
				status: "unknown",
				meta: { processStart: birth },
			});
		} else {
			if (file.slice(root.length).split(sep).length !== 2) continue;
			const journal = await readNativeJournal(file, id).catch(() => null);
			if (!journal) continue;
			sessions.push({
				harness,
				pidOnly: true,
				sessionId: `pid:${pid}`,
				pid,
				cwd: journal.cwd,
				status: "unknown",
				meta: { processStart: birth, resumeKey: `${harness}:${id}` },
			});
		}
	}
	return sessions;
}
