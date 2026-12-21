import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Notice = { name: string; version: string; license: string; copyright: string; text: string };

export function packageOf(moduleId: string): string | undefined {
  return /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(moduleId.replace(/\\/g, "/"))?.[1];
}

/** Reads name, version, license and the copyright block from an installed package. */
export function readNotice(name: string): Notice {
  const directory = resolve("node_modules", name);
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { version: string; license: string };
  const licenseFile = readdirSync(directory).find((file) => /^licen[cs]e/i.test(file));
  if (!licenseFile) throw new Error(`No license file found for bundled package ${name}`);
  const text = readFileSync(join(directory, licenseFile), "utf8").trim();
  const copyright = (/^copyright[\s\S]*?(?=\n\s*\n)/im.exec(text)?.[0] ?? "")
    .replace(/<[^>]*@[^>]*>/g, "")
    .replace(/\s*\n\s*-\s*/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/\s*\.\s*(?=,|$)/g, "")
    .replace(/(\(c\) \d{4}),/i, "$1")
    .trim();
  if (!copyright) throw new Error(`No copyright line found in the license of ${name}`);
  return { name, version: manifest.version, license: manifest.license, copyright, text };
}

/** The notices of the word lists in `src/wordlists/` that `moduleIds` include; they are no packages, so they are listed by hand. */
export function wordListNotices(moduleIds: readonly string[]): Notice[] {
  const notices = JSON.parse(readFileSync(resolve("src/wordlists/NOTICES.json"), "utf8")) as (Notice & { file: string })[];
  const used = (file: string): boolean => moduleIds.some((id) => id.replace(/\\/g, "/").includes(`/src/wordlists/${file}`));
  return notices.filter(({ file }) => used(file)).map(({ file: _file, ...notice }) => notice);
}
