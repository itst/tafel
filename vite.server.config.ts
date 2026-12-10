import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { packageOf, readNotice } from "./licenses.ts";

/**
 * Emits what a deployment needs besides the bundle: a package.json that makes server.js an ES module wherever it runs,
 * the executable prune script, byte for byte, and the license notices of every
 * package that ended up in the bundle. Fails when no package was found, so the notices cannot silently go missing.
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
      this.emitFile({ type: "asset", fileName: "prune-boards.sh", source: readFileSync("scripts/prune-boards.sh") });
      this.emitFile({ type: "asset", fileName: "package.json", source: '{"type":"module"}' });
    },
    writeBundle(options) {
      chmodSync(join(options.dir ?? "dist", "prune-boards.sh"), 0o755);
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
