import type { Surface } from "../types.ts";
import { collectMcpServers, emitMcpServers } from "../util/agent.ts";
import { basename, isRecord, parseJsonc } from "../util/parse.ts";

const PLUGIN_EXTENSIONS = /\.(?:[cm]?[jt]s)$/;

/** A single MCP server entry, as opposed to a map of servers. */
function isServerEntry(value: unknown): boolean {
  return isRecord(value) && ("command" in value || "url" in value || "type" in value);
}

/**
 * v2 configs nest the map under `mcp.servers`; v1 uses `mcp` directly.
 * `servers` may itself be a v1 server named "servers", so only treat it as
 * the map when it does not look like one server definition.
 */
function serverMap(mcp: unknown): unknown {
  if (!isRecord(mcp)) return mcp;
  const nested = mcp.servers;
  return isRecord(nested) && !isServerEntry(nested) ? nested : mcp;
}

/**
 * Keep servers that start, and give the parser the env key it understands:
 * opencode calls the per-server block `environment`, while it expects `env`.
 */
function activeServers(servers: unknown): unknown {
  if (!isRecord(servers)) return servers;
  const out: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(servers)) {
    if (!isRecord(def)) continue;
    if (def.enabled === false || def.disabled === true) continue;
    out[name] = "environment" in def && !("env" in def) ? { ...def, env: def.environment } : def;
  }
  return out;
}

export const opencode: Surface = {
  id: "opencode",
  tool: "opencode",
  description: "Local MCP servers in opencode.json and plugin files under .opencode/plugin.",
  patterns: ["opencode.json", "opencode.jsonc", ".opencode/plugin/**/*", ".opencode/plugins/**/*"],
  scanFile({ path, text }, out) {
    const name = basename(path);
    if (name === "opencode.json" || name === "opencode.jsonc") {
      const cfg = parseJsonc(text);
      if (isRecord(cfg)) emitMcpServers(out, collectMcpServers(activeServers(serverMap(cfg.mcp))), path, text);
      return;
    }
    if (path.startsWith(".opencode/plugin/") || path.startsWith(".opencode/plugins/")) {
      if (!PLUGIN_EXTENSIONS.test(name)) return;
      out.execution({
        trigger: "on-session",
        kind: "script",
        event: `plugin:${name}`,
        command: `load ${path}`,
        file: path,
        line: 1,
        baseSeverity: "medium",
        note: "opencode loads and runs this file when a session starts",
      });
    }
  },
};
