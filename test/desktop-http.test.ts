import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { Env, HttpRouteContext } from "../src/transport/http-schemas.ts";
import { registerDesktop } from "../src/transport/routes/desktop.ts";

test("desktop launch requires fresh device-bound proof even with a cached session", async () => {
	const api = new Hono<Env>();
	let team = false,
		nodeId = "phone",
		opens = 0,
		stops = 0;
	const origin = "https://mac.example.ts.net";
	api.use("*", async (c, next) => {
		c.set("principal", {
			kind: "human",
			login: "owner",
			nodeId,
			node: nodeId,
			verified: true,
		});
		c.set("teamIdentity", team);
		await next();
	});
	api.onError((_, c) => c.json({ blocked: true }, 403));
	let pending = "";
	let wide = false;
	const service = {
		store: { audit() {} },
		passkeys: {
			sessionOptions(_: string, _rp: unknown, context: string) {
				pending = context;
				return {};
			},
			verifySession(
				_: string,
				_rp: unknown,
				context: string,
				assertion: unknown,
			) {
				if (context !== pending || assertion !== "signed") throw Error();
				pending = "";
			},
		},
	};
	const close = registerDesktop(
		{ api, service, relyingParty: () => ({}) } as unknown as HttpRouteContext,
		() => origin,
		{
			desktopRevision: async (id) => (id === "phone" ? "rev" : null),
			desktopState: async () => ({ message: "ok" }),
			openDesktop: async (_node, _revision, tailnet) => {
				wide = !!tailnet;
				opens++;
				return `${origin}:7443`;
			},
			stopDesktop: async () => {
				stops++;
			},
			watchDesktop: () => setInterval(() => {}, 100000),
		},
	);
	const post = (path: string, body: unknown = {}, from = origin) =>
		api.request(`/desktop/${path}`, {
			method: "POST",
			headers: {
				origin: from,
				"sec-fetch-site": "same-origin",
				"content-type": "application/json",
			},
			body: JSON.stringify(body),
		});
	try {
		team = true;
		expect((await post("stop")).status).toBe(403);
		expect((await post("options")).status).toBe(403);
		team = false;
		expect((await post("stop", {}, "https://other.example")).status).toBe(403);
		expect(stops).toBe(0);
		expect(
			(await post("open", { requestId: "0.old", assertion: "signed" })).status,
		).toBe(403);
		const { requestId } = (await (await post("options")).json()) as {
			requestId: string;
		};
		const body = { requestId, assertion: "signed" };
		nodeId = "other";
		expect((await post("open", body)).status).toBe(403);
		nodeId = "phone";
		expect((await post("open", { requestId, assertion: "bad" })).status).toBe(
			403,
		);
		expect(opens).toBe(0);
		expect((await post("open", body)).status).toBe(200);
		expect((await post("open", body)).status).toBe(403);
		expect(opens).toBe(1);
		expect(wide).toBe(false);
		const next = (await (await post("options?audience=tailnet")).json()) as {
			requestId: string;
		};
		expect(
			(
				await post("open", {
					...body,
					requestId: next.requestId.replace(".tailnet.", ".private."),
				})
			).status,
		).toBe(403);
		expect(
			(await post("open", { ...body, requestId: next.requestId })).status,
		).toBe(200);
		expect(wide).toBe(true);
		expect((await post("stop")).status).toBe(200);
		expect(stops).toBe(1);
	} finally {
		await close();
	}
});
