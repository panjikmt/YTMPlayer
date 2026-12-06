#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_NAME = "YTM Player";
const APP_SLUG = "ytm-player";
const WIN_TASK_NAME = "YTMPlayerBackgroundService";
const MAC_LABEL = "com.ytmplayer.app";
const SOURCE_ROOT = path.dirname(fileURLToPath(import.meta.url));

const isWindows = () => process.platform === "win32";
const isMacos = () => process.platform === "darwin";
const isLinux = () => process.platform === "linux";
const isRoot = () => !isWindows() && typeof process.geteuid === "function" && process.geteuid() === 0;

function getInstallDir() {
  if (isWindows()) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "YTMPlayer");
  }
  if (isRoot()) return path.join("/opt", APP_SLUG);
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(xdg, APP_SLUG);
}

function getBinDir() {
  if (isWindows()) return path.join(getInstallDir(), "bin");
  if (isRoot()) return "/usr/local/bin";
  return path.join(os.homedir(), ".local", "bin");
}

function getYtDlpAssetName() {
  if (isWindows()) return "yt-dlp.exe";
  if (isMacos()) return "yt-dlp_macos";
  if (process.arch === "arm64") return "yt-dlp_linux_aarch64";
  if (process.arch === "arm") return "yt-dlp_linux_armv7l";
  return "yt-dlp_linux";
}

function loadConfig(installDir) {
  const cfgPath = path.join(installDir, "config.json");
  if (fs.existsSync(cfgPath)) {
    try {
      return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    } catch {
      // ignore
    }
  }
  return { host: "127.0.0.1", port: 8765 };
}

function saveConfig(installDir, host, port) {
  fs.mkdirSync(installDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "config.json"), JSON.stringify({ host, port }, null, 2), "utf8");
}

async function checkHealth(host, port) {
  const checkHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 1800);
  try {
    const res = await fetch(`http://${checkHost}:${port}/api/health`, { signal: ac.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForHealth(host, port, attempts = 25) {
  for (let i = 0; i < attempts; i++) {
    const info = await checkHealth(host, port);
    if (info?.ok) return info;
    await new Promise((r) => setTimeout(r, 350));
  }
  return null;
}

function readPid(installDir) {
  const pidPath = path.join(installDir, "ytm-player.pid");
  if (!fs.existsSync(pidPath)) return null;
  const val = Number(fs.readFileSync(pidPath, "utf8").trim());
  return Number.isInteger(val) && val > 0 ? val : null;
}

function removePid(installDir) {
  const pidPath = path.join(installDir, "ytm-player.pid");
  if (fs.existsSync(pidPath)) fs.rmSync(pidPath, { force: true });
}

function isPidRunning(pid) {
  if (!pid || pid <= 0) return false;
  if (isWindows()) {
    const res = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], { encoding: "utf8" });
    return String(res.stdout || "").includes(String(pid));
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function killPid(pid) {
  if (!pid || pid <= 0) return;
  if (isWindows()) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  for (let i = 0; i < 15; i++) {
    if (!isPidRunning(pid)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // ignore
  }
}

function hasSystemdSystem() {
  return isLinux() && isRoot() && fs.existsSync("/run/systemd/system");
}

function hasSystemdUser() {
  if (!isLinux()) return false;
  const res = spawnSync("systemctl", ["--user", "status"], { encoding: "utf8" });
  return res.status !== null && !String(res.stderr || "").includes("Failed to connect");
}

function runNpm(args, cwd) {
  const res = isWindows()
    ? spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", "npm.cmd", ...args], {
        cwd,
        stdio: "inherit",
      })
    : spawnSync("npm", args, {
        cwd,
        stdio: "inherit",
      });
  if (res.status !== 0) {
    throw new Error(`npm ${args.join(" ")} failed with exit code ${res.status}`);
  }
}

async function ensureYtDlpBinary(installDir) {
  const binDir = path.join(installDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const targetName = isWindows() ? "yt-dlp.exe" : "yt-dlp";
  const targetPath = path.join(binDir, targetName);

  if (fs.existsSync(targetPath)) {
    const check = spawnSync(targetPath, ["--version"], { encoding: "utf8", windowsHide: true });
    if (check.status === 0 && check.stdout.trim()) {
      console.log(`[YTM Player] yt-dlp binary ready (${check.stdout.trim()})`);
      return targetPath;
    }
  }

  const asset = getYtDlpAssetName();
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
  console.log(`[YTM Player] Downloading standalone yt-dlp binary (${asset})...`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`Failed to download yt-dlp from ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const tmpPath = `${targetPath}.tmp`;
  await fsp.writeFile(tmpPath, buf);
  if (!isWindows()) {
    await fsp.chmod(tmpPath, 0o755);
  }
  await fsp.rename(tmpPath, targetPath);

  const ver = spawnSync(targetPath, ["--version"], { encoding: "utf8", windowsHide: true });
  console.log(`[YTM Player] Installed yt-dlp ${ver.stdout?.trim() || "latest"} (zero Python required)`);
  return targetPath;
}

function buildFrontendIfNeeded() {
  const pkgPath = path.join(SOURCE_ROOT, "package.json");
  const viteCfg = path.join(SOURCE_ROOT, "vite.config.js");
  if (!fs.existsSync(pkgPath) || !fs.existsSync(viteCfg)) return;

  if (!fs.existsSync(path.join(SOURCE_ROOT, "node_modules"))) {
    console.log("[YTM Player] Installing Vite build dependencies...");
    runNpm(["install", "--no-audit", "--no-fund"], SOURCE_ROOT);
  }
  console.log("[YTM Player] Building frontend bundle with Vite...");
  runNpm(["run", "build"], SOURCE_ROOT);
}

function copyAppFiles(installDir) {
  const appDir = path.join(installDir, "app");
  fs.mkdirSync(appDir, { recursive: true });

  for (const dirName of ["server", "dist"]) {
    const src = path.join(SOURCE_ROOT, dirName);
    const dst = path.join(appDir, dirName);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required directory: ${src}`);
    }
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(src, dst, { recursive: true });
  }

  for (const fileName of ["package.json", "ytmctl.mjs"]) {
    const srcFile = path.join(SOURCE_ROOT, fileName);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(appDir, fileName));
    }
  }
}

