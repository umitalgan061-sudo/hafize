import { describe, expect, it } from 'vitest';
import { createToolMarkupGate, parseTextualToolCalls, readNvidiaStream, stripThinking, stripToolMarkup } from './nvidia-stream.ts';

const sse = (...events: unknown[]) => events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join('');
async function* chunks(text: string, size = 7) {
  const bytes = new TextEncoder().encode(text);
  for (let i = 0; i < bytes.length; i += size) yield bytes.slice(i, i + size);
}

describe('readNvidiaStream', () => {
  it('forwards answer text as it arrives, across arbitrary chunk boundaries', async () => {
    const seen: string[] = [];
    const text = sse(
      { choices: [{ delta: { reasoning_content: 'düşünüyor' } }] },
      { choices: [{ delta: { content: 'Merhaba, ' } }] },
      { choices: [{ delta: { content: 'ben Hafize. Çğüşıö' }, finish_reason: 'stop' }] },
      '[DONE]'
    );
    const result = await readNvidiaStream(chunks(text, 5), (delta) => seen.push(delta));
    expect(seen.join('')).toBe('Merhaba, ben Hafize. Çğüşıö');
    expect(result).toEqual({ content: 'Merhaba, ben Hafize. Çğüşıö', toolCalls: [], finishReason: 'stop', error: null });
  });

  it('reassembles tool calls sent in fragments', async () => {
    const text = sse(
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_a', type: 'function', function: { name: 'web_search', arguments: '' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"query":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"Ankara"}' } }, { index: 1, id: 'call_b', function: { name: 'news_search', arguments: '{}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      '[DONE]'
    );
    const result = await readNvidiaStream(chunks(text), () => {});
    expect(result.toolCalls).toEqual([
      { id: 'call_a', name: 'web_search', arguments: '{"query":"Ankara"}' },
      { id: 'call_b', name: 'news_search', arguments: '{}' }
    ]);
    expect(result.finishReason).toBe('tool_calls');
  });

  it('never lets text-written tool calls reach the user, even when the marker is split', () => {
    const out: string[] = [];
    const gate = createToolMarkupGate((text) => out.push(text));
    for (const piece of ['Kontrol ', 'edeyim.\n\n<to', 'ol_ca', 'll>\n<function=web_search>', '...']) gate.push(piece);
    gate.flush();
    expect(out.join('')).toBe('Kontrol edeyim.');
    expect(gate.blocked).toBe(true);

    const blank: string[] = [];
    const quiet = createToolMarkupGate((text) => blank.push(text));
    for (const piece of ['\n\n', '  \n', 'Merhaba']) quiet.push(piece);
    quiet.flush();
    expect(blank.join('')).toBe('Merhaba');
    const silent: string[] = [];
    const only = createToolMarkupGate((text) => silent.push(text));
    only.push('\n\n');
    only.flush();
    expect(silent).toEqual([]);

    const plain: string[] = [];
    const open = createToolMarkupGate((text) => plain.push(text));
    for (const piece of ['a < b ve ', '<t', 'abela> etiketi']) open.push(piece);
    open.flush();
    expect(plain.join('')).toBe('a < b ve <tabela> etiketi');
  });

  it('never shows reasoning blocks, even split across chunks or without an opening tag', () => {
    const out: string[] = [];
    const gate = createToolMarkupGate((text) => out.push(text));
    for (const piece of ['<thi', 'nk>Kullanıcı not istiyor, memory_save çağırmalıyım.</th', 'ink>\n\nNotunu kaydettim.']) gate.push(piece);
    gate.flush();
    expect(out.join('')).toBe('Notunu kaydettim.');

    const orphan: string[] = [];
    const held = createToolMarkupGate((text) => orphan.push(text), { holdNarrationChars: 600 });
    for (const piece of ['Plan: önce ara, sonra kaydet.', '</think>', 'İstanbul için yarın 12°C.']) held.push(piece);
    held.finish(false);
    expect(orphan.join('')).toBe('İstanbul için yarın 12°C.');

    const open: string[] = [];
    const unclosed = createToolMarkupGate((text) => open.push(text));
    for (const piece of ['Cevap: 4.', '<THINK>iç not']) unclosed.push(piece);
    unclosed.flush();
    expect(open.join('')).toBe('Cevap: 4.');
    expect(stripThinking('<think>a</think> b')).toBe('b');
    expect(stripToolMarkup('<think>memory_search ile bakayım</think>Buldum.')).toBe('Buldum.');
    // Turkish capitals change length when lower-cased; positions must not shift.
    expect(stripThinking('İİİ<think>x</think>İ')).toBe('İİİİ');
  });

  it('drops the model\'s own plan when the round ends in a tool call, and shows real answers', () => {
    const plan: string[] = [];
    const tool = createToolMarkupGate((text) => plan.push(text), { holdNarrationChars: 600 });
    for (const piece of ['Önce memory_save aracıyla ', 'notu kaydedeceğim, ardından memory_search ile doğrulayacağım.']) tool.push(piece);
    tool.finish(true);
    expect(plan).toEqual([]);

    const textual: string[] = [];
    const written = createToolMarkupGate((text) => textual.push(text), { holdNarrationChars: 600 });
    for (const piece of ['Kontrol ', 'edeyim.\n\n<tool_call>', '<function=web_search>']) written.push(piece);
    written.finish(false);
    expect(textual).toEqual([]);

    const answer: string[] = [];
    const final = createToolMarkupGate((text) => answer.push(text), { holdNarrationChars: 600 });
    final.push('Notunu kaydettim ve aramayla geri bulduğumu doğruladım.');
    expect(answer).toEqual([]);
    final.finish(false);
    expect(answer.join('')).toBe('Notunu kaydettim ve aramayla geri bulduğumu doğruladım.');

    // A long answer starts streaming once it is clearly more than a short plan.
    const long: string[] = [];
    const stream = createToolMarkupGate((text) => long.push(text), { holdNarrationChars: 20 });
    stream.push('Bu uzun bir cevaptır ve akmaya başlar.');
    expect(long.join('')).toBe('Bu uzun bir cevaptır ve akmaya başlar.');
    stream.push(' Devamı.');
    stream.finish(false);
    expect(long.join('')).toBe('Bu uzun bir cevaptır ve akmaya başlar. Devamı.');
  });

  it('turns text-written tool calls into real calls', () => {
    const content = 'Bakayım.\n<tool_call>\n<function=web_page_read>\n<parameter=url>\nhttps://example.com/a\n</parameter>\n</function>\n</tool_call>\n<tool_call>\n<function=news_search>\n<parameter=limit>\n3\n</parameter>\n</function>\n</tool_call>';
    expect(parseTextualToolCalls(content)).toEqual({
      text: 'Bakayım.',
      toolCalls: [
        { id: 'text_call_0', name: 'web_page_read', arguments: '{"url":"https://example.com/a"}' },
        { id: 'text_call_1', name: 'news_search', arguments: '{"limit":3}' }
      ]
    });
    expect(stripToolMarkup('Yanıt hazır.')).toBe('Yanıt hazır.');
  });

  it('reports a mid-stream error object instead of ending silently', async () => {
    const result = await readNvidiaStream(chunks(sse({ choices: [{ delta: { content: 'Ya' } }] }, { error: { message: 'upstream overloaded' } })), () => {});
    expect(result.content).toBe('Ya');
    expect(result.error).toEqual({ message: 'upstream overloaded' });
  });
});

