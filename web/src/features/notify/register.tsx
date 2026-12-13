import { lazy, PageWait } from "../../lib/lazy.tsx";
import { registerSettingsSection } from "../../lib/registry.tsx";

const Desktop = lazy<object>(
	() => import("./Section.tsx").then((m) => ({ default: m.DesktopSection })),
	PageWait,
);
const Phone = lazy<object>(
	() => import("./PhoneSection.tsx").then((m) => ({ default: m.PhoneSection })),
	PageWait,
);

registerSettingsSection({
	id: "agent-activity",
	title: "Agent activity",
	desktop: () => <Desktop />,
	phone: () => <Phone />,
});

if (typeof window !== "undefined")
	setTimeout(() => {
		import("./coordinator.ts").then(
			(m) => m.start(),
			() => {},
		);
	}, 0);
