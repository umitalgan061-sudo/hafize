import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tripleClick, preparePracticeDraft, PRACTICE_PROMPT} from '../public/question-practice.mjs';
test('three clicks within the time window',()=>{const click=tripleClick();assert.equal(click(0),false);assert.equal(click(200),false);assert.equal(click(600),true);assert.equal(click(650),false);});
test('slow clicks do not activate',()=>{const click=tripleClick();assert.equal(click(0),false);assert.equal(click(900),false);assert.equal(click(1800),false);});
test('preserve existing draft',()=>{const input={value:'existing text'};assert.equal(preparePracticeDraft(input),false);assert.equal(input.value,'existing text');});
test('prepare prompt without sending',()=>{let events=0;const input={value:'',dispatchEvent(){events++},focus(){}};assert.equal(preparePracticeDraft(input),true);assert.equal(input.value,PRACTICE_PROMPT);assert.equal(events,1);});
