import {describe,it,expect} from 'vitest';
import {localModuleDependencies,newModuleIssues,currentModuleIssues} from './agent-module-guard.ts';
const path='game/src/input/InputManager.js';
const related=[{path:'game/src/utils/TaskQueue.js',content:'export class TaskQueue { constructor(options = {}) { this.queue = []; } add(fn) {} clear() {} }'}];
const before='export class InputManager { update() {} }';
describe('parse-only module quality guard',()=>{
 it('catches the exact regression class observed in the game commit',()=>{
  const after=`import {TaskQueue} from '../utils/TaskQueue.js';
  export class InputManager {
   constructor(){this.taskQueue=new TaskQueue();}
   async init(){await this.taskQueue.init();this.taskQueue.registerTask('run',()=>{});}
   async update(){await this.taskQueue.processAll({});}
  }`;
  expect(localModuleDependencies(path,after)).toEqual(['game/src/utils/TaskQueue.js']);
  expect(newModuleIssues(path,before,after,related).map(i=>i.subject).sort()).toEqual(['this.taskQueue.init','this.taskQueue.processAll','this.taskQueue.registerTask']);
  expect(newModuleIssues(path,after,after,related)).toEqual([]);
  expect(newModuleIssues(path,before,after.replace('this.taskQueue.init()','this.taskQueue.clear()').replace("this.taskQueue.registerTask('run',()=>{})","this.taskQueue.add(()=>{})").replace('this.taskQueue.processAll({})','this.taskQueue.clear()'),related)).toEqual([]);
 });
 it('detects new missing exports and unverified explicit local imports',()=>{
  expect(newModuleIssues(path,before,"import {Queue} from '../utils/TaskQueue.js';"+before,related)).toContainEqual({code:'missing_export',subject:'game/src/utils/TaskQueue.js#Queue'});
  expect(newModuleIssues(path,before,"import {Queue} from '../utils/Unknown.js';"+before,related)).toContainEqual({code:'unverified_import',subject:'game/src/utils/Unknown.js'});
  expect(newModuleIssues(path,before,"import {Vector3} from 'three';"+before,related)).toEqual([]);
 });
 it('does not guess missing inherited methods or dynamic exports',()=>{
  const after="import {TaskQueue} from '../utils/TaskQueue.js'; export class InputManager {constructor(){this.q=new TaskQueue()} update(){this.q.run()}}";
  expect(newModuleIssues(path,before,after,[{...related[0]!,content:'export class TaskQueue extends Base {}'}])).toEqual([]);
  expect(newModuleIssues(path,before,after,[{...related[0]!,content:'export * from "./other.js";'}])).toEqual([]);
 });
 it('rejects a direct dereference after a helper clears the member in an if branch',()=>{
  const after=`class InputManager {
    release(speed){if(speed>2){this.enemy.throw(speed);}else{this.drop();} this.enemy.grabbedByHand=null;}
    drop(){if(this.enemy){this.enemy.grabbedByHand=null;this.enemy=null;}}
  }`;
  expect(newModuleIssues(path,before,after,[])).toContainEqual({code:'cleared_member',subject:'release:this.enemy'});
  expect(newModuleIssues(path,before,after.replace('} this.enemy.grabbedByHand=null;','return;} this.enemy.grabbedByHand=null;'),[])).toEqual([]);
 });
});

it('detects removed methods used by verified callers, and exposes existing defects for repair',()=>{
 const module='game/src/utils/TaskQueue.js';
 const a='export class TaskQueue { add(fn) {} clear() {} }';
 const b='export class TaskQueue { clear() {} }';
 const caller="import {TaskQueue} from '../utils/TaskQueue.js'; export class InputManager {constructor(){this.q=new TaskQueue()} update(){this.q.add(()=>{})}}";
 expect(newModuleIssues(module,a,b,[{path,content:caller}])).toContainEqual({code:'missing_method',subject:path+':this.q.add'});
 expect(currentModuleIssues(path,caller,[{path:module,content:b}])).toContainEqual({code:'missing_method',subject:'this.q.add'});
});

it('rejects new unverified Python package imports that conflict with a verified flat module',()=>{
 const before='from core import recognize\n';
 const related=[{path:'core.py',content:'def recognize(): pass\n'}];
 expect(newModuleIssues('app.py',before,before+'from core.models import ModelRegistry\n',related)).toContainEqual({code:'unverified_import',subject:'core/models'});
 expect(newModuleIssues('app.py',before,before+'from core.ocr import detect_ocr_engine\n',related)).toContainEqual({code:'unverified_import',subject:'core/ocr'});
 expect(newModuleIssues('app.py',before,before+'from PIL import Image\n',related)).toEqual([]);
 expect(newModuleIssues('app.py',before,before+'from core.models import ModelRegistry\n',[...related,{path:'core/models.py',content:'class ModelRegistry: pass'}])).toEqual([]);
});
