/** Owner-configured, dedicated static-site repositories only. No repository or
 * deployment provisioning is implied by the presence of a configuration entry. */
const REPO = /^umitalgan061-sudo\/(?:site-[a-z0-9]+(?:-[a-z0-9]+)*|dis-hekimi-muayenehane)$/;
const FILE = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:html|css|js|mjs|svg|json|txt|xml|webmanifest)$/;
export function staticSiteRepositories(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(',').map(v=>v.trim().toLowerCase()).filter(v=>v.length<=100&&REPO.test(v)))].slice(0,20);
}
export function staticSitePathAllowed(path: string): boolean {
  if (typeof path!=='string'||path.length>240||!path.startsWith('public/')) return false;
  const relative=path.slice(7);
  return FILE.test(relative)&&!path.split('/').some(p=>p.includes('..')||p.startsWith('.'))&&
    !/(?:^|[\/._-])(?:secret|credential|token|private[-_]?key|\.env|package(?:-lock)?)(?:[\/._-]|$)/i.test(path);
}
export function staticSiteScopeInstruction(repositories: readonly string[]): string {
  return 'Statik web sitesi geliştirme kapsamı: '+(repositories.length?repositories.map(r=>r+' (public/; ayrı hafize/auto-* dalı ve taslak PR)').join(', '):'yapılandırılmış bağımsız site deposu yok')+
    '. Yeni site isteğinde başka bir mevcut projeye yazma. Önce bu listedeki tam depo eşleşmesini ve github_inspect ile erişimi doğrula. '+ 
    'Eşleşme yoksa önce sahibi HAFIZE_STATIC_SITE_REPOS ayarına bağımsız depoyu eklemeli. Yapılandırılmış depo için /site-repo <depo> CREATE komutu, yalnız hesap sahibinin doğrudan isteği ve GitHub App repository_creation yetkisi varsa özel depo oluşturabilir. Erişim sağlanamazsa GitHub App kurulumunda yalnız ilgili depoyu etkinleştir. /site-status <depo> gerçek erişimi ve Firebase hazırlığını denetler; /site-create <depo> CREATE ayrı hosting hedefini oluşturur. '+ 
    'İlk dosya public/index.html; yeni dizin veya dosya için 404 normal olabilir, mevcut ana dalı ve depo erişimini doğrula. GitHub dosya yazmaları ayrı dalda yapılır. Commit sonrası github_inspect action=site_check ile tam commit SHA üzerinden dosya envanterini doğrula; ardından github_inspect action=site_audit ile aynı SHA için kaynak kalite uyarılarını denetle ve gider. Tarayıcı ve mevzuat kontrolünü ayrı tut. '+ 
    'Bu kapsam Firebase site oluşturma, merge, deploy veya domain satın alma yetkisi değildir. Yayın için ayrı gerçek altyapı gerekir; kanıt yoksa canlı URL iddia etme.';
}
