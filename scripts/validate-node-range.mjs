// Validate that package.json's engines.node range is accepted by every
// non-platform-specific package in pnpm-lock.yaml and accepts the newest
// release each Node pin in netlify.toml and .github/ can select.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import semver from 'semver';

const isValidRange = (value) =>
  typeof value === 'string' && value.trim().length > 0 && Boolean(semver.validRange(value));

let errors = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  errors++;
};

const pkg = JSON.parse(readFileSync('package.json', 'utf-8'));
const declared = pkg.engines?.node;
if (!isValidRange(declared)) {
  console.error(`FAIL [package.json] engines.node is missing or invalid semver: ${JSON.stringify(declared)}`);
  process.exit(1);
}

// Parse pnpm-lock.yaml's packages: section as text to avoid a YAML dependency.
function parseLockfilePackages(text) {
  const entries = [];
  let inPackages = false;
  let current = null;

  const flush = () => {
    if (current) {
      entries.push(current);
      current = null;
    }
  };

  for (const line of text.split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    if (/^\S/.test(line)) {
      flush();
      break;
    }

    const header = line.match(/^ {2}(\S.*):\s*$/);
    if (header) {
      flush();
      const name = header[1].trim().replace(/^['"]|['"]$/g, '');
      current = { name, node: null, platformSpecific: false, unreadableEngines: false };
      continue;
    }
    if (!current) continue;

    // Platform-specific packages are optional native bindings, not universal constraints.
    if (/^ {4}(?:os|cpu|libc):/.test(line)) {
      current.platformSpecific = true;
      continue;
    }

    if (/^ {4}engines:/.test(line)) {
      const inline = line.match(/^ {4}engines:\s*\{([^}]*)\}\s*$/);
      if (!inline) {
        current.unreadableEngines = true;
      } else {
        const node = inline[1].match(/(?:^|,)\s*node:\s*(?:'([^']*)'|"([^"]*)"|([^,}]+))/);
        if (node) current.node = (node[1] ?? node[2] ?? node[3]).trim();
      }
    }
  }
  flush();
  return entries;
}

function collectYamlFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectYamlFiles(full));
    else if (/\.ya?ml$/i.test(entry.name)) files.push(full);
  }
  return files.sort();
}

function extractYamlValue(raw) {
  const trimmed = raw.trim();
  const quoted = trimmed.match(/^(?:"([^"]*)"|'([^']*)')/);
  if (quoted) return (quoted[1] ?? quoted[2]).trim();
  return trimmed.replace(/\s+#.*$/, '').trim();
}

// Floating pins like "22" or "22.23" resolve to the newest release in that line.
function newestPinnedVersion(pin) {
  const match = pin.match(/^(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:\.(0|[1-9]\d*))?$/);
  if (!match) return null;
  return `${match[1]}.${match[2] ?? '999999'}.${match[3] ?? '999999'}`;
}

const packages = parseLockfilePackages(readFileSync('pnpm-lock.yaml', 'utf-8'));
let checkedPackages = 0;
let sawAstro = false;

for (const entry of packages) {
  if (entry.platformSpecific) continue;
  if (entry.unreadableEngines) {
    fail(`[${entry.name}] has non-inline engines entry that cannot be parsed`);
    continue;
  }
  if (entry.node === null) continue;
  checkedPackages++;
  if (entry.name.startsWith('astro@')) sawAstro = true;

  if (!isValidRange(entry.node)) {
    fail(`[${entry.name}] has invalid engines.node semver "${entry.node}"`);
  } else if (!semver.subset(declared, entry.node)) {
    fail(`[${entry.name}] needs node "${entry.node}", which does not cover "${declared}"`);
  }
}

if (!sawAstro) {
  fail('[pnpm-lock.yaml] found no astro entry with engines.node');
}

const netlifyPins = [];
readFileSync('netlify.toml', 'utf-8')
  .split(/\r?\n/)
  .forEach((line, index) => {
    if (/^\s*#/.test(line)) return;
    const match = line.match(/^\s*NODE_VERSION\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    if (match) {
      netlifyPins.push({
        source: `netlify.toml:${index + 1}`,
        version: (match[1] ?? match[2]).trim(),
      });
    }
  });

if (netlifyPins.length === 0) {
  fail('[netlify.toml] found no NODE_VERSION pin');
}

const githubPins = [];
for (const file of collectYamlFiles('.github')) {
  readFileSync(file, 'utf-8')
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (/^\s*#/.test(line)) return;
      const match = line.match(/^\s*node-version:\s*(.+)$/);
      if (match) {
        githubPins.push({
          source: `${file}:${index + 1}`,
          version: extractYamlValue(match[1]),
        });
      }
    });
}

if (githubPins.length === 0) {
  fail('[.github] found no node-version pin');
}

const pins = [...netlifyPins, ...githubPins];
for (const pin of pins) {
  const newest = newestPinnedVersion(pin.version);
  if (!newest) {
    fail(
      `[${pin.source}] has unsupported Node pin "${pin.version}" (expected major, major.minor, or major.minor.patch)`
    );
  } else if (!semver.satisfies(newest, declared)) {
    fail(`[${pin.source}] pins Node "${pin.version}", whose newest release (${newest}) does not satisfy "${declared}"`);
  }
}

if (errors > 0) {
  console.error(`\n${errors} Node range error(s)`);
  process.exit(1);
}

console.log(`Node range OK: ${declared} (${checkedPackages} lockfile packages, ${pins.length} pins)`);
