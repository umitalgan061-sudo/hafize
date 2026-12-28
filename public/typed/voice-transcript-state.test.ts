import {describe,expect,it} from 'vitest';
import {createRecognitionTranscriptState,joinTranscriptParts,transcriptForSubmit,type RecognitionEventLike,type RecognitionResultLike} from './voice-transcript-state.ts';

function result(text:string,isFinal:boolean):RecognitionResultLike {
  return Object.assign([{transcript:text}],{isFinal});
}
function event(results:RecognitionResultLike[],resultIndex:number):RecognitionEventLike {
  return {results,resultIndex};
}

describe('session-scoped Turkish ASR transcript state',()=>{
  it('uses resultIndex to update only changed slots and preserves earlier final text',()=>{
    const state=createRecognitionTranscriptState();
    const first=state.update(event([result('Pazartesi Ankara’ya gideceğim',true),result('Hayır perşembe',false)],0));
    expect(first.final).toBe('Pazartesi Ankara’ya gideceğim');
    expect(first.interim).toBe('Hayır perşembe');

    const second=state.update(event([result('Pazartesi Ankara’ya gideceğim',true),result('Hayır perşembe günü gitmek istiyorum',false)],1));
    expect(second.final).toBe('Pazartesi Ankara’ya gideceğim');
    expect(second.interim).toBe('Hayır perşembe günü gitmek istiyorum');
    expect(second.resultCount).toBe(2);
  });

  it('moves an interim correction into final once without duplicating the unchanged prefix',()=>{
    const state=createRecognitionTranscriptState();
    state.update(event([result('Üç tane istiyorum',true),result('Hayır beş tane olsun',false)],0));
    const completed=state.update(event([result('Üç tane istiyorum',true),result('Hayır beş tane olsun',true)],1));
    expect(completed.final).toBe('Üç tane istiyorum Hayır beş tane olsun');
    expect(completed.interim).toBe('');
    expect(state.update(event([result('Üç tane istiyorum',true),result('Hayır beş tane olsun',true)],2)).final)
      .toBe('Üç tane istiyorum Hayır beş tane olsun');
  });

  it('keeps stable interim separate from changing interim hypotheses',()=>{
    const state=createRecognitionTranscriptState();
    expect(state.update(event([result('Ankara',false)],0)).stableInterim).toBe('');
    expect(state.update(event([result('Ankara',false)],0)).stableInterim).toBe('Ankara');
    expect(state.update(event([result('Ankara yarın',false)],0)).stableInterim).toBe('');
    expect(state.update(event([result('Ankara yarın',false)],0)).stableInterim).toBe('Ankara yarın');
  });

  it('keeps result slots intact when filtering echoed speech',()=>{
    const state=createRecognitionTranscriptState();
    const value=state.update(event([result('Hafize kendi sesini söyledi',true),result('Kullanıcı yeni bir şey söylüyor',true)],0),
      text=>text.startsWith('Hafize'));
    expect(value.rejectedEcho).toBe(true);
    expect(value.final).toBe('Kullanıcı yeni bir şey söylüyor');
    expect(value.resultCount).toBe(2);
  });

  it('rebuilds safely when resultIndex is missing or invalid',()=>{
    const state=createRecognitionTranscriptState();
    state.update({results:[result('Önceki',true),result('Eski ara sonuç',false)],resultIndex:0});
    const updated=state.update({results:[result('Yeni kesin metin',true)],resultIndex:99});
    expect(updated.final).toBe('Yeni kesin metin');
    expect(updated.interim).toBe('');
  });

  it('does not drop finalized text when an interim suffix is still present at end',()=>{
    expect(transcriptForSubmit({final:'Merhaba Hafize nasılsın',interim:'bugün hava',manualEnd:false,heardDuringReply:false}))
      .toBe('');
    expect(joinTranscriptParts('Merhaba Hafize nasılsın','bugün hava nasıldı'))
      .toBe('Merhaba Hafize nasılsın bugün hava nasıldı');
  });

  it('keeps manual-stop semantics without auto-submitting provisional text',()=>{
    expect(transcriptForSubmit({final:'Merhaba',interim:'devamı geliyor',manualEnd:false,heardDuringReply:false})).toBe('');
    expect(transcriptForSubmit({final:'Merhaba',interim:'devamı geliyor',manualEnd:true,heardDuringReply:false})).toBe('Merhaba devamı geliyor');
    expect(transcriptForSubmit({final:'Merhaba',interim:'devamı geliyor',manualEnd:true,heardDuringReply:true})).toBe('');
    expect(transcriptForSubmit({final:'Merhaba',interim:'',manualEnd:true,heardDuringReply:true})).toBe('Merhaba');
  });
});
