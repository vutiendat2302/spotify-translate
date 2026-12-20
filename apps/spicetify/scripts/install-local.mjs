import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const builtExtension = path.join(appRoot, "dist", "spotify-translate.js");

if (!existsSync(builtExtension)) {
  console.error("Missing dist/spotify-translate.js. Run `npm run build:spicetify` first.");
  process.exit(1);
}

const configBase =
  process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
const extensionsDir = path.join(configBase, "spicetify", "Extensions");
const targetExtension = path.join(extensionsDir, "spotify-translate.js");
const legacyCustomAppDir = path.join(
  configBase,
  "spicetify",
  "CustomApps",
  "spotify-translate",
);

mkdirSync(extensionsDir, { recursive: true });
cpSync(builtExtension, targetExtension);

if (existsSync(legacyCustomAppDir)) {
  rmSync(legacyCustomAppDir, { recursive: true, force: true });
  console.log(`Removed legacy CustomApp -> ${legacyCustomAppDir}`);
}

console.log(`Installed Spicetify Extension -> ${targetExtension}`);
console.log(
  "Next: spicetify config custom_apps spotify-translate- extensions spotify-translate.js && spicetify apply",
);
