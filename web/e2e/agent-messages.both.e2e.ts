import { agentId, expect, test } from "./fixtures.ts";
import { openContainingWorkGroups } from "./work-groups.ts";

test("an encrypted agent send opens the recipient's readable conversation", async ({
	page,
	request,
}) => {
	const root = await agentId(request, "name=apparish-auth");
	const sender = `${root}/sub:a2fix`;
	const recipient = `${root}/sub:a1explore`;
	const tool = { name: "send_message", callId: "send", done: true };
	const transcript = (id: string, events: object[]) =>
		page.route(
			`**/api/v1/agents/${encodeURIComponent(id)}/transcript*`,
			(route) =>
				route.fulfill({ json: { available: true, cursor: null, events } }),
		);
	await transcript(sender, [
		{
			id: "call",
			ts: 1,
			role: "assistant",
			kind: "tool_call",
			text: "",
			relatedChildKey: "a1explore",
			tool: {
				...tool,
				input: {
					target: "reviewer",
					message: "The transcript stores this message encrypted.",
				},
			},
		},
		{ id: "result", ts: 2, role: "tool", kind: "tool_result", text: "", tool },
	]);
	await transcript(recipient, [
		{
			id: "delivery",
			ts: 3,
			role: "peer",
			kind: "peer",
			from: "sender",
			text: "Please review the patch.",
		},
	]);
	await page.goto(`/#/s/${encodeURIComponent(sender)}`);
	const card = page.locator('[data-tool="send_message"]').first();
	await openContainingWorkGroups(card);
	await card.locator(".ds-tool-head").click();
	const link = card.getByRole("button", { name: /Open conversation with/ });
	await expect(link).toHaveAttribute("data-subagent-link", recipient);
	await link.click();
	await expect(
		page.locator(`[data-subagent-page="${recipient}"]:visible .ds-turn--peer`),
	).toContainText("Please review the patch.");
});
