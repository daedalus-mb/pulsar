import { parsePush } from "../push-frame.ts";
import {
	attachImages,
	callEvent,
	contentImages,
	contentText,
	jsonLines,
	obj,
	parseArgs,
	pushEvent,
	reasoningSummary,
	resultEvents,
	str,
	toMs,
} from "../transcripts/summary.ts";
import { readableToolText } from "../transcripts/tool-text.ts";
import type { ParseState, TranscriptEvent } from "../transcripts/types.ts";
import {
	CODEX_THREAD_ID,
	codexSpawnRecipient,
	codexTaskAddress,
} from "./codex-spawn.ts";

const INJECTED =
	/^\s*(?:# AGENTS\.md instructions|<environment_context>|<user_instructions>|<INSTRUCTIONS>|<permissions instructions>)/;

function hash(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(36);
}

export function parseCodex(
	chunk: string,
	state: ParseState,
): TranscriptEvent[] {
	const out: TranscriptEvent[] = [];
	for (const rec of jsonLines(chunk)) {
		const payload = obj(rec.payload);
		if (!payload) continue;
		if (rec.type === "turn_context") {
			if (str(payload.model)) state.flags.model = payload.model;
			continue;
		}
		if (rec.type === "compacted") {
			out.push({
				id: str(payload.id) ?? `compacted:${hash(JSON.stringify(rec))}`,
				ts: toMs(rec.timestamp),
				role: "system",
				kind: "system",
				subtype: "compacted",
				text: "Conversation compacted",
			});
			continue;
		}
		if (rec.type === "event_msg" && payload.type === "agent_reasoning") {
			const text = str(payload.text)?.trim();
			if (text && state.flags.lastSummary !== text) {
				out.push({
					id: str(payload.id) ?? `summary:${hash(JSON.stringify(rec))}`,
					ts: toMs(rec.timestamp),
					role: "assistant",
					kind: "thinking",
					text,
				});
				state.flags.lastSummary = text;
			}
			continue;
		}
		if (rec.type === "event_msg" && payload.type === "turn_aborted") {
			out.push({
				id: `aborted:${hash(JSON.stringify(rec))}`,
				ts: toMs(rec.timestamp),
				role: "system",
				kind: "system",
				subtype: "interrupted",
				text: "Interrupted",
			});
			continue;
		}
		if (rec.type === "event_msg" && payload.type === "item_completed") {
			const item = obj(payload.item);
			// The activity id is the sender's call id. The recipient's message
			// has its own id, so only link the thread, never guess a message by time.
			if (item?.type === "SubAgentActivity" && item.kind === "interacted") {
				const pending = state.calls.get(str(item.id) ?? "");
				const thread = str(item.agent_thread_id);
				if (
					thread &&
					CODEX_THREAD_ID.test(thread) &&
					pending &&
					["send_message", "followup_task", "send_input"].includes(pending.name)
				) {
					pending.event = { ...pending.event, relatedChildKey: thread };
				}
			}
			if (item?.type === "McpToolCall") out.push(...mcpCall(state, rec, item));
			continue;
		}
		if (rec.type !== "response_item") continue;
		if (payload.type !== "reasoning") delete state.flags.lastSummary;
		const meta = obj(payload.internal_chat_message_metadata_passthrough);
		const ts = toMs(meta?.create_time, toMs(rec.timestamp));
		const callId = str(payload.call_id);
		const id =
			str(payload.id) ??
			(callId ? `${callId}#${payload.type}` : `h${hash(JSON.stringify(rec))}`);
		const model = str(state.flags.model);
		const withModel = model ? { model } : {};
		switch (payload.type) {
			case "agent_message": {
				// Codex writes delivered messages as response items. The similarly
				// named event_msg contains assistant output, not an agent delivery.
				const author = str(payload.author);
				if (!author || !Array.isArray(payload.content)) break;
				const text = readableToolText(
					payload.content
						.flatMap((part) => {
							const field = obj(part);
							return field?.type === "input_text" &&
								typeof field.text === "string"
								? [field.text]
								: [];
						})
						.join("\n"),
				);
				if (!text.trim()) break;
				const address = codexTaskAddress(author);
				out.push({
					id,
					ts,
					kind: "peer",
					role: "peer",
					text,
					from:
						author === "/root" ? "Parent agent" : (address?.slice(6) ?? author),
					...(address && { senderAddress: address }),
				});
				break;
			}
			case "message": {
				if (payload.role === "user") {
					const text = contentText(payload.content);
					if (INJECTED.test(text) || !text.trim()) break;
					const push = parsePush(text);
					const event: TranscriptEvent = push
						? pushEvent({ id, ts }, push)
						: text.startsWith("[pulsar] ")
							? { id, ts, role: "peer", kind: "peer", text }
							: { id, ts, role: "user", kind: "text", text };
					attachImages(
						state,
						event,
						contentImages(payload.content, ["payload", "content"]),
					);
					out.push(event);
				} else if (payload.role === "assistant") {
					const text = contentText(payload.content);
					if (text.trim())
						out.push({
							id,
							ts,
							...withModel,
							role: "assistant",
							kind: "text",
							text,
						});
				}
				break;
			}
			case "reasoning": {
				const text = reasoningSummary(payload.summary);
				if (text && text === state.flags.lastSummary) break;
				state.flags.lastSummary = text;
				out.push({
					id,
					ts,
					...withModel,
					role: "assistant",
					kind: "thinking",
					text,
					...(text ? {} : { subtype: "hidden" as const }),
				});
				break;
			}
			case "local_shell_call": {
				if (!callId) break;
				out.push(
					callEvent(
						state,
						{ id, ts, ...withModel },
						"local_shell",
						callId,
						obj(payload.action) ?? {},
					),
				);
				break;
			}
			case "web_search_call": {
				const action = obj(payload.action) ?? {};
				const searchId = callId ?? id;
				const call = callEvent(
					state,
					{ id, ts, ...withModel },
					"web_search",
					searchId,
					{ action },
				);
				const failed = payload.status === "failed";
				const done = resultEvents(
					state,
					{ id: `${id}#result`, ts },
					searchId,
					"",
					failed ? true : undefined,
				);
				out.push(...(done.length > 1 ? done : [call, ...done]));
				break;
			}
			case "function_call":
			case "custom_tool_call": {
				const name = str(payload.name);
				if (!name || !callId) break;
				if (seenCalls(state).has(callId)) break;
				seenCalls(state).add(callId);
				const input =
					payload.type === "function_call"
						? parseArgs(payload.arguments)
						: payload.input;
				const notice = operatorNotice(name, input);
				if (notice) {
					idSet(state, "operatorNotices").add(callId);
					out.push({
						id,
						ts,
						...withModel,
						role: "assistant",
						kind: "text",
						text: notice,
					});
					break;
				}
				const call = callEvent(
					state,
					{ id, ts, ...withModel },
					name,
					callId,
					input,
				);
				if (!cellWait(name, input)) out.push(call);
				break;
			}
			case "function_call_output":
			case "custom_tool_call_output": {
				if (!callId) break;
				if (seenResults(state).has(callId)) break;
				seenResults(state).add(callId);
				const { text, isError } = codexOutput(payload.output);
				if (idSet(state, "operatorNotices").delete(callId) && !isError) break;
				const pending = state.calls.get(callId);
				const outputName = str(payload.name);
				const spawnedChildKey =
					!isError &&
					codexSpawnRecipient(
						pending?.name ?? outputName,
						parseArgs(payload.output),
						payload.spawnReceivers,
					);
				const isCellWait = pending
					? cellWait(pending.name, pending.input)
					: outputName === "functions.wait";
				if (isCellWait && !isError && emptyCellOutput(text)) {
					state.calls.delete(callId);
					break;
				}
				const events = resultEvents(
					state,
					{ id, ts },
					callId,
					text,
					isError,
					outputName,
					spawnedChildKey ? { spawnedChildKey } : undefined,
				);
				attachImages(state, events.at(-1), outputImages(payload.output));
				out.push(...events);
				break;
			}
		}
	}
	return out;
}

function operatorNotice(name: string, input: unknown) {
	const tool = name.replace(/^functions\./, "");
	const args = obj(input);
	if (tool === "send_message_to_user_async" || tool === "send_message_to_user")
		return str(args?.message)?.trim();
	if (tool === "request_user_input_async" && Array.isArray(args?.questions))
		return args.questions
			.map((q) => str(obj(q)?.title)?.trim())
			.filter(Boolean)
			.join("\n\n");
	return undefined;
}

function cellWait(name: string, input: unknown): boolean {
	return (
		(name === "wait" || name === "functions.wait") &&
		typeof obj(input)?.cell_id === "string"
	);
}

function emptyCellOutput(text: string): boolean {
	const output = text
		.replace(
			/^(?:Script running with cell ID [^\n]+|Script completed)\r?\nWall time [\d.]+ seconds\r?\nOutput:\s*/,
			"",
		)
		.trim();
	if (!output) return true;
	if (!output.startsWith("{")) return false;
	const poll = obj(parseArgs(output));
	return (
		!!poll &&
		typeof poll.chunk_id === "string" &&
		poll.output === "" &&
		(poll.exit_code === 0 ||
			(poll.exit_code == null && typeof poll.session_id === "number"))
	);
}

const SEEN_MAX = 2000;

function idSet(state: ParseState, key: string): Set<string> {
	let s = state.flags[key] as Set<string> | undefined;
	if (!s) {
		s = new Set();
		state.flags[key] = s;
	}
	if (s.size > SEEN_MAX) s.delete(s.values().next().value as string);
	return s;
}

const seenCalls = (state: ParseState) => idSet(state, "seenCalls");
const seenResults = (state: ParseState) => idSet(state, "seenResults");

function mcpCall(
	state: ParseState,
	rec: Record<string, unknown>,
	item: Record<string, unknown>,
): TranscriptEvent[] {
	const callId = str(item.id);
	const server = str(item.server);
	const tool = str(item.tool);
	if (!callId || !server || !tool) return [];
	const ts = toMs(rec.timestamp);
	const model = str(state.flags.model);
	const result = obj(item.result);
	const error = str(item.error) ?? str(obj(item.error)?.message);
	const failed =
		item.status === "failed" ||
		result?.isError === true ||
		result?.is_error === true ||
		!!error;
	const text =
		(result ? contentText(result.content) : "") ||
		error ||
		(failed ? "failed" : "");
	let call: TranscriptEvent | null = null;
	if (!seenCalls(state).has(callId)) {
		seenCalls(state).add(callId);
		call = callEvent(
			state,
			{ id: `${callId}#mcp`, ts, ...(model ? { model } : {}) },
			`mcp__${server}__${tool}`,
			callId,
			parseArgs(item.arguments) ?? {},
		);
	}
	if (seenResults(state).has(callId)) return call ? [call] : [];
	seenResults(state).add(callId);
	const done = resultEvents(
		state,
		{ id: `${callId}#mcp-result`, ts },
		callId,
		text,
		failed ? true : undefined,
		`mcp__${server}__${tool}`,
	);
	attachImages(
		state,
		done.at(-1),
		contentImages(result?.content, ["payload", "item", "result", "content"]),
	);
	return done.length > 1 || !call ? done : [call, ...done];
}

function codexOutput(output: unknown): { text: string; isError?: boolean } {
	const parsed = parseArgs(output);
	if (Array.isArray(parsed)) return { text: contentText(parsed) };
	const o = obj(parsed);
	if (o && typeof o.output === "string") {
		if (o.is_error === true) return { text: o.output, isError: true };
		const code = obj(o.metadata)?.exit_code;
		return typeof code === "number"
			? { text: `${o.output}\nExit code: ${code}`, isError: code !== 0 }
			: { text: o.output };
	}
	return { text: typeof output === "string" ? output : contentText(output) };
}

function outputImages(output: unknown) {
	if (Array.isArray(output))
		return contentImages(output, ["payload", "output"]);
	if (typeof output !== "string" || !output.startsWith("[")) return [];
	const parsed = parseArgs(output);
	return Array.isArray(parsed)
		? contentImages(parsed, ["payload", "output", "<json>"])
		: [];
}
