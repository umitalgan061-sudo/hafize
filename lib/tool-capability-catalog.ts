/**
 * One place that says, for every tool Hafize has, what it does, what it needs,
 * what it costs, how its result is checked and what to use when it is missing.
 *
 * Three stages stay separate on purpose:
 *  - planned: the model asked for the tool (nothing has happened yet),
 *  - executed: the tool ran and reported success,
 *  - verified: the result carries its own evidence (read back, a cited source,
 *    a CI run). A tool that "ran" is never reported as verified on its word alone.
 */

export type ToolCost = 'none' | 'local_cpu' | 'storage_quota' | 'external_api' | 'model_quota' | 'github_api' | 'github_actions';
export type VerificationMethod = 'result_ok' | 'read_back' | 'source_cited' | 'ci_and_release' | 'user_device';
export type ToolState = 'available' | 'unavailable' | 'not_authorized' | 'approval_required';
export type ToolOutcomeStage = 'planned' | 'executed' | 'verified' | 'failed';

export interface ToolProfile {
  readonly cost: ToolCost;
  readonly verification: VerificationMethod;
  /** What a successful result must contain, in Turkish, for the model and the admin page. */
  readonly successCriteria: string;
  /** Tools to try when this one is unavailable. Names must exist in the runtime catalog. */
  readonly alternatives: readonly string[];
}

export interface ToolCapabilityDescriptor extends ToolProfile {
  readonly name: string;
  readonly kind: string;
  readonly permission: string;
  readonly actions: readonly string[];
  readonly parameters: readonly string[];
  readonly required: readonly string[];
  readonly timeoutMs: number;
  readonly state: ToolState;
  readonly errors: readonly string[];
}

/** Errors every tool can return from the runtime itself, before or around its own work. */
export const RUNTIME_TOOL_ERRORS = Object.freeze(['TOOL_NOT_AUTHORIZED', 'TOOL_UNAVAILABLE', 'TOOL_ABORTED', 'TOOL_TIMEOUT', 'INVALID_TOOL_ARGUMENTS']);

const KIND_PROFILES: Readonly<Record<string, ToolProfile>> = Object.freeze({
  diagnostic: { cost: 'none', verification: 'result_ok', successCriteria: 'Sunucunun o anki gerçek sayaçları döner.', alternatives: [] },
  delegation: { cost: 'model_quota', verification: 'result_ok', successCriteria: 'Uzmanın raporu döner; rapor kanıt değildir, iddiaları ayrıca doğrulanır.', alternatives: [] },
  connector: { cost: 'external_api', verification: 'source_cited', successCriteria: 'Bağlı hesaptan okunan öğe kaynağıyla döner.', alternatives: [] },
  repository: { cost: 'github_api', verification: 'source_cited', successCriteria: 'Depo, dal ve dosya yolu ile birlikte gerçek içerik döner.', alternatives: [] },
  skill: { cost: 'local_cpu', verification: 'result_ok', successCriteria: 'Skill kendi bildirdiği çıktıyı döner.', alternatives: [] },
  web: { cost: 'external_api', verification: 'source_cited', successCriteria: 'Sonuç, okunduğu adres veya kaynakla birlikte döner.', alternatives: [] },
  memory: { cost: 'storage_quota', verification: 'result_ok', successCriteria: 'Hafıza deposu işlemi onaylar.', alternatives: [] },
  research: { cost: 'model_quota', verification: 'source_cited', successCriteria: 'Bulgular kaynak adresleriyle döner.', alternatives: ['web_search', 'web_page_read'] },
  sandbox: { cost: 'local_cpu', verification: 'result_ok', successCriteria: 'Komut çıkış kodu ve çıktısı döner.', alternatives: [] },
  orchestrator: { cost: 'model_quota', verification: 'result_ok', successCriteria: 'Görev kaydı ve durumu döner.', alternatives: [] },
  media: { cost: 'model_quota', verification: 'result_ok', successCriteria: 'Üretilen veya incelenen görselin sonucu döner.', alternatives: [] },
  local: { cost: 'local_cpu', verification: 'result_ok', successCriteria: 'Çalışma klasörü içindeki gerçek sonuç döner.', alternatives: [] },
  action: { cost: 'none', verification: 'read_back', successCriteria: 'Geri alınan işlemin son durumu okunur.', alternatives: [] }
});

