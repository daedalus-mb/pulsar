import { SearchIcon } from "lucide-react";
import { useState } from "react";
import type { AttentionItem } from "../api/types.ts";
import { attentionType } from "../approval/attention.ts";
import "./list-filter.css";

export function FilterSkeleton() {
	return (
		<div className="list-filter" aria-hidden="true">
			<input disabled placeholder=" " tabIndex={-1} />
		</div>
	);
}
export function useListFilter<T>(
	items: readonly T[],
	label: string,
	describe: (item: T) => string,
) {
	const [query, setQuery] = useState("");
	const term = query.trim().toLowerCase();
	const matches = term
		? items.filter((item) => describe(item).toLowerCase().includes(term))
		: items;
	const field = items.length > 0 && (
		<div className="list-filter">
			<SearchIcon aria-hidden="true" />
			<input
				type="search"
				placeholder={label}
				aria-label={label}
				value={query}
				onChange={(e) => setQuery(e.target.value)}
			/>
			<span role="status">
				{term ? `${matches.length} of ` : ""}
				{items.length}
			</span>
		</div>
	);
	return { field, matches };
}

export function useRequestFilter(items: AttentionItem[]) {
	return useListFilter(items, "Filter requests", (item) =>
		[
			item.agent.name,
			item.agent.machine,
			item.title,
			item.approval?.tool,
			attentionType(item),
		].join(" "),
	);
}
