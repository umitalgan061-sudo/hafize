/** Recognize complete arithmetic questions only. Turkish decimal comma, thin grammar, no eval. */
function evaluate(text: string): {expr:string; value:number; base?:string} | null {
  if (text.length > 250) return null;
  let expr=text.trim().toLocaleLowerCase('tr-TR').replace(/^(?:hesapla|işlem)\s*:\s*/,'')
    .replace(/\s*(?:kaç(?:tır)?|nedir|eder|hesapla)[?! .]*$/,'').replace(/[?=]\s*$/,'').trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(expr)) return null;
  function bounded(value:number):number {
    if (!Number.isFinite(value) || Math.abs(value)>Number.MAX_SAFE_INTEGER) throw Error();
    return value;
  }
  const num='(\\d+(?:,\\d+)?)';
  const pct=new RegExp('^'+num+"(?:\\s*tl)?['’]?(?:nin|nın|nun|nün|in|ın|un|ün)?\\s+(?:yüzde\\s*|%\\s*)"+num+"(?:['’]?(?:si|sı|i|ı))?(?:\\s+kaç)?$").exec(expr);
  if(pct)expr=pct[1]+' × '+pct[2]+' / 100';
  else {
    // Turkish words for powers, roots, remainders and factorials become symbols before the strict grammar below.
    const sfx="(?:['’]?(?:nin|nın|nun|nün|in|ın|un|ün|n))?";
    expr=expr
      .replace(new RegExp(num+sfx+'\\s+(?:karekök(?:ü)?)$'),'√ $1')
      .replace(/^karekök(?:ü)?\s+/,'√ ')
      .replace(/\s+(?:üzeri|üssü|üstü)\s+/g,' ^ ')
      .replace(new RegExp(num+sfx+'\\s+'+num+"['’]?(?:ye|ya|e|a)\\s+bölümünden\\s+kalan$"),'$1 mod $2')
      .replace(/\s+mod\s+/g,' mod ')
      .replace(new RegExp(num+"(?:['’]?(?:in|ın|un|ün|nin|nın|nun|nün))?\\s+faktöriyel(?:i)?$"),'$1 !')
      .replace(/(\d)\s*!/g,'$1 !');
    if (!/^(?:[\d\s,()+*/×÷−^!√-]|mod)+$/.test(expr) || !/[+*/×÷−^!√-]|mod/.test(expr)) return null;
  }
  // Dot notation is ambiguous in Turkish (decimal or thousands); leave it to normal chat.
  const tokens=expr.match(/\d+(?:,\d+)?|mod|[()+*/×÷−^!√-]/g) || [];
  if(tokens.length>80 || tokens.join('')!==expr.replace(/\s+/g,'')) return null;
  let pos=0;
  function primary():number {
    const token=tokens[pos++];
    if(token==='('){const v=sum();if(tokens[pos++]!==')')throw Error();return v;}
    if(!token || !/^\d/.test(token))throw Error();
    return Number(token.replace(',','.'));
  }
  function postfix():number {
    let v=primary();
    while(tokens[pos]==='!'){
      pos++;
      if(!Number.isInteger(v)||v<0||v>18)throw Error();
      let f=1;for(let i=2;i<=v;i++)f*=i;v=f;
    }
    return v;
  }
  // Right-associative, and above unary minus as in mathematics: -2^2 is -4, 2^3^2 is 2^9.
  function power():number {
    const base=postfix();
    if(tokens[pos]!=='^')return base;
    pos++;
    return bounded(base**unary());
  }
  function unary():number {
    const token=tokens[pos];
    if(token==='-'||token==='−'){pos++;return -unary();}
    if(token==='+'){pos++;return unary();}
    if(token==='√'){pos++;const v=unary();if(v<0)throw Error();return Math.sqrt(v);}
    return power();
  }
  function atom():number { return unary(); }
  function product():number {
    let v=atom();
    while(['*','×','/','÷','mod'].includes(tokens[pos]??'')){
      const op=tokens[pos++],right=atom();
      if(op==='mod'&&(!Number.isInteger(v)||!Number.isInteger(right)||right===0))throw Error();
      v=bounded(op==='*'||op==='×'?v*right:op==='mod'?((v%right)+Math.abs(right))%Math.abs(right):v/right);
    }
    return v;
  }
  function sum():number {
    let v=product();
    while(['+','-','−'].includes(tokens[pos]??'')){const op=tokens[pos++],right=product();v=bounded(op==='+'?v+right:v-right);}
    return v;
  }
  try {
    const value=sum();
    if(pos!==tokens.length || !Number.isFinite(value) || Number.isNaN(value) || Math.abs(value)>Number.MAX_SAFE_INTEGER || tokens.some(t=>/^\d/.test(t)&&t.replace(',','').length>12))return null;
    return {expr,value,...(pct?{base:pct[1]!}:{})};
  } catch {return null;}
}

type Calculation = NonNullable<ReturnType<typeof evaluate>>;
function display(calc:Calculation) {
  return calc.expr+' ≈ '+calc.value.toLocaleString('tr-TR',{maximumSignificantDigits:12});
}
export function calculationFor(text:string) {
  const result=evaluate(text);
  return result ? display(result) : null;
}

