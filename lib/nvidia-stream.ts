import {argumentLimit} from './tool-call-boundary.ts';
// Reads one OpenAI-compatible streamed chat completion, forwarding answer text as it arrives
// and reassembling tool calls that the upstream sends in fragments.
export interface StreamedToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}
export interface StreamRoundResult {
  readonly content: string;
  readonly toolCalls: readonly StreamedToolCall[];
  readonly finishReason: string | null;
  readonly error: unknown;
  /** Token usage, when the upstream reports it (stream_options.include_usage). */
  readonly usage?: { readonly prompt_tokens?: number; readonly completion_tokens?: number };
}

const MAX_LINE_CHARS = 512 * 1024;
const MAX_TOOL_CALLS=16;
const MAX_TOOL_ARGUMENTS=128*1024;
const MAX_RESPONSE_CHARS=256*1024;
const TOOL_MARKUP = '<tool_call';

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/** Removes reasoning blocks (`<think>...</think>`) some models put in the answer text. A closing tag
 * with no opener means everything before it was reasoning; an opener that never closes hides the rest. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').replace(/<think>[\s\S]*$/i, '').replace(/^\s+/, '');
}

// Case-insensitive search that keeps string positions (toLowerCase can change the length of
// Turkish text such as "İ", which would shift every index after it).
const findTag = (text: string, tag: RegExp): number => text.search(tag);
const OPEN_TAG = /<think>/i;
const CLOSE_TAG = /<\/think>/i;

/** Length of the longest end of `text` that could be the start of one of `markers`. */
function partialMarker(text: string, markers: readonly string[]): number {
  for (let size = Math.min(Math.max(...markers.map((m) => m.length)) - 1, text.length); size > 0; size -= 1) {
    const tail = text.slice(-size).toLowerCase();
    if (markers.some((marker) => marker.startsWith(tail))) return size;
  }
  return 0;
}

/**
 * Some models occasionally write a tool call as text (`<tool_call><function=name>...`) instead of
 * using the structured field. The gate forwards normal text but never lets that markup reach the
 * user, including when the marker is split across stream chunks. Reasoning blocks (`<think>`) are
 * never forwarded either.
 *
 * With `holdNarrationChars`, the first part of a round is held back until the round ends or the
 * text grows past that size. A round that ends in a tool call is the model narrating its own plan
 * ("I will call memory_save now"), not an answer, so `finish(true)` drops it instead of showing it.
 */
