import {describe, expect, it} from 'vitest';
import {checkpointSnapshot, checkpointStatusPath, createCheckpointPollSchedule, pollCheckpointBatch, wasAgentAdmissionRejected} from './agent-checkpoint-poll.ts';

const target = (n: number, conversationId = 'chat-one', confirmed = true) =>
  ({id:'task-'+n, conversationId, messageId:'message-'+n, confirmed});

describe('durable task status', () => {
  it('accepts only an exact task in the selected conversation', () => {
    const identity = target(1);
    expect(checkpointStatusPath(identity)).toBe('/api/task-results/agent-turn/task-1?conversationId=chat-one');
    expect(checkpointSnapshot({...identity, status:'running'}, identity)?.status).toBe('running');
    expect(checkpointSnapshot({...identity, status:'unknown'}, identity)).toBeNull();
    expect(checkpointSnapshot({...identity, conversationId:'other', status:'answered'}, identity)).toBeNull();
    expect(wasAgentAdmissionRejected({status:403})).toBe(true);
    expect(wasAgentAdmissionRejected({status:503})).toBe(false);
    expect(wasAgentAdmissionRejected({status:200})).toBe(false);
  });

  it('prioritizes the visible chat, reserves background checks and gives manual checks precedence', () => {
    const queue = createCheckpointPollSchedule();
    const foreground = Array.from({length:16}, (_, i) => target(i));
    const background = Array.from({length:8}, (_, i) => target(20+i,'other'));
    const batch = queue.select([...foreground, ...background], 1000, 'chat-one');
    expect(batch).toHaveLength(12);
    expect(batch.slice(0,8)).toEqual(foreground.slice(0,8));
    expect(batch.slice(8)).toEqual(background.slice(0,4));
    expect(queue.select([...foreground,...background], 4000, 'chat-one', background[0]!.messageId)[0]).toEqual(background[0]);
  });

  it('uses separate transient backoff and requires consecutive missing observations', () => {
    const queue = createCheckpointPollSchedule();
    const item = target(1,'chat-one',false);
    expect(queue.select([item], 0, 'chat-one')).toEqual([item]);
    expect(queue.record(item,'missing',1)).toBe(false);
    expect(queue.record(item,'missing',2)).toBe(false);
    expect(queue.record(item,'unavailable',3)).toBe(false);
    expect(queue.select([item], 30002, 'chat-one')).toHaveLength(0);
    expect(queue.select([item], 30003, 'chat-one')).toEqual([item]);
    expect(queue.record(item,'missing',30004)).toBe(false);
    expect(queue.record(item,'missing',45004)).toBe(false);
    expect(queue.record(item,'missing',60004)).toBe(true);
  });

  it('does not let one slow task prevent other reads from starting', async () => {
    let release = () => {};
    const slow = new Promise<void>(resolve => { release = resolve; });
    const seen: number[] = [];
    const all = pollCheckpointBatch([1,2,3,4], async n => {
      seen.push(n);
      if(n===1) await slow;
    });
    await Promise.resolve();
    expect(seen).toEqual([1,2,3,4]);
    release();
    await all;
  });
});
