import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const installDir = path.dirname(appDir);

const cfgPath = path.join(installDir, "config.json");
let host = "127.0.0.1";
let port = 8765;
if (fs.existsSync(cfgPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (cfg.host) host = cfg.host;
    if (cfg.port) port = Number(cfg.port);
  } catch {
    // use defaults
  }
}

const logDir = path.join(installDir, "logs");
fs.mkdirSync(logDir, { recursive: true });
const logPath = path.join(logDir, "ytm-player.log");
const pidPath = path.join(installDir, "ytm-player.pid");

fs.writeFileSync(pidPath, String(process.pid), "utf8");
const logStream = fs.createWriteStream(logPath, { flags: "a" });

const writeLog = (level, args) => {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(String).join(" ")}\n`;
  logStream.write(line);
};

console.log = (...args) => writeLog("INFO", args);
console.error = (...args) => writeLog("ERROR", args);
console.warn = (...args) => writeLog("WARN", args);

process.chdir(appDir);
startServer({ host, port });
