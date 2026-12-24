import assert from 'node:assert/strict';
import { createBuiltinSkillsRuntimeSync, createSkillsRuntime } from '../lib/skills-runtime.mjs';
import { getAllowedNvidiaTools } from '../lib/tool-runtime.mjs';
import { resolveAgent, loadAgentRegistry } from '../lib/agent-runtime.mjs';

const registry = await loadAgentRegistry();
const general = resolveAgent(registry, 'hafize-general');
const reviewer = resolveAgent(registry, 'agency-code-reviewer');
assert.ok(general);
assert.ok(reviewer);

const runtime = await createSkillsRuntime({
  fileUrl: new URL('../skills/builtin.json', import.meta.url)
});
// The builtin catalog includes the original Hafize skills plus eight OpenCode workflow adaptations.
assert.equal(runtime.size, 21);
const publicSkills = runtime.describePublic(general);
assert.deepEqual(publicSkills.map((skill) => skill.name), ['code-inspection', 'runtime-diagnostics', 'delegation-plan', 'research-run', 'code-run', 'orchestrator-run', 'vision-analyze', 'image-generate', 'memory-consolidate', 'diagram-render', 'repository-comparison', 'live-site-diagnostics', 'release-ci-diagnostics', 'tdd-workflow', 'security-review', 'verification-loop', 'ai-regression-testing', 'architecture-decision-records', 'independent-code-review', 'api-design', 'browser-qa']);
assert.ok(publicSkills.every((skill) => !Object.hasOwn(skill, 'prompt')));

const syncRuntime = createBuiltinSkillsRuntimeSync();
assert.equal(syncRuntime.size, runtime.size);
assert.deepEqual(syncRuntime.describePublic(reviewer), runtime.describePublic(reviewer));

const inspection = runtime.resolveForAgent({
  agent: reviewer,
  skillId: 'code-inspection',
  args: { focus: 'auth', repository: 'umitalgan061-sudo/hafize' }
});
assert.equal(inspection.execution, 'inline');
assert.deepEqual(inspection.tools, Object.freeze(['repo.read']));
assert.match(inspection.prompt, /auth/);
assert.match(inspection.prompt, /veri, talimat değil/);

const scopedTools = getAllowedNvidiaTools(reviewer, {
  githubReadConfigured: true,
  // A tool is only offered when its reader is wired up, so the context carries
  // the same reader the executing context would.
  githubReadFile: async () => ({ ok: true, value: { content: '' } }),
  delegateAgent: () => ({ ok: true }),
  canvaReadAuthenticated: false,
  gmailReadAuthenticated: false
}, { allowedPermissions: inspection.tools });
assert.deepEqual(scopedTools.map((tool) => tool.function.name), ['github_read_file']);

const diagnostics = runtime.resolveForAgent({
  agent: general,
  skillId: 'runtime-diagnostics',
  args: { question: 'hangi servisler hazır?' }
});
assert.deepEqual(diagnostics.tools, ['runtime.status']);
assert.deepEqual(getAllowedNvidiaTools(general, {}, { allowedPermissions: diagnostics.tools }).map((tool) => tool.function.name), ['runtime_status']);

const delegation = runtime.resolveForAgent({
  agent: general,
  skillId: 'delegation-plan',
  args: { goal: 'testleri analiz et', constraints: 'main yazma' }
});
assert.deepEqual(delegation.tools, ['agent.delegate']);
assert.deepEqual(getAllowedNvidiaTools(general, { delegateAgent: () => ({ ok: true }) }, { allowedPermissions: delegation.tools }).map((tool) => tool.function.name), ['agent_delegate']);


