import { expect, test } from "./fixtures.ts";
import { isPhone, openComposer, VIEWPORTS } from "./helpers.ts";

test("active goal stays compact and expands without losing a draft", async ({
	page,
	request,
}) => {
	await page.setViewportSize(isPhone() ? VIEWPORTS.mini : VIEWPORTS.laptop);
	let active = true;
	await page.route("**/agents/*/modes", async (route) => {
		const response = await route.fetch();
		const data = await response.json();
		await route.fulfill({
			response,
			json: {
				...data,
				goal: active
					? {
							objective: `Verify changes ${"x".repeat(400)}`,
							status: "active",
							tokensUsed: 250,
							tokenBudget: 1000,
							timeUsedSeconds: 75,
						}
					: null,
			},
		});
	});
	const dock = await openComposer(
		page,
		request,
		"name=codex@apparish machine=studio",
	);
	const goal = dock.locator(".session-goal");
	await expect(goal).toContainText("Active goal");
	await expect(goal).toContainText("25% tokens");
	expect((await goal.boundingBox())!.height).toBeLessThanOrEqual(44);
	const input = dock.locator(".composer-input");
	await input.fill("Keep draft");
	await goal.locator("summary").click();
	await expect(goal.getByRole("progressbar")).toBeVisible();
	await expect(goal).toContainText("1m 15s");
	expect(await goal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
	active = false;
	await page.evaluate(() =>
		document.dispatchEvent(new Event("visibilitychange")),
	);
	await expect(goal).toHaveCount(0);
	await expect(input).toHaveValue("Keep draft");
});
