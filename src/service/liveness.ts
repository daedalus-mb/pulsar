import { exec } from "../exec.ts";
import type { LivenessSupport } from "../harnesses/types.ts";
import { pidAlive, processStart } from "../processes.ts";
import type { Agent } from "../types.ts";

export type Evidence = "alive" | "dead" | "unknown";
interface LivenessDeps {
	support(agent: Agent): LivenessSupport | null;
	connected(agent: Agent): boolean;
	scanned(agent: Agent): boolean;
	hostMatches(agent: Agent, args: string): boolean;
}

type Host = { start: string; args: string };
type HostReader = (pids: number[]) => Promise<Map<number, Host> | null>;

// Keep disconnects and periodic checks on the same decision path.
export class Liveness {
	private readonly births = new Map<string, { pid: number; start: string }>();
	private readonly deps: LivenessDeps;
	private readonly hosts: HostReader;
	constructor(deps: LivenessDeps, hosts: HostReader = readHosts) {
		this.deps = deps;
		this.hosts = hosts;
	}
	forget(id: string) {
		this.births.delete(id);
	}
	async judge(agents: readonly Agent[]): Promise<Map<string, Evidence>> {
		const groups = new Map<LivenessSupport, Agent[]>();
		const pids = new Set<number>();
		for (const a of agents) {
			const support = this.deps.support(a);
			if (support?.probe) {
				const group = groups.get(support) ?? [];
				group.push(a);
				groups.set(support, group);
			}
			if (a.pid && !support?.sharedHost?.(a)) pids.add(a.pid);
		}
		const out = new Map<string, Evidence>();
		const hosts = await this.hosts([...pids]).catch(() => null);
		await Promise.all(
			[...groups].map(async ([support, list]) => {
				const evidence = await support.probe!(list).catch(() => null);
				for (const a of list) {
					const e = evidence?.get(a.id);
					if (e) out.set(a.id, e);
				}
			}),
		);
		for (const a of agents) {
			if (out.has(a.id)) continue;
			const connected = this.deps.connected(a);
			const seen = this.deps.scanned(a);
			const pid = a.pid;
			if (pid && !this.deps.support(a)?.sharedHost?.(a)) {
				const host = hosts?.get(pid);
				const known = this.births.get(a.id);
				const expected =
					a.meta.processStart || (known?.pid === pid ? known.start : undefined);
				if (host && expected && expected !== host.start) {
					out.set(a.id, "dead");
					continue;
				}
				if (
					host &&
					(a.meta.acp === "1" || this.deps.hostMatches(a, host.args))
				) {
					this.births.set(a.id, { pid, start: host.start });
					out.set(a.id, "alive");
					continue;
				}
				if (!pidAlive(pid) && (!connected || expected)) {
					out.set(a.id, "dead");
					continue;
				}
				if (!host && pidAlive(pid) && !connected && !seen) {
					out.set(a.id, "unknown");
					continue;
				}
			}
			out.set(a.id, connected || seen ? "alive" : "dead");
		}
		return out;
	}
}

// Read only tracked processes. A failed query supplies no negative evidence.
async function readHosts(pids: number[]): Promise<Map<number, Host> | null> {
	const out = new Map<number, Host>();
	if (!pids.length) return out;
	if (process.platform === "win32") {
		for (const pid of pids) {
			const start = await processStart(pid, "background");
			if (start) out.set(pid, { start, args: "" });
		}
		return out;
	}
	const r = await exec(
		"ps",
		["-ww", "-o", "pid=,lstart=,args=", "-p", pids.join(",")],
		{
			timeoutMs: 5000,
			lane: "background",
			env: {
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TZ: "UTC",
				LC_ALL: "C",
			},
		},
	);
	if (!r.ok && !r.stdout.trim()) return null;
	for (const line of r.stdout.split("\n")) {
		const m = /^\s*(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
		if (m)
			out.set(Number(m[1]), { start: m[2]!.replace(/\s+/g, " "), args: m[3]! });
	}
	return out;
}
