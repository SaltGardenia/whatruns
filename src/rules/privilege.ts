import type { CommandRule } from "../types.ts";

/** Elevation commands at a command position; the whitespace after the name keeps `sudoku` and `pseudo` out. */
const UNIX_ELEVATION = /(?:^|[\s;&|(`'"])(sudo|doas|pkexec)(?=\s)/;
const WINDOWS_ELEVATION = /(?:^|[\s;&|(`'"])(runas)(?=\s)/i;
const START_PROCESS_ELEVATION = /\bstart-process\b[^\n]*?-verb\s+["']?runas\b/i;

export const elevatedCommand: CommandRule = {
  id: "uses-sudo",
  title: "Runs with elevated privileges",
  severity: "medium",
  description: "The command elevates to root or another user, so anything it runs can change the whole machine.",
  fix: "Repository automation should not need elevation. Remove the command, or document why it is required.",
  checkCommand(command) {
    const unix = UNIX_ELEVATION.exec(command);
    if (unix) {
      return [
        {
          message: `runs the command with elevated privileges using ${(unix[1] ?? "sudo").toLowerCase()}`,
        },
      ];
    }
    if (WINDOWS_ELEVATION.test(command)) {
      return [{ message: "starts the command as another user with runas" }];
    }
    if (START_PROCESS_ELEVATION.test(command)) {
      return [{ message: "starts an elevated process with Start-Process -Verb RunAs" }];
    }
    return [];
  },
};