const MONTHS=['ocak','şubat','mart','nisan','mayıs','haziran','temmuz','ağustos','eylül','ekim','kasım','aralık'];
const WEEKDAYS=['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];
type Day={y:number;m:number;d:number;yearGiven:boolean};
const dayNumber=(day:{y:number;m:number;d:number})=>Math.round(Date.UTC(day.y,day.m-1,day.d)/86_400_000);
const valid=(day:{y:number;m:number;d:number})=>{const t=new Date(Date.UTC(day.y,day.m-1,day.d));return day.y>=1900&&day.y<=2200&&t.getUTCFullYear()===day.y&&t.getUTCMonth()===day.m-1&&t.getUTCDate()===day.d;};
const label=(day:{y:number;m:number;d:number})=>day.d+' '+MONTHS[day.m-1]!.replace(/^./,c=>c.toLocaleUpperCase('tr-TR'))+' '+day.y+' '+WEEKDAYS[new Date(Date.UTC(day.y,day.m-1,day.d)).getUTCDay()];
const DATE='(\\d{1,2})\\s+('+MONTHS.join('|')+')(?:\\s+(\\d{4}))?|(\\d{1,2})[./](\\d{1,2})[./](\\d{4})';
function readDay(match:RegExpExecArray,offset:number):Day|null{
  const named=match[offset];
  const day=named?{d:Number(named),m:MONTHS.indexOf(match[offset+1]!)+1,y:Number(match[offset+2]||0),yearGiven:Boolean(match[offset+2])}
    :{d:Number(match[offset+3]),m:Number(match[offset+4]),y:Number(match[offset+5]),yearGiven:true};
  return day;
}
/**
 * Exact day counts the model often gets wrong: "29 Aralık'a kaç gün var", "15 Mart 2026'dan beri kaç gün geçti",
 * "1 Ocak 2026 ile 20 Aralık 2026 arası kaç gün". Counts calendar days in the user's own local date.
 */
export function dateDifferenceFor(text:string,today:Date=new Date()):string|null{
  if(text.length>200)return null;
  const t=text.trim().toLocaleLowerCase('tr-TR');
  if(!/kaç\s+gün/.test(t))return null;
  const now={y:today.getFullYear(),m:today.getMonth()+1,d:today.getDate()};
  const between=new RegExp('(?:'+DATE+")\\s*(?:['’]?\\p{L}*)?\\s+(?:ile|ve|-)\\s+(?:"+DATE+")\\s*(?:['’]?\\p{L}*)?\\s+aras","u").exec(t);
  if(between){
    const a=readDay(between,1)!,b=readDay(between,7)!;
    if(!a.yearGiven)a.y=b.yearGiven?b.y:now.y;
    if(!b.yearGiven)b.y=a.y;
    if(!valid(a)||!valid(b))return null;
    const n=Math.abs(dayNumber(b)-dayNumber(a));
    return label(a)+' ile '+label(b)+' arası '+n.toLocaleString('tr-TR')+' gün';
  }
  const one=new RegExp('(?:'+DATE+")\\s*['’]?\\p{L}*\\s+(?:(?:beri|bu\\s+yana)\\s+kaç\\s+gün|kaç\\s+gün)","u").exec(t);
  if(!one)return null;
  const day=readDay(one,1)!;
  const past=/beri|bu\s+yana|geçti|olmuş|oldu|önce/.test(t.slice(one.index));
  if(!day.yearGiven){
    day.y=now.y;
    if(!valid(day))return null;
    const diff=dayNumber(day)-dayNumber(now);
    if(!past&&diff<0)day.y+=1;
    if(past&&diff>0)day.y-=1;
  }
  if(!valid(day))return null;
  const n=dayNumber(day)-dayNumber(now);
  const prefix='Bugün '+label(now)+'; ';
  if(n===0)return prefix+label(day)+' bugün';
  return prefix+label(day)+(n>0?' tarihine '+n.toLocaleString('tr-TR')+' gün var':' tarihinden bu yana '+(-n).toLocaleString('tr-TR')+' gün geçti');
}

type Turn = {role?:string; content?:unknown};
const rateQuestion = /^(?:(?:peki(?: ya)?|o zaman)\s+)?(?:(sonucun|çıkan sonucun|ana tutarın|aynı tutarın)\s+)?(?:%\s*|yüzde\s+)(\d+(?:,\d+)?)(?:['’]?(?:si|sı|i|ı|u|ü))?(?:\s+(?:kaç(?:tır)?|ne kadar)(?:\s+eder)?)?[?.!]*$/u;
function rateFollowup(text:string) {
  return text.length<=150 ? rateQuestion.exec(text.trim().toLocaleLowerCase('tr-TR')) : null;
}

/** Resolve consecutive user calculations in the request; never reuse state across chats. */
export function conversationCalculation(turns:Turn[],today:Date=new Date()):string|null {
  const last=turns.at(-1);
  if(last?.role!=='user'||typeof last.content!=='string')return null;
  const days=dateDifferenceFor(last.content,today);
  if(days)return days;
  const direct=calculationFor(last.content);
  if(direct || !rateFollowup(last.content))return direct;
  const followups: RegExpExecArray[]=[];
  let previous:Calculation|null=null;
  for(let i=turns.length-1;i>=0 && i>=turns.length-24;i--){
    const turn=turns[i];
    if(turn?.role==='assistant')continue;
    if(turn?.role!=='user'||typeof turn.content!=='string')return null;
    const match=rateFollowup(turn.content);
    if(match){followups.push(match);continue;}
    previous=evaluate(turn.content);
    break;
  }
  if(!previous)return null;
  for(const match of followups.reverse()){
    const target=match[1];
    const resultRequested=target==='sonucun'||target==='çıkan sonucun';
    if(!previous.base && !resultRequested)return null;
    const amount:number=resultRequested ? previous.value : Number(previous.base!.replace(',','.'));
    const rate=Number(match[2]!.replace(',','.'));
    const value=amount*rate/100;
    if(match[2]!.replace(',','').length>12 || !Number.isFinite(value)||Math.abs(amount*rate)>Number.MAX_SAFE_INTEGER)return null;
    const literal:string=String(amount).replace('.',',');
    previous={expr:literal+' × '+match[2]+' / 100',value,base:literal};
  }
  return display(previous);
}
