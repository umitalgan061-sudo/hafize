import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/typed/app-shell.ts', import.meta.url), 'utf8');
const admission = source.slice(source.indexOf("activeAgentCheckpoint=!imageTurn"), source.indexOf('streamState.begin()'));

assert.ok(admission.includes("activeAgentCheckpoint=!imageTurn"), 'Agent turn id must remain available for server confirmation.');
assert.ok(!admission.includes('row.agentCheckpoint='), 'A client-created turn id must not create a durable checkpoint before server confirmation.');
assert.match(source, /event\.payload\?\.id===activeAgentCheckpoint[\s\S]{0,180}row\.agentCheckpoint=activeAgentCheckpoint/, 'A server checkpoint event must admit durable recovery tracking.');
assert.match(source, /confirmedCheckpoint\?agentStreamFailure\(error,true\)/, 'Only a confirmed checkpoint may use GitHub recovery failure text.');

console.log('agent checkpoint admission: ok');
