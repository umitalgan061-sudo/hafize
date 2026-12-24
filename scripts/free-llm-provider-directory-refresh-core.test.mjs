import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFreeLlmDirectory,readBoundedResponse,serializeFreeLlmDirectory} from './free-llm-provider-directory-refresh-core.mjs';
const fixture=()=>({catalog_updated_at:'2026-12-23',generated_at:'2026-12-23',dashboard_url:'https://freellm.net/free-llm-api-status',summary:{total_providers:2,operational:1,degraded:1,offline:0,total_free_models:5},providers:[{provider:'Example',slug:'example',status:'Operational',free_models_count:3,max_context:32768,verified_protocols:['OpenAI Chat Completions'],tagline:'Example free tier',base_url:'https://example.com/v1',api_key_url:'https://example.com/keys'},{provider:'Another',slug:'another',status:'Degraded',free_models_count:2,max_context:8192,verified_protocols:['Native API'],tagline:'Another provider',base_url:'',api_key_url:''}]});
test('accepts fresh consistent snapshots',()=>assert.equal(validateFreeLlmDirectory(fixture(),{now:Date.parse('2026-12-24T00:00:00Z')}).summary.total_providers,2));
test('rejects stale/future snapshots, inconsistent counts, duplicate ids and unsafe urls',()=>{
 const stale=fixture();stale.catalog_updated_at='2026-01-01';assert.throws(()=>validateFreeLlmDirectory(stale,{now:Date.parse('2026-12-24T00:00:00Z')}),/FREE_LLM_DIRECTORY_STALE_OR_FUTURE/);
 const future=fixture();future.catalog_updated_at='2027-01-01';assert.throws(()=>validateFreeLlmDirectory(future,{now:Date.parse('2026-12-24T00:00:00Z')}),/FREE_LLM_DIRECTORY_STALE_OR_FUTURE/);
 const count=fixture();count.summary.total_free_models=88;assert.throws(()=>validateFreeLlmDirectory(count,{now:Date.parse('2026-12-24T00:00:00Z')}),/FREE_LLM_DIRECTORY_SUMMARY_MISMATCH/);
 const duplicate=fixture();duplicate.providers[1].slug='EXAMPLE';assert.throws(()=>validateFreeLlmDirectory(duplicate,{now:Date.parse('2026-12-24T00:00:00Z')}),/FREE_LLM_DIRECTORY_PROVIDER_INVALID/);
 const unsafe=fixture();unsafe.providers[0].base_url='http://127.0.0.1:8399/v1';assert.throws(()=>validateFreeLlmDirectory(unsafe,{now:Date.parse('2026-12-24T00:00:00Z')}),/FREE_LLM_DIRECTORY_URL_INVALID/);
});
test('bounds upstream responses and writes deterministic data module',async()=>{
 const body='{"ok":true}';assert.equal(await readBoundedResponse(new Response(body)),body);
 await assert.rejects(readBoundedResponse(new Response('x',{status:500})),/FREE_LLM_DIRECTORY_FETCH_FAILED/);
 const output=serializeFreeLlmDirectory(fixture());assert.match(output,/FREE_LLM_PROVIDER_DIRECTORY_SNAPSHOT/);assert.doesNotMatch(output,/(?:sk-[A-Za-z0-9]{12,}|Bearer\s+[A-Za-z0-9._-]+)/i);
});