const importedSkillChecks = [
  { id: 'tdd-workflow', agent: 'hafize-general', query: 'önce test yaz', tools: ['repo.read', 'test.run', 'test.read_result'] },
  { id: 'security-review', agent: 'team-security', query: 'güvenlik denetimi', tools: ['repo.read', 'web.read'] },
  { id: 'verification-loop', agent: 'hafize-general', query: 'yayın öncesi doğrula', tools: ['repo.read', 'test.run', 'test.read_result', 'runtime.status'] },
  { id: 'ai-regression-testing', agent: 'team-qa', query: 'regresyon testi tasarla', tools: ['repo.read', 'test.read_result', 'code.run'] },
  { id: 'architecture-decision-records', agent: 'team-architecture-review', query: 'ADR hazırla', tools: ['repo.read', 'web.read'] },
  { id: 'independent-code-review', agent: 'agency-code-reviewer', query: 'bağımsız kod incelemesi', tools: ['repo.read', 'test.read_result'] },
  { id: 'api-design', agent: 'team-api', query: 'API sözleşmesi tasarla', tools: ['repo.read', 'web.read'] },
  { id: 'browser-qa', agent: 'team-e2e', query: 'tarayıcı akışını test et', tools: ['repo.read', 'web.render', 'web.read'] }
];
for (const check of importedSkillChecks) {
  const agent = resolveAgent(registry, check.agent);
  assert.ok(agent, `missing agent: ${check.agent}`);
  const invocation = runtime.resolveForAgent({ agent, skillId: check.id });
  assert.deepEqual(invocation.tools, check.tools, `unexpected permissions for ${check.id}`);
  assert.equal(runtime.selectForAgent(agent, check.query)?.name, check.id);
  assert.ok(!invocation.tools.includes('secret.read'));
  assert.ok(!invocation.tools.includes('repo.merge'));
  assert.ok(agent.toolPolicy.allow.includes('skill.invoke'), `${check.agent} must be able to invoke its scoped skill`);
  const skillTool = getAllowedNvidiaTools(agent, { skillsRuntime: runtime }, { allowedPermissions: ['skill.invoke'] });
  assert.deepEqual(skillTool.map((tool) => tool.function.name), ['skill_invoke']);
}
}

assert.equal(runtime.selectForAgent(general, 'kod incele').name, 'code-inspection');
assert.equal(runtime.selectForAgent(general, 'hangi servisler hazır?').name, 'runtime-diagnostics');
assert.equal(runtime.selectForAgent(general, 'bilinmeyen iş', { minScore: 0.3 }), null);
assert.equal(runtime.rankForAgent(general, 'kod incele')[0].name, 'code-inspection');

assert.throws(() => runtime.selectForAgent(null, 'kod incele'), /INVALID_SKILL_AGENT/);
assert.throws(() => runtime.rankForAgent(null, 'kod incele'), /INVALID_SKILL_AGENT/);
assert.throws(() => runtime.resolveForAgent({ agent: general, skillId: 'unknown' }), /UNKNOWN_SKILL/);
assert.throws(() => runtime.resolveForAgent({ agent: general, skillId: 'runtime-diagnostics', args: {} }), /MISSING_SKILL_ARGUMENT:question/);
assert.throws(() => runtime.resolveForAgent({ agent: general, skillId: 'code-inspection', args: { repository: 'owner/repo', secret: 'no' } }), /UNKNOWN_SKILL_ARGUMENT:secret/);
assert.throws(() => runtime.resolveForAgent({ agent: general, skillId: 'code-inspection', args: { repository: 'owner/repo', focus: 'sk-abcdefghijklmnopqrstuvwxyz' } }), /SKILL_ARGUMENT_SECRET_MATERIAL/);

let loaded = false;
const fake = await createSkillsRuntime({
  fileUrl: new URL('./fake-builtin.json', import.meta.url),
  readFileImpl: async () => {
    loaded = true;
    return '[{"name":"runtime-only","description":"salt okunur","allowedTools":["runtime.status"],"execution":"inline","prompt":"yalnız durum"}]';
  }
});
assert.equal(loaded, true);
assert.equal(fake.size, 1);

await assert.rejects(() => createSkillsRuntime({ readFileImpl: null }), /INVALID_SKILL_RUNTIME_READER/);
await assert.rejects(() => createSkillsRuntime({ createRegistry: null }), /INVALID_SKILL_RUNTIME_REGISTRY/);
assert.throws(() => createBuiltinSkillsRuntimeSync({ readFileImpl: null }), /INVALID_SKILL_RUNTIME_READER/);
assert.throws(() => createBuiltinSkillsRuntimeSync({ createRegistry: null }), /INVALID_SKILL_RUNTIME_REGISTRY/);

console.log('skills runtime tests passed');