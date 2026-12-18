// Types for the TypeScript callers of the worker's URL policy (the worker itself is plain JavaScript).
export const TARGET:string;
export const WIDTH:number,HEIGHT:number;
export const IDLE_MS:number,SESSION_MS:number;
export function allowedHost(value:unknown):boolean;
export function allowedIp(address:unknown):boolean;
export function privateMapPin(value:unknown):string|null;
export function privateMapUrl(url:unknown):boolean;
export function approvedMapAddress(host:string,records:unknown,pin?:string):string|null;
export function targetUrl(value:unknown):string|null;
export function publicWebHost(value:unknown):boolean;
export function publicWebUrl(value:unknown):string|null;
export function connectTarget(value:unknown,options?:{generalWeb?:boolean}):string|null;
export const LOCAL_TEXT_KEYS:Readonly<Record<string,number>>;
export function inputAction(o:unknown,allowKeyboard?:boolean):boolean;
export function validScope(value:unknown):boolean;
export function validId(value:unknown):boolean;
