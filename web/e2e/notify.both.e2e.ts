import type { Page } from "@playwright/test";
import { agentId, expect, ready, test } from "./fixtures.ts";
import { isPhone, mockRealtime } from "./helpers.ts";

async function fakeSubscription(page: Page, endpoint: string) {
	await page.addInitScript((ep) => {
		Object.defineProperty(navigator, "standalone", {
			value: true,
			configurable: true,
		});
		if (!("PushManager" in window))
			Object.defineProperty(window, "PushManager", { value: class {} });
		Object.defineProperty(window, "Notification", {
			value: { permission: "granted" },
			configurable: true,
		});
		const sub = {
			endpoint: ep,
			unsubscribe: async () => true,
			toJSON: () => ({ endpoint: ep, keys: {} }),
		};
		Object.defineProperty(navigator.serviceWorker, "getRegistration", {
			value: async () => ({
				pushManager: { getSubscription: async () => sub },
			}),
		});
	}, endpoint);
}

async function openPushSettings(page: Page) {
	if (isPhone()) {
		await page.evaluate(() => (location.hash = "#/settings"));
		return;
	}
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.getByRole("button", { name: "Notifications", exact: true })
		.click();
}

const tap = (el: ReturnType<Page["locator"]>) =>
	isPhone() ? el.tap() : el.click();

test("activity toasts open agents and operator push settings persist", async ({
	page,
	request,
}, info) => {
	await ready(page);
	const id = await agentId(request, "name=apparish-auth");
	await mockRealtime(request, {
		action: "turn",
		id,
		kind: "finished",
		summary: { text: "Fixed the **login** redirect.", files: 2 },
	});
	const card = page.locator("[data-sonner-toast]");
	await expect(card).toContainText("apparish-auth finished");
	await tap(card.getByRole("button", { name: "Open agent" }));
	await expect(page).toHaveURL(new RegExp(`#/a/${encodeURIComponent(id)}$`));

	await page.evaluate(() => (location.hash = "#/"));
	await mockRealtime(request, {
		action: "turn",
		id,
		kind: "failed",
		summary: { error: "API Error: 529 overloaded_error" },
	});
	await expect(card).toContainText("The model service is overloaded.");
	await page.evaluate(
		(a) => (location.hash = `#/a/${encodeURIComponent(a)}`),
		id,
	);
	await expect(card).toHaveCount(0);

	const endpoint = `https://web.push.apple.com/e2e-${info.project.name}-${Date.now()}`;
	await mockRealtime(request, { action: "push-subscription", endpoint });
	await fakeSubscription(page, endpoint);
	await ready(page);
	await openPushSettings(page);
	const interval = page.getByRole("combobox", {
		name: "Combine notifications every",
	});
	await expect(interval).toHaveValue("1");
	const schedule = page.getByRole("switch", {
		name: "Limit delivery to a schedule",
		exact: true,
	});
	await expect(schedule).toBeChecked();
	const monday = page.getByRole("button", { name: "Monday", exact: true });
	const saturday = page.getByRole("button", { name: "Saturday", exact: true });
	await expect(monday).toHaveAttribute("aria-pressed", "true");
	await expect(saturday).toHaveAttribute("aria-pressed", "false");
	await tap(saturday);
	await expect(saturday).toHaveAttribute("aria-pressed", "true");
	await tap(monday);
	await expect(monday).toHaveAttribute("aria-pressed", "false");
	const start = page.getByLabel("Send from");
	await expect(start).toHaveValue("09:00");
	const end = page.getByLabel("Send until");
	await expect(end).toHaveValue("17:00");
	await start.fill("21:00");
	await expect(start).toHaveValue("21:00");
	await end.fill("06:30");
	const zone = page.getByRole("combobox", { name: "Time zone" });
	await expect(zone).toHaveValue("device");
	await zone.selectOption("UTC");
	await interval.selectOption("5");
	await expect(interval).toHaveValue("5");
	const cmd = page.getByRole("switch", {
		name: "Shell command approvals",
		exact: true,
	});
	const previews = page.getByRole("switch", {
		name: "Show lock-screen previews",
	});
	await expect(previews).toBeChecked();
	await tap(previews);
	await expect(cmd).toBeChecked();
	await tap(cmd);
	await expect(cmd).not.toBeChecked();
	await ready(page);
	await openPushSettings(page);
	await expect(zone).toHaveValue("UTC");
	await expect(monday).toHaveAttribute("aria-pressed", "false");
	await expect(saturday).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByText("Delivery ends the next day.")).toBeVisible();
	await expect(start).toHaveValue("21:00");
	await expect(interval).toHaveValue("5");
	await expect(end).toHaveValue("06:30");
	await expect(previews).not.toBeChecked();
	await expect(cmd).not.toBeChecked();
	await zone.selectOption("device");
	await tap(schedule);
	await expect(zone).toBeHidden();
	await ready(page);
	await openPushSettings(page);
	await expect(schedule).not.toBeChecked();
	await tap(schedule);
	await expect(zone).toHaveValue("device");
	await expect(start).toHaveValue("21:00");
	await expect(end).toHaveValue("06:30");
});
