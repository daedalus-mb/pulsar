import { existsSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../harnesses/claude-ident.ts";
import { editJson, getPath, readJsonc } from "./files.ts";
import { shimPath } from "./shim.ts";

export function configureClaudeLimits(
	remove: boolean,
	dry: boolean,
	file = join(configDir(), "settings.json"),
	bin = shimPath(),
) {
	const path = ["statusLine"];
	const status = getPath(readJsonc(file, true), path);
	const quoted = `'${bin.replaceAll("'", "'\\''")}'`;
	const command = `${quoted} hook claude-limits`;
	const ours = getPath(status, ["command"]) === command;
	if (remove) {
		if (ours && !dry) editJson(file, path, undefined);
		return 0;
	}
	if (ours) return 0;
	if (status !== undefined) {
		console.error(
			"Claude Code already has a status line. Pipe a copy of its JSON to pulsar hook claude-limits.",
		);
		return 1;
	}
	if (!dry && !existsSync(bin)) {
		console.error("Run pulsar setup first to install the Pulsar command.");
		return 1;
	}
	if (!dry) editJson(file, path, { type: "command", command });
	console.log(
		dry
			? "Would add a Claude Code status line for usage limits."
			: "Restart Claude Code and send a prompt to update the limits.",
	);
	return 0;
}
