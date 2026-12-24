import {FREE_LLM_PROVIDER_DIRECTORY_SNAPSHOT as snapshot} from './free-llm-provider-directory-data.ts';
export const FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS=14*24*60*60_000;
const DIRECT_ADAPTERS:Readonly<Record<string,string>>=Object.freeze({'nvidia-nim':'nvidia','openrouter':'openrouter','groq':'groq'});
const FALLBACK_ADAPTERS:Readonly<Record<string,string>>=Object.freeze({
 'modelscope':'modelscope','opencode':'opencode-zen','kilo-code':'kilo-code','llm7-io':'llm7','ovhcloud-ai-endpoints':'ovhcloud',
 'agnes-ai':'agnes-ai','gonka-broker':'gonka-broker','z-ai-zhipu-ai':'z-ai','chutes-ai':'chutes-ai','glhf-chat':'glhf-chat',
 'siliconflow':'siliconflow','ollama-cloud':'ollama-cloud','google-gemini':'google-gemini'
});
const NON_PUBLIC_API=new Set(['perch-ai','cline']);
const CREDIT_OR_PROMOTION=new Set(['mistral-ai','grok-(xai)']);
export function getFreeLlmProviderDirectoryStatus(now=Date.now()){
 const updatedAt=Date.parse(snapshot.catalog_updated_at+'T00:00:00.000Z'),age=Number.isFinite(updatedAt)?now-updatedAt:Number.NaN;
 const freshness:'fresh'|'stale'|'invalid'=!Number.isFinite(age)||age<0?'invalid':age<=FREE_LLM_PROVIDER_DIRECTORY_MAX_AGE_MS?'fresh':'stale';
 const providers=snapshot.providers.map(provider=>{
  const direct=DIRECT_ADAPTERS[provider.slug],fallback=FALLBACK_ADAPTERS[provider.slug];
  const integration=direct?'existing-provider':fallback?'free-fallback-adapter':NON_PUBLIC_API.has(provider.slug)?'no-public-free-api':CREDIT_OR_PROMOTION.has(provider.slug)?'credits-or-promotion':'metadata-only';
  return Object.freeze({slug:provider.slug,name:provider.provider,status:provider.status,freeModelsCount:provider.free_models_count,maxContext:provider.max_context,verifiedProtocols:[...provider.verified_protocols],integration,adapterId:direct??fallback??null});
 });
 return Object.freeze({source:'open-free-llm-api/awesome-freellm-apis/status.json',catalogUpdatedAt:snapshot.catalog_updated_at,generatedAt:snapshot.generated_at,dashboardUrl:snapshot.dashboard_url,freshness,ageDays:Number.isFinite(age)?Math.floor(age/86_400_000):null,summary:Object.freeze({...snapshot.summary}),integratedProviders:providers.filter(p=>p.integration==='existing-provider'||p.integration==='free-fallback-adapter').length,metadataOnlyProviders:providers.filter(p=>p.integration==='metadata-only').length,providers:Object.freeze(providers)});
}
