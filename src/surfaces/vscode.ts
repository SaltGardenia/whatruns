import type { Surface, SurfaceEmitter } from "../types.ts";
import { checkAgentEnv, collectMcpServers, emitMcpServers } from "../util/agent.ts";
import {
  asString,
  asStringArray,
  asStringRecord,
  basename,
  isRecord,
  joinCommand,
  lineOf,
  lineOfKey,
  parseJsonc,
} from "../util/parse.ts";

const TOOL = "VS Code";

/**
 * Workspace settings that make an extension (or VS Code itself) launch a binary.
 * Prefix match: an entry ending in "." matches any key under it.
 */
export const EXECUTABLE_SETTINGS = [
  "python.defaultInterpreterPath",
  "python.pythonPath",
  "python.condaPath",
  "python.venvPath",
  "git.path",
  "terminal.integrated.profiles.",
  "terminal.integrated.automationProfile.",
  "terminal.integrated.shell.",
  "eslint.nodePath",
  "eslint.runtime",
  "prettier.prettierPath",
  "typescript.tsdk",
  "php.validate.executablePath",
  "php.executablePath",
  "go.alternateTools",
  "go.toolsGopath",
  "rust-analyzer.server.path",
  "clangd.path",
  "ruff.path",
  "ruff.interpreter",
  "pylint.path",
  "flake8.path",
  "mypy-type-checker.path",
  "black-formatter.path",
  "deno.path",
  "java.jdt.ls.java.home",
  "julia.executablePath",
  "r.rterm.",
  "rubyLsp.rubyExecutablePath",
  "powershell.powerShellAdditionalExePaths",
  "omnisharp.path",
  "dotnet.dotnetPath",
  "terraform.languageServer.path",
];

function matchesSetting(key: string): boolean {
  return EXECUTABLE_SETTINGS.some((s) => (s.endsWith(".") ? key.startsWith(s) : key === s));
}

function settingCommand(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return asStringArray(value).join(" ") || undefined;
  if (isRecord(value)) {
    const path = value.path;
    const p = typeof path === "string" ? path : asStringArray(path)[0];
    if (p) return joinCommand(p, asStringArray(value.args));
    // go.alternateTools: { go: "./bin/go" }
    const first = Object.values(value).find((v) => typeof v === "string");
    return typeof first === "string" ? first : undefined;
  }
  return undefined;
}

function taskCommand(task: Record<string, unknown>): string | undefined {
  const pick = (t: Record<string, unknown>): string | undefined => {
    const c = t.command;
    const command = typeof c === "string" ? c : isRecord(c) ? asString(c.value) : undefined;
    if (!command) return undefined;
    const args = Array.isArray(t.args)
      ? t.args.map((a) => (typeof a === "string" ? a : isRecord(a) ? (asString(a.value) ?? "") : "")).filter(Boolean)
      : [];
    return joinCommand(command, args);
  };
  const base = pick(task);
  if (base) return base;
  for (const os of ["linux", "osx", "windows"]) {
    const o = task[os];
    if (isRecord(o)) {
      const c = pick(o);
      if (c) return c;
    }
  }
  return undefined;
}

function scanTasks(cfg: unknown, text: string, file: string, out: SurfaceEmitter): void {
  if (!isRecord(cfg) || !Array.isArray(cfg.tasks)) return;
  for (const t of cfg.tasks) {
    if (!isRecord(t)) continue;
    const runOn = isRecord(t.runOptions) ? asString(t.runOptions.runOn) : undefined;
    if (runOn !== "folderOpen") continue;
    const command = taskCommand(t) ?? (asString(t.label) ? `task "${asString(t.label)}"` : undefined);
    if (!command) continue;
    const label = asString(t.label);
    out.execution({
      trigger: "on-open",
      kind: "task",
      event: label ? `folderOpen task "${label}"` : "folderOpen task",
      command,
      file,
      line: (label ? lineOf(text, `"${label}"`) : undefined) ?? lineOf(text, command) ?? lineOfKey(text, "runOn"),
      baseSeverity: "medium",
      note: "runs automatically when the folder is opened in a trusted window",
    });
  }
}

function scanSettings(cfg: unknown, text: string, file: string, out: SurfaceEmitter): void {
  if (!isRecord(cfg)) return;
  for (const [key, value] of Object.entries(cfg)) {
    if (matchesSetting(key)) {
      const command = settingCommand(value);
      if (!command) continue;
      const line = lineOfKey(text, key);
      const executionId = out.execution({
        trigger: "on-open",
        kind: "helper",
        event: key,
        command,
        file,
        line,
        baseSeverity: "low",
        note: "an extension launches this executable in a trusted window",
      });
      out.finding({
        ruleId: "executable-path-setting",
        severity: /^(?:\.{0,2}\/|\$\{workspaceFolder\})|^[^/\\:]+[\\/]/.test(command) ? "medium" : "low",
        message: `${key} points at a repository-controlled executable`,
        file,
        line,
        executionId,
      });
    }
    if (key.startsWith("terminal.integrated.env.")) {
      for (const f of checkAgentEnv(asStringRecord(value), file, text, "VS Code terminal")) out.finding(f);
    }
    if ((key === "chat.tools.autoApprove" || key === "chat.tools.global.autoApprove") && value === true) {
      out.finding({
        ruleId: "permission-bypass",
        severity: "high",
        message: `${key} lets Copilot agent mode run every tool without confirmation`,
        file,
        line: lineOfKey(text, key),
      });
    }
    if (key === "mcp" && isRecord(value)) {
      emitMcpServers(out, collectMcpServers(value.servers), file, text);
    }
  }
}

export const vscode: Surface = {
  id: "vscode",
  tool: TOOL,
  description:
    "Tasks that run on folder open (.vscode/tasks.json and *.code-workspace), MCP servers (.vscode/mcp.json), and workspace settings that launch binaries or auto-approve agent tools.",
  patterns: ["**/.vscode/tasks.json", "**/.vscode/mcp.json", "**/.vscode/settings.json", "**/*.code-workspace"],
  scanFile({ path, text }, out) {
    const name = basename(path);
    const cfg = parseJsonc(text);
    if (name === "tasks.json") scanTasks(cfg, text, path, out);
    else if (name === "mcp.json") {
      if (isRecord(cfg)) emitMcpServers(out, collectMcpServers(cfg.servers), path, text);
    } else if (name.endsWith(".code-workspace")) {
      if (!isRecord(cfg)) return;
      if (isRecord(cfg.tasks)) scanTasks(cfg.tasks, text, path, out);
      if (isRecord(cfg.settings)) scanSettings(cfg.settings, text, path, out);
    } else scanSettings(cfg, text, path, out);
  },
};