export function createToolMarkupGate(emit: (text: string) => void, { holdNarrationChars = 0 }: { readonly holdNarrationChars?: number } = {}) {
  let held = '';
  let blocked = false;
  let started = false;
  let thinkBuffer = '';
  let inThink = false;
  // Text held back while it may still turn out to be narration before a tool call.
  let pending = '';
  let released = holdNarrationChars <= 0;
  // Leading whitespace (models often send a blank preamble before a tool call) is never emitted.
  const write = (text: string): void => {
    const output = started ? text : text.replace(/^\s+/, '');
    if (!output) return;
    started = true;
    emit(output);
  };
  const visible = (text: string): void => {
    if (released) { write(text.replace(/<\/think>/gi, '')); return; }
    pending += text;
    // A closing tag with no opener: everything before it was reasoning.
    for (let close = findTag(pending, CLOSE_TAG); close !== -1; close = findTag(pending, CLOSE_TAG)) pending = pending.slice(close + THINK_CLOSE.length);
    if (pending.trim().length > holdNarrationChars) { released = true; const out = pending; pending = ''; write(out); }
  };
  const markup = (delta: string): void => {
    if (blocked || !delta) return;
    held += delta;
    const index = held.indexOf(TOOL_MARKUP);
    if (index !== -1) {
      if (held.slice(0, index).trim()) visible(held.slice(0, index).trimEnd());
      held = '';
      blocked = true;
      return;
    }
    let keep = partialMarker(held, [TOOL_MARKUP, THINK_CLOSE]);
    // Trailing whitespace is held too, so a cut-off answer does not end in blank lines.
    while (keep < held.length && /\s/.test(held[held.length - keep - 1])) keep += 1;
    const ready = held.slice(0, held.length - keep);
    if (ready) visible(ready);
    held = held.slice(held.length - keep);
  };
  const think = (delta: string): void => {
    thinkBuffer += delta;
    for (;;) {
      if (inThink) {
        const close = findTag(thinkBuffer, CLOSE_TAG);
        if (close === -1) { thinkBuffer = thinkBuffer.slice(thinkBuffer.length - partialMarker(thinkBuffer, [THINK_CLOSE])); return; }
        thinkBuffer = thinkBuffer.slice(close + THINK_CLOSE.length).replace(/^\s+/, '');
        inThink = false;
        continue;
      }
      const open = findTag(thinkBuffer, OPEN_TAG);
      if (open !== -1) { markup(thinkBuffer.slice(0, open)); thinkBuffer = thinkBuffer.slice(open + THINK_OPEN.length); inThink = true; continue; }
      const keep = partialMarker(thinkBuffer, [THINK_OPEN]);
      markup(thinkBuffer.slice(0, thinkBuffer.length - keep));
      thinkBuffer = thinkBuffer.slice(thinkBuffer.length - keep);
      return;
    }
  };
  const finish = (endedWithToolCall: boolean): void => {
    if (!inThink && thinkBuffer) markup(thinkBuffer);
    thinkBuffer = '';
    if (!blocked && held) visible(held);
    held = '';
    if (!released) {
      released = true;
      const out = pending; pending = '';
      if (!endedWithToolCall && !blocked) write(out);
    }
  };
  return {
    push(delta: string): void { if (!blocked && delta) think(delta); },
    /** Ends the round and shows held text; same as finish(false). */
    flush(): void { finish(false); },
    /** Ends the round. When it ended in a tool call, held narration is dropped. */
    finish,
    get blocked(): boolean { return blocked; }
  };
}

