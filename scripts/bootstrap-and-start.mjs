import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const MIN_NODE_MAJOR = 18;

export const REQUIRED_PACKAGES = [
  'express',
  'dotenv',
  'vite',
  'react',
  'react-dom',
  'lucide-react',
  'tsx',
  '@vitejs/plugin-react',
  '@tailwindcss/vite',
  'vite-plugin-pwa',
];

export function parseNodeMajorVersion(versionString) {
  const cleaned = String(versionString || '').trim().replace(/^v/i, '');
  const major = Number.parseInt(cleaned.split('.')[0] || '0', 10);
  return Number.isFinite(major) ? major : 0;
}

export function pickYtDlpAsset({ platform = process.platform, arch = process.arch, hasPython = true } = {}) {
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';

  if (platform === 'win32') {
    return {
      asset: 'yt-dlp.exe',
      filename: 'yt-dlp.exe',
      url: `${base}/yt-dlp.exe`,
    };
  }

  if (platform === 'darwin') {
    const asset = hasPython ? 'yt-dlp' : 'yt-dlp_macos';
    return {
      asset,
      filename: 'yt-dlp',
      url: `${base}/${asset}`,
    };
  }

  if (hasPython) {
    return {
      asset: 'yt-dlp',
      filename: 'yt-dlp',
      url: `${base}/yt-dlp`,
    };
  }

  const standaloneAsset = arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
  return {
    asset: standaloneAsset,
    filename: 'yt-dlp',
    url: `${base}/${standaloneAsset}`,
  };
}

export function pickFfmpegStaticAsset({ platform = process.platform, arch = process.arch } = {}) {
  const base = 'https://github.com/eugeneware/ffmpeg-static/releases/latest/download';

  if (platform === 'linux' && arch === 'x64') {
    return { filename: 'ffmpeg', url: `${base}/ffmpeg-linux-x64` };
  }
  if (platform === 'linux' && arch === 'arm64') {
    return { filename: 'ffmpeg', url: `${base}/ffmpeg-linux-arm64` };
  }
  if (platform === 'darwin' && arch === 'arm64') {
    return { filename: 'ffmpeg', url: `${base}/ffmpeg-darwin-arm64` };
  }
  if (platform === 'darwin' && arch === 'x64') {
    return { filename: 'ffmpeg', url: `${base}/ffmpeg-darwin-x64` };
  }
  if (platform === 'win32' && arch === 'x64') {
    return { filename: 'ffmpeg.exe', url: `${base}/ffmpeg-win32-x64` };
  }
  return null;
}

export function findMissingPackages(rootDir, packages = REQUIRED_PACKAGES) {
  const nodeModulesDir = path.join(rootDir, 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) {
    return [...packages];
  }
  return packages.filter((pkg) => !fs.existsSync(path.join(nodeModulesDir, pkg, 'package.json')));
}

function getLatestMtimeMs(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch {
    return 0;
  }

  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }

  let latest = 0;
  let entries;
  try {
    entries = fs.readdirSync(targetPath, { withFileTypes: true });
  } catch {
    return latest;
  }

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const childMtime = getLatestMtimeMs(path.join(targetPath, entry.name));
    if (childMtime > latest) {
      latest = childMtime;
    }
  }
  return latest;
}

export function needsFrontendBuild(rootDir) {
  const distHtml = path.join(rootDir, 'dist', 'index.html');
  if (!fs.existsSync(distHtml)) {
    return { needed: true, reason: 'dist/index.html missing' };
  }

  let distMtimeMs = 0;
  try {
    distMtimeMs = fs.statSync(distHtml).mtimeMs;
  } catch {
    return { needed: true, reason: 'cannot stat dist/index.html' };
  }

  const watchedPaths = ['src', 'public', 'index.html', 'vite.config.ts', 'package.json'];
  for (const rel of watchedPaths) {
    const abs = path.join(rootDir, rel);
    const latest = getLatestMtimeMs(abs);
    if (latest > distMtimeMs) {
      return { needed: true, reason: `${rel} changed after last build` };
    }
  }

  return { needed: false, reason: 'dist is up to date' };
}