const OVERRIDES: Readonly<Record<string, Partial<ToolProfile>>> = Object.freeze({
  github_develop: { cost: 'github_actions', verification: 'ci_and_release', successCriteria: 'Commit SHA ve aynı SHA için CI sonucu döner; yayın ayrıca doğrulanır.', alternatives: ['github_inspect', 'github_read_file'] },
  github_release: { cost: 'github_actions', verification: 'ci_and_release', successCriteria: 'PR, merge SHA ve canlı sürüm kontrolü ayrı ayrı döner.', alternatives: ['github_inspect'] },
  github_development: { cost: 'github_actions', verification: 'ci_and_release', successCriteria: 'Geliştirme işinin dal, commit ve CI durumu döner.', alternatives: ['github_inspect'] },
  github_inspect: { alternatives: ['github_read_file'] },
  github_read_file: { alternatives: ['github_inspect'] },
  git_run: { verification: 'result_ok', successCriteria: 'git komutunun çıkış kodu ve çıktısı döner.', alternatives: ['github_inspect'] },
  fs_read: { cost: 'local_cpu', alternatives: ['workspace_files'] },
  memory_save: { verification: 'read_back', successCriteria: 'Kayıt kimliği döner; kayıt memory_search ile geri okunabilir.', alternatives: [] },
  memory_forget: { verification: 'read_back', successCriteria: 'Silinen kayıt aramada artık çıkmaz.', alternatives: [] },
  memory_search: { verification: 'source_cited', successCriteria: 'Eşleşen kayıtlar kimlikleriyle döner.', alternatives: [] },
  web_search: { alternatives: ['news_search', 'wikipedia_lookup'] },
  web_page_read: { alternatives: ['web_page_render'] },
  web_page_render: { alternatives: ['web_page_read'] },
  web_page_browse: { alternatives: ['web_page_render', 'web_page_read'] },
  news_search: { alternatives: ['web_search'] },
  wikipedia_lookup: { alternatives: ['web_search'] },
  weather_forecast: { alternatives: ['web_search'] },
  exchange_rates: { alternatives: ['web_search'] },
  test_run: { verification: 'result_ok', successCriteria: 'Test sayıları ve çıkış kodu döner.', alternatives: ['test_read_result'] },
  code_run: { alternatives: [] },
  shell_run: { alternatives: ['code_run'] },
  image_generate: { alternatives: ['diagram_render'] },
  qr_create: {cost:'local_cpu',verification:'result_ok',successCriteria:'GIF ve SVG QR kodu sunucuda üretilir, kullanıcının görsel deposuna kaydedilir; içerik verilen metnin UTF-8 baytlarıdır.',alternatives:[]},
  geo_compute: {cost:'local_cpu',verification:'result_ok',successCriteria:'Dönüşüm, mesafe ve alan sunucuda ağ çağrısı olmadan hesaplanır; desteklenmeyen veya ED50 koordinat sistemi açık hata kodu ile reddedilir.',alternatives:[]},
  artifact_create: {cost:'local_cpu',verification:'read_back',successCriteria:'Gerçek XLSX/DOCX/PPTX/PDF/CSV/MD/ICS/GeoJSON/KML baytları şifreli yerel depodan geri okunur, SHA-256 eşleşir; geçici indirme URL döner.',alternatives:[]},
  vision_analyze: { alternatives: [] },
  agent_delegate: { alternatives: ['expert_find'] },
  orchestrator_run: { alternatives: ['agent_delegate'] }
});

/** Merge the kind default with any per-tool override. Unknown kinds get the most cautious profile. */
export function toolProfile(name: string, kind: string): ToolProfile {
  const base = KIND_PROFILES[kind] ?? { cost: 'external_api', verification: 'result_ok', successCriteria: 'Araç kendi sonucunu döner.', alternatives: [] };
  return Object.freeze({ ...base, ...(OVERRIDES[name] ?? {}) });
}

interface CatalogSource {
  readonly name: string;
  readonly kind: string;
  readonly permission: string;
  readonly timeoutMs: number;
  readonly parameters: unknown;
  readonly state: ToolState;
}

function schemaParts(parameters: unknown): { parameters: string[]; required: string[]; actions: string[] } {
  const schema = parameters && typeof parameters === 'object' ? parameters as { properties?: Record<string, { enum?: unknown }>; required?: unknown } : {};
  const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const action = properties.action;
  return {
    parameters: Object.keys(properties),
    required: Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === 'string') : [],
    actions: action && Array.isArray(action.enum) ? action.enum.filter((item): item is string => typeof item === 'string') : []
  };
}

export function describeTools(sources: readonly CatalogSource[]): readonly ToolCapabilityDescriptor[] {
  return Object.freeze(sources.map(source => Object.freeze({
    name: source.name,
    kind: source.kind,
    permission: source.permission,
    timeoutMs: source.timeoutMs,
    state: source.state,
    ...schemaParts(source.parameters),
    ...toolProfile(source.name, source.kind),
    errors: RUNTIME_TOOL_ERRORS
  })));
}

/**
 * Short form for the model: only what changes its next step. Available tools are
 * listed by name with how their result is checked; missing ones with what to use instead.
 */
export function compactToolCatalog(descriptors: readonly ToolCapabilityDescriptor[]) {
  const available = new Set(descriptors.filter(item => item.state === 'available').map(item => item.name));
  return Object.freeze({
    available: descriptors.filter(item => item.state === 'available').map(item => ({ name: item.name, verification: item.verification, cost: item.cost })),
    missing: descriptors.filter(item => item.state !== 'available').map(item => ({
      name: item.name,
      state: item.state,
      useInstead: item.alternatives.filter(name => available.has(name))
    })),
    stages: 'planned ≠ executed ≠ verified'
  });
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/**
 * Where a finished tool call stands. Success alone is "executed"; "verified" needs
 * evidence inside the result itself: an explicit verified flag, a passed
 * verification block, or a source the result was read from.
 */
export function toolOutcomeStage(result: unknown): ToolOutcomeStage {
  const outer = record(result);
  if (!outer) return 'planned';
  if (outer.ok !== true) return 'failed';
  const value = record(outer.value);
  if (!value) return 'executed';
  if (value.verified === true) return 'verified';
  const verification = record(value.verification);
  if (verification && (verification.ok === true || verification.state === 'verified')) return 'verified';
  return 'executed';
}
