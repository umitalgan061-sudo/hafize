import { afterEach, expect, it, vi } from 'vitest';
import { usbChat, usbModels, usbRequest } from './usb-chat.ts';

afterEach(() => vi.unstubAllGlobals());

it('discovers a model from the loopback server without credentials', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({data:[{id:'qwen'},{}]}));
  vi.stubGlobal('fetch', fetch);
  expect(await usbModels()).toEqual({models:['qwen'],defaultModel:'qwen'});
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:8080/v1/models', expect.objectContaining({credentials:'omit',redirect:'error'}));
});

it.each([false,true])('streams a turn with voice mode %s', async voice => {
  const fetch = vi.fn().mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"Merhaba"}}]}\n\ndata: [DONE]\n\n', {headers:{'content-type':'text/event-stream'}}));
  vi.stubGlobal('fetch',fetch);
  const messages = [{role:'user',content:'Selam'}];
  const body = usbRequest({model:'qwen',messages,voice_conversation:voice,max_tokens:192,memory:'private'});
  expect(body).not.toHaveProperty('memory');
  expect(body.messages[0].content.includes('Sesli')).toBe(voice);
  expect((await usbChat.stream('/v1/chat/completions',body)).done).toBe(true);
  expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:8080/v1/chat/completions');
});
