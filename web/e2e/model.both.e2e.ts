import { expect, test } from "./fixtures.ts";
import { apiGet, openComposer } from "./helpers.ts";

for (const busy of [true, false])
	test(
		busy
			? "model change waits for idle"
			: "change the session model and keep the draft",
		async ({ page, request }) => {
			let loads = 0;
			await page.route("**/agents/*/commands", async (route) => {
				loads++;
				const json = await (await route.fetch()).json();
				json.commands = [
					{
						name: "model",
						source: "agent",
						currentArgument: "alpha",
						argumentChoices: [
							{ value: "alpha", label: "First model" },
							{ value: "provider/beta", label: "Second model" },
						],
					},
				];
				await route.fulfill({ json });
			});
			const composer = await openComposer(
				page,
				request,
				busy
					? "name=codex@apparish machine=studio"
					: "name=omp@apparish machine=studio",
			);
			const field = composer.locator(".composer-input");
			await field.fill("My draft");
			const chip = page.getByTestId("model-chip");
			await chip.click();
			const second = page.getByRole("option", { name: /Second model/ });
			await expect(second).toBeVisible();
			if (busy) {
				await expect(second).toBeDisabled();
				return;
			}
			await page.getByPlaceholder("Search models").fill("beta");
			await second.click();
			await expect(chip).toContainText("Second model");
			await expect(field).toHaveValue("My draft");
			const ran = await apiGet<{ line: string }[]>(
				request,
				"/api/v1/__mock/commands",
			);
			expect(ran.at(-1)?.line).toBe("/model provider/beta");
			const before = loads;
			await chip.click();
			await expect.poll(() => loads).toBeGreaterThan(before);
		},
	);
