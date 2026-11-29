import {staticSiteRepositories} from './static-site-workspace.ts';
export function parseStaticPreviewCommand(value:unknown){
 if(typeof value!=='string')return null;
 const m=/^\/site-preview[ \t]+(umitalgan061-sudo\/[a-z0-9-]+)[ \t]+([a-f0-9]{40})[ \t]+PUBLIC[ \t]*$/.exec(value.trim());
 if(!m||!staticSiteRepositories(m[1]).includes(m[1]!))return null;
 return {repository:m[1]!,sha:m[2]!};
}
export function formatStaticPreviewResult(value:{previewUrl:string;sha:string;markerVerified:boolean;recoveredExisting?:boolean;expiresAt:string|null;sourceAudit?:{errorCount:number;warningCount:number;browserTested:false}}){
 return 'Firebase geçici önizleme '+(value.recoveredExisting?'mevcut yayından doğrulandı':'yayın isteği kabul edildi')+'.\n\n- URL: '+value.previewUrl+'\n- Commit: '+value.sha+'\n- CDN sürüm doğrulaması: '+(value.markerVerified?'başarılı':'henüz doğrulanmadı')+'\n- Süre sonu: '+(value.expiresAt||'sağlayıcı bildirmedi')+(value.sourceAudit?'\n- Kaynak denetimi: '+value.sourceAudit.errorCount+' hata, '+value.sourceAudit.warningCount+' uyarı (tarayıcı testi değil)':'')+'\n\nBu bağlantı herkese açık geçici önizlemedir; kalıcı yayın veya tarayıcı testi değildir.';
}

export function parseStaticSetupCommand(value:unknown){
 if(typeof value!=='string')return null;
 const m=/^\/(site-status|site-create)[ \t]+(umitalgan061-sudo\/[a-z0-9-]+)(?:[ \t]+(CREATE))?$/.exec(value.trim());
 if(!m||!staticSiteRepositories(m[2]).includes(m[2]!)||(m[1]==='site-create')!==(m[3]==='CREATE'))return null;
 return {repository:m[2]!,create:m[1]==='site-create'};
}

export function parseStaticRepoCommand(value:unknown){
 if(typeof value!=='string')return null;
 const m=/^\/site-repo[ \t]+(umitalgan061-sudo\/[a-z0-9-]+)[ \t]+CREATE$/.exec(value.trim());
 if(!m||!staticSiteRepositories(m[1]).includes(m[1]!))return null;
 return {repository:m[1]!};
}
