const groups = [
	[
		"Preferences",
		["general", "appearance", "shortcuts", "push", "x-agent-activity", "voice"],
	],
	["Access", ["keys", "sessions", "control"]],
	["Machines", ["machines", "x-diagnostics"]],
	["Integrations", ["integrations", "x-usage-limits", "x-automations"]],
] as const;

export function settingsGroups<T>(items: T[], id: (item: T) => string) {
	return groups
		.map(([label], i) => ({
			label,
			items: items.filter((item) => {
				const index = groups.findIndex(([, keys]) =>
					keys.some((key) => key === id(item)),
				);
				return (index < 0 ? groups.length - 1 : index) === i;
			}),
		}))
		.filter((group) => group.items.length);
}