function coerceParameter(raw: string): unknown {
  const value = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (/^(\[|\{)/.test(value)) { try { return JSON.parse(value); } catch {} }
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

/** Extracts text-written tool calls and returns the remaining prose. */
export function parseTextualToolCalls(content: string): { readonly toolCalls: StreamedToolCall[]; readonly text: string } {
  const toolCalls: StreamedToolCall[] = [];
  const blocks = /<tool_call>\s*<function=([\w.-]+)>([\s\S]*?)<\/function>\s*<\/tool_call>/g;
  let match: RegExpExecArray | null;
  while ((match = blocks.exec(content)) && toolCalls.length < 8) {
    // Text markup is not a reliable representation of a source mutation.
    // Preserve compatibility for read tools only. The structured editor can
    // recover a stalled GitHub task without guessing source arguments.
    if(!['github_read_file','github_inspect','runtime_status','project_health','web_search','web_page_read','web_page_render','news_search','wikipedia_lookup','weather_forecast','exchange_rates'].includes(match[1]))continue;
    const args: Record<string, unknown> = Object.create(null);
    let valid=true;
    const body=match[2];
    const parameters=[...body.matchAll(/<parameter=([\w.-]+)>([\s\S]*?)<\/parameter>/g)];
    if(body.replace(/<parameter=([\w.-]+)>([\s\S]*?)<\/parameter>/g,'').trim())continue;
    for(const p of parameters){
      if(Object.hasOwn(args,p[1])||['__proto__','prototype','constructor'].includes(p[1])){valid=false;break;}
      args[p[1]]=coerceParameter(p[2]);
    }
    const serialized=JSON.stringify(args);
    if(valid&&serialized.length<=argumentLimit(match[1]))toolCalls.push({id:`text_call_${toolCalls.length}`,name:match[1],arguments:serialized});
  }
  return { toolCalls, text: stripToolMarkup(content) };
}

export function stripToolMarkup(content: string): string {
  const visible = stripThinking(content);
  const index = visible.indexOf(TOOL_MARKUP);
  return (index === -1 ? visible : visible.slice(0, index)).trim();
}

export async function readNvidiaStream(
  body: AsyncIterable<Uint8Array | string>,
  onContent: (delta: string) => void
): Promise<StreamRoundResult> {
  const decoder = new TextDecoder();
  const calls: { id: string; name: string; arguments: string }[] = [];
  let buffer = '';
  let content = '';
  let finishReason: string | null = null;
  let error: unknown = null;
  let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null;
  let done = false;
  let malformed=false;
  let sawToolFragments=false;
  let lastIndex=0;

  const handleLine = (line: string): void => {
    if(done||!line.startsWith('data:'))return;
    if(line.length>MAX_LINE_CHARS){malformed=true;return;}
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') { done = true; return; }
    let payload: Record<string, any>;
    try { payload = JSON.parse(data); } catch { malformed=true;return; }
    if (payload?.error) { error = payload.error; return; }
    if (payload?.usage && typeof payload.usage === 'object') usage = payload.usage;
    const choice = Array.isArray(payload?.choices) ? payload.choices[0] : null;
    if (!choice) return;
    const delta = choice.delta || {};
    if (typeof delta.content === 'string' && delta.content) {
      if(content.length+delta.content.length>MAX_RESPONSE_CHARS){malformed=true;return;}
      content += delta.content;
      onContent(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      sawToolFragments=true;
      if(delta.tool_calls.length>MAX_TOOL_CALLS){malformed=true;return;}
      for(const fragment of delta.tool_calls){
        if(!fragment||typeof fragment!=='object'){malformed=true;continue;}
        const index=fragment.index==null?lastIndex:fragment.index;
        if(!Number.isInteger(index)||index<0||index>=MAX_TOOL_CALLS){malformed=true;continue;}
        lastIndex=index;
        const slot=calls[index] ||= {id:'',name:'',arguments:''};
        if(typeof fragment.id==='string'&&fragment.id){
          if(fragment.id.length>200||(slot.id&&slot.id!==fragment.id))malformed=true;
          else slot.id=fragment.id;
        }
        if(typeof fragment.function?.name==='string'&&fragment.function.name){
          if(fragment.function.name.length>120||(slot.name&&slot.name!==fragment.function.name))malformed=true;
          else slot.name=fragment.function.name;
        }
        if(fragment.function?.arguments!=null){
          if(typeof fragment.function.arguments!=='string'||slot.arguments.length+fragment.function.arguments.length>MAX_TOOL_ARGUMENTS)malformed=true;
          else slot.arguments+=fragment.function.arguments;
        }
      }
    }
    if (typeof choice.finish_reason === 'string' && choice.finish_reason) finishReason = choice.finish_reason;
  };

  for await (const chunk of body) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      handleLine(buffer.slice(0, newline).replace(/\r$/, ''));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
    if(buffer.length>MAX_LINE_CHARS){malformed=true;break;}
    if (done) break;
  }
  if(!done&&!malformed){buffer+=decoder.decode();if(buffer)handleLine(buffer.replace(/\r$/,''));}

  const toolCalls:StreamedToolCall[]=[];
  const ids=new Set<string>();
  if(sawToolFragments){
    if(!done&&!['tool_calls','stop','end_turn'].includes(finishReason??''))malformed=true;
    if(finishReason&&!['tool_calls','stop','end_turn'].includes(finishReason))malformed=true;
    for(let index=0;index<calls.length;index++){
      const call=calls[index];
      if(!call||!call.name||call.arguments.length>argumentLimit(call.name)){malformed=true;continue;}
      const id=call.id||`call_${index}`;
      if(ids.has(id)){malformed=true;continue;}ids.add(id);
      try{
        const args=JSON.parse(call.arguments||'{}');
        if(!args||typeof args!=='object'||Array.isArray(args))throw Error('shape');
      }catch{malformed=true;continue;}
      toolCalls.push({id,name:call.name,arguments:call.arguments||'{}'});
    }
  }
  if(malformed)error=error??{code:'INVALID_MODEL_STREAM'};
  return {content,toolCalls:error?[]:toolCalls,finishReason,error,...(usage?{usage}:{})};
}
