import { expect, test } from "./fixtures.ts";
import {
	expectElementFits,
	isPhone,
	mockRealtime,
	restoreMock,
} from "./helpers.ts";

test("Conversation content keeps replies, problems and active work readable", async ({
	page,
	request,
}) => {
	if (isPhone()) await page.setViewportSize({ width: 320, height: 720 });
	const { id } = await mockRealtime(request, {
		action: "add-agent",
		name: "Review changes",
		harness: "codex",
	});
	try {
		await mockRealtime(request, {
			action: "transcript-missing",
			id,
			missing: null,
			quiet: true,
		});
		const command = "cd /work/project && bun test";
		const run = (callId: string, isError = false) => {
			const tool = { name: "Bash", callId, input: { command } };
			return [
				{ kind: "thinking", subtype: "hidden" },
				{ kind: "tool_call", tool },
				{
					role: "tool",
					kind: "tool_result",
					tool: { ...tool, isError },
					text: isError ? "Test failed" : "Passed",
				},
			];
		};
		const senderAddress = "/root/reviewer";
		const envelope =
			"Message Type: FINAL_ANSWER\nTask name: /root\nSender: /root/reviewer\nPayload:\n";
		const events = [
			{ role: "user", kind: "text", text: "Check the build." },
			{
				role: "system",
				kind: "system",
				subtype: "turn_error",
				text: "Connection closed",
			},
			...run("one"),
			...run("two"),
			...run("three"),
			{
				kind: "tool_call",
				tool: {
					name: "send_message",
					callId: "tell",
					done: true,
					input: { message: "Report status" },
				},
			},
			...run("failed", true),
			{
				kind: "text",
				checklist: [
					{ status: "done", text: "Run tests" },
					{ status: "active", text: "Investigate failure" },
				],
			},
			{
				kind: "text",
				text: `## Results\n\n| Check | Result |\n| --- | --- |\n| Build | Passed |\n\n> Review the logs.\n\n- Retry with \`${"long_name_".repeat(10)}\``,
			},
			{
				kind: "peer",
				role: "peer",
				from: "reviewer",
				senderAddress,
				text: `${envelope}**Ready for review**`,
			},
			{
				kind: "peer",
				role: "peer",
				from: "other",
				senderAddress: "/root/other",
				text: `${envelope}Unmatched envelope`,
			},
			{
				kind: "system",
				role: "system",
				text: "Individual quota reached. Resets in 2h.",
			},
			{
				kind: "tool_call",
				tool: { name: "Bash", callId: "active", input: { command } },
			},
		].map((e, i) => ({
			id: `row-${i}`,
			ts: Date.now() - 30000 + i * 1000,
			text: "",
			role: "assistant",
			...e,
		}));
		await page.route("**/agents/*/transcript*", (route) =>
			route.fulfill({ json: { events, cursor: null, available: true } }),
		);
		await page.goto(`/#/a/${encodeURIComponent(id)}`);
		const chat = page.locator(".ds-conv:visible").last();
		const group = chat.locator(".ds-work-group");
		await expect(group.locator("summary")).toContainText("3 actions");
		await expect(chat.locator(".ds-limit.is-error")).toContainText(
			"Turn failed",
		);
		await expect(chat.locator(".ds-tool.is-error")).toBeVisible();
		await expect(chat.locator(".ds-tool.is-running")).toBeVisible();
		await expect(chat.locator(".ds-limit:not(.is-error)")).toContainText(
			"Resets in 2h",
		);
		await expect(chat.locator(".ds-checklist")).toContainText("1 of 2 done");
		const peer = chat.locator(".ds-turn--peer").first();
		await expect(peer).toContainText("Final reply");
		await expect(peer.locator(".ds-peer-body p")).toHaveText(
			"Ready for review",
		);
		await expect(peer).not.toContainText("Payload:");
		await expect(chat.locator(".ds-turn--peer").last()).toContainText(
			"Payload:",
		);
		await expect(chat.locator("table")).toBeVisible();
		expect(
			await chat.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
		).toBeGreaterThanOrEqual(16);
		await expectElementFits(chat);
		await group.locator("summary").click();
		const first = group.locator(".ds-tool-head").first();
		await expect(first).toContainText("bun test");
		await first.click();
		await expect(group.locator(".ds-term-pre").first()).toContainText(command);
		await expectElementFits(chat);
	} finally {
		await page.goto("about:blank");
		await restoreMock(request);
	}
});
