// Validate that package.json's engines.node range is accepted by every
// non-platform-specific package in pnpm-lock.yaml and intersects every Node
// version pinned in netlify.toml and .github/.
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

    const header = line.match(/^ {2}(.+):\s*$/);
    if (header) {
      flush();
      const name = header[1].trim().replace(/^['"]|['"]$/g, '');
      current = { name, node: null, platformSpecific: false };
      continue;
    }
    if (!current) continue;

    // Platform-specific packages are optional native bindings, not universal constraints.
    if (/^ {4}(?:os|cpu|libc):/.test(line)) {
      current.platformSpecific = true;
      continue;
    }

    const engines = line.match(/^ {4}engines:\s*\{([^}]*)\}/);
    if (engines) {
      const node = engines[1].match(/(?:^|,)\s*node:\s*(?:'([^']*)'|"([^"]*)"|([^,}]+))/);
      if (node) current.node = (node[1] ?? node[2] ?? node[3]).trim();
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

const packages = parseLockfilePackages(readFileSync('pnpm-lock.yaml', 'utf-8'));
let checkedPackages = 0;
let sawAstro = false;

for (const entry of packages) {
  if (entry.platformSpecific || entry.node === null) continue;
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
  if (!isValidRange(pin.version)) {
    fail(`[${pin.source}] has invalid Node pin "${pin.version}"`);
  } else if (!semver.intersects(declared, pin.version)) {
    fail(`[${pin.source}] pins Node "${pin.version}", which does not intersect "${declared}"`);
  }
}

if (errors > 0) {
  console.error(`\n${errors} Node range error(s)`);
  process.exit(1);
}

console.log(`Node range OK: ${declared} (${checkedPackages} lockfile packages, ${pins.length} pins)`);
