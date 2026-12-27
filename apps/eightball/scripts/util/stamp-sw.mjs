import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Stamps the service-worker cache version from the built output itself:
// every dist file's path and contents, plus the worker source with its
// VERSION line normalized away. Hashing filenames alone misses changes
// that keep hashed names stable (worker logic, config, public files),
// which would leave the old cache namespace in place after a deploy.
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

function filesUnder(directory, prefix = '') {
    return readdirSync(directory, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((entry) => {
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.isDirectory()) return filesUnder(join(directory, entry.name), rel);
            return entry.isFile() ? [rel] : [];
        });
}

const hash = createHash('sha256');
for (const rel of filesUnder(dist)) {
    if (rel === 'sw.js') continue;
    hash.update(rel);
    hash.update('\0');
    hash.update(readFileSync(join(dist, rel)));
    hash.update('\0');
}

const swPath = join(dist, 'sw.js');
const sw = readFileSync(swPath, 'utf8');
hash.update(sw.replace(/const VERSION = '[^']*'/, "const VERSION = ''"));
const version = hash.digest('hex').slice(0, 10);

const stamped = sw.replace(/const VERSION = '[^']*'/, `const VERSION = 'eb-${version}'`);
writeFileSync(swPath, stamped);
