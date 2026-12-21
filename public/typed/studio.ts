function byId(id: 'voice' | 'rate'): HTMLSelectElement;
function byId(id: 'scene'): HTMLTemplateElement;
function byId(id: 'read' | 'stop'): HTMLButtonElement;
function byId(id: string): HTMLElement;
function byId(id: string) { return document.getElementById(id)!; }
const scenes = byId('scenes');
const synth = window.speechSynthesis;
const status = (message: string) => { byId('status').textContent = message; };
let generation = 0;

function addScene() {
  const previous = scenes.lastElementChild;
  const start = Number(previous?.querySelectorAll('input')[1]?.value || 0);
  const row = byId('scene').content.firstElementChild!.cloneNode(true) as HTMLFieldSetElement;
  const [from, to] = row.querySelectorAll('input');
  from.value = start;
  to.value = start + 5;
  scenes.append(row);
  row.querySelector('button')!.onclick = () => { stop(); row.remove(); numberScenes(); };
  numberScenes();
  row.querySelector('textarea')!.focus();
}

function numberScenes() {
  [...scenes.children].forEach((row, i) => { row.querySelector('legend')!.textContent = 'Sahne ' + (i + 1); });
}

function timeline() {
  let last = 0;
  if (!scenes.children.length) throw Error('En az bir sahne ekle.');
  return [...scenes.children].map((row, i) => {
    const [from, to] = [...row.querySelectorAll('input')].map(input => Math.round(input.valueAsNumber * 1000));
    const text = row.querySelector('textarea')!.value.trim();
    if (!text || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < last || to <= from)
      throw Error('Sahne ' + (i + 1) + ' için metni ve zaman aralığını kontrol et. Sahneler çakışamaz.');
    last = to;
    return { from, to, text };
  });
}

function timestamp(ms: number, decimal: string) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' +
    pad(Math.floor(ms / 1000) % 60) + decimal + String(ms % 1000).padStart(3, '0');
}

function download(ext: 'vtt' | 'srt') {
  const vtt = ext === 'vtt';
  const decimal = vtt ? '.' : ',';
  const cues = timeline().map(({from, to, text}, index) => {
    let caption = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]*\n+/g, '\n');
    if (vtt) caption = caption.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return [String(index + 1), timestamp(from, decimal) + ' --> ' + timestamp(to, decimal), caption].join('\n');
  });
  const blob = new Blob([(vtt ? 'WEBVTT\n\n' : '') + cues.join('\n\n') + '\n'], {type:vtt ? 'text/vtt;charset=utf-8' : 'application/x-subrip'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'hafize-altyazi.' + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  status(link.download + ' hazır.');
}

function stop() {
  generation++;
  synth?.cancel();
}
function read() {
  const entries = timeline();
  stop();
  const token = generation;
  const voice = synth.getVoices().find(v => v.voiceURI === byId('voice').value);
  function next(i: number) {
    if (token !== generation) return;
    if (i === entries.length) { status('Seslendirme tamamlandı.'); return; }
    const utterance = new SpeechSynthesisUtterance(entries[i].text);
    utterance.lang = voice?.lang || 'tr-TR';
    if (voice) utterance.voice = voice;
    utterance.rate = Number(byId('rate').value);
    utterance.onend = () => next(i + 1);
    utterance.onerror = () => { if (token === generation) status('Cihaz bu sesi oynatamadı.'); };
    status('Sahne ' + (i + 1) + ' okunuyor.');
    synth.speak(utterance);
  }
  next(0);
}
const isTurkish = (voice: SpeechSynthesisVoice) => String(voice.lang || '').toLowerCase().replace('_', '-').startsWith('tr');
let voicePicked = false;
function refreshVoices() {
  const menu = byId('voice');
  const selected = menu.value;
  const voices = synth.getVoices();
  const turkish = voices.filter(isTurkish), others = voices.filter(voice => !isTurkish(voice));
  menu.replaceChildren(new Option('Cihaz varsayılanı', ''));
  // Turkish voices first, so a Turkish script is read by a Turkish voice without scrolling past twenty languages.
  const group = (label: string, list: SpeechSynthesisVoice[]) => {
    if (!list.length) return;
    const node = document.createElement('optgroup'); node.label = label;
    for (const voice of list) node.append(new Option(voice.name + ' · ' + voice.lang, voice.voiceURI));
    menu.append(node);
  };
  group('Türkçe', turkish); group('Diğer diller', others);
  const keep = [...menu.options].some(option => option.value === selected) ? selected : '';
  menu.value = voicePicked ? keep : (keep || turkish[0]?.voiceURI || '');
  byId('voice-note').textContent = voices.length && !turkish.length ? 'Bu cihazda Türkçe ses yok; metin başka dildeki bir sesle okunabilir.' : '';
}
byId('voice').addEventListener('change', () => { voicePicked = true; });
const guarded = (action: () => void) => () => { try { action(); } catch (err) { status(err instanceof Error ? err.message : String(err)); } };
byId('add').onclick = addScene;
byId('srt').onclick = guarded(() => download('srt'));
byId('vtt').onclick = guarded(() => download('vtt'));
byId('read').onclick = guarded(read);
byId('stop').onclick = () => { stop(); status('Durduruldu.'); };
if (synth) {
  refreshVoices();
  synth.addEventListener('voiceschanged', refreshVoices);
  window.addEventListener('pagehide', stop);
} else {
  byId('read').disabled = byId('stop').disabled = true;
  status('Bu tarayıcı seslendirmeyi desteklemiyor. Altyazı dışa aktarımı kullanılabilir.');
}
addScene();
