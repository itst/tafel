import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { packageOf, readNotice } from "./licenses.ts";

/** What `server/examples.ts` reads beside the bundle: the guide for AI assistants and the example boards, with their translations. */
function assistantFiles(): [fileName: string, file: string][] {
  const examples = JSON.parse(readFileSync("mcp/examples.json", "utf8")) as { file: string }[];
  const boards = examples.flatMap(({ file }): [string, string][] => {
    if (file.startsWith("boards/")) return [[file, `guide/public/${file}`]];
    const german = file.replace("templates/", "templates/de/");
    return existsSync(german) ? [[file, file], [german, german]] : [[file, file]];
  });
  return [["guide.md", "mcp/guide.md"], ["examples.json", "mcp/examples.json"], ...boards];
}

/**
 * Emits what a deployment needs besides the bundle: a package.json that makes server.js an ES module wherever it runs,
 * and the license notices of every package that ended up in the bundle. Fails when no package was found, so the notices
 * cannot silently go missing.
 */
function deploymentFiles(): Plugin {
  return {
    name: "tafel-deployment-files",
    generateBundle(_options, bundle) {
      const names = Object.values(bundle)
        .flatMap((output) => (output.type === "chunk" ? Object.keys(output.modules) : []))
        .map(packageOf)
        .filter((name): name is string => name !== undefined);
      const packages = [...new Set(names)].sort();
      if (packages.length === 0) throw new Error("No third-party package found in the relay bundle");
      const notices = packages.map(readNotice).map(
        ({ name, version, license, copyright, text }) => `${name} ${version}, ${license} License\n\n${copyright}\n\n${text}`,
      );
      this.emitFile({ type: "asset", fileName: "THIRD-PARTY-LICENSES.txt", source: `${notices.join("\n\n\n")}\n` });
      this.emitFile({ type: "asset", fileName: "package.json", source: '{"type":"module"}' });
      for (const [fileName, file] of assistantFiles()) this.emitFile({ type: "asset", fileName: `mcp/${fileName}`, source: readFileSync(file, "utf8") });
    },
  };
}

export default defineConfig({
  publicDir: false,
  build: {
    ssr: "server/server.ts",
    target: "node22",
    outDir: "dist",
    emptyOutDir: false,
    minify: false,
    rolldownOptions: { output: { entryFileNames: "server.js" } },
  },
  ssr: { noExternal: true, external: ["bufferutil", "utf-8-validate"] },
  plugins: [deploymentFiles()],
});
