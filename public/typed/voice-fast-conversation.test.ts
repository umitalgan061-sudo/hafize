import {describe,expect,it} from 'vitest';
import {isLightweightVoiceTurn,voiceAcknowledgement,VOICE_CONVERSATION_INSTRUCTION} from './voice-turn-routing.ts';
import {pickTurkishVoice} from './voice-output.ts';
import {styles} from './supertonic-pack.ts';
import {readFileSync} from 'node:fs';

describe('fast Turkish voice conversation',()=>{
 it.each(['Merhaba nasılsın','İyiyim','Sen nasılsın?','Bir fıkra anlat','Beni güldür','Bence de','Harika'])('uses fast conversational route: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(true));
 it.each(['Hafize GitHub depomu incele','Yarın Ankara hava nasıl','Bana dosya gönder','Güncel haberleri araştır','Merhaba kod yaz','10 dakika sonra hatırlat'])('keeps agent route: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(false));
 it('does not silently select a foreign language voice',()=>{
   const tr={name:'Türkçe',lang:'tr-TR',voiceURI:'tr'};
   const en={name:'English',lang:'en-US',voiceURI:'en'};
   expect(pickTurkishVoice([tr,en],'en')).toEqual(tr);
 });
 it('exposes ten genuine existing speaker styles',()=>expect(styles).toEqual(['F1','F2','F3','F4','F5','M1','M2','M3','M4','M5']));
 it('wires the fast route to a bounded request and configured server model',()=>{
   const app=readFileSync(new URL('./app-shell.ts',import.meta.url),'utf8');
   const server=readFileSync(new URL('../../server.ts',import.meta.url),'utf8');
   expect(app).toContain('streamAssistantReply(384, true, visualEvidence)');
   expect(app).toContain('...activeVisualEvidence(visualEvidence), max_tokens: maxTokens');
   expect(app).toContain('voice_conversation: true');
   expect(server).toContain("if (voiceConversation && provider === 'nvidia') model = gateway?.model");
   expect(server).toContain('34_000');
   expect(app).toContain('getRequestMessages(conversation, voiceConversation ? 10 : undefined)');
   expect(server).toContain('voiceConversation ? visualMessages.slice(-10) : visualMessages');
   expect(server).toContain('voiceConversation ? Math.min(384, boundedMaxTokens(body))');
 });
});

it.each(['Fena değilim ya','Sana bir şey anlatacağım','Sonra ne oldu?','Ciddi misin?'])('recognizes natural follow-up: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(true));
it.each(['Devam et','Devam et ve Firebase yayınla','Borsa fiyatı ne oldu','Kod yazmaya devam et'])('preserves real tool tasks: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(false));


it.each([
  'İş yerinde bazı şeyler yaşadım.',
  'Yöneticimle bir konuda anlaşamadık.',
  'Bugün işte biraz canım sıkıldı.',
  'Ben de geçen hafta buna benzer bir şey yaşadım.',
  'Son zamanlarda motivasyonum biraz düştü.',
  'Aslında sadece anlatmak istiyorum.',
  'Bence de öyle.',
  'Sen bu konuda ne düşünüyorsun?',
  'Hayır, öyle değil; diğerini kastettim.',
  'İkincisi.',
  'Biraz daha anlatır mısın?',
  'Evde bugün biraz gerginlik yaşandı.',
  'Arkadaşımla aramızda tuhaf bir konuşma geçti.',
  'Bunu duyunca gerçekten şaşırdım.',
  'Kendimi son günlerde biraz yorgun hissediyorum.',
  'Açıkçası ne yapacağımı bilemedim.',
  'O sırada ben de çok şaşırmıştım.',
  'Bana kalırsa biraz abartmış.',
  'Yani, ben de tam olarak bunu söylüyorum.',
  'Biraz içimi dökmek istiyorum.',
])('routes a natural, context-bearing Turkish utterance to the fast conversation lane: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(true));

it.each([
  'Yarın Ankara hava nasıl?',
  'Bugün Ankara hava durumu nasıl?',
  'GitHub depomu incele.',
  'Şu dosyayı özetle.',
  'Bu tabloyu Excel\'e aktar.',
  'Yarın sabahki toplantımı hatırlat.',
  'Son haberleri araştır.',
  'Güncel dolar kurunu bul.',
  'Bu kodu değiştir ve test et.',
  'Siteyi yayına al.',
  'Bana üç restoran bul.',
  'Randevu al.',
  'Mailleri oku.',
  'Şu sayfayı aç.',
  'Dosyayı sil.',
  'Bunu takvime kaydet.',
  'İki modeli karşılaştır.',
  'Bana bir e-posta yaz.',
  'Uçuş fiyatlarını araştır.',
  'Deprem oldu mu?',
])('keeps real tool or live-information work on the agent route: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(false));

it('uses an adaptive, context-preserving conversational instruction without weakening tool policy',()=>{
  expect(VOICE_CONVERSATION_INSTRUCTION).toContain('Önceki mesajların bağlamını koru');
  expect(VOICE_CONVERSATION_INSTRUCTION).toContain('İstenmedikçe tavsiye listesi');
  expect(VOICE_CONVERSATION_INSTRUCTION).toContain('kullanıcı onaylarını');
});

describe('instant spoken vocatives and natural replies',()=>{
 it.each(['Hafize','Hafize!',' hey Hafize ','ALO HAFİZE','HAFIZE','Hafize…'])('responds locally to %s',text=>{
   expect(voiceAcknowledgement(text)).toBe('Efendim, söyle.');
   expect(isLightweightVoiceTurn(text)).toBe(true);
 });
 it.each(['Hafize hava nasıl?','Hafize, kod yaz','Hafize beni hatırlat','Hafize ne demek?','Hafize ve sonra','Hafize\nGitHub depomu incele','Hafize? GitHub',''])('does not swallow a task or other utterance: %s',text=>expect(voiceAcknowledgement(text)).toBeNull());
 it.each(['Canım sıkıldı','Çok sevindim','Sana bir şey soracağım','Bir şey sorabilir miyim?','Hadi konuşalım'])('keeps small talk on the fast route: %s',text=>expect(isLightweightVoiceTurn(text)).toBe(true));
 it('uses a short conversational style for both model paths without removing tool gates',()=>{
   const app=readFileSync(new URL('./app-shell.ts',import.meta.url),'utf8');
   const server=readFileSync(new URL('../../server.ts',import.meta.url),'utf8');
   expect(app.indexOf("addMessage('assistant', acknowledgement)")).toBeLessThan(app.indexOf("const visualEvidence = clean ?"));
   expect(app).toContain("!localVoiceReply && !ui.modelSelect.value");
   expect(server).toContain("if(body.voice_conversation===true)workingMessages.push({role:'system',content:VOICE_CONVERSATION_INSTRUCTION})");
   expect(VOICE_CONVERSATION_INSTRUCTION).toContain('bir veya iki kısa cümle');
   expect(VOICE_CONVERSATION_INSTRUCTION).toContain('araçları ve onayları koru');
 });
});


it('routes voice interruption separately and never implicitly cancels a task checkpoint',()=>{
 const app=readFileSync(new URL('./app-shell.ts',import.meta.url),'utf8');
 expect(app).toContain("addEventListener('hafize:voice-interrupt'");
 expect(app).toContain("!isStreaming || activeAgentCheckpoint || !generationAbort");
 expect(app).toContain('if(isStreaming)return; // Enter, requestSubmit and duplicate form events never cancel work.');
});

describe('short lasting-knowledge questions skip the multi-tool agent in voice chat',()=>{
 it.each(['Everest dağı kaç metre','İstiklal Marşını kim yazdı','Fotosentez nedir','Türkiye\'nin başkenti neresi','Gökyüzü neden mavi','İstanbul ne zaman fethedildi','En büyük gezegen hangisi'])('fast route: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(true));
 it.each(['Bugün dolar kaç','Cumhurbaşkanı kimdir','Son deprem nerede oldu','Benim doğum günüm ne zaman','Bu uygulama nasıl çalışır','Maç ne zaman başladı','Bu dosya nedir','Yarın hava nasıl olur','Kargom nerede'])('agent route: %s',turn=>expect(isLightweightVoiceTurn(turn)).toBe(false));
});
