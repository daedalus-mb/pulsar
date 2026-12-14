import { expect, test } from "./fixtures.ts";

test("the home cards reserve their space above the machine list during startup", async ({
	page,
}) => {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		/\/api\/v1\/(hello|events|attention|recent|tree)(\?|$)/,
		async (route) => {
			await gate;
			await route.continue();
		},
	);
	try {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		const list = page.locator(".p-home .p-list").first();
		await expect(page.locator(".p-summary-wait")).toHaveCount(0);
		await expect(page.locator(".p-rail-wait")).toBeVisible();
		for (const selector of [".p-rail-wait"]) {
			await expect
				.poll(() =>
					page
						.locator(selector)
						.first()
						.evaluate(
							(el) => getComputedStyle(el, "::before").borderTopLeftRadius,
						),
				)
				.toBe("12px");
		}
		const before = await list.boundingBox();
		release();
		await expect(page.locator(".p-active-card").first()).toBeVisible();
		await expect(page.locator('[data-node="m:studio"]')).toBeVisible();
		for (const selector of [".p-active-card"]) {
			await expect(page.locator(selector).first()).toHaveCSS(
				"border-top-left-radius",
				"12px",
			);
		}
		const after = await list.boundingBox();
		expect(
			Math.abs(before!.y - after!.y),
			JSON.stringify({ before, after }),
		).toBeLessThanOrEqual(1);
	} finally {
		release();
	}
});
