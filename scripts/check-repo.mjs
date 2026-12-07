// Holds the repo to the two rules that keep one SDK upgrade a one-PR change:
// 1. Every package names each @modelcontextprotocol/* package in the range the root pins.
// 2. No protocol revision date is written in a package's source, except the one in host's consts.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SDK_SCOPE = '@modelcontextprotocol/';
const DATE_LITERAL = /['"`]20\d\d-\d\d-\d\d['"`]/;
const DATE_HOME = 'packages/host/src/core/consts.ts';

/**
 * Reads a JSON file.
 *
 * @param path - The file.
 * @returns Its parsed contents.
 */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Lists every file under a folder.
 *
 * @param dir - The folder.
 * @returns Absolute paths.
 */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const pinned = readJson(join(ROOT, 'package.json')).devDependencies;
const problems = [];
const packagesDir = join(ROOT, 'packages');

for (const name of readdirSync(packagesDir)) {
  const manifest = readJson(join(packagesDir, name, 'package.json'));
  for (const field of ['dependencies', 'peerDependencies', 'devDependencies']) {
    for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
      const isSdk = dependency.startsWith(SDK_SCOPE);
      if (isSdk && range !== pinned[dependency]) {
        problems.push(`packages/${name}: ${field}.${dependency} is "${range}"; the root pins "${pinned[dependency]}".`);
      }
    }
  }
  for (const file of walk(join(packagesDir, name, 'src'))) {
    const path = relative(ROOT, file);
    const isSource = path.endsWith('.ts') && path.endsWith('.test.ts') === false;
    if (isSource && path !== DATE_HOME && DATE_LITERAL.test(readFileSync(file, 'utf8'))) {
      problems.push(`${path}: a protocol date literal. Use MODERN_PROTOCOL_VERSION or SUPPORTED_PROTOCOL_VERSIONS.`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('check-repo: SDK ranges match the root pin; no protocol date literals.');
