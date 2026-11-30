import {describe,it,expect} from 'vitest';
import {chooseConversationSync,conflictConversation,conversationFingerprint} from './conversation-sync.ts';
const revision='a'.repeat(32),next='b'.repeat(32);
const remote={id:'chat-1',revision,deleted:false},newRemote={...remote,revision:next};
const known={revision,fingerprint:'old',deleted:false};
describe('cross-device sync decisions',()=>{
 it('imports local-only chats and restores an absent cache without deleting cloud history',()=>{
  expect(chooseConversationSync('new',undefined,undefined)).toBe('push');
  expect(chooseConversationSync(null,undefined,remote)).toBe('pull');
  expect(chooseConversationSync(null,known,remote)).toBe('pull');
  expect(chooseConversationSync(null,known,remote,true)).toBe('delete');
  expect(chooseConversationSync(null,undefined,undefined,true)).toBe('delete');
 });
 it('syncs changes in either direction and recognizes concurrent edits',()=>{
  expect(chooseConversationSync('old',known,remote)).toBe('none');
  expect(chooseConversationSync('edited',known,remote)).toBe('push');
  expect(chooseConversationSync('old',known,newRemote)).toBe('pull');
  expect(chooseConversationSync('edited',known,newRemote)).toBe('conflict');
  expect(chooseConversationSync('local',undefined,remote)).toBe('conflict');
  expect(chooseConversationSync('old',known,undefined)).toBe('missing');
 });
 it('never recreates a deleted identity from a stale device',()=>{
  const tomb={...newRemote,deleted:true};
  expect(chooseConversationSync('old',known,tomb)).toBe('tombstone');
  expect(chooseConversationSync('old',undefined,tomb)).toBe('tombstone');
  expect(chooseConversationSync(null,{revision:next,fingerprint:'',deleted:true},tomb)).toBe('none');
 });
 it('uses deterministic conflict copies and canonical content fingerprints',async()=>{
  const chat={id:'chat-1',title:'Original',messages:[{id:'m1',content:'hello'}]};
  const same={messages:[{content:'hello',id:'m1'}],title:'Original',id:'chat-1'};
  const hash=await conversationFingerprint(chat);
  expect(await conversationFingerprint(same)).toBe(hash);
  expect(await conversationFingerprint({...chat,title:'Renamed'})).not.toBe(hash);
  const copy=conflictConversation(chat,hash);
  expect(copy.id).not.toBe(chat.id);expect(copy.title).toContain('Çakışma kopyası');
  expect(conflictConversation(chat,hash)).toEqual(copy);
  expect(copy.messages).toEqual(chat.messages);
 });
});