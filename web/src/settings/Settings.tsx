import { lazy, type ReactNode, Suspense, useRef, useState } from "react";
import { showHelp, showQr } from "../components/chrome.tsx";
import { Layer } from "../components/desktop/Layer.tsx";
import { ContentSkeleton } from "../components/ui/ContentSkeleton.tsx";
import { Btn } from "../components/ui/kit.tsx";
import { restoreWelcome } from "../components/WelcomeCard.tsx";
import { OperatorSettings } from "../features/notify/OperatorSettings.tsx";
import { clock, plural } from "../lib/format.ts";
import {
	customKeybindings,
	hasCustomBindings,
	resetAllBindings,
} from "../lib/keybindings.ts";
import { shownSettingsSections } from "../lib/registry.tsx";
import { observer } from "../lib/signals.ts";
import { can, hello, showToast } from "../lib/store.ts";
import { setShowInactive, showInactive } from "../lib/subagents.ts";
import { APPEARANCES, appearance, setAppearance } from "../lib/theme.ts";
import { settingsGroups } from "./groups.ts";
import { PUSH_TEXT, useSettings } from "./useSettings.ts";

const ControlSettings = lazy(() =>
	import("../features/control/AgentControlPanels.tsx").then((m) => ({
		default: m.ControlSettings,
	})),
);

const IntegrationsSection = lazy(() => import("./IntegrationsSection.tsx"));
const VoiceSettingsDesktop = lazy(() =>
	import("../features/voice/voice.tsx").then((m) => ({
		default: m.VoiceSettingsDesktop,
	})),
);

const SECTIONS = [
	["set-general", "General"],
	["set-appearance", "Appearance"],
	["set-shortcuts", "Shortcuts"],
	["set-push", "Notifications"],
	["set-keys", "Proven devices"],
	["set-sessions", "Signed-in browsers"],
	["set-machines", "Machines"],
	["set-voice", "Voice"],
	["set-control", "Agent control"],
	["set-integrations", "Integrations"],
] as const;

const SET_SEC =
	"[&_h3]:mt-0 [&_h3]:mb-1.5 [&_h3]:text-[14px] [&_h3]:font-[650]";
const SET_EMPTY =
	"m-0 py-3.5 px-4 border border-dashed border-[var(--d-line-strong)] rounded-xl text-[var(--d-fg-2)] text-[13px]";

function SetRow({
	label,
	help,
	children,
}: {
	label: ReactNode;
	help?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<li className="d-set-row">
			{help ? (
				<span className="d-set-text">
					<span className="d-set-label">{label}</span>
					<span className="d-set-help">{help}</span>
				</span>
			) : (
				<span className="d-set-label">{label}</span>
			)}
			{children}
		</li>
	);
}

function ListState<T>({
	items,
	empty,
	render,
}: {
	items: T[] | null;
	empty: ReactNode;
	render: (items: T[]) => ReactNode;
}) {
	if (items === null)
		return (
			<ul className="d-card d-set-card" aria-busy="true">
				<li className="d-set-row">
					<span className="d-skel h-3 w-[40%]" />
				</li>
			</ul>
		);
	if (items.length === 0) return <p className={SET_EMPTY}>{empty}</p>;
	return <ul className="d-card d-set-card">{render(items)}</ul>;
}

