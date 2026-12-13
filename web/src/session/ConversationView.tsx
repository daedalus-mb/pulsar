import { ArrowDownIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";

export { TranscriptSkeleton } from "./TranscriptSkeleton.tsx";

import type { Variant } from "./Transcript.tsx";

export function ConversationView({
	variant,
	children,
	className,
	label = "Conversation",
	pill,
}: {
	variant: Variant;
	children: ReactNode;
	className?: string;
	label?: string;
	pill?: ReactNode;
}) {
	return (
		<StickToBottom
			className={`ds-scroller ds-scroller--${variant} transcript-conv${className ? ` ${className}` : ""}`}
			initial="instant"
			resize="instant"
			role="log"
			aria-label={label}
		>
			<StickToBottom.Content>
				<div className="transcript ds-column">{children}</div>
			</StickToBottom.Content>
			{pill ?? <JumpToLatest />}
			<ConversationScroll />
		</StickToBottom>
	);
}

const READING_PX = 70;

function ConversationScroll() {
	const { scrollRef, scrollToBottom, state, stopScroll } =
		useStickToBottomContext();
	useEffect(() => {
		const el = scrollRef.current;
		if (!el) return;
		let last = el.scrollTop;
		let reading = el.hasAttribute("data-reading");
		let raf = 0;
		const setReading = (next: boolean) => {
			if (next === reading) return;
			reading = next;
			if (next) el.setAttribute("data-reading", "");
			else el.removeAttribute("data-reading");
		};
		const update = () => {
			if (raf) return;
			raf = requestAnimationFrame(() => {
				raf = 0;
				const top = el.scrollTop;
				const fromEnd = el.scrollHeight - top - el.clientHeight;
				if (fromEnd <= READING_PX) setReading(false);
				else if (top < last) setReading(true);
				last = top;
			});
		};
		// A send changes both the composer and transcript. The browser can
		// clamp scrollTop upward while the keyboard closes. Recover the lock
		// from the previous bottom even if the scroll event arrived first.
		const end = () => Math.max(0, el.scrollHeight - el.clientHeight);
		let previousEnd = end();
		const viewport = new ResizeObserver(() => {
			const next = end();
			const wasPinned = el.scrollTop >= Math.min(previousEnd, next) - 2;
			previousEnd = next;
			if (
				!reading &&
				wasPinned &&
				(!state.isAtBottom || state.scrollDifference > 0)
			)
				void scrollToBottom("instant");
		});
		viewport.observe(el);
		if (el.firstElementChild) viewport.observe(el.firstElementChild);
		const leaveEnd = (event: WheelEvent) => {
			if (event.deltaY >= 0 || el.scrollHeight <= el.clientHeight) return;
			let child = event.target instanceof Element ? event.target : null;
			while (child && child !== el) {
				if (
					child.scrollTop > 0 &&
					/auto|scroll/.test(getComputedStyle(child).overflowY)
				)
					return;
				child = child.parentElement;
			}
			setReading(true);
			stopScroll();
		};
		el.addEventListener("wheel", leaveEnd, { passive: true });
		el.addEventListener("pulsar:stop-follow", stopScroll);
		el.addEventListener("scroll", update, { passive: true });
		return () => {
			if (raf) cancelAnimationFrame(raf);
			viewport.disconnect();
			el.removeEventListener("wheel", leaveEnd);
			el.removeEventListener("pulsar:stop-follow", stopScroll);
			el.removeEventListener("scroll", update);
		};
	}, [scrollRef, scrollToBottom, state, stopScroll]);
	return null;
}

export function JumpToLatest({
	onClick,
	force,
	label = "Jump to latest",
}: {
	onClick?: () => void;
	force?: boolean;
	label?: string;
}) {
	const { isAtBottom, scrollToBottom } = useStickToBottomContext();
	if (isAtBottom && !force) return null;
	return (
		<button
			type="button"
			className="ds-jump new-pill"
			onClick={() => {
				onClick?.();
				requestAnimationFrame(() => void scrollToBottom());
			}}
		>
			<ArrowDownIcon aria-hidden="true" />
			{label}
		</button>
	);
}
