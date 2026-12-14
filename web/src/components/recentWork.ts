import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { HostedReport } from "../../../src/hosted/wire.ts";
import { api, request } from "../api/client.ts";
import type { AgentRow } from "../api/types.ts";
import { queryClient } from "../data/runtime.ts";
import type { Route } from "../lib/router.ts";
import { can, recent, roomsVersion } from "../lib/store.ts";

type WorkItem = { key: string; at: number } & (
	| { agent: AgentRow }
	| { title: string; label: string; route: Route; kind: "group" | "hosted" }
);
export function useRecentWork(limit: number) {
	const groups = can("rooms"),
		cloud = can("hosted");
	const revision = roomsVersion.value;
	const rooms = useQuery(
		{
			queryKey: ["rooms", false],
			queryFn: () => api.rooms(false),
			enabled: groups,
			retry: false,
			staleTime: 30000,
		},
		queryClient,
	);
	useEffect(() => {
		if (groups && revision)
			void queryClient.invalidateQueries({ queryKey: ["rooms", false] });
	}, [revision, groups]);
	const hosted = useQuery(
		{
			queryKey: ["hosted"],
			queryFn: ({ signal }) => request<HostedReport>("/hosted", { signal }),
			enabled: cloud,
			retry: false,
			staleTime: 30000,
		},
		queryClient,
	);
	const work: WorkItem[] = recent.value.map((agent) => ({
		agent,
		at: agent.lastSeen,
		key: agent.id,
	}));
	if (groups)
		for (const g of rooms.data?.items ?? []) {
			if (!g.archived)
				work.push({
					kind: "group",
					key: `group:${g.slug}`,
					at: g.updatedAt,
					title: g.title,
					label:
						g.memberCount === 1
							? "Group · 1 member"
							: `Group · ${g.memberCount} members`,
					route: { view: "page", name: "rooms", arg: g.slug },
				});
		}
	if (cloud)
		for (const task of hosted.data?.tasks ?? []) {
			const live =
				!hosted.isError && task.sources.some((s) => s.state === "reachable");
			work.push({
				kind: "hosted",
				key: `hosted:${task.provider}:${task.id}`,
				at: task.updatedAt ?? 0,
				title: task.title,
				label: `${task.provider} · ${live ? task.status : "Last known"}`,
				route: {
					view: "page",
					name: "hosted",
					params: { provider: task.provider, task: task.id },
				},
			});
		}
	return work.sort((a, b) => b.at - a.at).slice(0, limit);
}
