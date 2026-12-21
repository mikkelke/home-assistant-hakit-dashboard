import { execSync } from 'child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import dotenv from 'dotenv';

dotenv.config();

function getGitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'build';
  }
}

function getBuildVersion() {
  const fromEnv = process.env.VITE_BUILD_VERSION?.trim();
  if (fromEnv) return fromEnv;

  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return `${getGitSha()}-${stamp}`;
}

const env = {
  ...process.env,
  VITE_BUILD_VERSION: getBuildVersion(),
};

execSync('tsc -b', { stdio: 'inherit', env });
execSync('vite build', { stdio: 'inherit', env });
// HA serves a .gz sibling to clients that accept gzip. Keep the original for other clients.
for (const name of readdirSync('dist/assets')) {
  if (!/\.(js|css)$/.test(name)) continue;
  const path = `dist/assets/${name}`;
  const source = readFileSync(path);
  const compressed = gzipSync(source);
  if (compressed.length < source.length) writeFileSync(`${path}.gz`, compressed);
}

execSync('npx tsx scripts/write-version.ts', { stdio: 'inherit', env });
