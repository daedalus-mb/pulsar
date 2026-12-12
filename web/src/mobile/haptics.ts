// Listen once, including Ionic shadow controls. A label's forwarded click and
// synthetic clicks must not produce another pulse.
const controls =
	"button,a[href],select,summary,ion-button,ion-tab-button,ion-toggle,ion-checkbox,input:is([type=button],[type=submit],[type=checkbox],[type=radio],[type=range]),[role=button],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=switch],[role=checkbox],[role=radio],[role=option]";
export function enableHaptics() {
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	let last = -Infinity;
	document.addEventListener(
		"click",
		(event) => {
			if (
				!event.isTrusted ||
				event.detail === 0 ||
				reduced.matches ||
				performance.now() - last < 50
			)
				return;
			const path = event
				.composedPath()
				.filter((el): el is Element => el instanceof Element);
			if (
				!path.some((el) => el.matches(controls)) ||
				path.some((el) =>
					el.matches(":disabled,[disabled],[aria-disabled=true],input[switch]"),
				)
			)
				return;
			last = performance.now();
			if (navigator.vibrate) navigator.vibrate(9);
			else if ("switch" in HTMLInputElement.prototype) {
				// WebKit provides system feedback when a switch's label is activated.
				const label = document.createElement("label");
				const toggle = document.createElement("input");
				toggle.type = "checkbox";
				toggle.setAttribute("switch", "");
				label.className = "sr-only";
				label.setAttribute("aria-hidden", "true");
				toggle.tabIndex = -1;
				label.addEventListener("click", (e) => e.stopPropagation());
				label.append(toggle);
				document.body.append(label);
				label.click();
				label.remove();
			}
		},
		true,
	);
}
