// "Gelişmiş" section of Settings: what the server-side platform is doing. Every part is a
// collapsed <details> that loads its data only when opened, so Settings stays light.
import { hafizeApi } from './hafize-api.ts';
import { askConfirm } from './theme-polish.ts';
import { backupHealthRows } from './runtime-intelligence-display.ts';

type Json = Record<string, any>;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(text: string, onClick: () => void | Promise<void>, className = ''): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', async () => {
    node.disabled = true;
    try { await onClick(); } finally { node.disabled = false; }
  });
  return node;
}

function toast(text: string): void {
  const node = document.querySelector('#toast');
  if (!node) return;
  node.textContent = text;
  node.classList.remove('hidden');
  window.setTimeout(() => node.classList.add('hidden'), 2800);
}

const date = (value: unknown) => {
  const time = typeof value === 'number' ? value : Date.parse(String(value || ''));
  return Number.isFinite(time) ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(time)) : '';
};
const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1)} sn` : `${Math.round(value)} ms`);

function table(headers: string[], rows: Array<Array<string | number | Node>>): HTMLElement {
  const wrap = el('div', 'platform-table-wrap');
  const tableNode = el('table', 'platform-table');
  const head = el('tr');
  for (const header of headers) head.append(el('th', '', header));
  tableNode.append(head);
  for (const row of rows) {
    const tr = el('tr');
    for (const cell of row) {
      const td = el('td');
      if (cell instanceof Node) td.append(cell); else td.textContent = String(cell);
      tr.append(td);
    }
    tableNode.append(tr);
  }
  wrap.append(tableNode);
  return wrap;
}

function section(title: string, description: string, load: (body: HTMLElement) => Promise<void>): HTMLDetailsElement {
  const details = el('details', 'platform-section');
  const summary = el('summary', '', title);
  const body = el('div', 'platform-body');
  const hint = el('p', 'platform-hint', description);
  details.append(summary, hint, body);
  const refresh = async () => {
    body.replaceChildren(el('p', 'platform-loading', 'Yükleniyor…'));
    try {
      const content = el('div');
      await load(content);
      body.replaceChildren(content, button('Yenile', refresh, 'platform-refresh'));
    } catch (error) {
      body.replaceChildren(el('p', 'platform-error', `Yüklenemedi: ${String((error as Error)?.message || error).slice(0, 160)}`), button('Tekrar dene', refresh));
    }
  };
  details.addEventListener('toggle', () => { if (details.open) void refresh(); });
  return details;
}

const yes = (value: unknown) => (value ? 'Açık' : 'Kapalı');

function buildPanel(): HTMLElement {
  const panel = el('section', 'settings-panel platform-panel');
  panel.id = 'platformPanel';
  panel.append(el('h2', '', 'Gelişmiş'), el('p', '', 'Hafize’nin sunucu tarafındaki yetenekleri: hafıza, araştırma, görevler, uzmanlar, gözlem ve yedekleme. Bölümler açıldığında yüklenir.'));

  panel.append(section('Durum', 'Hangi yeteneklerin bu bilgisayarda hazır olduğu.', async (body) => {
    const caps = await hafizeApi.platform<Json>('/api/capabilities');
    body.append(table(['Yetenek', 'Durum'], [
      ['Şifreli hafıza', `${yes(caps.memory?.encryptedAtRest)} · anlam araması: ${yes(caps.memory?.embeddings)}`],
      ['Araştırma kaynakları', (caps.research?.engines || []).join(', ')],
      ['Görsel analiz', (caps.vision?.models || [])[0] || '—'],
      ['Görsel üretimi', caps.imageGeneration?.model || '—'],
      ['Tarayıcı (sayfa/diyagram)', yes(caps.browser?.available)],
      ['Yerel model (çevrimdışı)', caps.localModel?.enabled ? `Açık · son sağlayıcı: ${caps.localModel?.lastProvider}` : 'Kapalı'],
      ['Yedekleme', caps.backup?.configured ? `Açık (${caps.backup?.target})` : 'Kapalı — .env içinde HAFIZE_BACKUP_DIR ve HAFIZE_BACKUP_PASSPHRASE ayarlanmalı'],
      ['Çalışma klasörü', String(caps.workspace || '')],
      ['Uzman ajan sayısı', String(caps.experts ?? 0)],
      ['OpenTelemetry dışa aktarımı', yes(caps.observability?.otlp)]
    ]));
  }));

  panel.append(section('Hafıza model geçişi', 'Yalnız kendi özel hafıza kayıtlarının vektörlerini seçili embedding modeliyle yeniden oluşturur. Otomatik geçmiş veri aktarımı yapılmaz.', async(body)=>{
    const path='/api/memory/embedding-migration';
    const report=el('p','platform-hint');
    const action=button('Onayla ve en çok 2 kaydı işle',async()=>{
      if(!target)return;
      if(!window.confirm('Seçili embedding modeli ('+target+') en çok 2 özel hafıza notunun metnini işleyecek. Uzak modelse metin mevcut sağlayıcıya gönderilir. Devam edilsin mi?'))return;
      try{const result=await hafizeApi.platform<Json>(path,'POST',{confirm:true,targetModel:target});report.textContent=`Durum: ${result.state==='complete'?'Tamamlandı':result.state==='unavailable'?'Model erişilemiyor; eski vektörler korundu':result.state==='cancelled'?'Kesildi':'Kısmi'} · Güncellenen: ${result.migrated} · Kalan: ${result.remaining}. Sonraki grup için 30 saniye sonra Yenile.`;action.hidden=true;}
      catch{report.textContent='Geçiş başlatılamadı veya sonucu doğrulanamadı. Bir süre sonra Yenile ile durumu kontrol edin.';}
    });
    const status=await hafizeApi.platform<Json>(path);
    const target=typeof status.targetModel==='string'?status.targetModel:null;
    body.append(el('p','platform-hint',target?`Hedef: ${target} · Uyumlu: ${status.ready} / ${status.total} · Kalan: ${status.remaining}`:'Yapılandırılmış embedding modeli yok.'),report);
    if(target&&Number(status.remaining)>0){if(status.busy||Number(status.retryInMs)>0){body.append(el('p','platform-hint','Geçiş meşgul. Bir süre sonra Yenile.'));}else body.append(action);}
  }));

  panel.append(section('Gözlem (son 24 saat)', 'Yanıt süreleri, araç başarı oranları, token kullanımı ve geri bildirimler.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/observability/summary?hours=24');
    const satisfaction = data.feedback?.satisfaction;
    body.append(el('p', 'platform-kpis', `Toplam token: ${Number(data.tokens?.total || 0).toLocaleString('tr-TR')} · Memnuniyet: ${satisfaction === null || satisfaction === undefined ? '—' : `%${Math.round(satisfaction * 100)}`} (👍 ${data.feedback?.up || 0} / 👎 ${data.feedback?.down || 0}) · Doğrulanamayan yanıt: ${data.hallucinationFlags || 0}`));
    body.append(table(['İşlem', 'Adet', 'p50', 'p99', 'Hata'], (data.operations || []).map((op: Json) => [op.name, op.count, ms(op.p50Ms), ms(op.p99Ms), `%${Math.round(op.errorRate * 100)}`])));
    body.append(el('p', 'platform-hint', 'Çalıştı: araç hatasız döndü. Doğrulandı: sonuç kendi kanıtını taşıyordu (geri okuma, CI gibi). Çalışmış olması doğrulandığı anlamına gelmez.'));
    body.append(table(['Araç / beceri', 'Çalıştı', 'Doğrulandı', 'Hatalı', 'Başarı'], (data.tools || []).map((tool: Json) => [tool.name, tool.ok, tool.verified ?? 0, tool.error, `%${Math.round(tool.successRate * 100)}`])));
    body.append(table(['Amaç', 'Model', 'Token', 'Çağrı'], (data.tokens?.byModel || []).map((row: Json) => [row.purpose, String(row.model).split('/').pop(), (row.promptTokens + row.completionTokens).toLocaleString('tr-TR'), row.calls])));
    if ((data.intents || []).length) {
      const names: Record<string, string> = { image: 'Görsel', develop: 'Geliştirme', memory: 'Hafıza', schedule: 'Zamanlama', device: 'Cihaz', browse: 'Tarayıcı', email: 'E-posta', weather: 'Hava', research: 'Araştırma', question: 'Soru', chat: 'Sohbet' };
      body.append(el('p', 'platform-hint', 'İstek türü tahmini kurallarla yapılır ve modelin araç seçimini değiştirmez. Uyum, tahminin o turda gerçekten kullanılan araçlarla örtüşme oranıdır; zamanlama, cihaz ve genel sorular araçla ölçülmez.'));
      body.append(table(['İstek türü', 'Adet', 'Uyum', 'Başka araç', 'Araçsız'], data.intents.map((row: Json) => [names[row.intent] || row.intent, row.count, row.agreementRate === null || row.agreementRate === undefined ? '—' : `%${Math.round(row.agreementRate * 100)}`, row.otherTools, row.noTools])));
    }
    const lacking = data.requestUnderstanding?.missingByIntent || [];
    if (lacking.length) {
      const labels: Record<string, string> = { image: 'Görsel üretme', develop: 'Kod ve depo', memory: 'Kalıcı hafıza', browse: 'Web sayfası açma', email: 'E-posta', weather: 'Hava durumu', research: 'Web araştırması' };
      body.append(el('p', 'platform-hint', `Gereken aracı o oturumda bulunmayan istek: ${data.requestUnderstanding.missingTools}. Bu isteklerde Hafize'ye eksik yeteneği söylemesi ve sonuç uydurmaması bildirildi.`));
      body.append(table(['Eksik yetenek', 'İstek'], lacking.map((row: Json) => [labels[row.intent] || row.intent, row.count])));
    }
    if ((data.feedback?.byVariant || []).length) body.append(table(['Yanıt üslubu (A/B)', '👍', '👎'], data.feedback.byVariant.map((row: Json) => [row.variant, row.up, row.down])));
  }));

  panel.append(section('Uzman ajanlar', 'Alan uzmanları, sağlık durumları ve günlük kotaları.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/experts');
    body.append(table(['Uzman', 'Yetenekler', 'Güven', 'Sağlık', 'Bugün'], (data.experts || []).map((card: Json) => [
      card.name,
      (card.capabilities || []).slice(0, 5).join(', '),
      card.trustLevel,
      card.health?.healthy ? 'Sağlıklı' : `Sorun: ${(card.health?.reasons || []).join('; ')}`,
      `${card.health?.quota?.calls || 0}/${card.quota?.callsPerDay} çağrı`
    ])));
  }));

  panel.append(section('Çok adımlı görevler', 'Hafize’nin planlayıp yürüttüğü görevler; kayıt noktasından devam edebilir.', async (body) => {
    const goal=el('textarea','platform-input');goal.rows=3;goal.maxLength=1000;goal.placeholder='Örn. Bir konu hakkında kaynaklı kapsamlı araştırma yap';goal.setAttribute('aria-label','Bağımsız araştırma hedefi');
    body.append(el('p','platform-hint','Bağımsız araştırma görevi yalnız kamuya açık web kaynaklarını kullanır; sohbet kapansa da çalışan sunucu sürecinde devam eder. Sunucu uyursa veya yeniden başlarsa kesilebilir. Özel veri veya erişim anahtarı girmeyin.'),goal,button('Bağımsız araştırma başlat',async()=>{
      const value=goal.value.trim();if(!value){toast('Önce araştırma hedefini yaz.');return;}
      try{const result=await hafizeApi.platform<Json>('/api/orchestrator/runs','POST',{goal:value});toast(result.accepted?'Görev kabul edildi; durumunu Yenile ile izle.':'Görev kabul edilmedi.');goal.value='';}catch{toast('Araştırma görevi başlatılamadı.');}
    }));
    const data = await hafizeApi.platform<Json>('/api/orchestrator/runs');
    const labels: Record<string, string> = { running: 'Çalışıyor', awaiting_approval: 'Onay bekliyor', succeeded: 'Tamamlandı', failed: 'Başarısız', aborted: 'Durduruldu' };
    if (!(data.runs || []).length) { body.append(el('p', 'platform-empty', 'Henüz çok adımlı görev yok.')); return; }
    const runPath=(run:Json,tail='')=>`/api/orchestrator/runs/${encodeURIComponent(String(run.id))}${tail}`;
    const stepList=(title:string,steps:Json[]|undefined,describe:(step:Json)=>string=(step)=>String(step.title||step.id))=>{if(!steps?.length)return null;const block=el('div');block.append(el('p','platform-hint',title));const list=el('ul');for(const step of steps){const item=el('li');item.textContent=describe(step);list.append(item);}block.append(list);return block;};
    const showDetail=async(run:Json)=>{
      try{
        const state=await hafizeApi.platform<Json>(runPath(run));const view=state.progress||{};
        const detail=el('div','platform-task-detail');
        detail.append(el('p','platform-hint',`${String(state.goal||'')} · ${(view.done||[]).length}/${view.total||0} adım tamamlandı${view.paused?' · duraklatıldı':view.interrupted?' · kesintiye uğradı':''}${view.instructions?` · ${view.instructions} ek talimat`:''}`));
        for(const block of [stepList('Şimdi çalışan',view.current),stepList('Sıradaki',view.next),stepList('Onay bekleyen',view.awaitingApproval),stepList('Başarısız adımlar',view.failed,(step)=>`${String(step.title||step.id)}: ${String(step.error||'')}`),stepList('Tamamlananlar',view.done)])if(block)detail.append(block);
        if(view.resumeBlockedBy==='BUDGET_EXHAUSTED')detail.append(el('p','platform-hint','Bu görev ayrılan bütçeyi bitirdi; devam etmek için yeni bir görev başlatın.'));
        if(state.finalAnswer)detail.append(el('p','platform-hint',String(state.finalAnswer)));
        if((state.constraints||[]).length)detail.append(el('p','platform-hint',`Talimatlar: ${(state.constraints||[]).join(' · ')}`));
        detail.append(table(['Adım','Durum'],(state.plan||[]).map((step:Json)=>[String(step.title||step.id),String(state.steps?.[step.id]?.status||'—')])));
        body.querySelector('.platform-task-detail')?.remove();body.append(detail);
      }catch{toast('Görev ayrıntısı alınamadı.');}
    };
    const instructionInput=el('input','platform-input') as HTMLInputElement;instructionInput.maxLength=300;instructionInput.placeholder='Örn. Yalnızca 2026 verisini kullan';instructionInput.setAttribute('aria-label','Göreve eklenecek talimat');
    body.append(el('p','platform-hint','Bir göreve talimat eklemek için önce aşağıya yazın, sonra o görevin satırındaki Talimat ekle düğmesine basın. Çalışan görev talimatı bir sonraki adımda okur; duraklatılmış görev sürdürüldüğünde okur.'),instructionInput);
    body.append(table(['Hedef', 'Durum', 'İlerleme', 'Güncelleme', ''], (data.runs || []).map((run: Json) => [
      String(run.goal).slice(0, 90),
      run.interrupted?'Kesintiye uğradı':run.restoredHistoryOnly?'Yedekten geçmiş':run.progress?.paused?'Duraklatıldı':labels[run.status] || run.status,
      run.progress?`${run.progress.done}/${run.progress.total}${run.progress.awaitingApproval?` · ${run.progress.awaitingApproval} onay`:''}${run.progress.failed?` · ${run.progress.failed} hata`:''}`:'—',
      date(run.updatedAt),
      (()=>{const actions=el('div');actions.append(button('Ayrıntı',()=>showDetail(run)));
        if(run.activeInProcess){
          actions.append(button('Duraklat',async()=>{try{const result=await hafizeApi.platform<Json>(runPath(run,'/pause'),'POST',{});toast(result.paused?'Görev bir sonraki kayıt noktasında duracak; Sürdür ile devam edebilirsiniz.':'Görev artık çalışmıyor.');}catch{toast('Görev duraklatılamadı.');}}));
          actions.append(button('İptal et',async()=>{const result=await hafizeApi.platform<Json>(runPath(run,'/cancel'),'POST',{});toast(result.cancelled?'İptal isteği gönderildi.':'Görev artık çalışmıyor.');}));
        }
        if(run.progress?.resumable&&!run.activeInProcess)actions.append(button('Sürdür',async()=>{try{await hafizeApi.platform<Json>(runPath(run,'/resume'),'POST',{});toast('Görev kaldığı yerden sürüyor; tamamlanan adımlar yeniden çalışmaz.');}catch{toast('Görev sürdürülemedi.');}}));
        if(run.status!=='succeeded'&&run.status!=='failed'&&!run.restoredHistoryOnly)actions.append(button('Talimat ekle',async()=>{const text=instructionInput.value.trim();if(!text){toast('Önce talimatı yukarıdaki kutuya yazın.');return;}try{const result=await hafizeApi.platform<Json>(runPath(run,'/instructions'),'POST',{instruction:text});toast(result.status==='duplicate'?'Bu talimat zaten var.':result.status==='queued'?'Talimat bir sonraki adımda okunacak.':'Talimat kaydedildi; görev sürdürüldüğünde okunacak.');instructionInput.value='';}catch{toast('Talimat eklenemedi.');}}));
        return actions;})()
    ])));
  }));

  panel.append(section('Zekâ ölçümü (Benchmark 2.0)', 'Sürüm testleri ile gerçek kullanım ayrı gösterilir; tek bir puanda birleştirilmez. Ölçülmeyen alan "ölçülmedi" olarak kalır.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/benchmark');
    const release = data.release || {};
    const errorLabels: Record<string, string> = { assertion: 'beklenti tutmadı', timeout: 'zaman aşımı', exception: 'hata fırlattı', no_result: 'sonuç yok' };
    const cell = (tier: Json) => {
      if (!tier || tier.status !== 'measured') return 'ölçülmedi';
      const errors = Object.entries(tier.errors || {}).map(([kind, count]) => `${count} ${errorLabels[kind] || kind}`).join(', ');
      return `${tier.passed}/${Number(tier.passed) + Number(tier.failed)}${tier.ms != null ? ` · ${(Number(tier.ms) / 1000).toFixed(1)} sn` : ''}${tier.modelCalls != null ? ` · ${tier.modelCalls} model çağrısı` : ''}${errors ? ` · ${errors}` : ''}`;
    };
    if (!release.available) body.append(el('p', 'platform-empty', 'Kayıtlı sürüm ölçümü yok.'));
    else {
      body.append(el('p', 'platform-hint', `Sürüm ölçümü: ${String(release.commit)} (${date(Date.parse(String(release.at)))}), sürüm ${release.version}. Deterministik ve simülasyon katmanları gerçek model kullanmaz. Gerçek model katmanı: ${release.realModelTier?.ran ? 'çalıştı' : `çalışmadı (${String(release.realModelTier?.reason || 'neden yok')})`}.${(release.regressions || []).length ? ` Önceki ölçüme göre gerileme: ${(release.regressions || []).join('; ')}` : release.comparedWith ? ' Önceki ölçüme göre gerileme yok.' : ''}`));
      body.append(table(['Alan', 'Deterministik', 'Simülasyon', 'Gerçek model', 'Kişi/cihaz onayı'], (release.areas || []).map((area: Json) => [String(area.name), cell(area.deterministic), cell(area.simulation), cell(area.realModel), area.acceptance ? `${area.acceptance} madde bekliyor` : '—'])));
    }
    const real = data.realUser || {};
    body.append(el('p', 'platform-hint', `Gerçek kullanım (bu sunucunun son 7 gündeki ${real.turns || 0} turu, telemetriden; metin kullanılmaz):`));
    if (!(real.intents || []).length) body.append(el('p', 'platform-empty', 'Bu dönemde kayıtlı tur yok.'));
    else body.append(table(['Niyet', 'Tur', 'Çözüldü', 'Araç hatası', 'Belirsiz', 'Bütçe doldu', 'Süre (p50 / p95)', 'İlk yanıt (p50 / p95)', 'Model çağrısı'], (real.intents || []).map((row: Json) => [String(row.intent), Number(row.turns), Number(row.resolved), Number(row.toolFailures), Number(row.uncertain), Number(row.budgetFull), `${row.p50Ms != null ? (Number(row.p50Ms) / 1000).toFixed(1) : '—'} / ${row.p95Ms != null ? (Number(row.p95Ms) / 1000).toFixed(1) : '—'} sn`,
      Number(row.firstTextMeasured) ? `${(Number(row.firstTextP50Ms) / 1000).toFixed(1)} / ${(Number(row.firstTextP95Ms) / 1000).toFixed(1)} sn (${row.firstTextMeasured} tur)` : 'ölçülmedi',
      Number(row.modelCallsMeasured) ? `toplam ${row.modelCallsTotal}, tur başına ${row.modelCallsP50}` : 'ölçülmedi'])));
  }));

  panel.append(section('Kontrollü öğrenme', 'Hafize’nin zorlandığı tur türleri ve izinle verdiğiniz örnekler. Hafize kendi kurallarını, izinlerini veya güvenlik ayarlarını buradan değiştirmez.', async (body) => {
    const classLabels: Record<string, string> = { user_rejected: 'Beğenilmeyen yanıt', unresolved_answer: 'Çözülemeyen yanıt', tool_failure: 'Araç hatası', missing_tool: 'Eksik araç', intent_uncertain: 'Belirsiz niyet', intent_disagreement: 'Niyet ile kullanılan araç uyuşmadı', round_budget_exhausted: 'Araç turu bütçesi doldu' };
    const routeLabels: Record<string, string> = { regression_scenario: 'Regresyon senaryosu', routing: 'Yönlendirme', model: 'Model', tooling: 'Araç', budget: 'Bütçe' };
    const report = await hafizeApi.platform<Json>('/api/learning/report');
    body.append(el('p', 'platform-hint', `Son 7 günde ${report.turns || 0} tur; ${report.turnsWithIssue || 0} turda en az bir sorun işareti var. Beğenilmeyen yanıt yalnız sizin geri bildiriminizden sayılır.`));
    body.append(table(['Sorun türü', 'Sayı', 'Önerilen iyileştirme'], Object.entries(report.counts || {}).map(([name, count]) => [classLabels[name] || name, Number(count), routeLabels[String(report.routes?.[name])] || '—'])));
    const text = el('textarea', 'platform-input'); text.rows = 2; text.maxLength = 500; text.placeholder = 'Hafize’nin yanlış anladığı isteği yazın'; text.setAttribute('aria-label', 'Örnek istek');
    const intent = el('select', 'platform-input') as HTMLSelectElement; intent.setAttribute('aria-label', 'Beklenen niyet');
    for (const [value, label] of [['weather', 'Hava durumu'], ['email', 'E-posta'], ['schedule', 'Takvim ve hatırlatma'], ['memory', 'Hafıza'], ['research', 'Araştırma'], ['browse', 'Web sayfası'], ['image', 'Görsel'], ['develop', 'Kod ve geliştirme'], ['device', 'Cihaz'], ['question', 'Soru'], ['chat', 'Sohbet']]) { const option = el('option', '', label) as HTMLOptionElement; option.value = value; intent.append(option); }
    const consentLabel = el('label', 'platform-hint'); const consent = el('input') as HTMLInputElement; consent.type = 'checkbox'; consentLabel.append(consent, document.createTextNode(' Bu metnin, Hafize’yi iyileştirmek için regresyon örneği olarak saklanmasına izin veriyorum. Kişisel bilgi yazmayın.'));
    body.append(text, intent, consentLabel, button('Örneği öner', async () => {
      if (!text.value.trim()) { toast('Önce örneği yazın.'); return; }
      if (!consent.checked) { toast('Saklamak için izin kutusunu işaretleyin.'); return; }
      try { const result = await hafizeApi.platform<Json>('/api/learning/candidates', 'POST', { text: text.value.trim(), expectedIntents: [intent.value], consent: true }); toast(result.duplicate ? 'Bu örnek zaten kayıtlı.' : 'Örnek inceleme için kaydedildi.'); text.value = ''; consent.checked = false; } catch { toast('Örnek kaydedilemedi.'); }
    }));
    const data = await hafizeApi.platform<Json>('/api/learning/candidates');
    const statusLabels: Record<string, string> = { proposed: 'İnceleme bekliyor', approved: 'Onaylandı', dismissed: 'Yok sayıldı' };
    if (!(data.candidates || []).length) { body.append(el('p', 'platform-empty', 'Henüz örnek yok.')); return; }
    const decide = (id: string, status: string) => async () => { try { await hafizeApi.platform<Json>(`/api/learning/candidates/${encodeURIComponent(id)}`, 'PATCH', { status }); toast(status === 'approved' ? 'Onaylandı; dışa aktarımda yer alacak.' : 'Yok sayıldı.'); } catch { toast('Karar kaydedilemedi.'); } };
    body.append(table(['Örnek', 'Beklenen', 'Durum', ''], (data.candidates || []).map((item: Json) => [
      String(item.text).slice(0, 120), (item.expectedIntents || []).join(', '), statusLabels[item.status] || item.status,
      (() => { const actions = el('div'); if (item.status !== 'approved') actions.append(button('Onayla', decide(item.id, 'approved'))); if (item.status !== 'dismissed') actions.append(button('Yok say', decide(item.id, 'dismissed'))); actions.append(button('Sil', async () => { try { await hafizeApi.platform<Json>(`/api/learning/candidates/${encodeURIComponent(item.id)}`, 'DELETE'); toast('Örnek silindi.'); } catch { toast('Örnek silinemedi.'); } })); return actions; })()
    ])));
    body.append(el('p', 'platform-hint', 'Onaylanan örnekler kendiliğinden uygulanmaz. Dışa aktarılan dosya değerlendirme kümesine PR ile eklenir; CI geçmeden canlıya çıkmaz.'), button('Onaylananları dışa aktar', async () => {
      try { const exported = await hafizeApi.platform<Json>('/api/learning/export'); const blob = new Blob([JSON.stringify(exported, null, 1)], { type: 'application/json' }); const link = el('a') as HTMLAnchorElement; link.href = URL.createObjectURL(blob); link.download = 'hafize-ogrenme-ornekleri.json'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000); } catch { toast('Dışa aktarılamadı.'); }
    }));
  }));

  panel.append(section('Geri alınabilir işlemler', 'Hafize’nin yaptığı değişiklikler (hafıza, dosya, görsel); istersen geri alabilirsin.', async (body) => {
    const data = await hafizeApi.listActions();
    if (!(data.actions || []).length) { body.append(el('p', 'platform-empty', 'Kayıtlı işlem yok.')); return; }
    body.append(table(['İşlem', 'Zaman', ''], (data.actions || []).map((action: Json) => [
      String(action.summary),
      date(action.createdAt),
      action.status === 'done' ? button('Geri al', async () => {
        try { await hafizeApi.undoAction(String(action.id)); toast('İşlem geri alındı.'); } catch { toast('Geri alınamadı.'); }
      }) : 'Geri alındı'
    ])));
  }));

  panel.append(section('Görseller', 'Üretilen, yüklenen ve çizilen görseller.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/images');
    if (!(data.images || []).length) { body.append(el('p', 'platform-empty', 'Henüz görsel yok.')); return; }
    const grid = el('div', 'platform-gallery');
    for (const image of (data.images || []).slice(0, 40)) {
      const figure = el('figure');
      const link = el('a');
      link.href = `/api/images/${image.id}`;
      link.target = '_blank';
      link.rel = 'noopener';
      const img = el('img');
      img.src = `/api/images/${image.id}`;
      img.alt = String(image.prompt || image.model).slice(0, 120);
      img.loading = 'lazy';
      link.append(img);
      const caption = el('figcaption', '', `${String(image.model).replace('upload', 'yüklenen')} · ${date(image.createdAt)}`);
      figure.append(link, caption, button('Sil', async () => { await hafizeApi.platform(`/api/images/${image.id}`, 'DELETE'); figure.remove(); }));
      grid.append(figure);
    }
    body.append(grid);
  }));

  panel.append(section('Beceriler (skills)', 'Hazır ve kullanıcı becerileri; imzalı paket güncellemeleri.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/skills/catalog');
    body.append(table(['Beceri', 'Açıklama', 'Risk', 'Kaynak'], (data.skills || []).map((skill: Json) => [skill.name, skill.description, skill.riskLevel, skill.source === 'user' ? 'kullanıcı' : 'hazır'])));
    if ((data.errors || []).length) body.append(el('p', 'platform-error', `Yüklenemeyen beceri dosyaları: ${data.errors.map((item: Json) => `${item.file} (${item.error})`).join(', ')}`));
    body.append(button('Güncellemeleri denetle', async () => {
      try { const result = await hafizeApi.platform<Json>('/api/skills/updates', 'POST', {}); toast(`Güncelleme denetimi: ${result.installed || 0} paket kuruldu.`); } catch { toast('Güncelleme kaynağı (HAFIZE_SKILL_FEED_URL) ayarlı değil veya erişilemedi.'); }
    }));
  }));

  panel.append(section('Yedekleme', 'Şifreli yedekler; özel GitHub deposuna, Upstash\'e, klasöre veya WebDAV sunucusuna.', async (body) => {
    const data = await hafizeApi.platform<Json>('/api/backup');
    if (!data.configured) {
      body.append(el('p', 'platform-empty', 'Yedekleme kapalı. Render ortamında HAFIZE_BACKUP_GITHUB_REPO ve HAFIZE_BACKUP_GITHUB_TOKEN (özel depo, ince ayarlı anahtar) tanımlı olmalı; yerel kurulumda HAFIZE_BACKUP_DIR veya HAFIZE_BACKUP_WEBDAV_URL kullanılabilir.'));
      return;
    }
    const targets: Record<string, string> = { github: 'özel GitHub deposu', upstash: 'Upstash', folder: 'klasör', webdav: 'WebDAV' };
    body.append(el('p', 'platform-kpis', (data.last ? `Son yedek: ${date(data.last.at)} · ${data.last.memories} not, ${data.last.images} görsel` : 'Sunucu açıldığından beri yeni yükleme yok; son başarılı yedek aşağıda.') + (typeof data.target === 'string' && targets[data.target] ? ` · Hedef: ${targets[data.target]}` : '')));
    const health = backupHealthRows(data.health);
    if (health.length) body.append(table(['Durum', ''], health.map((row) => [row.label, row.value])));
    // Records held from an older second copy: the owner recovers or lets go of each one.
    const held = await hafizeApi.platform<Json>('/api/backup/held').catch(() => null);
    const DECISIONS: Record<string, string> = { recoverable: 'güvenle kurtarılabilir', unverified: 'silinip silinmediği doğrulanamadı', newer: 'etkin kayıttan daha yeni' };
    const KINDS: Record<string, string> = { memory: 'Not', rule: 'Kural', task_result: 'Görev sonucu' };
    const OUTCOMES: Record<string, string> = { recovered: 'Geri alındı.', deleted: 'Bu kayıt silinmiş; geri yüklenmedi.', present: 'Daha yeni hali zaten var.', conflict: 'Aynı adlı veya sınırı aşan kayıt var; geri alınamadı.', discarded: 'Bırakıldı; silinmiş olarak işaretlendi.' };
    const heldRows = Array.isArray(held?.held) ? held!.held as Json[] : [];
    if (heldRows.length) {
      body.append(el('p', 'platform-kpis', 'Eski kopyada bulunup bekletilen kayıtların. Hiçbiri kendiliğinden etkin hafızaya eklenmez.'));
      const act = (row: Json, action: 'recover' | 'discard') => async () => {
        const question = action === 'recover' ? 'Silindiği bilinen kayıtlar yine de geri gelmez.' : 'Kayıt bekletme alanından çıkar ve silinmiş sayılır.';
        if (!await askConfirm(question, { title: action === 'recover' ? 'Bu kayıt geri alınsın mı?' : 'Bu kayıt bırakılsın mı?', ok: action === 'recover' ? 'Geri al' : 'Bırak' })) return;
        const result = await hafizeApi.platform<Json>(`/api/backup/held/${row.kind}/${encodeURIComponent(String(row.id))}/${action}`, 'POST', { scope: row.ownerScope === 'shared' ? 'shared' : 'own' });
        toast(OUTCOMES[String(result.outcome)] ?? 'İşlem doğrulanamadı.');
      };
      body.append(table(['Kayıt', 'Durum', ''], heldRows.slice(0, 100).map((row) => {
        const actions = el('div');
        actions.append(button('Geri al', act(row, 'recover')), button('Bırak', act(row, 'discard')));
        return [`${KINDS[String(row.kind)] ?? 'Kayıt'}: ${String(row.preview ?? '')}`, `${DECISIONS[String(row.decision)] ?? ''} · ${date(row.version)}`, actions];
      })));
    }
    body.append(table(['Yedek dosyası', ''], (data.snapshots || []).slice(-10).reverse().map((name: string) => [name, button('Geri yükle', async () => {
      if (!await askConfirm('Daha yeni kayıtların üzerine yazılmaz.', { title: `${name} geri yüklensin mi?`, ok: 'Geri yükle' })) return;
      const result = await hafizeApi.platform<Json>('/api/backup/restore', 'POST', { name });
      toast(`Geri yüklendi: ${result.memories} not, ${result.images} görsel, ${result.restoredRuns||0} görev.`);
    })])));
    body.append(button('Şimdi yedekle', async () => {
      try {
        const result = await hafizeApi.platform<Json>('/api/backup', 'POST', {});
        const messages: Record<string, string> = { unchanged: 'Değişiklik yok; son yedek güncel.', empty: 'Yedeklenecek kayıt yok; boş bir kopya yüklenmedi.', too_soon: 'Az önce yedeklendi; birkaç dakika sonra tekrar deneyin.' };
        toast(result.outcome === 'uploaded' || (!result.outcome && result.name) ? `Yedek alındı: ${result.name}` : messages[String(result.outcome)] ?? 'Yedek durumu doğrulanamadı.');
      } catch { toast('Yedek alınamadı.'); }
    }));
  }));
  panel.append(section('Acil durdurma', 'Hafize\'nin kendi başına yürüttüğü her işi şimdi durdurur ve otomasyonları sen devam ettirene kadar bekletir.', async (body) => {
    const labels: Record<string, string> = { agentTurns: 'görev', orchestratorRuns: 'çok adımlı çalışma', browser: 'tarayıcı', schedules: 'zamanlayıcı döngüsü', storage: 'durdurma kaydı', cloud: 'bulut durdurma kaydı' };
    const summary = (state: Json) => {
      const parts = Object.entries(state.stopped || {}).map(([name, count]) => `${count} ${labels[name] ?? name}`);
      const failed = (state.failed || []).map((name: string) => labels[name] ?? name);
      return `Durduruldu: ${parts.length ? parts.join(', ') : 'çalışan iş yoktu'}.${failed.length ? ` Durdurulamayan: ${failed.join(', ')}.` : ''}`;
    };
    const status = el('p', 'platform-kpis');
    const render = (state: Json) => {
      const cloud = state.cloud === 'checking' ? ' Bulut durdurma kaydı kontrol ediliyor.' : state.cloud === 'missing' ? ' İlk bulut kaydı henüz yok; otomasyonları açmak için Devam et düğmesiyle onay ver.' : state.cloud === 'unavailable' ? ' Bulut durdurma kaydı doğrulanamadı; otomasyonlar bekliyor.' : state.cloud === 'ready' ? ' Özel depodaki şifreli kontrol kaydı doğrulandı.' : ' Yalnız yerel kayıt var; disk kaybında korunmaz.';
      status.textContent = (state.active
        ? `Otomasyonlar bekliyor${state.engagedAt ? ` (${date(state.engagedAt)})` : ''}. Sohbet ve şifreli yedek sürer.${(state.failed || []).includes('storage') ? ' Yerel kayıt doğrulanamadı; sunucu yeniden başlatılmamalı.' : ''}`
        : 'Çalışıyor. Durdurma, şu an çalışan görevleri, çok adımlı çalışmaları ve tarayıcıyı keser; zamanlanmış işleri bekletir.') + cloud;
    };
    render(await hafizeApi.platform<Json>('/api/emergency-stop'));
    body.append(status);
    body.append(button('Her şeyi durdur', async () => {
      if (!await askConfirm('Çalışan görevler iptal edilir ve kaldığı yerden sürmez. Zamanlanmış işler sen devam ettirene kadar bekler.', { title: 'Hafize durdurulsun mu?', ok: 'Durdur' })) return;
      try { const state = await hafizeApi.platform<Json>('/api/emergency-stop', 'POST', {}); render(state); toast(summary(state)); } catch { toast('Durdurma isteği sunucuya ulaşmadı.'); }
    }));
    body.append(button('Devam et', async () => {
      try { const state = await hafizeApi.platform<Json>('/api/emergency-stop', 'DELETE'); render(state); toast(state.active ? 'Otomasyonlar hâlâ durdurulmuş durumda; sürdürme doğrulanamadı.' : 'Otomasyonlar yeniden açıldı.'); } catch { toast('Devam isteği sunucuya ulaşmadı.'); }
    }));
  }));
  return panel;
}

function mount(): boolean {
  const workspace = document.querySelector('#settingsWorkspace');
  if (!workspace) return false;
  if (!workspace.querySelector('#platformPanel')) workspace.append(buildPanel());
  return true;
}

if (!mount()) {
  const observer = new MutationObserver(() => { if (mount()) observer.disconnect(); });
  observer.observe(document.body, { childList: true, subtree: true });
}
