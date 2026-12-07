import fs from "fs";
import path from "path";

const REQUIRED_VARS = ["GEMINI_API_KEY", "DATABASE_URL", "BANK_HASH_PEPPER"];
const OPTIONAL_VARS = [
  "GEMINI_MODEL",
  "GEMINI_FALLBACK_MODEL",
  "ENABLE_SECOND_OPINION",
  "APP_ACCESS_CODE",
];

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return false;

  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
  return true;
}

const foundDotEnvLocal = loadDotEnvLocal();
console.info(`.env.local present: ${foundDotEnvLocal}`);
console.info("Required environment variables:");

let missingCount = 0;
for (const name of REQUIRED_VARS) {
  const isSet = Boolean(process.env[name]?.trim());
  if (!isSet) missingCount += 1;
  console.info(`  ${name}: ${isSet}`);
}

console.info("Optional environment variables:");
for (const name of OPTIONAL_VARS) {
  const isSet = Boolean(process.env[name]?.trim());
  console.info(`  ${name}: ${isSet}`);
}

if (missingCount > 0) {
  console.error(
    `\nError: ${missingCount} required environment variable(s) missing. Copy .env.example to .env.local and fill them in.`,
  );
  process.exit(1);
}

console.info("\nAll required environment variables are set.");