function log(message) {
  console.log(`[ytm-bootstrap] ${message}`);
}

function warn(message) {
  console.warn(`[ytm-bootstrap] WARN: ${message}`);
}

function commandExists(cmd, versionArgs = ['--version']) {
  const res = spawnSync(cmd, versionArgs, {
    stdio: 'ignore',
    shell: process.platform === 'win32',
    timeout: 5000,
  });
  return res.status === 0;
}

function detectPythonAvailable() {
  if (commandExists('python3', ['--version'])) return true;
  if (commandExists('python', ['--version'])) return true;
  return false;
}

function runCommandSync(cmd, args, cwd, env = process.env) {
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.error) {
    throw res.error;
  }
  if (typeof res.status === 'number' && res.status !== 0) {
    throw new Error(`Command "${cmd} ${args.join(' ')}" exited with code ${res.status}`);
  }
}

async function downloadBinaryFile(url, destPath, label) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}`;

  log(`Downloading ${label} from ${url} ...`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} downloading ${label}`);
  }

  const writable = fs.createWriteStream(tmpPath, { mode: 0o755 });
  await pipeline(Readable.fromWeb(response.body), writable);
  if (process.platform !== 'win32') {
    fs.chmodSync(tmpPath, 0o755);
  }
  fs.renameSync(tmpPath, destPath);
  log(`${label} installed at ${destPath}`);
}

