// Types for the server-side callers of the shared-tab session manager (the worker itself is plain JavaScript).
export type SessionManagerOptions={browser:{openPage(options:{guardNetwork?:boolean;width?:number;height?:number;mobile?:boolean;onPopup?:(url:string)=>void}):Promise<unknown>};now?:()=>number;pause?:(ms:number)=>Promise<void>;operationMs?:number;onStall?:()=>void;report?:(event:unknown)=>void;memoryCheck?:()=>{pressure:boolean};allowKeyboard?:boolean;allowExercise?:boolean;generalWeb?:boolean;cbsOnly?:boolean;oneLiveTab?:boolean};
export type SessionManager={allowExercise:boolean;generalWeb:boolean;oneLiveTab:boolean;maxTabs:number;sharedProtocol:number;execute(scope:string,body:Record<string,unknown>,owner?:string):Promise<unknown>;reap():Promise<void>;dispose():Promise<void>;snapshot():unknown;interruptMemory():unknown};
export function createSessionManager(options:SessionManagerOptions):SessionManager;
export type TabState={x:number;y:number;fields:[string,string][]};
export const READ_TAB_STATE:string;
export function tabState(raw:unknown):TabState|null;
export function restoreTabState(state:unknown):string;
