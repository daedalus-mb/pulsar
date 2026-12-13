import "./catch-up.css";
import {
	CheckCheckIcon,
	CheckIcon,
	ChevronRightIcon,
	CircleCheckIcon,
	FileDiffIcon,
	FolderIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { request } from "../../api/client.ts";
import type { AttentionItem, CatchUpItem } from "../../api/types.ts";
import { attentionAction } from "../../approval/attention.ts";
import { openAttention } from "../../approval/focus.ts";
import { ContentSkeleton } from "../../components/ui/ContentSkeleton.tsx";
import { Btn } from "../../components/ui/kit.tsx";
import { useLive } from "../../data/hooks.ts";
import { AgentAvatar } from "../../ds/index.ts";
import { age, num } from "../../lib/format.ts";
import type { PageProps } from "../../lib/registry.tsx";
import { navigate, route } from "../../lib/router.ts";
import { observer } from "../../lib/signals.ts";
import {
	catchUpRoute,
	openResult,
	openReview,
	saveRead,
} from "./navigation.ts";
import { TurnReview } from "./TurnReview.tsx";

export const CATCHUP_PAGE =
	"catch-up mx-auto min-w-0 [overflow-wrap:anywhere] [&_.ds-turnchg]:max-w-full [&_.ds-turnchg]:my-3";
const COUNT_PILL = "cu-count ds-num";
const EMPTY_BOX =
	"flex flex-col items-center text-center gap-1.5 px-6 py-9 border border-[var(--d-line,var(--ds-border))] rounded-[var(--ds-radius-lg)] bg-[var(--d-raised,var(--ds-surface))]";

type FilterMode = "all" | "diffs" | "failed";

function groupResults(items: CatchUpItem[]) {
	const groups = new Map<string, CatchUpItem[]>();
	for (const item of items) {
		const project = item.project || "No project";
		const group = groups.get(project);
		if (group) group.push(item);
		else groups.set(project, [item]);
	}
	return groups;
}

function scrollFrame(row: HTMLElement) {
	return row.closest("ion-content") ?? row.closest(".d-scroll");
}

function remember(row: HTMLElement) {
	const frame = scrollFrame(row);
	if (!frame) return;
	history.replaceState(
		{
			...history.state,
			catchUpPosition: {
				id: row.dataset.conversation,
				at: row.dataset.result,
				top:
					row.getBoundingClientRect().top - frame.getBoundingClientRect().top,
			},
		},
		"",
	);
}

export const Feed = observer(function Feed({
	showHeader = false,
}: {
	showHeader?: boolean;
}) {
	const query = useLive({
		queryKey: ["catch-up"],
		queryFn: () =>
			request<{
				items: CatchUpItem[];
				requests: AttentionItem[];
				loading?: boolean;
				coverage?: { recovering: number; unavailable: string[] };
			}>("/catch-up"),
		poll: 5000,
	});
	const [retryItem, setRetryItem] = useState<CatchUpItem>();
	const [bulkBusy, setBulkBusy] = useState(false);
	const [filterMode, setFilterMode] = useState<FilterMode>("all");
	const [projectFilter, setProjectFilter] = useState<string | null>(null);

	async function mark(item: CatchUpItem) {
		try {
			await saveRead(item);
			setRetryItem(undefined);
			await query.refetch();
		} catch {
			setRetryItem(item);
		}
	}

	async function markBatch(items: CatchUpItem[]) {
		if (!items.length || bulkBusy) return;
		setBulkBusy(true);
		try {
			const settled = await Promise.allSettled(items.map(saveRead));
			const failedIndex = settled.findIndex((r) => r.status === "rejected");
			setRetryItem(failedIndex >= 0 ? items[failedIndex] : undefined);
			await query.refetch();
		} finally {
			setBulkBusy(false);
		}
	}

	const data = query.data;
	const root = useRef<HTMLElement>(null);
	const current = route.value;
	const visible =
		current.view === "page" &&
		current.name === catchUpRoute.name &&
		!current.arg;

	useLayoutEffect(() => {
		const position = history.state?.catchUpPosition;
		if (!visible || !data || !position || !root.current) return;
		const section = root.current;
		const frameElement = scrollFrame(section);
		if (!frameElement) return;
		const restore = async () => {
			const phone = section.closest("ion-content");
			const scroll = phone ? await phone.getScrollElement() : frameElement;
			if (
				!scroll ||
				!section.isConnected ||
				history.state?.catchUpPosition?.at !== position.at
			)
				return;
			const rows = [
				...section.querySelectorAll<HTMLElement>("[data-conversation]"),
			];
			const row =
				rows.find((el) => el.dataset.conversation === position.id) ??
				rows.find((el) => Number(el.dataset.result) <= Number(position.at)) ??
				rows.at(-1);
			if (row) {
				scroll.scrollTop +=
					row.getBoundingClientRect().top -
					frameElement.getBoundingClientRect().top -
					position.top;
				row.querySelector("button")?.focus({ preventScroll: true });
			}
			history.replaceState({ ...history.state, catchUpPosition: null }, "");
		};
		const frame = requestAnimationFrame(() => void restore());
		return () => cancelAnimationFrame(frame);
	}, [visible, data]);

	const allItems = data?.items ?? [];
	const allGroups = groupResults(allItems);
	const diffCount = allItems.filter((item) => item.files > 0).length;
	const failedCount = allItems.filter((item) => item.failed).length;
	const activeMode: FilterMode =
		(filterMode === "diffs" && diffCount === 0) ||
		(filterMode === "failed" && failedCount === 0)
			? "all"
			: filterMode;
	const activeProject =
		projectFilter && allGroups.has(projectFilter) ? projectFilter : null;

	const filteredItems = allItems.filter((item) => {
		const proj = item.project || "No project";
		if (activeProject && proj !== activeProject) return false;
		if (activeMode === "diffs") return item.files > 0;
		if (activeMode === "failed") return !!item.failed;
		return true;
	});
	const visibleGroups = [...groupResults(filteredItems)];
	const sortedProjects = [...allGroups.entries()].sort(
		(a, b) => b[1].length - a[1].length,
	);

	const requestCount = data?.requests.length ?? 0;
	const visibleRequests = data?.requests.slice(0, 2) ?? [];
	const rememberFrom = (e: React.MouseEvent<HTMLElement>) => {
		const row = e.currentTarget.closest("li");
		if (row) remember(row);
	};
	const modes = [
		["all", "All"],
		...(diffCount > 0 ? [["diffs", "With diffs"] as const] : []),
		...(failedCount > 0 ? [["failed", "Failed"] as const] : []),
	] as [FilterMode, string][];

	return (
		<section ref={root} className={CATCHUP_PAGE}>
			{showHeader && (
				<header className="d-page-head d-deck-hero mb-5">
					<div className="d-deck-hero-id">
						<h1 className="d-title">Catch up</h1>
						{data && (
							<p className="d-subtitle">
								{requestCount === 0 && allItems.length === 0
									? "Everything reviewed across your agents."
									: [
											requestCount > 0
												? `${num(requestCount)} ${requestCount === 1 ? "request" : "requests"} waiting`
												: null,
											allItems.length > 0
												? `${num(allItems.length)} unread ${allItems.length === 1 ? "turn" : "turns"}`
												: null,
										]
											.filter(Boolean)
											.join(" · ")}
							</p>
						)}
					</div>
				</header>
			)}

			{(query.isError || retryItem) && (
				<div className="ds-banner error mb-4" role="alert">
					<span>
						{retryItem
							? "Couldn’t save your read position."
							: "Couldn’t load updates."}{" "}
						<Btn
							cls="link"
							onClick={() =>
								retryItem ? void mark(retryItem) : void query.refetch()
							}
						>
							Retry
						</Btn>
					</span>
				</div>
			)}

			{query.isPending && <ContentSkeleton label="Loading updates" />}

			{data && (
				<>
					{data.requests.length > 0 && (
						<section className="mb-4" aria-label="Needs you">
							<div className="cu-head">
								<div className="inline-flex items-center gap-2 min-w-0">
									<span className="d-head-dot is-needs" aria-hidden="true" />
									<h2 className="m-0">Needs you</h2>
									<span className={COUNT_PILL}>
										{num(data.requests.length)}
									</span>
								</div>
								{data.requests.length > visibleRequests.length && (
									<Btn
										cls="cu-link ml-auto"
										onClick={() => navigate({ view: "needs" })}
									>
										View all {num(data.requests.length)}
										<ChevronRightIcon aria-hidden="true" />
									</Btn>
								)}
							</div>
							<ul className="d-card">
								{visibleRequests.map((r) => (
									<li key={r.id}>
										<Btn
											cls="d-card-row cu-request"
											onClick={() => void openAttention(r)}
										>
											<AgentAvatar harness={r.agent.harness} size="list" />
											<span className="d-card-text">
												<span className="line-clamp-2 font-semibold">
													{r.title}
												</span>
												<span className="truncate text-[var(--ds-text-2)] text-[13px]">
													{r.agent.name} · {r.agent.machine}
												</span>
											</span>
											<span className="sr-only">{attentionAction(r)}</span>
											<ChevronRightIcon
												className="d-card-chev"
												aria-hidden="true"
											/>
										</Btn>
									</li>
								))}
							</ul>
						</section>
					)}

					{data.items.length > 0 && (
						<section className="mb-6" aria-label="Unread results">
							<div className="cu-head">
								<div className="inline-flex items-center gap-2 min-w-0">
									<span className="d-head-dot is-clear" aria-hidden="true" />
									<h2 className="m-0">Unread results</h2>
									<span className={COUNT_PILL}>
										{num(filteredItems.length)}
									</span>
								</div>
								<Btn
									cls="cu-link ml-auto"
									disabled={bulkBusy || filteredItems.length === 0}
									onClick={() => void markBatch(filteredItems)}
								>
									<CheckCheckIcon aria-hidden="true" />
									{activeProject || activeMode !== "all"
										? `Mark ${num(filteredItems.length)} read`
										: "Mark all read"}
								</Btn>
							</div>

							{(diffCount > 0 || failedCount > 0 || allGroups.size > 1) && (
								<div className="cu-filters">
									{(diffCount > 0 || failedCount > 0) && (
										<div
											className="d-seg"
											role="group"
											aria-label="Filter turns"
										>
											{modes.map(([mode, label]) => (
												<Btn
													key={mode}
													cls=""
													aria-pressed={activeMode === mode}
													onClick={() => setFilterMode(mode)}
												>
													{label}
												</Btn>
											))}
										</div>
									)}
									{allGroups.size > 1 && (
										<select
											aria-label="Choose project"
											value={activeProject ?? ""}
											onChange={(e) => setProjectFilter(e.target.value || null)}
										>
											<option value="">
												All projects ({num(sortedProjects.length)})
											</option>
											{sortedProjects.map(([project, items]) => (
												<option key={project} value={project}>
													{project} ({num(items.length)})
												</option>
											))}
										</select>
									)}
								</div>
							)}
							{visibleGroups.length === 0 ? (
								<div className={EMPTY_BOX}>
									<p className="m-0 text-[15px] font-[650] text-[var(--ds-text)]">
										No matching turns
									</p>
									<p className="mt-0 mb-1.5 text-[13.5px] text-[var(--ds-text-2)]">
										No unread turns match this filter.
									</p>
									<Btn
										cls="d-btn sm"
										onClick={() => {
											setFilterMode("all");
											setProjectFilter(null);
										}}
									>
										Reset filters
									</Btn>
								</div>
							) : (
								visibleGroups.map(([project, items]) => (
									<section className="[&+&]:mt-[18px]" key={project}>
										<div className="cu-project">
											<FolderIcon
												className="size-3.5 text-[var(--ds-text-3)] flex-none"
												aria-hidden="true"
											/>
											<h3
												className="m-0 truncate text-[15px] font-semibold"
												title={project}
											>
												{project}
											</h3>
											<span className={COUNT_PILL}>{num(items.length)}</span>
											{items.length > 1 && visibleGroups.length > 1 && (
												<Btn
													cls="cu-link ml-auto"
													disabled={bulkBusy}
													onClick={() => void markBatch(items)}
												>
													Mark project read
												</Btn>
											)}
										</div>
										<ul className="d-card">
											{items.map((item) => (
												<li
													key={item.id}
													className="flex flex-col"
													data-conversation={item.id}
													data-result={item.at}
												>
													<Btn
														cls="d-card-row cu-result"
														onClick={(e) => {
															rememberFrom(e);
															openResult(item);
														}}
													>
														<div className="ds-stack gap-1.5 w-full">
															<div className="flex gap-2 items-center">
																<strong className="line-clamp-2 text-[15px] font-semibold">
																	{item.name}
																</strong>
																<span className="ml-auto text-[var(--ds-text-3)] text-[13px] ds-num whitespace-nowrap">
																	{age(item.at)}
																</span>
																<ChevronRightIcon
																	className="d-card-chev"
																	aria-hidden="true"
																/>
															</div>
															<p className="m-0 text-[var(--ds-text-2)] text-[14px] leading-[1.45] line-clamp-3">
																{item.text}
															</p>
															<div className="flex items-center gap-2 min-w-0 text-[13px] text-[var(--ds-text-3)]">
																{item.failed && (
																	<span className="ds-pill ds-tone-danger h-5">
																		Failed
																	</span>
																)}
																{item.files > 0 && (
																	<span className="ds-pill ds-tone-primary h-5 font-mono ds-num [&>svg]:size-3">
																		<FileDiffIcon aria-hidden="true" />
																		{num(item.files)}{" "}
																		{item.files === 1 ? "file" : "files"}
																	</span>
																)}
																<span className="truncate">{item.machine}</span>
															</div>
														</div>
													</Btn>
													<div className="catch-up-actions">
														<Btn
															cls="cu-link"
															onClick={(e) => {
																rememberFrom(e);
																openReview(item);
															}}
														>
															Review turn
														</Btn>
														<Btn
															cls="cu-link"
															disabled={bulkBusy}
															onClick={() => void mark(item)}
														>
															<CheckIcon aria-hidden="true" />
															Mark read
														</Btn>
													</div>
												</li>
											))}
										</ul>
									</section>
								))
							)}
						</section>
					)}

					{data.coverage?.recovering ? (
						<p className="ds-banner mb-4" role="status">
							Recovering missed results from {data.coverage.recovering}{" "}
							{data.coverage.recovering === 1
								? "conversation"
								: "conversations"}
							…
						</p>
					) : data.loading ? (
						<p className="text-[var(--ds-text-3)] text-[13.5px]" role="status">
							Checking conversations…
						</p>
					) : null}

					{!!data.coverage?.unavailable.length && (
						<p className="ds-banner warn mb-4" role="status">
							Some conversation history is unavailable on{" "}
							{data.coverage.unavailable.join(", ")}.
						</p>
					)}

					{!data.loading &&
						!data.coverage?.recovering &&
						!data.coverage?.unavailable.length &&
						!data.items.length &&
						!data.requests.length && (
							<div className={EMPTY_BOX}>
								<CircleCheckIcon
									className="size-[26px] text-[var(--ds-success-text)] mb-1"
									aria-hidden="true"
								/>
								<p className="m-0 text-[15px] font-[650] text-[var(--ds-text)]">
									All caught up
								</p>
								<p className="mt-0 mb-1.5 text-[13.5px] text-[var(--ds-text-2)]">
									No unread results or pending requests.
								</p>
							</div>
						)}
				</>
			)}
		</section>
	);
});

export default function CatchUp({ arg, params }: PageProps) {
	return (
		<main className="d-scroll">
			{arg && params.at ? (
				<TurnReview id={arg} at={params.at} showHeader />
			) : (
				<Feed showHeader />
			)}
		</main>
	);
}
