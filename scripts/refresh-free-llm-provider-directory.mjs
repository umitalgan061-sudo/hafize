import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {FREE_LLM_DIRECTORY_SOURCE_URL,validateFreeLlmDirectory,readBoundedResponse,serializeFreeLlmDirectory} from './free-llm-provider-directory-refresh-core.mjs';
const target=resolve(dirname(fileURLToPath(import.meta.url)),'../lib/free-llm-provider-directory-data.ts');
const response=await fetch(FREE_LLM_DIRECTORY_SOURCE_URL,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12_000)});
const raw=await readBoundedResponse(response);
let payload;try{payload=JSON.parse(raw);}catch{throw new Error('FREE_LLM_DIRECTORY_JSON_INVALID');}
validateFreeLlmDirectory(payload);
const output=serializeFreeLlmDirectory(payload);
let current='';try{current=await readFile(target,'utf8');}catch{}
if(current===output)console.log('FreeLLM provider directory is already current.');
else{await writeFile(target,output,'utf8');console.log('Refreshed FreeLLM metadata:',payload.catalog_updated_at,payload.summary.total_providers,'providers,',payload.summary.total_free_models,'advertised free models.');}
