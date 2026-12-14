import { Kbd } from "../../ds/index.ts";
import { lazy, PageWait } from "../../lib/lazy.tsx";
import { observer } from "../../lib/signals.ts";
import { AgentScopes } from "../AgentScopes.tsx";
import { showHelp, showPalette } from "../chrome.tsx";

const WelcomeCard = lazy<object>(
	() => import("../WelcomeCard.tsx"),
	() => <></>,
);

const Outbox = lazy<object>(() =>
	import("../../features/queue/Outbox.tsx").then((m) => ({
		default: m.Outbox,
	})),
);
const RecentWork = lazy<object>(() => import("./RecentWork.tsx"), PageWait);
function HomeImpl() {
	return (
		<div className="d-scroll d-home-scroll">
			<section className="d-page d-home-deck" aria-labelledby="home-title">
				<Outbox />
				<header className="d-page-head">
					<h1 id="home-title" className="d-title">
						Agents
					</h1>
				</header>
				<AgentScopes />
				<RecentWork />
				<WelcomeCard />

				<section
					className="flex flex-wrap gap-x-5 gap-y-2 mt-5 text-[var(--d-fg-3)] text-[12.5px] [&>*]:inline-flex [&>*]:items-center [&>*]:gap-2 [&>*]:border-0 [&>*]:bg-transparent [&>*]:p-0 [&>*]:text-inherit [&_button:hover]:text-[var(--d-fg)]"
					aria-label="Keyboard shortcuts"
				>
					<button type="button" onClick={() => (showPalette.value = true)}>
						<Kbd keys={["mod", "K"]} /> Search or ask
					</button>
					<span>
						<Kbd keys={["/"]} /> Filter
					</span>
					<span>
						<Kbd keys={["N"]} /> Next waiting
					</span>
					<button type="button" onClick={() => (showHelp.value = true)}>
						<Kbd keys={["?"]} /> All shortcuts
					</button>
				</section>
			</section>
		</div>
	);
}

export const Home = observer(HomeImpl);
