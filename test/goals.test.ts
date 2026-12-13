import { expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	fileGoal,
	normalizeGoal,
	sessionGoal,
} from "../src/harnesses/goals.ts";

test("goal checks survive long turns, partial writes and pause/resume", async () => {
	const root = mkdtempSync(join(tmpdir(), "goal-"));
	try {
		const file = join(root, "log");
		const write = (row: unknown) =>
			appendFileSync(file, `${JSON.stringify(row)}\n`);
		const command = (arg: string) =>
			write({
				type: "user",
				message: {
					content: `<command-name>/goal</command-name>\n <command-message>goal</command-message> <command-args>${arg}</command-args>`,
				},
			});
		command("Ship 🚀");
		write({ type: "assistant", message: { content: "x".repeat(500000) } });
		expect((await fileGoal(file, true))?.objective).toBe("Ship 🚀");
		command("pause");
		expect((await fileGoal(file, true))?.status).toBe("paused");
		command("resume");
		const check = {
			type: "attachment",
			attachment: { type: "goal_status", condition: "Ship 🚀", met: true },
		};
		write({ ...check, isSidechain: true });
		appendFileSync(file, JSON.stringify(check));
		expect((await fileGoal(file, true))?.status).toBe("active");
		appendFileSync(file, "\n");
		expect(await fileGoal(file, true)).toBeUndefined();
		write({
			type: "mode_change",
			mode: "goal_paused",
			data: {
				goal: {
					objective: "Test",
					status: "budget-limited",
					tokenBudget: 50,
					tokensUsed: 52,
				},
			},
		});
		expect(await fileGoal(file, false)).toEqual({
			objective: "Test",
			status: "budget_limited",
			tokenBudget: 50,
			tokensUsed: 52,
		});
		write({ type: "mode_change", mode: "none" });
		expect(await fileGoal(file, false)).toBeUndefined();
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
test("only explicit current goals are shown", async () => {
	expect(
		normalizeGoal({ objective: "Ship", status: "complete" }),
	).toBeUndefined();
	expect(
		normalizeGoal({
			objective: "Test",
			status: "active",
			rounds: 2,
			reason: "One failure",
		}),
	).toEqual({
		objective: "Test",
		status: "active",
		checks: 2,
		lastCheck: "One failure",
	});
	expect(
		await sessionGoal({
			harness: "codex",
			sessionId: "session",
			cwd: null,
			meta: { acp: "1" },
		}),
	).toBeUndefined();
});

test("OpenCode reads only a verified session in its own directory", async () => {
	const root = mkdtempSync(join(tmpdir(), "goal-api-"));
	const previous = process.env.XDG_STATE_HOME;
	const agent = {
		harness: "opencode" as const,
		sessionId: "ses_one",
		cwd: "/tmp/project",
	};
	let calls = 0;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			calls++;
			if (
				req.method !== "POST" ||
				url.pathname !== "/api/rpc/opencode.goal/get" ||
				url.searchParams.get("location[directory]") !== agent.cwd ||
				JSON.stringify(await req.json()) !==
					JSON.stringify({ input: { sessionID: agent.sessionId } })
			)
				return new Response(null, { status: 400 });
			return Response.json({
				output: { objective: "Check results", status: "paused", rounds: 3 },
			});
		},
	});
	try {
		process.env.XDG_STATE_HOME = root;
		await Bun.write(
			join(root, "opencode", "service.json"),
			JSON.stringify({ url: server.url.href }),
		);
		expect(
			await sessionGoal(agent, { id: "other", directory: agent.cwd }),
		).toBeUndefined();
		expect(
			await sessionGoal(agent, {
				id: agent.sessionId,
				location: { directory: agent.cwd },
			}),
		).toEqual({ objective: "Check results", status: "paused", checks: 3 });
		expect(calls).toBe(1);
	} finally {
		server.stop(true);
		if (previous === undefined) delete process.env.XDG_STATE_HOME;
		else process.env.XDG_STATE_HOME = previous;
		rmSync(root, { recursive: true, force: true });
	}
});
