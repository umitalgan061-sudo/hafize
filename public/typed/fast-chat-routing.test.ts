import { describe, expect, it } from 'vitest';
import { isFastStandaloneChat, isFastStandaloneQuestion } from './fast-chat-routing.ts';

describe('fast standalone chat routing', () => {
  it('recognizes short, independent knowledge questions and arithmetic', () => {
    for (const prompt of [
      "Türkiye'nin başkenti neresi?",
      'HTML nedir?',
      'API nedir?',
      'Ajan nedir?',
      'Model nedir?',
      'Su kaç derecede donar?',
      'Gökyüzü neden mavi?',
      '5 + 7 kaç eder?',
      'What is a variable?',
      'Su kaç derecede donar',
      'Türkiye’nin başkenti neresi'
    ]) expect(isFastStandaloneQuestion(prompt), prompt).toBe(true);
  });

  it('recognizes greetings and simple identity questions', () => {
    for (const prompt of ['Merhaba', 'İyi akşamlar!', 'Nasılsın?', 'Sen kimsin?', 'Teşekkür ederim']) {
      expect(isFastStandaloneChat(prompt), prompt).toBe(true);
    }
  });

  it('keeps live data, tools, local discovery and context-dependent requests out', () => {
    for (const prompt of [
      'Bugün Ankara hava nasıl?',
      'Güncel dolar kuru kaç?',
      'Bana en yakın nöbetçi eczane nerede?',
      'Bunu neden yaptın?',
      'İnternetten araştır: Türkiye nüfusu kaç?',
      'Hafize şu an hangi modeli kullanıyor?',
      'Hafize hangi modeli kullanıyor?',
      'Fenerbahçe maçı kaçta?',
      'Türkiye nüfusu kaç?',
      'Dolar kaç TL?',
      'Ankara hava kaç derece?',
      "Türkiye'nin başkenti neresi ve nüfusu kaç?",
      'Birinci sonucu aç',
      'Ne demek?'
    ]) expect(isFastStandaloneChat(prompt), prompt).toBe(false);
  });
});
