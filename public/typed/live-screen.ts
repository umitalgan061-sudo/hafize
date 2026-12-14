// Live screen sharing. The browser keeps the shared picture on this device: a frame only leaves when
// the picture has really changed (rate-limited) or when the user sends a message, and the server
// turns it into text without storing it. Phone browsers offer no screen capture at all, so there
// the same pipeline can run on the camera instead.
export {};

type Source = 'screen' | 'camera';

const MAX_FRAME_WIDTH = 1600;
const JPEG_QUALITY = 0.72;
const SAMPLE_MS = 1_000;
const PREVIEW_MAX_WIDTH = 132;
const PREVIEW_MAX_HEIGHT = 148;
const NOTICE_KEY = 'hafize.liveScreen.noticeSeen.v1';
const MIN_FRAME_GAP_MS = 12_000;
// Share of pixels that must change. A screen is still until a line of text moves; a camera never is.
const CHANGE_THRESHOLD: Readonly<Record<Source, number>> = Object.freeze({ screen: 0.4, camera: 6 });
const PIXEL_DELTA = 18;
const FRAME_REQUEST_TIMEOUT_MS = 15_000;
const SIGNATURE_WIDTH = 96;
const SIGNATURE_HEIGHT = 54;

/** Percentage of pixels that visibly differ between two RGBA buffers of the same size. */
export function frameDifference(a: ArrayLike<number> | null, b: ArrayLike<number> | null): number {
  if (!a || !b || a.length !== b.length || !a.length) return 100;
  let changed = 0;
  for (let index = 0; index < a.length; index += 4) {
    if (Math.max(Math.abs(a[index]! - b[index]!), Math.abs(a[index + 1]! - b[index + 1]!), Math.abs(a[index + 2]! - b[index + 2]!)) > PIXEL_DELTA) changed += 1;
  }
  return (changed / (a.length / 4)) * 100;
}

export function frameSize(width: number, height: number, max = MAX_FRAME_WIDTH): { width: number; height: number } {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  const scale = Math.min(1, max / Math.max(safeWidth, safeHeight));
  return { width: Math.max(1, Math.round(safeWidth * scale)), height: Math.max(1, Math.round(safeHeight * scale)) };
}

export function shouldSendFrame({ difference, lastSentAt, now, busy, source = 'screen' }: { readonly difference: number; readonly lastSentAt: number; readonly now: number; readonly busy: boolean; readonly source?: Source }): boolean {
  return !busy && now - lastSentAt >= MIN_FRAME_GAP_MS && difference >= CHANGE_THRESHOLD[source];
}

/** Prevents an old camera request from updating a restarted or stopped capture.
 * A hidden camera is not allowed to send or report a new frame; screen-sharing
 * is deliberately exempt, since its selected window may be in another tab.
 */
export function shouldAcceptCaptureResult(input: {
  readonly requestGeneration: number;
  readonly currentGeneration: number;
  readonly aborted: boolean;
  readonly active: boolean;
  readonly source: Source;
  readonly hidden: boolean;
}): boolean {
  return input.requestGeneration === input.currentGeneration &&
    !input.aborted && input.active && !(input.source === 'camera' && input.hidden);
}

/** What the device can do: decides between the system picker and the camera offer. */
export function captureSupport(root: { isSecureContext?: boolean; navigator?: { mediaDevices?: { getDisplayMedia?: unknown; getUserMedia?: unknown } } }): { secure: boolean; screen: boolean; camera: boolean } {
  const devices = root.navigator?.mediaDevices;
  return { secure: root.isSecureContext === true, screen: typeof devices?.getDisplayMedia === 'function', camera: typeof devices?.getUserMedia === 'function' };
}

