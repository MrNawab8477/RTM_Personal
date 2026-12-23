import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`RentEase requires Node.js 22.12 or later; you are using ${process.versions.node}.`);
  console.error("Select a supported Node.js version before starting the app. See README.md for local setup.");
  process.exit(1);
}

const require = createRequire(import.meta.url);

const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, RENTEASE_AUTOMATION_ENABLED: "1" },
});

child.on("error", (error) => {
  console.error("Could not start the application:", error);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) console.error(`Application stopped by ${signal}.`);
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