function ensureEnvAndDirectories(rootDir) {
  const envFile = path.join(rootDir, '.env');
  const envExample = path.join(rootDir, '.env.example');
  if (!fs.existsSync(envFile) && fs.existsSync(envExample)) {
    const template = fs.readFileSync(envExample, 'utf8');
    const sanitized = template
      .split('\n')
      .map((line) => (/^[A-Z0-9_]+=["']?MY_/.test(line.trim()) ? `# ${line}` : line))
      .join('\n');
    fs.writeFileSync(envFile, sanitized, { mode: 0o600 });
    log('Initialized .env template from .env.example');
  }

  fs.mkdirSync(path.join(rootDir, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.ytm-data'), { recursive: true });
}

function ensureNodePackages(rootDir) {
  const missing = findMissingPackages(rootDir);
  if (missing.length === 0) {
    log('Node dependencies OK.');
    return;
  }

  log(`Missing npm packages detected (${missing.join(', ')}). Running npm install...`);
  const hasLockfile = fs.existsSync(path.join(rootDir, 'package-lock.json'));
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = hasLockfile ? ['ci', '--include=dev'] : ['install', '--include=dev'];
  try {
    runCommandSync(npmCmd, args, rootDir);
  } catch (err) {
    if (hasLockfile) {
      warn(`npm ci failed (${err instanceof Error ? err.message : err}), retrying with npm install...`);
      runCommandSync(npmCmd, ['install', '--include=dev'], rootDir);
    } else {
      throw err;
    }
  }
  log('Node dependencies installed.');
}

async function ensureYtDlp(rootDir) {
  const ext = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const localBin = path.join(rootDir, 'bin', ext);

  if (fs.existsSync(localBin) && commandExists(localBin, ['--version'])) {
    log(`yt-dlp binary OK (${localBin}).`);
    return localBin;
  }

  if (commandExists('yt-dlp', ['--version'])) {
    log('yt-dlp found in system PATH.');
    return 'yt-dlp';
  }

  const hasPython = detectPythonAvailable();
  const selection = pickYtDlpAsset({
    platform: process.platform,
    arch: os.arch(),
    hasPython,
  });

  if (!hasPython && process.platform !== 'win32') {
    log(`Python not found in PATH — selecting standalone binary (${selection.asset}).`);
  }

  const dest = path.join(rootDir, 'bin', selection.filename);
  await downloadBinaryFile(selection.url, dest, selection.asset);

  if (!commandExists(dest, ['--version'])) {
    throw new Error(`Downloaded ${dest}, but running "--version" failed.`);
  }
  return dest;
}

async function ensureFfmpeg(rootDir) {
  const ext = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const localBin = path.join(rootDir, 'bin', ext);

  if (fs.existsSync(localBin) && commandExists(localBin, ['-version'])) {
    log(`ffmpeg binary OK (${localBin}).`);
    return localBin;
  }

  if (commandExists('ffmpeg', ['-version'])) {
    log('ffmpeg found in system PATH.');
    return 'ffmpeg';
  }

  const asset = pickFfmpegStaticAsset({ platform: process.platform, arch: os.arch() });
  if (!asset) {
    warn(`No static ffmpeg binary available for ${process.platform}/${os.arch()}. Audio streaming works, but MP3 download conversion may require manual ffmpeg install.`);
    return null;
  }

  const dest = path.join(rootDir, 'bin', asset.filename);
  try {
    await downloadBinaryFile(asset.url, dest, 'ffmpeg-static');
    if (commandExists(dest, ['-version'])) {
      return dest;
    }
    warn(`Downloaded ffmpeg to ${dest}, but execution check failed.`);
  } catch (err) {
    warn(`Automatic ffmpeg download skipped (${err instanceof Error ? err.message : err}). Streaming & M4A playback continue normally; install ffmpeg for MP3 conversion.`);
  }
  return null;
}

function ensureProductionBuild(rootDir, skipBuild) {
  if (skipBuild) {
    log('Skipping frontend build (--skip-build).');
    return;
  }

  const status = needsFrontendBuild(rootDir);
  if (!status.needed) {
    log(`Frontend build OK (${status.reason}).`);
    return;
  }

  log(`Building frontend bundle (${status.reason})...`);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  runCommandSync(npmCmd, ['run', 'build'], rootDir);
  log('Frontend production build complete.');
}

function launchProductionServer(rootDir) {
  const tsxBinName = process.platform === 'win32' ? 'tsx.cmd' : 'tsx';
  const localTsx = path.join(rootDir, 'node_modules', '.bin', tsxBinName);
  const cmd = fs.existsSync(localTsx) ? localTsx : 'npx';
  const args = fs.existsSync(localTsx) ? ['server.ts'] : ['tsx', 'server.ts'];

  const env = {
    ...process.env,
    NODE_ENV: 'production',
  };

  log(`Starting YTM Player server (NODE_ENV=${env.NODE_ENV}, PORT=${env.PORT || 3000})...`);

  const child = spawn(cmd, args, {
    cwd: rootDir,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      try {
        child.kill(signal);
      } catch {
        // ignore if already exited
      }
    }
  };

  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));
  process.on('SIGHUP', () => forwardSignal('SIGHUP'));

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(0);
      return;
    }
    process.exit(code ?? 0);
  });

  child.on('error', (err) => {
    console.error('[ytm-bootstrap] Failed to start server:', err);
    process.exit(1);
  });
}

export async function runBootstrap(argv = process.argv.slice(2)) {
  const checkOnly = argv.includes('--check-only');
  const skipBuild = argv.includes('--skip-build');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, '..');

  const nodeMajor = parseNodeMajorVersion(process.version);
  if (nodeMajor < MIN_NODE_MAJOR) {
    throw new Error(
      `Node.js v${MIN_NODE_MAJOR}+ is required (detected ${process.version}). Please upgrade Node.js.`
    );
  }
  log(`Node.js ${process.version} OK.`);

  ensureEnvAndDirectories(rootDir);
  ensureNodePackages(rootDir);
  try {
    await ensureYtDlp(rootDir);
  } catch (err) {
    warn(`yt-dlp could not be initialized (${err instanceof Error ? err.message : err}). Server will still start, but audio streaming may be unavailable until yt-dlp is installed.`);
  }
  await ensureFfmpeg(rootDir);
  ensureProductionBuild(rootDir, skipBuild);

  if (checkOnly) {
    log('Preflight check complete (--check-only). All requirements ready.');
    return;
  }

  launchProductionServer(rootDir);
}

const isDirectExecution =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runBootstrap().catch((err) => {
    console.error('[ytm-bootstrap] Fatal startup error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
