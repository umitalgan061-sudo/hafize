import { describe, expect, it } from 'vitest';
import { isDirectQuizTurn, isSimpleChatTurn, isExplicitProjectTask, normalizeChatTools, shouldUseChatTools, canRetryDirectChat } from './direct-chat-routing.ts';
describe('self-contained quiz routing', () => {
  const quiz = 'Soruları cevapla;\nAşağıdakilerden hangisi pazarlama planlamasında yer almaz?\nSoru 3Lütfen birini seçin:\nA.\nStrateji\nB.\nKarma\nC.\nHedefler\nD.\nPazar analizi\nE.\nUygulama';
  it('routes the reported Turkish quiz directly', () => expect(isDirectQuizTurn(quiz)).toBe(true));
  it('accepts markdown choices', () => expect(isDirectQuizTurn('Lütfen birini seçin:\n**A.** Bir\n**B.** İki\n**C.** Üç')).toBe(true));
  it('keeps research, malformed options and development tasks on the agent route', () => {
    expect(isDirectQuizTurn('İnternetten araştır: '+quiz)).toBe(false);
    expect(isDirectQuizTurn('GitHub üzerinde düzelt ve canlıya al.')).toBe(false);
    expect(isDirectQuizTurn('Birini seçin:\nA. Bir\nC. Üç\nD. Dört')).toBe(false);
  });
});
describe('bounded safe chat retry', () => {
  it('allows transient failures before any text', () => {
    expect(canRetryDirectChat('/api/chat','',false,{code:'STREAM_INTERRUPTED'})).toBe(true);
    expect(canRetryDirectChat('/api/chat','',false,{status:503})).toBe(true);
  });
  it('never retries agents, partial answers, cancellation or authorization errors', () => {
    expect(canRetryDirectChat('/api/agent/run','',false,{code:'STREAM_INTERRUPTED'})).toBe(false);
    expect(canRetryDirectChat('/api/chat','partial',false,{code:'SSE_READ_ERROR'})).toBe(false);
    expect(canRetryDirectChat('/api/chat','',true,{status:503})).toBe(false);
    expect(canRetryDirectChat('/api/chat','',false,{status:401})).toBe(false);
  });
});

describe('advanced tool mode and automatic direct chat',()=>{
 it('preserves explicit off through normalization and keeps legacy access',()=>{
   expect(normalizeChatTools(false)).toBe(false);
   expect(normalizeChatTools(normalizeChatTools(false))).toBe(false);
   expect(normalizeChatTools(true)).toBe(true);
   expect(normalizeChatTools(undefined)).toBe(true);
 });
 it('routes the reported greeting and introduction directly, even with tools available',()=>{
   const prompt='Merhaba, kendini Türkçe olarak tanıt ve hangi konularda bana yardımcı olabileceğini açıkla.';
   expect(isSimpleChatTurn(prompt)).toBe(true);
   expect(isSimpleChatTurn('İyi akşamlar!')).toBe(true);
   expect(shouldUseChatTools(prompt,true,'nvidia')).toBe(false);
 });
 it('retains agent tools for research, code, attachments and mixed requests',()=>{
   for(const prompt of ['Merhaba, GitHub depomu geliştir','Bugün Ankara hava nasıl?','Kendini tanıt ve internette araştır','Bu dosyayı oku','Merhaba, https://example.com adresini kontrol et']){
     expect(shouldUseChatTools(prompt,true,'nvidia')).toBe(true);
   }
   expect(shouldUseChatTools('GitHub depomu incele',false,'nvidia')).toBe(false);
   expect(shouldUseChatTools('GitHub depomu incele',true,'local')).toBe(false);
   expect(shouldUseChatTools('GitHub depomu incele',true,'opencode-go')).toBe(false);
   expect(shouldUseChatTools('GitHub depomu incele',true,'opencode-zen')).toBe(false);
 });
});

describe('instant standalone questions', () => {
 it('sends short stable knowledge questions through direct chat, not the agent loop', () => {
   for (const prompt of ["Türkiye'nin başkenti neresi?", 'HTML nedir?', 'Su kaç derecede donar?', '5 + 7 kaç eder?']) {
     expect(isSimpleChatTurn(prompt), prompt).toBe(true);
     expect(shouldUseChatTools(prompt, true, 'nvidia'), prompt).toBe(false);
   }
 });
 it('does not bypass tools for live facts, discovery, research or follow-ups', () => {
   for (const prompt of ['Bugün Ankara hava nasıl?', 'Güncel dolar kuru kaç?', 'Bana en yakın eczane nerede?', 'Bunu neden yaptın?', 'İnternetten araştır: Türkiye nüfusu kaç?']) {
     expect(isSimpleChatTurn(prompt), prompt).toBe(false);
     expect(shouldUseChatTools(prompt, true, 'nvidia'), prompt).toBe(true);
   }
 });
});

describe('explicit project execution',()=>{
 it('detects the reported request without mistaking the greeting for a task',()=>{
   expect(isExplicitProjectTask('Retake uygulamasını ve projesini en kapsamlı şekilde geliştirmeni merge etmeni ve canlıya almanı istiyorum')).toBe(true);
   expect(isSimpleChatTurn('Merhaba, kendini Türkçe olarak kısaca tanıt.')).toBe(true);
   expect(isSimpleChatTurn('Merhaba, nasılsın?')).toBe(true);
 });
 it('does not treat explanation, quoted or negated commands as execution',()=>{
   for(const text of ['Retake nasıl geliştirilir?', '  > Retake projesini geliştir', 'Retake uygulamasını geliştirmeni istemiyorum','Retake projesini sadece oku, değişiklik yapma','GitHub projesini geliştirme hakkında öneri ver'])expect(isExplicitProjectTask(text)).toBe(false);
 });
});

it('routes the exact short owner project command as a task rather than a greeting',()=>{
 const task="Retake'i kapsamlı geliştir, merge et ve canlıya al";
 expect(isExplicitProjectTask(task)).toBe(true);
 expect(shouldUseChatTools(task,true,'nvidia')).toBe(true);
 expect(isSimpleChatTurn(task)).toBe(false);
});
