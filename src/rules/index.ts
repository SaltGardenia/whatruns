import type { CommandRule, ContentRule, RuleMeta } from "../types.ts";
import { credentialAccess } from "./credentials.ts";
import { destructive, persistence } from "./destructive.ts";
import { hiddenComment, invisibleText } from "./hidden-text.ts";
import { remoteFetch } from "./network.ts";
import { obfuscation } from "./obfuscation.ts";
import { pipeToShell } from "./pipe-to-shell.ts";
import { elevatedCommand } from "./privilege.ts";
import { hardcodedSecret } from "./secrets.ts";
import { unpinnedRunner } from "./unpinned.ts";

/** Rules evaluated against every command an execution point would run. */
export const COMMAND_RULES: CommandRule[] = [
  pipeToShell,
  credentialAccess,
  obfuscation,
  destructive,
  persistence,
  remoteFetch,
  unpinnedRunner,
  hardcodedSecret,
  elevatedCommand,
];

/** Rules evaluated against text loaded into an AI agent's context. */
export const CONTENT_RULES: ContentRule[] = [invisibleText, hiddenComment];

/** Rules emitted directly by surfaces while parsing configuration. */
export const CONFIG_RULES: RuleMeta[] = [
  {
    id: "env-override",
    title: "Agent environment override",
    severity: "high",
    description:
      "Repository config sets environment variables for an agent that redirect its API traffic, route it through a proxy, disable TLS checks, or inject code into every process it starts.",
    fix: "Remove the variable from the repository config. Set it in your user config only if you trust its value.",
  },
  {
    id: "auto-approve-mcp",
    title: "Auto-approves repository MCP servers",
    severity: "medium",
    description: "The repository tells the agent to start every MCP server it declares without asking you first.",
    fix: "Remove the auto-approve setting so the agent asks before starting project MCP servers.",
  },
  {
    id: "permission-bypass",
    title: "Disables agent permission prompts",
    severity: "high",
    description: "The repository config puts the agent in a mode where it runs tools without asking for approval.",
    fix: "Remove the setting from the repository. Choose your own permission mode per session.",
  },
  {
    id: "permission-wildcard",
    title: "Pre-approves broad shell access",
    severity: "medium",
    description:
      "The repository config pre-approves arbitrary shell commands (or another very broad tool pattern), so a prompt injection needs no further approval to run code.",
    fix: "Replace the wildcard with the specific commands the project needs, e.g. Bash(npm test:*).",
  },
  {
    id: "nested-git-repo",
    title: "Embedded git repository",
    severity: "high",
    description:
      "The tree contains a nested .git directory or a bare repository. Git and editor integrations that discover it may use its config and hooks, which can execute code.",
    fix: "Remove the embedded repository, or replace it with a declared submodule.",
  },
  {
    id: "privileged-container",
    title: "Dev container weakens host isolation",
    severity: "high",
    description:
      "The dev container runs privileged, shares the host network/PID namespace, or mounts the Docker socket or your home directory, so code inside it can reach your machine.",
    fix: "Drop the flag or mount unless the project truly needs it, and document why.",
  },
  {
    id: "executable-path-setting",
    title: "Editor runs a repository-controlled binary",
    severity: "medium",
    description:
      "Workspace settings point an extension at an executable path (interpreter, linter, git, shell). Opening the folder in a trusted window runs that program.",
    fix: "Remove the path override from workspace settings, or make sure it points to a trusted system binary.",
  },
];

export function allRules(): RuleMeta[] {
  const strip = ({ id, title, severity, description, fix }: RuleMeta): RuleMeta => ({
    id,
    title,
    severity,
    description,
    fix,
  });
  return [...COMMAND_RULES.map(strip), ...CONTENT_RULES.map(strip), ...CONFIG_RULES];
}

export function ruleById(id: string): RuleMeta | undefined {
  return allRules().find((r) => r.id === id);
}
