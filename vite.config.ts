import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { packageOf, readNotice, wordListNotices, type Notice } from "./licenses.ts";

const PLACEHOLDER = "<!-- third-party-licenses -->";
const BUILD_ID_PLACEHOLDER = "__TAFEL_BUILD_ID__";

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderNotices(notices: Notice[]): string {
  return notices
    .map(
      ({ name, version, license, copyright, text }) => `<li>
            <details>
              <summary><strong>${escapeHtml(name)}</strong> ${escapeHtml(version)}, ${escapeHtml(license)} License</summary>
              <pre>${escapeHtml(text)}</pre>
            </details>
            <span class="copyright">${escapeHtml(copyright)}</span>
          </li>`,
    )
    .join("\n          ");
}

/** The packages that `src/` imports (tests excepted), together with everything they depend on. */
function importedPackages(): string[] {
  const dependenciesOf = (name: string): string[] =>
    Object.keys(
      (JSON.parse(readFileSync(resolve("node_modules", name, "package.json"), "utf8")) as { dependencies?: object })
        .dependencies ?? {},
    );
  const pending = readdirSync("src")
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .flatMap((file) => [...readFileSync(join("src", file), "utf8").matchAll(/from\s+"((?:@[^/"]+\/)?[^./"][^/"]*)/g)])
    .map((match) => match[1]);
  const found = new Set<string>();
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (found.has(name)) continue;
    found.add(name);
    pending.push(...dependenciesOf(name));
  }
  return [...found];
}

/**
 * Lists every third-party package with its license text in the help dialog: in a build exactly the packages that end
 * up in the bundle; in the dev server, which bundles nothing, the packages `src/` imports.
 */
function thirdPartyLicenses(): Plugin {
  return {
    name: "tafel-third-party-licenses",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        if (!html.includes(PLACEHOLDER)) throw new Error(`index.html is missing ${PLACEHOLDER}`);
        const modules = context.bundle
          ? Object.values(context.bundle).flatMap((output) => (output.type === "chunk" ? Object.keys(output.modules) : []))
          : undefined;
        const names = modules
          ? modules.map(packageOf).filter((name): name is string => name !== undefined)
          : importedPackages();
        const packages = [...new Set(names)].sort();
        const lists = wordListNotices(modules ?? readdirSync("src/wordlists").map((file) => resolve("src/wordlists", file)));
        return html.replace(PLACEHOLDER, renderNotices([...packages.map(readNotice), ...lists]));
      },
    },
  };
}

/**
 * Gives the build an id: the first 12 hex characters of the SHA-256 of the finished page (with the placeholder still
 * in it), so identical code gets an identical id. Puts the id into the page and writes it to `version.json`.
 */
function tafelBuildId(): Plugin {
  return {
    name: "tafel-build-id",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const page = bundle["index.html"];
        if (page?.type !== "asset" || typeof page.source !== "string") throw new Error("index.html is missing from the bundle");
        const id = createHash("sha256").update(page.source).digest("hex").slice(0, 12);
        page.source = page.source.replaceAll(BUILD_ID_PLACEHOLDER, id);
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: id }) });
      },
    },
  };
}

export default defineConfig({
  base: "./",
  build: { modulePreload: { polyfill: false } },
  plugins: [thirdPartyLicenses(), viteSingleFile(), tafelBuildId()],
});
