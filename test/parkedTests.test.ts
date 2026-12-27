import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const FOLDERS = ["src", "test", "e2e"];
/** A test that is expected to fail or never runs. Skipping on a condition, as for one browser, is none: a title comes first here. */
const PARKED = /\b(?:it|test|describe)(?:\.\w+)*\.(?:fails?|fixme|todo|skip(?=\(\s*["'`]))\b/g;
const EXPECTED_TO_FAIL = /\.fails?$/;
const NAMES_ITS_CARD = /^\("\[card: [^\]"]+\] /;

/** The lines of `source` with a test that is parked in any other way than as expected to fail, its title starting with its backlog card. */
function buried(source: string): number[] {
  return [...source.matchAll(PARKED)]
    .filter((match) => !EXPECTED_TO_FAIL.test(match[0]) || !NAMES_ITS_CARD.test(source.slice(match.index + match[0].length)))
    .map((match) => source.slice(0, match.index).split("\n").length);
}

describe("tests for known bugs", () => {
  const parked = (how: string, title: string): string => `\nit.${how}("${title}", () => {});`;

  it("are found however they are parked", () => {
    for (const how of ["fails", "todo", "skip", "fixme", "concurrent.fails"]) expect(buried(parked(how, "keeps the step"))).toEqual([2]);
    expect(buried(parked("fails", "[card: Lost step] keeps the step"))).toEqual([]);
    for (const how of ["todo", "skip", "fixme"]) expect(buried(parked(how, "[card: Lost step] keeps the step"))).toEqual([2]);
    expect(buried('test.skip(browserName !== "chromium", "only Chromium can");')).toEqual([]);
  });

  it("name the card in the backlog that tracks the bug", async () => {
    const found: string[] = [];
    for (const folder of FOLDERS) {
      for (const file of await readdir(join(ROOT, folder), { recursive: true })) {
        if (!file.endsWith(".ts")) continue;
        for (const line of buried(await readFile(join(ROOT, folder, file), "utf8"))) found.push(`${folder}/${file}:${line}`);
      }
    }
    expect(found, 'Add a card to the backlog and park the test as expected to fail, with the title "[card: <its title>] …"').toEqual([]);
  });
});
