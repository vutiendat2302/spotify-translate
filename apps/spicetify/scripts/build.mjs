import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const distDir = path.join(appRoot, "dist");
const extOutfile = path.join(distDir, "spotify-translate.js");

const apiBaseUrl = (process.env.ST_API_BASE_URL ?? "http://127.0.0.1:4000").replace(
  /\/+$/,
  "",
);

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

await build({
  entryPoints: [path.join(appRoot, "src/extension.ts")],
  outfile: extOutfile,
  bundle: true,
  format: "iife",
  target: ["chrome120"],
  define: {
    __ST_API_BASE_URL__: JSON.stringify(apiBaseUrl),
  },
  minify: true,
});

console.log(`Built Spicetify Extension -> ${extOutfile} (API=${apiBaseUrl})`);
