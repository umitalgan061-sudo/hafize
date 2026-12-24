import {describe,expect,it,vi} from 'vitest';
import {createOpenCodeGatewayProvider,OPENCODE_GATEWAY_LIMITS} from './opencode-gateway-provider.ts';

const payload={model:'deepseek-v4.1-flash',messages:[{role:'system',content:'Türkçe cevap ver.'},{role:'user',content:'Merhaba'}],stream:false,max_tokens:96};

describe('OpenCode Go / Zen gateway adapter',()=>{
 it('routes chat-completions, Responses, Anthropic Messages and Google native requests',async()=>{
  const calls:Array<{url:string;init:RequestInit}>=[];
  const fetchImpl=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
   const value={url:String(url),init:init??{}};
   calls.push(value);
   if(value.url.endsWith('/models'))return Response.json({data:[{id:'deepseek-v4.1-flash'}]});
   if(value.url.endsWith('/responses'))return Response.json({id:'resp-1',status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Responses yanıtı'}]}],usage:{input_tokens:11,output_tokens:7}});
   if(value.url.endsWith('/messages'))return Response.json({id:'msg-1',content:[{type:'text',text:'Messages yanıtı'}],stop_reason:'end_turn',usage:{input_tokens:5,output_tokens:6}});
   if(value.url.includes(':generateContent'))return Response.json({responseId:'gem-1',candidates:[{content:{parts:[{text:'Gemini yanıtı'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:3,candidatesTokenCount:4}});
   return Response.json({id:'chat-1',model:'deepseek-v4.1-flash',choices:[{message:{role:'assistant',content:'Chat yanıtı'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}});
  });
  const provider=createOpenCodeGatewayProvider({vendor:'go',apiKey:'go-secret',fetchImpl});
  expect(await provider.models()).toEqual(['deepseek-v4.1-flash']);
  const chat=await provider.complete(payload);
  const responses=await provider.complete({...payload,model:'openai/gpt-6-luna'});
  const messages=await provider.complete({...payload,model:'anthropic/claude-sonnet-5'});
  const google=await provider.complete({...payload,model:'google/gemini-4-argon'});
  expect(chat.choices[0].message.content).toBe('Chat yanıtı');
  expect(responses.choices[0].message.content).toBe('Responses yanıtı');
  expect(responses.usage).toEqual({prompt_tokens:11,completion_tokens:7,total_tokens:18});
  expect(messages.choices[0].message.content).toBe('Messages yanıtı');
  expect(google.choices[0].message.content).toBe('Gemini yanıtı');
  expect(google.usage).toEqual({prompt_tokens:3,completion_tokens:4,total_tokens:7});
  expect(calls.map(call=>call.url)).toEqual([
   'https://opencode.ai/zen/go/v1/models',
   'https://opencode.ai/zen/go/v1/chat/completions',
   'https://opencode.ai/zen/go/v1/responses',
   'https://opencode.ai/zen/go/v1/messages',
   'https://opencode.ai/inference/go/v1/models/google/gemini-4-argon:generateContent'
  ]);
  const auth=new Headers(calls[3].init.headers);
  expect(auth.get('x-api-key')).toBe('go-secret');
  expect(auth.get('anthropic-version')).toBe('2023-06-01');
  expect(new Headers(calls[4].init.headers).get('x-goog-api-key')).toBe('go-secret');
  const sessions=calls.map(call=>new Headers(call.init.headers).get('x-opencode-session'));
  expect(new Set(sessions).size).toBe(1);
  expect(sessions[0]).toMatch(/^hafize-/);
  const clients=calls.map(call=>new Headers(call.init.headers).get('x-opencode-client'));
  const requestIds=calls.map(call=>new Headers(call.init.headers).get('x-opencode-request'));
  expect(new Set(clients)).toEqual(new Set(['hafize']));
  expect(new Set(requestIds).size).toBe(calls.length);
  expect(JSON.parse(String(calls[3].init.body))).toMatchObject({model:'anthropic/claude-sonnet-5',max_tokens:96,system:'Türkçe cevap ver.'});
  expect(JSON.parse(String(calls[4].init.body))).toMatchObject({generationConfig:{maxOutputTokens:96},systemInstruction:{parts:[{text:'Türkçe cevap ver.'}]}});
 });
 it('routes Go-specific MiniMax/Qwen models to Messages but leaves the Zen MiniMax route on chat-completions',async()=>{
  const seen:string[]=[];
  const response=async(url:RequestInfo|URL)=>{seen.push(String(url));return Response.json({content:[{type:'text',text:'ok'}],stop_reason:'end_turn'});};
  const go=createOpenCodeGatewayProvider({vendor:'go',apiKey:'key',fetchImpl:response as typeof fetch});
  const zen=createOpenCodeGatewayProvider({vendor:'zen',apiKey:'key',fetchImpl:async(url,init)=>{seen.push(String(url));return Response.json({choices:[{message:{role:'assistant',content:'ok'},finish_reason:'stop'}]});}});
  await go.complete({...payload,model:'minimax/minimax-m2.7'});
  await go.complete({...payload,model:'qwen/qwen3.6-plus'});
  await zen.complete({...payload,model:'minimax/minimax-m2.7'});
  expect(seen).toEqual([
   'https://opencode.ai/zen/go/v1/messages',
   'https://opencode.ai/zen/go/v1/messages',
   'https://opencode.ai/zen/v1/chat/completions'
  ]);
 });
 it('hides Zen third-party free-tier models but retains Go model IDs',async()=>{
  const listing=Response.json({data:[
   {id:'deepseek-v4.1-flash'},{id:'qwen3.6-plus-free'},{id:'big-pickle'},{id:'claude-haiku-5-5'}
  ]});
  const zen=createOpenCodeGatewayProvider({vendor:'zen',apiKey:'zen-secret',fetchImpl:async()=>listing.clone()});
  expect(await zen.models()).toEqual(['deepseek-v4.1-flash','claude-haiku-5-5']);
  const go=createOpenCodeGatewayProvider({vendor:'go',apiKey:'go-secret',fetchImpl:async()=>listing.clone()});
  expect(await go.models()).toEqual(['deepseek-v4.1-flash','qwen3.6-plus-free','big-pickle','claude-haiku-5-5']);
 });
 it('caches successful model discovery',async()=>{
  const fetchImpl=vi.fn(async()=>Response.json({data:[{id:'model-a'}]}));
  const provider=createOpenCodeGatewayProvider({vendor:'go',apiKey:'secret',fetchImpl});
  expect(await provider.models()).toEqual(['model-a']);
  expect(await provider.models()).toEqual(['model-a']);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
 });
 it('rejects streaming, tools, non-text messages and unsafe model IDs',async()=>{
  const provider=createOpenCodeGatewayProvider({vendor:'go',apiKey:'secret',fetchImpl:async()=>Response.json({})});
  await expect(provider.complete({...payload,stream:true})).rejects.toThrow('INVALID_OPENCODE_REQUEST:stream');
  await expect(provider.complete({...payload,tools:[]})).rejects.toThrow('INVALID_OPENCODE_REQUEST:payload.field');
  await expect(provider.complete({...payload,messages:[{role:'user',content:[{type:'image_url'}]}]})).rejects.toThrow('INVALID_OPENCODE_REQUEST:messages.content');
  await expect(provider.complete({...payload,model:'../escape'})).rejects.toThrow('INVALID_OPENCODE_REQUEST:model');
  expect(OPENCODE_GATEWAY_LIMITS.maxResponseBytes).toBe(2*1024*1024);
 });
 it('maps authentication, billing and rate-limit responses without exposing provider bodies',async()=>{
  for(const [status,code] of [[401,'OPENCODE_GO_AUTH_REJECTED'],[402,'OPENCODE_GO_PAYMENT_REQUIRED'],[429,'OPENCODE_GO_RATE_LIMITED']] as const){
   const provider=createOpenCodeGatewayProvider({vendor:'go',apiKey:'secret',fetchImpl:async()=>new Response('upstream secret body',{status})});
   await expect(provider.complete(payload)).rejects.toThrow(code);
  }
 });
 it('rejects invalid credentials at construction',()=>{
  expect(()=>createOpenCodeGatewayProvider({vendor:'go',apiKey:'\r\n'})).toThrow('INVALID_OPENCODE_PROVIDER:apiKey');
 });
});
