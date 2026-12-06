import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findMissingPackages,
  needsFrontendBuild,
  parseNodeMajorVersion,
  pickFfmpegStaticAsset,
  pickYtDlpAsset,
} from './bootstrap-and-start.mjs';

test('parseNodeMajorVersion parses standard Node versions', () => {
  assert.equal(parseNodeMajorVersion('v22.14.0'), 22);
  assert.equal(parseNodeMajorVersion('18.19.1'), 18);
  assert.equal(parseNodeMajorVersion(''), 0);
});

test('pickYtDlpAsset chooses standalone binaries when Python is missing', () => {
  assert.deepEqual(
    pickYtDlpAsset({ platform: 'linux', arch: 'x64', hasPython: false }),
    {
      asset: 'yt-dlp_linux',
      filename: 'yt-dlp',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux',
    }
  );
  assert.equal(
    pickYtDlpAsset({ platform: 'linux', arch: 'arm64', hasPython: false }).asset,
    'yt-dlp_linux_aarch64'
  );
  assert.equal(
    pickYtDlpAsset({ platform: 'linux', arch: 'x64', hasPython: true }).asset,
    'yt-dlp'
  );
  assert.equal(
    pickYtDlpAsset({ platform: 'darwin', arch: 'arm64', hasPython: false }).asset,
    'yt-dlp_macos'
  );
  assert.equal(
    pickYtDlpAsset({ platform: 'win32', arch: 'x64', hasPython: false }).filename,
    'yt-dlp.exe'
  );
});

test('pickFfmpegStaticAsset resolves platform-specific static URLs', () => {
  assert.equal(
    pickFfmpegStaticAsset({ platform: 'linux', arch: 'x64' })?.url,
    'https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-linux-x64'
  );
  assert.equal(
    pickFfmpegStaticAsset({ platform: 'darwin', arch: 'arm64' })?.filename,
    'ffmpeg'
  );
  assert.equal(
    pickFfmpegStaticAsset({ platform: 'win32', arch: 'x64' })?.filename,
    'ffmpeg.exe'
  );
});

test('findMissingPackages detects missing node_modules packages', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytm-pkg-test-'));
  try {
    assert.deepEqual(findMissingPackages(tmpDir, ['express', 'vite']), ['express', 'vite']);
    fs.mkdirSync(path.join(tmpDir, 'node_modules', 'express'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'node_modules', 'express', 'package.json'), '{}');
    assert.deepEqual(findMissingPackages(tmpDir, ['express', 'vite']), ['vite']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('needsFrontendBuild detects missing or stale dist/index.html', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytm-build-test-'));
  try {
    assert.equal(needsFrontendBuild(tmpDir).needed, true);

    fs.mkdirSync(path.join(tmpDir, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    const srcFile = path.join(tmpDir, 'src', 'App.tsx');
    const distHtml = path.join(tmpDir, 'dist', 'index.html');

    fs.writeFileSync(srcFile, 'export default function App() {}');
    fs.writeFileSync(distHtml, '<html></html>');

    const older = new Date(Date.now() - 60_000);
    const newer = new Date(Date.now());
    fs.utimesSync(srcFile, older, older);
    fs.utimesSync(distHtml, newer, newer);
    assert.equal(needsFrontendBuild(tmpDir).needed, false);

    // Touch src file newer than dist/index.html
    const evenNewer = new Date(Date.now() + 60_000);
    fs.utimesSync(srcFile, evenNewer, evenNewer);
    assert.equal(needsFrontendBuild(tmpDir).needed, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
