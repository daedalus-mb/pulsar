import { type ReactNode, useState } from "react";
import { lazy, PageWait } from "../lib/lazy.tsx";
import { observer } from "../lib/signals.ts";
import { attention, attentionRead, can } from "../lib/store.ts";

const Feed = lazy<object>(
	() =>
		import("../features/catch-up/CatchUp.tsx").then((m) => ({
			default: m.Feed,
		})),
	PageWait,
);
export const InboxSections = observer(function InboxSections({
	children,
	mobile = false,
}: {
	children: ReactNode;
	mobile?: boolean;
}) {
	const [section, setSection] = useState<"requests" | "updates">();
	const count = attention.value.length;
	if (!can("catch-up")) return <>{children}</>;
	const current =
		section ??
		(count || attentionRead.value !== "success" ? "requests" : "updates");
	return (
		<>
			<div className={mobile ? "px-4 mb-4" : "mb-4"}>
				<div
					role="group"
					aria-label="Inbox sections"
					className="flex w-full max-w-sm rounded-xl bg-[var(--ds-surface-2)] p-1 gap-1 border border-[var(--ds-border)]"
				>
					{(["requests", "updates"] as const).map((key) => (
						<button
							type="button"
							key={key}
							aria-pressed={key === current}
							onClick={() => setSection(key)}
							className="flex-1 min-h-9 px-2 rounded-lg border-none font-semibold text-sm text-[var(--ds-text-2)] bg-transparent aria-pressed:bg-[var(--ds-surface)] aria-pressed:shadow-sm aria-pressed:text-[var(--ds-text)]"
						>
							{key === "updates"
								? "Updates"
								: count
									? `Requests (${count})`
									: "Requests"}
						</button>
					))}
				</div>
			</div>
			{current === "updates" ? (
				<div className={mobile ? "px-4" : ""}>
					<Feed />
				</div>
			) : (
				children
			)}
		</>
	);
});
