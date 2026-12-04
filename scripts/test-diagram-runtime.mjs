import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
const browserRuntime = readFileSync(new URL('../lib/headless-browser.ts', import.meta.url), 'utf8');

assert.match(dockerfile, /apt-get install[^\n]*chromium/, 'Production image must install Chromium for diagram rendering.');
assert.match(browserRuntime, /'\/usr\/bin\/chromium'/, 'Runtime must discover Debian Chromium.');
assert.match(browserRuntime, /'--no-sandbox'/, 'Containerized Chromium must use the supported sandbox mode.');
assert.match(browserRuntime, /'--disable-dev-shm-usage'/, 'Chromium must not depend on Render shared-memory capacity.');

console.log('diagram runtime contract: ok');