describe('safe tool stream assembly',()=>{
 const fragment={choices:[{delta:{tool_calls:[{index:0,id:'write',function:{name:'github_develop',arguments:'{"operation":"file"}'}}]}}]};
 it.each(['length','content_filter','unknown'])('rejects a tool call ending with %s',async(reason)=>{
  const result=await readNvidiaStream(chunks(sse(fragment,{choices:[{delta:{},finish_reason:reason}]},'[DONE]')),()=>{});
  expect(result.error).not.toBeNull();expect(result.toolCalls).toEqual([]);
 });
 it('rejects an unterminated tool stream even when the JSON fragment parses',async()=>{
  const result=await readNvidiaStream(chunks(sse(fragment)),()=>{});
  expect(result.error).not.toBeNull();expect(result.toolCalls).toEqual([]);
 });
 it('rejects malformed data, sparse and huge indexes, changed identity and invalid JSON',async()=>{
  for(const event of ['{bad',{choices:[{delta:{tool_calls:[{index:2147483647,function:{arguments:'{}'}}]}}]},{choices:[{delta:{tool_calls:[{index:-1,function:{arguments:'{}'}}]}}]},{choices:[{delta:{tool_calls:[{index:0,id:'other'}]}}]},{choices:[{delta:{tool_calls:[{index:0,function:{arguments:'bad'}}]}}]}]){
   const result=await readNvidiaStream(chunks(sse(fragment,event,'[DONE]')),()=>{});
   expect(result.error).not.toBeNull();expect(result.toolCalls).toEqual([]);
  }
 });
 it('retains compatibility with a complete DONE-terminated tool envelope',async()=>{
  const result=await readNvidiaStream(chunks(sse(fragment,'[DONE]')),()=>{});
  expect(result.error).toBeNull();expect(result.toolCalls).toHaveLength(1);
 });
 it('rejects incomplete text calls, duplicate parameters and textual mutations',()=>{
  const wrap=(name:string,body:string)=>'<tool_call><function='+name+'>'+body+'</function></tool_call>';
  expect(parseTextualToolCalls(wrap('github_develop','<parameter=operation>file</parameter>')).toolCalls).toEqual([]);
  expect(parseTextualToolCalls(wrap('web_search','<parameter=query>a</parameter><parameter=query>b</parameter>')).toolCalls).toEqual([]);
  expect(parseTextualToolCalls(wrap('web_search','<parameter=query>a</parameter>').replace('</tool_call>','')).toolCalls).toEqual([]);
 });
});
