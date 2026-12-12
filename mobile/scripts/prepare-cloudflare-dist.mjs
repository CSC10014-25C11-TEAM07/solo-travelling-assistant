#!/usr/bin/env node
/**
 * Post-export verifier and sanitizer for Cloudflare Workers Static Assets (`mobile/dist`).
 *
 * Cloudflare Workers Static Assets enforces a strict 25 MiB limit per file.
 * Any oversized asset (e.g., high-bitrate login MP4 clips that already stream from
 * FastAPI `/media/login-videos/` via `SequentialVideoBackdrop` fallback) is pruned
 * from `dist/` before upload so automated deployments never fail.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');

// Keep a 1 MiB safety margin under Cloudflare Workers Static Assets' 25 MiB per-file hard limit.
const MAX_ASSET_BYTES = 24 * 1024 * 1024;

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

if (!fs.existsSync(distDir)) {
  console.error(`[prepare-cloudflare-dist] Missing export directory: ${distDir}`);
  process.exit(1);
}

const indexHtml = path.join(distDir, 'index.html');
if (!fs.existsSync(indexHtml)) {
  console.error(`[prepare-cloudflare-dist] Missing SPA entry file: ${indexHtml}`);
  process.exit(1);
}

const files = walkFiles(distDir);
const pruned = [];
let keptCount = 0;
let keptBytes = 0;
let largestKept = { rel: '', bytes: 0 };

for (const filePath of files) {
  const stat = fs.statSync(filePath);
  const rel = path.relative(distDir, filePath).replace(/\\/g, '/');
  if (stat.size > MAX_ASSET_BYTES) {
    fs.unlinkSync(filePath);
    pruned.push({ rel, bytes: stat.size });
    continue;
  }
  keptCount += 1;
  keptBytes += stat.size;
  if (stat.size > largestKept.bytes) {
    largestKept = { rel, bytes: stat.size };
  }
}

const toMiB = bytes => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;

if (pruned.length > 0) {
  console.log('[prepare-cloudflare-dist] Pruned files exceeding 24 MiB (served via Railway fallback):');
  for (const item of pruned) {
    console.log(`  - ${item.rel} (${toMiB(item.bytes)})`);
  }
}

console.log(
  `[prepare-cloudflare-dist] Ready: ${keptCount} files (${toMiB(keptBytes)} total; largest: ${largestKept.rel} ${toMiB(largestKept.bytes)}).`
);
