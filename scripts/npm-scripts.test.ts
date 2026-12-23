import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import packageJson from "../package.json";

const shell = process.platform === "win32"
  ? [
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe"),
    join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Git", "bin", "bash.exe"),
  ].find((path) => existsSync(path))
  : "/bin/sh";

describe.skipIf(!shell)("npm commands under a POSIX shell", () => {
  let envFile: string;
  let fixtureDirectory: string;
  beforeAll(() => {
    fixtureDirectory = mkdtempSync(join(tmpdir(), "rentease-npm-scripts-"));
    envFile = join(fixtureDirectory, ".env");
    writeFileSync(envFile, "", "utf8");
  });
  afterAll(() => {
    unlinkSync(envFile);
    rmdirSync(fixtureDirectory);
  });
  it.each(["start", "dev", "account:recover"] as const)("%s resolves its launcher without shell escaping", (name) => {
    if (!shell) throw new Error("A POSIX shell is required for this test.");
    const envPath = envFile.replaceAll("\\", "/").replaceAll("'", "'\\''");
    const command = packageJson.scripts[name].replace("--env-file=.env", `--env-file='${envPath}'`);
    const output = execFileSync(shell, ["-c", `${command} --help`], {
      cwd: resolve(import.meta.dirname, ".."), encoding: "utf8",
      env: { ...process.env, BASH_ENV: "", ENV: "" },
    });
    expect(output).toMatch(/Usage:/);
  });
});
