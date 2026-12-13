import { startAuthentication } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { post, request } from "../api/client.ts";
import { showActions } from "./ui/actions.ts";
import { GroupedList } from "./ui/GroupedList.tsx";
import { LinkRow, NoteRow } from "./ui/rows.tsx";

type State = {
	message: string;
	tailnet?: boolean;
	managed?: boolean;
	canOpen?: boolean;
	connections?: number;
};
export default function RemoteDesktop({ target }: { target: string }) {
	const [machines, setMachines] =
		useState<{ name: string; url: string; id: string }[]>();
	useEffect(() => {
		const ctrl = new AbortController();
		void request<NonNullable<typeof machines>>("/desktop/machines", {
			signal: ctrl.signal,
		}).then(setMachines, () => setMachines([]));
		return () => ctrl.abort();
	}, []);
	const peers = machines?.filter((m) => !target || m.id === target);
	return (
		<>
			{!target && <LocalDesktop />}
			{(target || !!peers?.length) && (
				<GroupedList title="Open on another Mac">
					{peers?.length ? (
						peers.map((m) => (
							<NoteRow key={m.id}>
								<a href={m.url} target="_blank" rel="noopener noreferrer">
									Open desktop on {m.name} ↗
								</a>
							</NoteRow>
						))
					) : (
						<NoteRow>
							{machines
								? "Machine offline or unavailable for personal access."
								: "Checking machine…"}
						</NoteRow>
					)}
				</GroupedList>
			)}
		</>
	);
}
const warning =
	"Anyone on your Tailscale network could see your screen and control this Mac without a Pulsar passkey.";
function LocalDesktop() {
	const [state, setState] = useState<State>();
	const [busy, setBusy] = useState("");
	const [url, setUrl] = useState("");
	const [error, setError] = useState("");
	const [tick, setTick] = useState(0);
	useEffect(() => {
		if (busy) return;
		const ctrl = new AbortController();
		let timer: number | undefined;
		async function check() {
			try {
				const next = await request<State>("/desktop/status", {
					signal: ctrl.signal,
				});
				if (ctrl.signal.aborted) return;
				setState(next);
				if (!next.managed || !next.canOpen) setUrl("");
				if (next.managed) timer = window.setTimeout(check, 5000);
			} catch {
				if (ctrl.signal.aborted) return;
				setUrl("");
				setState((old) => ({
					message: "Mac unavailable. Check its connection.",
					managed: old?.managed,
					tailnet: old?.tailnet,
				}));
			}
		}
		void check();
		return () => {
			ctrl.abort();
			clearTimeout(timer);
		};
	}, [tick, busy]);
	function launch() {
		if (!state?.tailnet) return void act(false);
		void showActions({
			header: "Allow tailnet access?",
			subHeader: warning,
			buttons: [
				{
					text: "Allow for up to 15 minutes",
					role: "destructive",
					handler: () => void act(false),
				},
				{ text: "Cancel", role: "cancel" },
			],
		});
	}
	async function act(stop: boolean) {
		const wide = state?.tailnet === true;
		setError("");
		setUrl("");
		setBusy(stop ? "Stopping…" : "Opening…");
		try {
			if (stop) {
				await post("/desktop/stop");
				return;
			}
			const challenge = await post<{
				requestId: string;
				options: Parameters<typeof startAuthentication>[0]["optionsJSON"];
			}>(wide ? "/desktop/options?audience=tailnet" : "/desktop/options");
			const assertion = await startAuthentication({
				optionsJSON: challenge.options,
			});
			const result = await post<{ url: string }>("/desktop/open", {
				requestId: challenge.requestId,
				assertion,
			});
			if (result.url !== `https://${location.hostname}:7443`) throw Error();
			setUrl(result.url);
		} catch (e) {
			setError(
				stop
					? "Could not confirm stop. Quit TailRemote on the Mac."
					: e instanceof Error && e.name === "NotAllowedError"
						? "Verification cancelled."
						: "Check your passkey and TailRemote permissions on the Mac.",
			);
		} finally {
			setBusy("");
		}
	}
	return (
		<GroupedList
			title="Remote desktop"
			footer={
				state?.managed
					? "Tap Stop desktop to disconnect all viewers."
					: undefined
			}
		>
			{state?.tailnet && <NoteRow alert>{warning}</NoteRow>}
			<NoteRow>{busy || state?.message || "Checking this Mac…"}</NoteRow>
			{error && <NoteRow alert>{error}</NoteRow>}
			{url ? (
				<NoteRow>
					<a
						className="text-primary"
						target="_blank"
						rel="noopener noreferrer"
						href={url}
					>
						Open TailRemote ↗
					</a>
				</NoteRow>
			) : (
				state?.canOpen && (
					<LinkRow
						title={
							state?.tailnet && !state.managed
								? "Start tailnet session"
								: "Open desktop"
						}
						disabled={!!busy}
						onClick={launch}
					/>
				)
			)}
			{state?.managed && (
				<LinkRow
					title="Stop desktop"
					disabled={!!busy}
					chevron={false}
					onClick={() => void act(true)}
				/>
			)}
			<LinkRow
				title="Check again"
				disabled={!!busy}
				chevron={false}
				onClick={() => {
					setError("");
					setTick((t) => t + 1);
				}}
			/>
		</GroupedList>
	);
}
