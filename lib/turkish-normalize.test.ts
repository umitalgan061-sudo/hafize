// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {correctWord,editDistance,normalizeTurkishRequest} from './turkish-normalize.ts';

describe('Turkish request normalization',()=>{
  it('folds Turkish letters and splits a glued question particle',()=>{
    expect(normalizeTurkishRequest('Yarın yağacakmı').text).toBe('yarin yagacak mi');
    expect(normalizeTurkishRequest('bakarmısın').text).toBe('bakar misin');
  });
  it('restores spoken endings and the spoken imperative',()=>{
    expect(normalizeTurkishRequest('kod patlıyo').text).toBe('kod patliyor');
    expect(normalizeTurkishRequest('bi baksana').text).toBe('bi bak');
  });
  it('turns English words and Turkish spellings of loanwords into the Turkish request word, keeping endings',()=>{
    expect(normalizeTurkishRequest('emailleri check et').text).toBe('mailleri kontrol et');
    expect(normalizeTurkishRequest('son meyillerime').text).toBe('son maillerime');
    expect(normalizeTurkishRequest('alarm set et').text).toBe('alarm kur');
  });
  it('corrects typos only when asked, only toward request words, and never a protected everyday word',()=>{
    expect(normalizeTurkishRequest('yamur').text).toBe('yamur');
    expect(normalizeTurkishRequest('yamur',{correctTypos:true}).text).toBe('yagmur');
    expect(correctWord('alram')).toBe('alarm');
    for(const word of ['hazirla','hafize','yerine','gecen','yarim','resmi','calisiyoruz','sevmem'])expect(correctWord(word),word).toBeNull();
  });
  it('counts an adjacent swap as one edit',()=>{
    expect(editDistance('alram','alarm')).toBe(1);
    expect(editDistance('abc','xyzabc')).toBe(3);
  });
  it('lists what it changed',()=>{
    expect(normalizeTurkishRequest('Saat 9a reminder kur').changes).toEqual(['reminder→hatirlatici']);
    expect(normalizeTurkishRequest('Merhaba').changes).toEqual([]);
  });
});
