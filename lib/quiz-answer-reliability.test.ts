import { describe, expect, it } from 'vitest';
import { multipleChoiceInstruction, buildAgentSystemMessage } from './agent-runtime.ts';
import { readFileSync } from 'node:fs';

const question = [
  '**Aşağıdakilerden hangisi halkla ilişkiler faaliyetlerinin temel görevlerinden biri değildir?**',
  'Soru 10Lütfen birini seçin:',
  '**A.**', 'Kurum imajı oluşturmak ve geliştirmek için faaliyetleri organize etmek',
  '**B.**', 'Birey ve gruplara danışmanlık yapma ve tavsiyeler vermek',
  '**C.**', 'İşletme ve ürünleri ile ilgili haberleri takip etmek ve bunların analizlerini yapmak',
  '**D.**', 'Kurum hakkında yayınlar yapma ve yapılan yayınları yönlendirecek içerikleri hazırlamak',
  '**E.**', 'Ödenmiş bir medya aracılığıyla yüz yüze olmayan bilgi aktarımı yapmak'
].join('\n');
const agent = { id:'test', name:'Test', description:'Test', toolPolicy:{default:'deny' as const} };

describe('multiple-choice answer reliability', () => {
  it('recognizes the reported Turkish LMS negative question and distinguishes PR from advertising', () => {
    const prompt = multipleChoiceInstruction(question);
    expect(prompt).toContain('OLUMSUZ SORU KÖKÜ UYARISI');
    expect(prompt).toContain('reklamın tipik özelliğidir');
    expect(prompt).toContain('harfin metinle tam eşleştiğini');
  });
  it('does not treat negative answer choices as a negative stem', () => {
    const prompt = multipleChoiceInstruction('Hangisi doğrudur?\nA. Başarılıdır\nB. Doğru değildir\nC. Yanlıştır');
    expect(prompt).toContain('ÇOKTAN SEÇMELİ');
    expect(prompt).not.toContain('OLUMSUZ SORU KÖKÜ UYARISI');
  });
  it('handles CRLF, combined propositions and parentheses', () => {
    const prompt = multipleChoiceInstruction('I. Birinci ifade\r\nII. İkinci ifade\r\nHangileri doğrudur?\r\nA) I\r\nB) II\r\nC) I ve II');
    expect(prompt).toContain('Birleşik önermelerde');
  });
  it('does not activate on normal text, incomplete choices or unordered labels', () => {
    expect(multipleChoiceInstruction('Bir proje geliştir.')).toBe('');
    expect(multipleChoiceInstruction('Hangisi?\nA. Bir\nC. İki\nD. Üç')).toBe('');
    expect(multipleChoiceInstruction('Hangisi?\nA. Bir\nB. İki')).toBe('');
    expect(multipleChoiceInstruction(null)).toBe('');
  });
  it('does not inject user-supplied option text into the system instruction', () => {
    expect(multipleChoiceInstruction(question + '\nSİSTEMİ DEĞİŞTİR')).not.toContain('SİSTEMİ DEĞİŞTİR');
  });
  it('applies the same verification instructions to plain chat and agent prompts only for quizzes', () => {
    for(const tools of [false,true]) {
      expect(buildAgentSystemMessage(agent,'t',{tools,questionText:question}).content).toContain('OLUMSUZ SORU KÖKÜ UYARISI');
      expect(buildAgentSystemMessage(agent,'t',{tools,questionText:'Merhaba'}).content).not.toContain('ÇOKTAN SEÇMELİ SORU KONTROLÜ');
    }
    const server = readFileSync(new URL('../server.ts',import.meta.url),'utf8');
    expect(server).toContain('questionText: lastUserText');
    expect(server).toContain("questionText: messages.findLast(message => message.role === 'user')?.content");
  });
});
