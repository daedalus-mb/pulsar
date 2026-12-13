import { agentId, expect, test } from "./fixtures.ts";
import { isPhone } from "./helpers.ts";

for (const view of ["changes", "file", "usage"]) {
	test(`${view} keeps row geometry while data loads`, async ({
		page,
		request,
	}) => {
		const id = encodeURIComponent(await agentId(request, "name=apparish-auth"));
		const path =
			view === "usage"
				? "/api/v1/usage"
				: `/api/v1/agents/${id}/${view === "changes" ? "changes" : "files/tree"}`;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(
			(url) => url.pathname === path,
			async (r) => {
				await gate;
				await r.continue();
			},
		);
		const folder = view === "file";
		const row =
			view === "usage"
				? ".usage-chart"
				: folder
					? isPhone()
						? ".fv-klist li"
						: ".fv-row"
					: ".cv-file";
		const placeholder = page.locator(row).first();
		try {
			await page.goto(view === "usage" ? "/#/usage" : `/#/${view}/${id}`);
			await expect(placeholder).toBeVisible();
			await expect(placeholder.locator(".ds-sk").first()).toBeVisible();
			if (view === "usage")
				await expect(placeholder.locator(".ds-sk").nth(2)).toBeVisible();
			const before = await placeholder.boundingBox();
			release();
			await expect(placeholder.locator(".ds-sk")).toHaveCount(0);
			await expect(placeholder).toBeVisible();
			const after = await placeholder.boundingBox();
			for (const key of ["height", "width", "x", "y"] as const)
				expect(
					Math.abs(before![key] - after![key]),
					JSON.stringify({ before, after, key }),
				).toBeLessThanOrEqual(1);
		} finally {
			release();
		}
	});
}

test("cold chat link keeps a conversation placeholder during module loading", async ({
	page,
	request,
}) => {
	const id = await agentId(request, "name=apparish-auth");
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		isPhone() ? /\/AgentPage\..*\.js$/ : /\/SessionDesktop\..*\.js$/,
		async (r) => {
			await gate;
			await r.continue();
		},
	);
	try {
		await page.goto(`/#/a/${encodeURIComponent(id)}`, {
			waitUntil: "domcontentloaded",
		});
		const shell = page.locator(
			isPhone() ? ".ds-page-wait[data-chat]" : ".d-main .transcript-skel",
		);
		await expect(shell).toBeVisible();
		await expect(
			page.locator(".d-home-deck:visible,.st-wait:visible"),
		).toHaveCount(0);
		release();
		await expect(page.locator(".transcript .ev:visible").first()).toBeVisible();
		await expect(shell).toHaveCount(0);
	} finally {
		release();
	}
});
