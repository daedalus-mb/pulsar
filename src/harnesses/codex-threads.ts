import { freshProcessSnapshot } from "../processes.ts";
import {
	codexControlReady,
	codexControlSocket,
	codexRpc,
} from "./codex-rpc.ts";
import { CODEX_THREAD_ID } from "./codex-spawn.ts";

export interface CodexThread {
	id: string;
	cwd: string | null;
	parentId: string | null;
	status: "busy" | "idle" | "unknown";
	model?: string;
	name?: string;
}
export interface CodexHost {
	pid: number | null;
	loaded: Set<string>;
	threads: Map<string, CodexThread>;
}

// Never interpret a truncated inventory as a set of closed threads.
export async function loadedThreads(
	page: (params: { cursor?: string }) => Promise<unknown>,
) {
	const ids = new Set<string>();
	const cursors = new Set<string>();
	let cursor: string | undefined;
	do {
		const result = (await page(cursor ? { cursor } : {})) as {
			data?: unknown;
			nextCursor?: unknown;
		};
		if (!Array.isArray(result?.data))
			throw new Error("Missing Codex thread list");
		for (const entry of result.data) {
			const id = typeof entry === "string" ? entry : entry?.id;
			if (typeof id !== "string" || !id)
				throw new Error("Invalid Codex thread");
			ids.add(id);
		}
		if (result.nextCursor == null) break;
		if (
			typeof result.nextCursor !== "string" ||
			!result.nextCursor ||
			cursors.has(result.nextCursor) ||
			cursors.size >= 100
		)
			throw new Error("Invalid Codex page cursor");
		cursor = result.nextCursor;
		cursors.add(cursor);
	} while (cursor);
	return ids;
}

const options = { experimental: true, timeoutMs: 2500 };
let cached:
	| { socket: string; at: number; host: Promise<CodexHost | null> }
	| undefined;
let lastPid: number | null = null;
export function lastCodexHostPid() {
	return lastPid;
}
export function forgetCodexHost() {
	cached = undefined;
	lastPid = null;
}
export function codexHost(now = Date.now()) {
	const socket = codexControlSocket();
	if (cached?.socket !== socket) forgetCodexHost();
	if (
		cached &&
		(cached.at === Infinity || (now >= cached.at && now - cached.at < 1500))
	)
		return cached.host;
	const host = readHost(socket).catch(() => null);
	void host.then((result) => {
		if (cached?.host !== host) return;
		if (result?.pid) lastPid = result.pid;
		cached.at = Date.now();
	});
	cached = { socket, at: Infinity, host };
	return host;
}
async function readHost(socket: string): Promise<CodexHost | null> {
	if (!(await codexControlReady())) return null;
	const rpc = async (method: string, params: unknown) =>
		(await codexRpc([[method, params]], { ...options, socket }))[0];
	const [loaded, table] = await Promise.all([
		loadedThreads((p) => rpc("thread/loaded/list", p)),
		freshProcessSnapshot(),
	]);
	const servers = [...(table?.values() ?? [])].filter((p) =>
		/^(?:\S*\/)?codex\s+app-server\b.*--listen\s+unix:\/\/(?:\s|$)/.test(
			p.args,
		),
	);
	const pid = servers.length === 1 ? servers[0]!.pid : null;

	const threads = new Map<string, CodexThread>();
	const pending = loaded.values();
	async function worker() {
		for (const id of pending) {
			if (!CODEX_THREAD_ID.test(id)) continue;
			const read = (await rpc("thread/read", {
				threadId: id,
				includeTurns: false,
			}).catch(() => null)) as {
				thread?: {
					id: string;
					cwd?: string;
					model?: string;
					name?: string;
					parentThreadId?: string;
					source?: unknown;
					status?: { type?: string };
				};
			} | null;
			const t = read?.thread;
			if (!t || t.id !== id || t.status?.type === "notLoaded") continue;
			if (
				!t.parentThreadId &&
				t.source &&
				typeof t.source === "object" &&
				("subAgent" in t.source || "subagent" in t.source)
			)
				continue;
			const type = t.status?.type;
			threads.set(id, {
				id,
				cwd: typeof t.cwd === "string" ? t.cwd : null,
				parentId: t.parentThreadId ?? null,
				status:
					type === "active" ? "busy" : type === "idle" ? "idle" : "unknown",
				name: typeof t.name === "string" ? t.name.trim() : undefined,
				model: typeof t.model === "string" ? t.model : undefined,
			});
		}
	}
	await Promise.all(Array.from({ length: Math.min(6, loaded.size) }, worker));
	return { pid, loaded, threads };
}
