import { expect, test } from "bun:test";
import { UserSessions } from "../src/service/user-sessions.ts";
import { createServiceRig } from "./http-harness.ts";

test("activity beats scan order and state, including a later transcript update", () => {
	const rig = createServiceRig();
	try {
		const { registry, app } = rig.service;
		const a = rig.seedAgent({ sessionId: "first", status: "busy" });
		const b = rig.seedAgent({ sessionId: "second", status: "idle" });
		const now = Date.now();
		registry.recordActivity(a.id, now - 5000);
		registry.recordActivity(b.id, now - 3000);
		const ids = () => app.views.recent().items.map((a) => a.id);
		expect(ids()).toEqual([b.id, a.id]);
		rig.seedAgent({ sessionId: "first", status: "busy" });
		expect(ids()).toEqual([b.id, a.id]);
		registry.recordActivity(a.id, now);
		registry.recordActivity(b.id, now - 8000);
		expect(ids()).toEqual([a.id, b.id]);
	} finally {
		rig.close();
	}
});
test("an older browser used again sorts first", () => {
	const rig = createServiceRig();
	try {
		let now = 10000;
		const sessions = new UserSessions({
			store: rig.store,
			passkeys: rig.service.passkeys,
			now: () => now,
		});
		const where = { node: "phone", nodeId: "p", pulsarNode: false };
		const first = sessions.issue("owner", "Phone", where);
		now += 1000;
		sessions.issue("owner", "Mac", { ...where, nodeId: "mac" });
		now += 61000;
		sessions.check(first.token, "owner", "p");
		expect(sessions.list("owner")[0]?.id).toBe(first.session.id);
	} finally {
		rig.close();
	}
});