function SettingsImpl({ onClose }: { onClose: () => void }) {
	const {
		keys,
		push,
		busy,
		sessions,
		revoke,
		node,
		arming,
		remove,
		togglePush,
	} = useSettings();
	const h = hello.value;
	const [active, setActive] = useState<string>("set-general");
	const extra = shownSettingsSections(false);
	const shown: (readonly [string, string])[] = [
		...SECTIONS.filter(
			([id]) =>
				(id !== "set-push" || can("push")) &&
				(id !== "set-keys" || can("approvals")),
		),
		...extra.map((x) => [`set-x-${x.id}`, x.title] as const),
	];
	const pane = useRef<HTMLDivElement>(null);
	const jump = (id: string) => {
		setActive(id);
		pane.current?.scrollTo(0, 0);
	};
	return (
		<Layer
			title="Settings"
			hideTitle
			onClose={onClose}
			className="d-settings !flex-row !w-[min(860px,calc(100vw-64px))] h-[min(600px,calc(100vh-96px))]"
		>
			<nav
				className="w-[200px] overflow-y-auto flex-none py-4 px-2 bg-[var(--d-side)] border-r border-[var(--d-line)] flex flex-col gap-px [--d-fg-3:color-mix(in_srgb,var(--ds-text-3)_65%,var(--ds-text-2))] [&_.d-nav-item[aria-current='true']]:bg-[var(--d-active)] [&_.d-nav-item[aria-current='true']]:text-[var(--d-fg)]"
				aria-label="Settings sections"
			>
				<p className="mt-0 mb-2 py-1 px-2.5 text-[15px] font-[650]">Settings</p>
				{settingsGroups(shown, ([id]) => id.slice(4)).map((group) => (
					<div key={group.label} className="flex flex-col gap-px">
						<p className="d-kicker mt-3 mb-1 px-2.5">{group.label}</p>
						{group.items.map(([id, label]) => (
							<Btn
								key={id}
								cls="d-nav-item"
								aria-current={active === id ? "true" : undefined}
								onClick={() => jump(id)}
							>
								{label}
							</Btn>
						))}
					</div>
				))}
			</nav>
			<div className="flex-1 min-w-0 flex flex-col pt-11">
				<div
					className="d-set-scroll flex-1 min-h-0 overflow-y-auto pt-[52px] px-8 pb-10"
					ref={pane}
				>
					<section
						hidden={active !== "set-general"}
						className={SET_SEC}
						aria-labelledby="set-general"
					>
						<h3 id="set-general">General</h3>
						<ul className="d-card d-set-card">
							<SetRow label="Served by">
								<span className="text-[var(--d-fg-2)]">{h?.machine}</span>
							</SetRow>
							{h?.you && (
								<SetRow label="Operator">
									<span className="text-[var(--d-fg-2)]">
										{h.you.name && h.you.name !== h.you.login
											? `${h.you.name} (${h.you.login})`
											: h.you.login}
									</span>
								</SetRow>
							)}
							<SetRow label="Version">
								<span className="text-[var(--d-fg-2)]">
									Pulsar {h?.version}
								</span>
							</SetRow>
							<SetRow
								label="Open on phone"
								help="Scan a code with a phone on the same Tailscale account."
							>
								<Btn
									cls="d-btn sm"
									onClick={() => {
										onClose();
										showQr.value = true;
									}}
								>
									Show code
								</Btn>
							</SetRow>
							<SetRow
								label="Welcome guide"
								help="Show the onboarding card on the Agents page again."
							>
								<Btn
									cls="d-btn sm"
									onClick={() => {
										restoreWelcome();
										showToast("Welcome card restored");
									}}
								>
									Show welcome card
								</Btn>
							</SetRow>
						</ul>
					</section>
					<section
						hidden={active !== "set-appearance"}
						className={SET_SEC}
						aria-labelledby="set-appearance"
					>
						<h3 id="set-appearance">Appearance</h3>
						<ul className="d-card d-set-card">
							<SetRow
								label="Theme"
								help="System follows this computer's appearance."
							>
								<div
									className="d-seg"
									role="radiogroup"
									aria-label="Appearance"
								>
									{APPEARANCES.map(([value, label]) => (
										<Btn
											key={value}
											cls=""
											role="radio"
											aria-checked={appearance.value === value}
											onClick={() => setAppearance(value)}
										>
											{label}
										</Btn>
									))}
								</div>
							</SetRow>
							<SetRow
								label="Show idle and finished subagents"
								help="Show idle subagents and those that finished in the last day on this device."
							>
								<input
									type="checkbox"
									role="switch"
									className="d-switch"
									aria-label="Show idle and finished subagents"
									aria-checked={showInactive.value}
									checked={showInactive.value}
									data-setting="show-finished-subagents"
									onChange={(e) => setShowInactive(e.currentTarget.checked)}
								/>
							</SetRow>
						</ul>
					</section>
					<section
						hidden={active !== "set-shortcuts"}
						className={SET_SEC}
						aria-labelledby="set-shortcuts"
					>
						<h3 id="set-shortcuts">Shortcuts</h3>
						<ul className="d-card d-set-card">
							<SetRow
								label="Keyboard shortcuts"
								help="Remap global hotkeys, or use F6 / Cmd+1..9 to focus split panes and sessions."
							>
								<div className="flex items-center gap-2 shrink-0">
									{hasCustomBindings() && (
										<Btn
											cls="d-btn sm"
											onClick={() => {
												resetAllBindings();
												showToast("Shortcuts reset to defaults");
											}}
										>
											Reset defaults
										</Btn>
									)}
									<Btn
										cls="d-btn sm"
										onClick={() => {
											void customKeybindings.value;
											onClose();
											showHelp.value = true;
										}}
									>
										Customize…
									</Btn>
								</div>
							</SetRow>
						</ul>
					</section>
					{can("push") && (
						<section
							hidden={active !== "set-push"}
							className={SET_SEC}
							aria-labelledby="set-push"
						>
							<h3 id="set-push">Notifications</h3>
							<ul className="d-card d-set-card">
								<SetRow
									label="Operator push notifications"
									help={push ? PUSH_TEXT[push] : "Checking this browser…"}
								>
									<input
										type="checkbox"
										role="switch"
										className="d-switch"
										aria-label="Operator push notifications"
										aria-checked={push === "on"}
										checked={push === "on"}
										disabled={busy || (push !== "on" && push !== "off")}
										onChange={togglePush}
									/>
								</SetRow>
								{push === "on" && <OperatorSettings />}
							</ul>
						</section>
					)}
					{can("approvals") && (
						<section
							hidden={active !== "set-keys"}
							className={SET_SEC}
							aria-labelledby="set-keys"
						>
							<h3 id="set-keys">Proven devices</h3>
							<p className="d-set-desc">
								Use a proven device to approve a new computer on {node}.
							</p>
							<ListState
								items={keys}
								empty={`No device has proven you're human on ${node} yet.`}
								render={(list) =>
									list.map((k) => (
										<SetRow
											key={k.id}
											label={k.label}
											help={
												<>
													Added {new Date(k.createdAt).toLocaleDateString()}
													{k.lastUsedAt
														? ` · last used ${clock(k.lastUsedAt)}`
														: ""}
												</>
											}
										>
											<Btn
												cls={`d-btn sm ${arming === k.id ? "danger-fill" : "danger"}`}
												aria-label={
													arming === k.id
														? `Confirm: remove passkey ${k.label}; that device must prove you're human again to approve`
														: `Remove passkey ${k.label}`
												}
												onClick={() => remove(k)}
											>
												{arming === k.id ? "Remove for good" : "Remove"}
											</Btn>
										</SetRow>
									))
								}
							/>
						</section>
					)}
					<section
						hidden={active !== "set-sessions"}
						className={SET_SEC}
						aria-labelledby="set-sessions"
					>
						<h3 id="set-sessions">Signed-in browsers</h3>
						<p className="d-set-desc">
							Browsers can act on your behalf for 12 hours on computers or 7
							days on phones and tablets.
						</p>
						<ListState
							items={sessions}
							empty="None yet."
							render={(list) =>
								list.map((x) => (
									<SetRow
										key={x.id}
										label={
											<>
												{x.device}
												{x.id === h?.session?.id && (
													<span className="d-set-tag">This browser</span>
												)}
											</>
										}
										help={
											<>
												on {x.node} · until{" "}
												{new Date(x.expiresAt).toLocaleString([], {
													dateStyle: "medium",
													timeStyle: "short",
												})}
											</>
										}
									>
										<Btn
											cls="d-btn sm"
											aria-label={`Sign out ${x.device} on ${x.node}`}
											onClick={() => revoke(x)}
										>
											Sign out
										</Btn>
									</SetRow>
								))
							}
						/>
					</section>
					<section
						hidden={active !== "set-machines"}
						className={SET_SEC}
						aria-labelledby="set-machines"
					>
						<h3 id="set-machines">Machines</h3>
						<p className="d-set-desc">
							Machines on your Tailscale account join automatically.
						</p>
						<ul className="d-card d-set-card">
							<SetRow label="In the pool">
								<span className="text-[var(--d-fg-2)]">
									{h ? plural(h.machines, "machine") : "…"}
								</span>
							</SetRow>
							<SetRow label="Agents running">
								<span className="text-[var(--d-fg-2)]">
									{h ? plural(h.agents, "agent") : "…"}
								</span>
							</SetRow>
							<SetRow
								label="Add a machine"
								help={
									<>
										On that machine, run{" "}
										<code className="d-code">npx pulsar setup</code> and turn on
										the agent mesh, then restart its agents.
									</>
								}
							/>
						</ul>
					</section>
					{(
						[
							["voice", "Voice", VoiceSettingsDesktop],
							["control", "Agent control", ControlSettings],
							["integrations", "Integrations & AI", IntegrationsSection],
						] as const
					)
						.filter(([id]) => active === `set-${id}`)
						.map(([id, title, Comp]) => (
							<section
								key={id}
								className={SET_SEC}
								aria-labelledby={`set-${id}`}
							>
								<h3 id={`set-${id}`}>{title}</h3>
								<Suspense
									fallback={<ContentSkeleton label="Loading settings" />}
								>
									<Comp />
								</Suspense>
							</section>
						))}
					{extra
						.filter((x) => active === `set-x-${x.id}`)
						.map((x) => {
							const Body = x.desktop!;
							return (
								<section
									key={x.id}
									className={SET_SEC}
									aria-labelledby={`set-x-${x.id}`}
								>
									<h3 id={`set-x-${x.id}`}>{x.title}</h3>
									<Body close={onClose} />
								</section>
							);
						})}
				</div>
			</div>
		</Layer>
	);
}

export default observer(SettingsImpl);