function windowsAddToUserPath(entry) {
  const esc = entry.replace(/'/g, "''");
  const ps =
    `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); ` +
    `$parts = @(); if ($p) { $parts = $p -split ';' | Where-Object { $_ -ne '' } }; ` +
    `if ($parts -notcontains '${esc}') { ` +
    `  [Environment]::SetEnvironmentVariable('Path', (($parts + '${esc}') -join ';'), 'User') ` +
    `}`;
  spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
}

function windowsRemoveFromUserPath(entry) {
  const esc = entry.replace(/'/g, "''");
  const ps =
    `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); ` +
    `if ($p) { ` +
    `  $parts = $p -split ';' | Where-Object { $_ -ne '' -and $_ -ne '${esc}' }; ` +
    `  [Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User') ` +
    `}`;
  spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
}

function installCliShims(installDir) {
  const binDir = getBinDir();
  fs.mkdirSync(binDir, { recursive: true });
  const ctlTarget = path.join(installDir, "app", "ytmctl.mjs");
  const nodeBin = process.execPath;

  if (isWindows()) {
    const cmdPath = path.join(binDir, `${APP_SLUG}.cmd`);
    // Single-line cmd so `uninstall` can remove installDir without batch reopen errors
    fs.writeFileSync(cmdPath, `@echo off & "${nodeBin}" "${ctlTarget}" %* & exit /b\r\n`, "utf8");
    windowsAddToUserPath(binDir);
  } else {
    const shimPath = path.join(binDir, APP_SLUG);
    fs.writeFileSync(shimPath, `#!/usr/bin/env bash\nexec "${nodeBin}" "${ctlTarget}" "$@"\n`, "utf8");
    fs.chmodSync(shimPath, 0o755);
  }
}

function setupService(installDir) {
  const appDir = path.join(installDir, "app");
  const logDir = path.join(installDir, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, "ytm-player.log");
  const runnerPath = path.join(appDir, "server", "runner.mjs");
  const nodeBin = process.execPath;

  if (isWindows()) {
    const launcher = path.join(installDir, "run_background.vbs");
    fs.writeFileSync(
      launcher,
      `Set WshShell = CreateObject("WScript.Shell")\n` +
        `WshShell.CurrentDirectory = "${appDir}"\n` +
        `WshShell.Run """${nodeBin}"" ""${runnerPath}""", 0, False\n`,
      "utf8"
    );
    const escLauncher = launcher.replace(/'/g, "''");
    const ps =
      `$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument '"${escLauncher}"'; ` +
      `$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME; ` +
      `$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero); ` +
      `Register-ScheduledTask -TaskName '${WIN_TASK_NAME}' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null`;
    const res = spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
    if (res.status !== 0) {
      const regPs =
        `Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' ` +
        `-Name '${WIN_TASK_NAME}' -Value 'wscript.exe "${escLauncher}"'`;
      spawnSync("powershell", ["-NoProfile", "-Command", regPs], { stdio: "ignore" });
    }
    return;
  }

  if (isMacos()) {
    const plistDir = path.join(os.homedir(), "Library", "LaunchAgents");
    fs.mkdirSync(plistDir, { recursive: true });
    const plistPath = path.join(plistDir, `${MAC_LABEL}.plist`);
    fs.writeFileSync(
      plistPath,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>WorkingDirectory</key><string>${appDir}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodeBin}</string>
    <string>${runnerPath}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${logFile}</string>
  <key>StandardErrorPath</key><string>${logFile}</string>
</dict>
</plist>
`,
      "utf8"
    );
    return;
  }

  const unitBody = (target) => `[Unit]
Description=${APP_NAME} Background Music Service
After=network.target

[Service]
Type=simple
WorkingDirectory=${appDir}
ExecStart="${nodeBin}" "${runnerPath}"
Restart=on-failure
RestartSec=3
StandardOutput=append:${logFile}
StandardError=append:${logFile}

[Install]
WantedBy=${target}
`;

  if (hasSystemdSystem()) {
    fs.writeFileSync(`/etc/systemd/system/${APP_SLUG}.service`, unitBody("multi-user.target"), "utf8");
    spawnSync("systemctl", ["daemon-reload"], { stdio: "ignore" });
    spawnSync("systemctl", ["enable", APP_SLUG], { stdio: "ignore" });
  } else if (hasSystemdUser()) {
    const unitDir = path.join(os.homedir(), ".config", "systemd", "user");
    fs.mkdirSync(unitDir, { recursive: true });
    fs.writeFileSync(path.join(unitDir, `${APP_SLUG}.service`), unitBody("default.target"), "utf8");
    spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "ignore" });
    spawnSync("systemctl", ["--user", "enable", APP_SLUG], { stdio: "ignore" });
  }
}

async function startDaemon(installDir) {
  const cfg = loadConfig(installDir);
  const host = cfg.host || "127.0.0.1";
  const port = Number(cfg.port || 8765);

  if (await checkHealth(host, port)) {
    console.log(`[YTM Player] Already running at http://${host}:${port}`);
    return;
  }

  if (isWindows()) {
    const res = spawnSync(
      "powershell",
      ["-NoProfile", "-Command", `Start-ScheduledTask -TaskName '${WIN_TASK_NAME}'`],
      { stdio: "ignore" }
    );
    if (res.status === 0) {
      const info = await waitForHealth(host, port);
      if (info) {
        const pid = readPid(installDir);
        console.log(`[YTM Player] Running in background (PID ${pid || "service"}) at http://${host}:${port}`);
        return;
      }
    }
  } else if (isMacos()) {
    const plist = path.join(os.homedir(), "Library", "LaunchAgents", `${MAC_LABEL}.plist`);
    if (fs.existsSync(plist)) {
      spawnSync("launchctl", ["unload", plist], { stdio: "ignore" });
      spawnSync("launchctl", ["load", "-w", plist], { stdio: "ignore" });
      if (await waitForHealth(host, port)) {
        console.log(`[YTM Player] Running in background at http://${host}:${port}`);
        return;
      }
    }
  } else if (hasSystemdSystem()) {
    spawnSync("systemctl", ["start", APP_SLUG], { stdio: "ignore" });
    if (await waitForHealth(host, port)) {
      console.log(`[YTM Player] Running via systemd at http://${host}:${port}`);
      return;
    }
  } else if (hasSystemdUser()) {
    spawnSync("systemctl", ["--user", "start", APP_SLUG], { stdio: "ignore" });
    if (await waitForHealth(host, port)) {
      console.log(`[YTM Player] Running via systemd --user at http://${host}:${port}`);
      return;
    }
  }

  const appDir = path.join(installDir, "app");
  const runnerPath = path.join(appDir, "server", "runner.mjs");
  const child = spawn(process.execPath, [runnerPath], {
    cwd: appDir,
    detached: true,
    windowsHide: true,
    stdio: "ignore",
  });
  child.unref();

  const info = await waitForHealth(host, port);
  if (info) {
    console.log(`[YTM Player] Running in background (PID ${child.pid}) at http://${host}:${port}`);
  } else {
    console.log(`[YTM Player] Started (PID ${child.pid}), check logs at ${path.join(installDir, "logs", "ytm-player.log")}`);
  }
}

async function stopDaemon(installDir) {
  if (isWindows()) {
    spawnSync(
      "powershell",
      ["-NoProfile", "-Command", `Stop-ScheduledTask -TaskName '${WIN_TASK_NAME}' -ErrorAction SilentlyContinue`],
      { stdio: "ignore" }
    );
  } else if (isMacos()) {
    const plist = path.join(os.homedir(), "Library", "LaunchAgents", `${MAC_LABEL}.plist`);
    if (fs.existsSync(plist)) spawnSync("launchctl", ["unload", plist], { stdio: "ignore" });
  } else if (hasSystemdSystem()) {
    spawnSync("systemctl", ["stop", APP_SLUG], { stdio: "ignore" });
  } else if (hasSystemdUser()) {
    spawnSync("systemctl", ["--user", "stop", APP_SLUG], { stdio: "ignore" });
  }

  const pid = readPid(installDir);
  if (pid && isPidRunning(pid)) {
    await killPid(pid);
  }
  removePid(installDir);

  if (isWindows()) {
    const escDir = installDir.replace(/'/g, "''");
    const ps =
      `Get-CimInstance Win32_Process | Where-Object { ` +
      `  ($_.CommandLine -like '*server\\runner.mjs*' -or $_.CommandLine -like '*server\\index.mjs*') ` +
      `  -and $_.CommandLine -like '*${escDir}*' ` +
      `} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
  } else {
    spawnSync("pkill", ["-f", `${installDir}.*server/(runner|index)\\.mjs`], { stdio: "ignore" });
  }
  console.log("[YTM Player] Stopped.");
}

async function cmdInstall(opts) {
  const installDir = getInstallDir();
  if (fs.existsSync(installDir)) {
    await stopDaemon(installDir);
  }
  buildFrontendIfNeeded();
  copyAppFiles(installDir);
  saveConfig(installDir, opts.host, opts.port);
  await ensureYtDlpBinary(installDir);
  installCliShims(installDir);
  setupService(installDir);
  await startDaemon(installDir);

  const displayHost = opts.host === "0.0.0.0" ? "127.0.0.1" : opts.host;
  console.log(`\n  YTM Player (Node.js + Vite) is installed and running in the background!`);
  console.log(`  Web UI:   http://${displayHost}:${opts.port}`);
  console.log(`  Commands: ytm-player status | stop | start | restart | logs | update | uninstall\n`);
}

async function cmdStatus() {
  const installDir = getInstallDir();
  if (!fs.existsSync(installDir)) {
    console.log("[YTM Player] Not installed.");
    return;
  }
  const cfg = loadConfig(installDir);
  const pid = readPid(installDir);
  const info = await checkHealth(cfg.host, cfg.port);
  if (info) {
    console.log(
      `[YTM Player] RUNNING | http://${cfg.host}:${cfg.port} | PID=${pid || "service"} | ` +
        `${info.runtime} | yt-dlp=${info.yt_dlp_version} | uptime=${info.uptime_sec}s`
    );
  } else {
    console.log(`[YTM Player] STOPPED (install dir: ${installDir})`);
  }
}

function cmdLogs(lines = 50) {
  const logFile = path.join(getInstallDir(), "logs", "ytm-player.log");
  if (!fs.existsSync(logFile)) {
    console.log("[YTM Player] No log file found.");
    return;
  }
  const all = fs.readFileSync(logFile, "utf8").split(/\r?\n/);
  console.log(all.slice(-lines).join("\n"));
}

async function cmdUpdate() {
  const installDir = getInstallDir();
  if (!fs.existsSync(installDir)) {
    console.error("[YTM Player] Not installed. Run install first.");
    process.exit(1);
  }
  await stopDaemon(installDir);

  const ytBin = path.join(installDir, "bin", isWindows() ? "yt-dlp.exe" : "yt-dlp");
  if (fs.existsSync(ytBin)) {
    console.log("[YTM Player] Updating yt-dlp binary...");
    spawnSync(ytBin, ["-U"], { stdio: "inherit", windowsHide: true });
  } else {
    await ensureYtDlpBinary(installDir);
  }

  if (fs.existsSync(path.join(SOURCE_ROOT, "vite.config.js")) && SOURCE_ROOT !== path.join(installDir, "app")) {
    buildFrontendIfNeeded();
    copyAppFiles(installDir);
  }
  await startDaemon(installDir);
}

async function cmdUninstall() {
  const installDir = getInstallDir();
  if (fs.existsSync(installDir)) {
    await stopDaemon(installDir);
  }

  if (isWindows()) {
    spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Unregister-ScheduledTask -TaskName '${WIN_TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue; ` +
          `Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${WIN_TASK_NAME}' -ErrorAction SilentlyContinue`,
      ],
      { stdio: "ignore" }
    );
    windowsRemoveFromUserPath(getBinDir());
    if (fs.existsSync(installDir)) {
      try {
        fs.rmSync(installDir, { recursive: true, force: true });
      } catch {
        spawn("cmd", ["/c", `ping -n 2 127.0.0.1 >nul & rmdir /s /q "${installDir}"`], {
          detached: true,
          windowsHide: true,
          stdio: "ignore",
        }).unref();
      }
    }
  } else {
    if (isMacos()) {
      fs.rmSync(path.join(os.homedir(), "Library", "LaunchAgents", `${MAC_LABEL}.plist`), { force: true });
    } else if (hasSystemdSystem()) {
      spawnSync("systemctl", ["disable", APP_SLUG], { stdio: "ignore" });
      fs.rmSync(`/etc/systemd/system/${APP_SLUG}.service`, { force: true });
      spawnSync("systemctl", ["daemon-reload"], { stdio: "ignore" });
    } else if (hasSystemdUser()) {
      spawnSync("systemctl", ["--user", "disable", APP_SLUG], { stdio: "ignore" });
      fs.rmSync(path.join(os.homedir(), ".config", "systemd", "user", `${APP_SLUG}.service`), { force: true });
      spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "ignore" });
    }
    fs.rmSync(path.join(getBinDir(), APP_SLUG), { force: true });
    if (fs.existsSync(installDir)) {
      fs.rmSync(installDir, { recursive: true, force: true });
    }
  }

  console.log("[YTM Player] Fully uninstalled from the system.");
}

function parseCliArgs(argv) {
  const cmd = argv[0] && !argv[0].startsWith("-") ? argv[0] : "status";
  const rest = argv[0] && !argv[0].startsWith("-") ? argv.slice(1) : argv;
  const opts = { host: "127.0.0.1", port: 8765, lines: 50 };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--host" && rest[i + 1]) opts.host = rest[++i];
    else if (rest[i] === "--port" && rest[i + 1]) opts.port = Number(rest[++i]) || 8765;
    else if (rest[i] === "--lines" && rest[i + 1]) opts.lines = Number(rest[++i]) || 50;
  }
  return { cmd, opts };
}

const { cmd, opts } = parseCliArgs(process.argv.slice(2));
const installDir = getInstallDir();

switch (cmd) {
  case "install":
    await cmdInstall(opts);
    break;
  case "start":
    await startDaemon(installDir);
    break;
  case "stop":
    await stopDaemon(installDir);
    break;
  case "restart":
    await stopDaemon(installDir);
    await startDaemon(installDir);
    break;
  case "status":
    await cmdStatus();
    break;
  case "logs":
    cmdLogs(opts.lines);
    break;
  case "update":
    await cmdUpdate();
    break;
  case "uninstall":
    await cmdUninstall();
    break;
  default:
    console.log("Usage: ytm-player <install|start|stop|restart|status|logs|update|uninstall>");
    process.exit(1);
}