function install(documentRef: Document, root: typeof globalThis): void {
  const button = documentRef.querySelector<HTMLButtonElement>('#liveScreenBtn');
  const cameraButton = documentRef.querySelector<HTMLButtonElement>('#liveCameraBtn');
  const composer = documentRef.querySelector<HTMLElement>('#composer');
  if (!button || !composer) return;

  const api = (path: string, init?: RequestInit) => ((root as typeof globalThis & { HafizeAuth?: { fetch: typeof fetch } }).HafizeAuth?.fetch ?? root.fetch.bind(root))(path, init);
  const toast = (message: string) => {
    const node = documentRef.querySelector<HTMLElement>('#toast');
    if (!node) return;
    node.textContent = message;
    node.classList.remove('hidden');
    root.setTimeout(() => { if (node.textContent === message) node.classList.add('hidden'); }, 6000);
  };

  let stream: MediaStream | null = null;
  let chip: HTMLElement | null = null;
  let statusLine: HTMLElement | null = null;
  let video: HTMLVideoElement | null = null;
  let source: Source = 'screen';
  let facing: 'environment' | 'user' = 'environment';
  let generation = 0;
  let captureId = '';
  const retireCapture = (notify = true) => {
    const old = captureId; captureId = '';
    if (notify && old) void api('/api/screen?captureId='+encodeURIComponent(old), {method:'DELETE',keepalive:true}).catch(()=>{});
  };
  const newCapture = () => { retireCapture(); captureId = root.crypto.randomUUID(); };
  const resetCaptureEvidence = () => {
    frameRequest?.abort(); frameRequest = null; newCapture(); signature=null; lastSentAt=0;
  };
  let frameRequest: AbortController | null = null;
  let secondaryVersion = 0;
  let secondary: HTMLVideoElement | null = null;
  let voiceHost: HTMLElement | null = null;
  const autoTalkKey = 'hafize.camera.autoTalk.v1';
  const autoTalkEnabled = () => {
    try { return root.localStorage.getItem(autoTalkKey) === '1'; }
    catch { return false; }
  };
  const release = (media: MediaStream | null) => media?.getTracks().forEach(track => track.stop());
  const dropSecondary = () => {
    secondaryVersion++;
    if (secondary) { release(secondary.srcObject as MediaStream | null); secondary.srcObject=null; secondary.remove(); secondary=null; }
  };
  let sampler: ReturnType<typeof setInterval> | null = null;
  let signature: Uint8ClampedArray | null = null;
  let lastSentAt = 0;
  let busy = false;
  let waitingForQuestion = false;
  const small = documentRef.createElement('canvas');
  small.width = SIGNATURE_WIDTH;
  small.height = SIGNATURE_HEIGHT;
  const large = documentRef.createElement('canvas');

  // Only the preview is mirrored, as a selfie camera is expected to look; the frames Hafize reads stay true,
  // so writing in them is not backwards. A webcam that does not report a direction faces the person.
  const applyMirror = () => {
    if (!video) return;
    const reported = stream?.getVideoTracks()[0]?.getSettings?.().facingMode;
    video.classList.toggle('is-mirrored', source === 'camera' && (reported ? reported === 'user' : true));
  };
  const setStatus = (text: string) => { if (statusLine) statusLine.textContent = text; };
  const readSignature = (): Uint8ClampedArray | null => {
    if (!video?.videoWidth) return null;
    const context = small.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    const half = secondary?.videoWidth ? SIGNATURE_WIDTH / 2 : SIGNATURE_WIDTH;
    context.drawImage(video, 0, 0, half, SIGNATURE_HEIGHT);
    if (secondary?.videoWidth) context.drawImage(secondary, half, 0, half, SIGNATURE_HEIGHT);
    return context.getImageData(0, 0, SIGNATURE_WIDTH, SIGNATURE_HEIGHT).data;
  };
  const encodeFrame = (): string | null => {
    if (!video?.videoWidth) return null;
    const size = frameSize(video.videoWidth, video.videoHeight);
    const dual = Boolean(secondary?.videoWidth);
    const tile = dual ? Math.min(size.width,800) : size.width;
    large.width = dual ? tile*2 : tile;
    large.height = dual ? Math.min(size.height,960) : size.height;
    const context = large.getContext('2d', { alpha: false });
    if (!context) return null;
    const draw = (camera: HTMLVideoElement, left:number) => {
      const scale=Math.min(tile/camera.videoWidth,large.height/camera.videoHeight);
      const w=camera.videoWidth*scale,h=camera.videoHeight*scale;
      context.drawImage(camera,left+(tile-w)/2,(large.height-h)/2,w,h);
    };
    draw(video,0);
    if (dual && secondary) draw(secondary,tile);
    if (dual && secondary) {
      const label=(v:HTMLVideoElement,x:number,fallback:string)=>{
        const direction=(v.srcObject as MediaStream | null)?.getVideoTracks()[0]?.getSettings().facingMode;
        context.fillStyle='#000';context.fillRect(x,0,128,25);context.fillStyle='#fff';context.font='16px sans-serif';
        context.fillText(direction==='user'?'Ön kamera':direction==='environment'?'Arka kamera':fallback,x+4,18);
      };
      label(video,0,'Kamera 1');label(secondary,tile,'Kamera 2');
    }
    return large.toDataURL('image/jpeg', JPEG_QUALITY);
  };
  const isCurrent = (ticket: number, aborted = false): boolean =>
    shouldAcceptCaptureResult({
      requestGeneration: ticket,
      currentGeneration: generation,
      aborted,
      active: Boolean(stream),
      source,
      hidden: documentRef.hidden
    });

  const sendFrame = async (question = '', ticket = generation): Promise<boolean> => {
    if (!isCurrent(ticket) || !captureId) return false;
    const id = captureId;
    const data = encodeFrame();
    if (!data || !isCurrent(ticket)) return false;
    // Record what actually left the device, not a possibly newer frame read
    // after the network operation completes.
    const sentSignature = readSignature();
    lastSentAt = Date.now();
    frameRequest?.abort();
    const controller = new AbortController();
    frameRequest = controller;
    const timeout = root.setTimeout(() => controller.abort(), FRAME_REQUEST_TIMEOUT_MS);
    try {
      const response = await api('/api/screen/frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ data, question, source, captureId:id })
      });
      if (!isCurrent(ticket, controller.signal.aborted) || id !== captureId || !response.ok) return false;
      const result = await response.json().catch(()=>null);
      if (!isCurrent(ticket, controller.signal.aborted) || id !== captureId || result?.observed !== true) return false;
      signature = sentSignature;
      return true;
    } finally {
      root.clearTimeout(timeout);
      if (frameRequest === controller) frameRequest = null;
    }
  };
  const sample = () => {
    if (busy || !stream || waitingForQuestion || (source === 'camera' && documentRef.hidden)) return;
    const current = readSignature();
    if (!shouldSendFrame({ difference: frameDifference(signature, current), lastSentAt, now: Date.now(), busy, source })) return;
    const ticket = generation;
    busy = true;
    void sendFrame('', ticket).then((ok) => {
      if (isCurrent(ticket)) setStatus(ok ? 'Son görüntü gönderildi' : 'Görüntü okunamadı, yeniden denenecek');
    }).catch(() => {
      if (isCurrent(ticket)) setStatus('Bağlantı kesildi, yeniden denenecek');
    }).finally(() => {
      if (ticket === generation) busy = false;
    });
  };

  const stop = (notify = true) => {
    generation++; frameRequest?.abort(); frameRequest=null;dropSecondary();
    busy = false;
    waitingForQuestion = false;
    if (sampler) clearInterval(sampler);
    sampler = null;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    if (video) video.srcObject = null;
    video = null;
    chip?.remove();
    chip = null;
    signature = null;
    lastSentAt = 0;
    button.setAttribute('aria-pressed', 'false');
    cameraButton?.setAttribute('aria-pressed', 'false');
    composer.removeAttribute('data-live-screen');
    retireCapture(notify);
  };

  const buildChip = () => {
    chip = documentRef.createElement('div');
    chip.className = 'live-screen-chip';
    chip.setAttribute('role', 'status');
    video = documentRef.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('aria-hidden', 'true');
    // The preview takes the shape of the picture, so everything Hafize sees is visible here too.
    const fit = () => {
      if (!video?.videoWidth) return;
      applyMirror();
      video.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      video.style.width = `${Math.round(Math.min(PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT * (video.videoWidth / video.videoHeight)))}px`;
    };
    video.addEventListener('loadedmetadata', fit);
    video.addEventListener('resize', fit);
    const text = documentRef.createElement('div');
    text.className = 'live-screen-text';
    const title = documentRef.createElement('strong');
    title.textContent = source === 'camera' ? 'Kamera açık · görüntü karelerle analiz ediliyor' : 'Ekran paylaşılıyor · kare analizi';
    statusLine = documentRef.createElement('span');
    statusLine.textContent = 'Görüntü okunuyor…';
    text.append(title, statusLine);
    const stopButton = documentRef.createElement('button');
    stopButton.type = 'button';
    stopButton.className = 'live-screen-stop';
    stopButton.textContent = 'Durdur';
    stopButton.addEventListener('click', () => stop());
    const actions = documentRef.createElement('div');
    actions.className = 'live-screen-actions';
    chip.append(video, text, actions);
    if (source === 'camera') {
      const flip = documentRef.createElement('button');
      flip.type = 'button';
      flip.className = 'live-camera-flip';
      flip.textContent = 'Çevir';
      flip.hidden = true;
      flip.setAttribute('aria-label', 'Ön ve arka kamera arasında geçiş yap');
      flip.addEventListener('click', () => { void flipCamera(); });
      void root.navigator.mediaDevices.enumerateDevices?.().then((devices) => { flip.hidden = devices.filter((device) => device.kind === 'videoinput').length < 2; }).catch(() => {});
      actions.append(flip);
      const both=documentRef.createElement('button');
      both.type='button'; both.className='live-camera-flip'; both.textContent='İkinci kamerayı aç';
      both.dataset.secondCamera='true';
      both.addEventListener('click', async () => {
        if (secondary) { dropSecondary(); resetCaptureEvidence(); both.textContent='İkinci kamerayı aç'; return; }
        const track=stream?.getVideoTracks()[0]; if (!track) return;
        const actual=track.getSettings().facingMode || facing;
        const other=actual==='user'?'environment':'user';
        const token=++secondaryVersion;
        both.disabled=true;
        let extra:MediaStream|null=null;
        try {
          extra=await root.navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:other},width:{ideal:640}},audio:false});
          const second=extra.getVideoTracks()[0];
          if(token!==secondaryVersion || stream?.getVideoTracks()[0]!==track) return;
          if(!second || track.readyState!=='live' || (track.getSettings().deviceId && second.getSettings().deviceId===track.getSettings().deviceId)) throw Error();
          const preview=documentRef.createElement('video'); preview.playsInline=true;preview.muted=true;preview.srcObject=extra;
          preview.setAttribute('aria-label','İkinci kamera');preview.style.maxWidth='96px';
          secondary=preview;extra=null;chip?.append(preview);await preview.play();
          if(token!==secondaryVersion)return;
          second.addEventListener('ended',()=>{if(secondary===preview){dropSecondary();resetCaptureEvidence();both.textContent='İkinci kamerayı aç';}});
          both.textContent='İkinci kamerayı kapat';resetCaptureEvidence();
        } catch {
          if(token===secondaryVersion){dropSecondary();resetCaptureEvidence();setStatus('İki kamera birlikte açılamadı. Kamera değiştirmek için Çevir’e dokun.');}
        } finally { release(extra); both.disabled=false; }
      });
      actions.append(both);
      if (documentRef.querySelector('.voice-mode')) {
        const label = documentRef.createElement('label');
        const preference = documentRef.createElement('input');
        preference.type = 'checkbox';
        preference.checked = autoTalkEnabled();
        preference.addEventListener('change', () => {
          try { root.localStorage.setItem(autoTalkKey, preference.checked ? '1' : '0'); }
          catch { preference.checked = false; toast('Bu tarayıcıda tercih kaydedilemedi.'); }
        });
        label.append(preference, 'Kamerayı açınca sesli sohbeti başlat');
        actions.append(label);
      }
      if (documentRef.querySelector('.voice-mode') && !voiceHost) {
        const talk=documentRef.createElement('button');
        talk.type='button';talk.className='live-camera-flip';talk.textContent='Sesli sohbete geç';
        talk.addEventListener('click',()=>documentRef.dispatchEvent(new Event('hafize:camera-talk')));
        actions.append(talk);
      }
    }
    actions.append(stopButton);
    (source==='camera' && voiceHost ? voiceHost : composer).prepend(chip);
  };

  const cameraStream = (facing: 'environment' | 'user') => root.navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 } }, audio: false });
  const flipCamera = async () => {
    if (!stream || !video) return;
    const ticket=++generation;
    frameRequest?.abort(); frameRequest = null; dropSecondary(); retireCapture();
    busy = false;
    waitingForQuestion = false;
    const dualButton=chip?.querySelector<HTMLButtonElement>('[data-second-camera]');
    if(dualButton)dualButton.textContent='İkinci kamerayı aç';
    const next = (stream.getVideoTracks()[0]?.getSettings().facingMode || facing) === 'environment' ? 'user' : 'environment';
    for (const track of stream.getTracks()) track.stop();
    try {
      const acquired=await cameraStream(next);
      if(ticket!==generation||documentRef.hidden){release(acquired);return;}
      stream=acquired;
      newCapture();
      facing = next;
      video.srcObject = stream;
      await video.play().catch(() => {});
      if(ticket!==generation || !stream)return;
      applyMirror();
      stream.getVideoTracks()[0]?.addEventListener('ended', () => stop());
      signature = null;
      lastSentAt = 0;
    } catch { if(ticket===generation){stop();toast('Kamera değiştirilemedi.');} }
  };

  const start = async (kind: Source) => {
    const devices = root.navigator.mediaDevices;
    if (stream) stop();
    const ticket=++generation;
    try {
      const acquired = kind === 'screen'
        ? await devices.getDisplayMedia({ video: { frameRate: { ideal: 2, max: 5 } }, audio: false })
        : await cameraStream(facing);
      if(ticket!==generation || (kind === 'camera' && documentRef.hidden)){release(acquired);return;}
      stream=acquired;
    } catch (error) {
      if(ticket!==generation)return;
      stream = null;
      const name = (error as Error)?.name;
      if (kind === 'camera' && (name === 'NotFoundError' || name === 'OverconstrainedError')) toast('Bu cihazda kamera bulunamadı.');
      else if (kind === 'camera' && name === 'NotAllowedError') toast('Kamera izni verilmedi. Adres çubuğundaki kilit simgesinden izin verebilirsin.');
      else if (kind === 'camera' && name === 'NotReadableError') toast('Kamera şu an başka bir uygulama tarafından kullanılıyor.');
      else if (name !== 'NotAllowedError' && name !== 'AbortError') toast('Görüntü paylaşımı başlatılamadı.');
      return;
    }
    source = kind;
    newCapture();
    buildChip();
    video!.srcObject = stream;
    await video!.play().catch(() => {});
    if(ticket!==generation || !stream)return;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => stop());
    (kind === 'camera' ? cameraButton : button)?.setAttribute('aria-pressed', 'true');
    composer.setAttribute('data-live-screen', 'true');
    // Said once on this device; repeating it every time only gets in the way.
    let noticed = false;
    try { noticed = root.localStorage.getItem(NOTICE_KEY) === '1'; root.localStorage.setItem(NOTICE_KEY, '1'); } catch { /* private mode: the notice just repeats */ }
    if (!noticed) toast('Görüntüler yalnızca analiz için gönderilir, kaydedilmez. Parola gibi bilgileri ekranda açık bırakma.');
    // A new capture has an independent scope; no shared account-wide reset or artificial delay.
    if(!stream || !chip)return;
    if(ticket!==generation)return;
    busy = true;
    void sendFrame('', ticket).then((ok) => {
      if (isCurrent(ticket)) setStatus(ok ? 'Son görüntü gönderildi' : 'Görüntü okunamadı, yeniden denenecek');
    }).catch(() => {
      if (isCurrent(ticket)) setStatus('Bağlantı kesildi, yeniden denenecek');
    }).finally(() => {
      if (ticket === generation) busy = false;
    });
    if(!sampler)sampler = setInterval(sample, SAMPLE_MS);
  };

  const offerCamera = (support: { camera: boolean }) => {
    const dialog = documentRef.createElement('dialog');
    dialog.className = 'live-screen-sheet';
    const title = documentRef.createElement('h2');
    title.textContent = 'Bu cihazın tarayıcısı ekran paylaşımı sunmuyor';
    const text = documentRef.createElement('p');
    text.textContent = 'Telefon tarayıcıları web uygulamalarına ekran yayını vermiyor. Telefonu bilgisayara yansıtıp (Telefon Bağlantısı, scrcpy) o pencereyi masaüstünden paylaşabilir ya da kamerayla göstermek istediğin şeyi canlı gösterebilirsin.';
    const actions = documentRef.createElement('div');
    actions.className = 'live-screen-sheet-actions';
    const close = documentRef.createElement('button');
    close.type = 'button';
    close.className = 'soft-btn';
    close.textContent = 'Kapat';
    close.addEventListener('click', () => dialog.close());
    actions.append(close);
    if (support.camera) {
      const camera = documentRef.createElement('button');
      camera.type = 'button';
      camera.className = 'live-screen-primary';
      camera.textContent = 'Kamerayla göster';
      camera.addEventListener('click', () => { dialog.close(); void start('camera'); });
      actions.append(camera);
    }
    dialog.append(title, text, actions);
    dialog.addEventListener('close', () => dialog.remove());
    documentRef.body.append(dialog);
    dialog.showModal();
  };

  cameraButton?.addEventListener('click', () => {
    if (stream && source === 'camera') { stop(); return; }
    const support = captureSupport(root);
    if (!support.secure) { toast('Kamera güvenli bağlantı ister. Ayarlar > Uygulamayı yükle bölümündeki HTTPS adresini kullan.'); return; }
    if (!support.camera) { toast('Bu tarayıcı kamerayı desteklemiyor.'); return; }
    if (autoTalkEnabled()) documentRef.dispatchEvent(new Event('hafize:camera-talk'));
    void start('camera');
  });
  button.addEventListener('click', () => {
    if (stream && source === 'screen') { stop(); return; }
    const support = captureSupport(root);
    if (!support.secure) { toast('Görüntü paylaşımı güvenli bağlantı ister. Ayarlar > Uygulamayı yükle bölümündeki HTTPS adresini kullan.'); return; }
    if (support.screen) void start('screen');
    else offerCamera(support);
  });
  documentRef.addEventListener('hafize:voice-camera-open',event=>{
    voiceHost=(event as CustomEvent<HTMLElement>).detail;
    if(chip && source==='camera')voiceHost.prepend(chip);
  });
  documentRef.addEventListener('hafize:voice-camera-start',()=>{if(!stream || source!=='camera')void start('camera');});
  documentRef.addEventListener('hafize:voice-camera-close',()=>{
    if(voiceHost && (source==='camera' || !stream))stop();
    voiceHost=null;
  });
  // Backgrounding the tab ends camera capture and clears the last server-side
  // frame. Explicit screen sharing may continue while another tab is in front.
  documentRef.addEventListener('visibilitychange', () => {
    if (documentRef.hidden && stream && source === 'camera') {
      stop();
      toast('Kamera arka plana geçildiği için kapatıldı. Yeniden açmak için kameraya dokun.');
    }
  });
  root.addEventListener('pagehide', () => { stop(); voiceHost = null; });

  (root as typeof globalThis & { HafizeLiveScreen?: unknown }).HafizeLiveScreen = Object.freeze({
    captureId: () => stream && !(source === 'camera' && documentRef.hidden) ? captureId : '',
    /** Bind the evidence to this turn only, not to future retries or another chat. */
    async beforeSend(question: string): Promise<{screenCaptureId:string;screenCaptureFresh:boolean}|undefined> {
      if (!stream || !captureId || (source === 'camera' && documentRef.hidden)) return;
      const ticket = generation;
      const id = captureId;
      setStatus(source === 'camera' ? 'Kameraya bakıyor…' : 'Ekrana bakıyor…');
      waitingForQuestion = true;
      let ok = false;
      try {
        // sendFrame has a real AbortController timeout; unlike Promise.race,
        // a timed-out upload cannot keep running in the background.
        ok = await sendFrame(question, ticket).catch(() => false);
      } finally {
        if (ticket === generation) waitingForQuestion = false;
      }
      if (isCurrent(ticket) && id===captureId) {
        setStatus(ok ? 'Son görüntü gönderildi' : 'Yeni görüntü doğrulanamadı; varsa önceki gözlem kullanılabilir');
        return {screenCaptureId:id,screenCaptureFresh:ok};
      }
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => install(document, globalThis), { once: true });
  else install(document, globalThis);
}
