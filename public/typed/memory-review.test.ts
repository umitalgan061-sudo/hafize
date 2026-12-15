import {describe,expect,it} from 'vitest';
import {memoryReviewHints} from './legacy/settings-workspace.ts';

const now=Date.parse('2026-12-16T00:00:00Z');
describe('memory review hints',()=>{
  it('marks the older of two identical notes and leaves the newer alone',()=>{
    const hints=memoryReviewHints([
      {id:'a',text:'Kullanıcının adı Ümit.',updatedAt:'2026-12-01T00:00:00Z'},
      {id:'b',text:'kullanıcının adı ümit',updatedAt:'2026-12-10T00:00:00Z'}
    ],now);
    expect(hints.get('a')?.kind).toBe('duplicate');
    expect(hints.has('b')).toBe(false);
  });
  it('finds near-duplicates by shared words and names the newer note',()=>{
    const hints=memoryReviewHints([
      {id:'new',text:'Ümit kısa ve maddeli Türkçe yanıtları tercih ediyor',updatedAt:'2026-12-12T00:00:00Z'},
      {id:'old',text:'Ümit kısa ve maddeli Türkçe yanıtları tercih eder',updatedAt:'2026-11-01T00:00:00Z'},
      {id:'other',text:'Hafize projesi Render üzerinde çalışıyor',updatedAt:'2026-12-12T00:00:00Z'}
    ],now);
    expect(hints.get('old')).toMatchObject({kind:'similar'});
    expect(hints.get('old')!.text).toContain('tercih ediyor');
    expect(hints.has('new')).toBe(false);
    expect(hints.has('other')).toBe(false);
  });
  it('marks notes not updated for 180 days, and never short or undated notes as stale',()=>{
    const hints=memoryReviewHints([
      {id:'s',text:'Ankara’da yaşıyor',updatedAt:'2026-05-01T00:00:00Z'},
      {id:'f',text:'Yeni proje başladı',updatedAt:'2026-12-01T00:00:00Z'},
      {id:'u',text:'Tarihsiz not'},
      {id:'x',text:'Kısa',createdAt:'bozuk'}
    ],now);
    expect(hints.get('s')?.kind).toBe('stale');
    expect([...hints.keys()]).toEqual(['s']);
  });
  it('treats empty and short texts as different notes',()=>{
    expect(memoryReviewHints([{id:'a',text:'çay'},{id:'b',text:'kahve'}],now).size).toBe(0);
    expect(memoryReviewHints([],now).size).toBe(0);
    expect(memoryReviewHints(null as unknown as [],now).size).toBe(0);
  });
});
