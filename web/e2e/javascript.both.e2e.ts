import { expect, test } from "./fixtures.ts";
import { openAgent } from "./helpers.ts";
import { openContainingWorkGroups } from "./work-groups.ts";

test("JS script cards format, highlight and preserve the original source", async ({
	page,
	request,
}) => {
	await openAgent(page, request, "fixture=blocks");
	const card = page.locator('[data-tool="js"]').first();
	await openContainingWorkGroups(card);
	const head = card.locator(".ds-tool-head");
	await expect(head).toContainText("Ran script");
	await expect(head).toContainText("Checking the retry count");
	await head.click();
	const block = card.locator('.ds-code[data-lang="javascript"]');
	await expect(block.locator(".ds-code-pre")).toContainText(
		"const retries = [1, 2, 3];",
		{ timeout: 15000 },
	);
	await expect(block.locator(".ds-code-line")).toHaveCount(4);
	await expect(block.locator(".ds-lc span[style]").first()).toBeVisible({
		timeout: 15000,
	});
	await expect(card.locator(".tool-out")).toContainText("1\n2\n3");

	await block.getByRole("button", { name: "Original" }).click();
	await expect(block.locator(".ds-code-pre")).toHaveText(
		"const retries=[1,2,3];for(const n of retries){console.log(n)}",
	);
	await block.getByRole("button", { name: "Formatted" }).click();
	await expect(block.locator(".ds-code-line")).toHaveCount(4);
});
