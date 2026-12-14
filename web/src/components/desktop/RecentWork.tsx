import { ChevronRightIcon } from "lucide-react";
import type { AgentRow } from "../../api/types.ts";
import { useNow } from "../../data/clock.ts";
import { AgentAvatar, AgentStatus } from "../../ds/index.ts";
import { activityLine } from "../../lib/format.ts";
import { PageWait } from "../../lib/lazy.tsx";
import { navigate } from "../../lib/router.ts";
import { observer } from "../../lib/signals.ts";
import { recentRead } from "../../lib/store.ts";

function AgentCardRow({ a }: { a: AgentRow }) {
	useNow();
	return (
		<li>
			<button
				type="button"
				className="d-card-row"
				data-prefetch-agent={a.id}
				onClick={() => navigate({ view: "agent", id: a.id })}
			>
				<AgentAvatar harness={a.harness} size="list" />
				<span className="d-card-text">
					<span className="d-card-title">{a.name}</span>
					<span className="d-card-sub">{activityLine(a)}</span>
				</span>
				<span className="d-card-meta">{a.machine}</span>
				<AgentStatus
					state={a.state}
					since={a.stateSince}
					needsReason={a.needsYou?.reason}
					lastSession={a.sessionFrom === "folder"}
					variant={a.state === "needs-you" ? "soft" : "plain"}
				/>
				<ChevronRightIcon className="d-card-chev" aria-hidden="true" />
			</button>
		</li>
	);
}

import { CloudIcon, MessagesSquareIcon } from "lucide-react";
import { useRecentWork } from "../recentWork.ts";
export default observer(function RecentWork() {
	const rec = useRecentWork(20);
	return (
		<section className="d-block" aria-labelledby="home-recent">
			<div className="d-block-head">
				<h2 id="home-recent">Recently active</h2>
			</div>
			{recentRead.value === "pending" ? (
				<PageWait />
			) : rec.length ? (
				<ul className="d-card">
					{rec.map((item) =>
						"agent" in item ? (
							<AgentCardRow key={item.key} a={item.agent} />
						) : (
							<li key={item.key}>
								<button
									type="button"
									className="d-card-row"
									onClick={() => navigate(item.route)}
								>
									<span className="size-8 grid place-items-center rounded-lg bg-[var(--ds-surface-2)]">
										{item.kind === "group" ? (
											<MessagesSquareIcon size={18} />
										) : (
											<CloudIcon size={18} />
										)}
									</span>
									<span className="d-card-text">
										<span className="d-card-title">{item.title}</span>
										<span className="d-card-sub">{item.label}</span>
									</span>
									<ChevronRightIcon
										className="d-card-chev"
										aria-hidden="true"
									/>
								</button>
							</li>
						),
					)}
				</ul>
			) : (
				<p className="ds-muted">
					{recentRead.value === "error"
						? "Couldn’t load recent sessions."
						: "No recent sessions."}
				</p>
			)}
		</section>
	);
});
