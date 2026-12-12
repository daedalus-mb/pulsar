import { useEffect, useState } from "react";
import { ApiError, ProveCancelled, setSessionToken } from "../api/client.ts";
import type { PasskeyInfo, UserSessionInfo } from "../api/types.ts";
import {
	usePasskeys,
	useRemovePasskey,
	useRevokeSession,
	useSessions,
} from "../data/index.ts";
import { hello, securityVersion, showToast } from "../lib/store.ts";
import {
	disablePush,
	enablePush,
	type PushState,
	useDevicePush,
} from "./push.ts";

export const PUSH_TEXT: Record<PushState, string> = {
	unavailable: "Reopen Settings or reconnect to check notifications.",
	unsupported: "This browser can't receive notifications.",
	"needs-install":
		"On iPhone and iPad, add Pulsar to the Home Screen (Share → Add to Home Screen), open it from there, then turn notifications on.",
	denied: "Allow notifications for this site in your browser settings.",
	off: "Prove you're human to enable push notifications in this browser.",
	on: "Choose which events reach this device and when.",
};

export function useSettings() {
	const device = useDevicePush();
	const push = device.data?.state ?? (device.isError ? "unavailable" : null);
	const [busy, setBusy] = useState(false);
	const sessionsQ = useSessions();
	const keysQ = usePasskeys();
	const revokeM = useRevokeSession();
	const removeM = useRemovePasskey();
	const sessions: UserSessionInfo[] | null =
		sessionsQ.data?.sessions ?? (sessionsQ.isError ? [] : null);
	const keys: PasskeyInfo[] | null =
		keysQ.data?.items ?? (keysQ.isError ? [] : null);

	const revoke = async (s: UserSessionInfo) => {
		try {
			await revokeM.mutateAsync(s.id);
			if (s.id === hello.peek()?.session?.id) setSessionToken(null);
		} catch (e) {
			showToast(
				e instanceof ApiError ? e.message : "Could not sign out",
				"warn",
			);
		}
	};
	const version = securityVersion.value;
	const node = hello.value?.machine ?? "this machine";

	useEffect(() => {
		if (version) {
			void keysQ.refetch();
			void sessionsQ.refetch();
		}
	}, [version]);

	const expired = device.data?.settings?.subscribed === false;
	useEffect(() => {
		if (expired)
			showToast(
				"Turn notifications back on to renew this device’s subscription.",
				"warn",
			);
	}, [expired]);

	const [arming, setArming] = useState<string | null>(null);
	const remove = async (k: PasskeyInfo) => {
		if (arming !== k.id) {
			setArming(k.id);
			return;
		}
		await removeNow(k);
	};

	const removeNow = async (k: PasskeyInfo) => {
		setArming(null);
		try {
			await removeM.mutateAsync(k.id);
		} catch (e) {
			showToast(
				e instanceof ApiError ? e.message : "Could not remove it",
				"warn",
			);
		}
	};

	const togglePush = async () => {
		setBusy(true);
		try {
			if (push === "on") await disablePush();
			else await enablePush(expired ? device.data?.endpoint : undefined);
		} catch (e) {
			showToast(
				e instanceof ProveCancelled
					? "Not proven, so notifications didn't change."
					: e instanceof ApiError
						? e.message
						: "Could not change notifications",
				"warn",
			);
		} finally {
			await device.refetch();
			setBusy(false);
		}
	};

	return {
		keys,
		push,
		busy,
		sessions,
		revoke,
		node,
		arming,
		remove,
		removeNow,
		togglePush,
	};
}
