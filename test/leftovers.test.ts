import { spawn } from "node:child_process";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";

const START = `
  const { startRelay } = await import(process.argv[1]);
  const { port, dataDir } = await startRelay();
  console.log(JSON.stringify({ port, dataDir }));
`;

const answers = (port: number): Promise<boolean> =>
  fetch(`http://127.0.0.1:${port}/config`).then(
    () => true,
    () => false,
  );

it("a relay stops when the test run that started it is killed", async () => {
  const run = spawn(process.execPath, ["--input-type=module", "-e", START, join(import.meta.dirname, "relay.ts")], { stdio: ["ignore", "pipe", "inherit"] });
  const [line] = (await once(run.stdout, "data")) as [Buffer];
  const { port, dataDir } = JSON.parse(line.toString()) as { port: number; dataDir: string };
  try {
    expect(await answers(port)).toBe(true);
    run.kill("SIGKILL");
    await expect.poll(() => answers(port), { timeout: 4000 }).toBe(false);
  } finally {
    run.kill("SIGKILL");
    await rm(dataDir, { recursive: true, force: true });
  }
});
