import {
	ClipboardListIcon,
	MessageCircleQuestionIcon,
	ShieldIcon,
	SquareTerminalIcon,
} from "lucide-react";
import type { AttentionItem } from "../../api/types.ts";
import { attentionAction, attentionType } from "../../approval/attention.ts";
import { openAttention } from "../../approval/focus.ts";
import { terminalWhy } from "../../approval/terminal.ts";
import { useNow } from "../../data/clock.ts";
import { AgentAvatar } from "../../ds/index.ts";
import { age, fullDate } from "../../lib/format.ts";
import { needsLine } from "../TreeDesktop.tsx";

export function NeedsRow({ item }: { item: AttentionItem }) {
	const now = useNow();
	const a = item.agent;
	const type = attentionType(item);
	const action = attentionAction(item);
	const terminal = type === "terminal";
	const why = terminal ? terminalWhy(item) : null;
	const ActionIcon =
		type === "permission"
			? ShieldIcon
			: terminal
				? SquareTerminalIcon
				: type === "plan"
					? ClipboardListIcon
					: MessageCircleQuestionIcon;
	const sep = (v: string | null | false | undefined) =>
		v ? (
			<>
				<span className="d-dot-sep" aria-hidden="true" />
				{v}
			</>
		) : null;
	return (
		<li>
			<button
				type="button"
				className="d-card-row attn"
				onClick={() => void openAttention(item)}
				aria-label={`${action}, ${needsLine(item)}, ${a.name} on ${a.machine}, ${age(item.createdAt)} ago`}
			>
				<span className="relative flex-none inline-flex">
					<AgentAvatar harness={a.harness} size="list" />
					<span
						className="absolute -right-1 -bottom-1 grid place-items-center size-[18px] rounded-full bg-[var(--d-needs)] text-[oklch(0.22_0.04_60)] shadow-[0_0_0_2px_var(--d-raised)] [&>svg]:size-[11px] [&>svg]:stroke-[2.4]"
						aria-hidden="true"
					>
						<ActionIcon />
					</span>
				</span>
				<span className="d-card-text">
					<span className="d-card-title">{needsLine(item)}</span>
					<span className="d-card-sub">
						{a.name}
						{sep(a.machine)}
						{sep(a.project && a.project !== a.name && a.project)}
						{sep(why)}
					</span>
				</span>
				<span className="d-card-age" title={fullDate(item.createdAt)}>
					{age(item.createdAt, now)}
				</span>
				<span className="d-btn sm d-card-cta">{action}</span>
			</button>
		</li>
	);
}
