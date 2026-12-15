/**
 * TypeScript-first frontend migration wave.
 * The browser/global contract is intentionally preserved during the migration.
 */
// @ts-nocheck
(function exposeHafizeHandsFree(root, factory) {
  'use strict';

  const api = factory();

  root.HafizeHandsFree = api;
  if (!root.document) return;
  const install = () => api.installHandsFree(root.document, root);
  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})(typeof globalThis !== 'undefined' ? globalThis : self, function createHafizeHandsFree() {
  'use strict';

  const DEFAULT_WAKE_PHRASE = 'hafize';
  const RESTART_DELAY_MS = 350;
  const HANDOFF_TIMEOUT_MS = 1500;
  const POST_OUTPUT_COOLDOWN_MS = 1800;
  const SESSION_LIMIT_MS = 30 * 60 * 1000;
  const NETWORK_RETRY_DELAYS_MS = Object.freeze([2_000, 5_000, 15_000, 30_000, 60_000]);
  const TERMINAL_RECOGNITION_ERRORS = new Set([
    'audio-capture',
    'not-allowed',
    'security',
    'service-not-allowed',
    'language-not-supported'
  ]);
  const VOICE_INPUT_STATE_EVENT = 'hafize:voice-input-state';
  const VOICE_OUTPUT_STATE_EVENT = 'hafize:voice-output-state';
  const HANDS_FREE_REVOKE_EVENT = 'hafize:hands-free-revoke';
  const ACTIVE_INSTALLATIONS = new WeakMap();

  function getRecognitionConstructor(root) {
    return root?.SpeechRecognition || root?.webkitSpeechRecognition || null;
  }

  function normalizeSpeech(value) {
    return typeof value === 'string'
      ? value.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/(?<![\p{L}\p{N}])h[âa]f[ıi]ze(?![\p{L}\p{N}])/gu,'hafize').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
      : '';
  }

  function containsWakePhrase(value, wakePhrase = DEFAULT_WAKE_PHRASE) {
    const speech = normalizeSpeech(value);
    const wake = normalizeSpeech(wakePhrase);
    if (!speech || !wake) return false;
    if (!wake.includes(' ')) return speech.split(' ').includes(wake);
    return ` ${speech} `.includes(` ${wake} `);
  }

  /** Words spoken after the wake phrase in the same breath ("Hafize, yarın hava nasıl?"). */
  function textAfterWakePhrase(value, wakePhrase = DEFAULT_WAKE_PHRASE) {
    if (typeof value !== 'string') return '';
    const wake = normalizeSpeech(wakePhrase).split(' ').filter(Boolean);
    if (!wake.length) return '';
    // Split on punctuation too, preserving casing and punctuation inside the command.
    const words = [...value.matchAll(/[\p{L}\p{N}\p{M}]+/gu)];
    for (let index = 0; index + wake.length <= words.length; index += 1) {
      if (wake.every((part, offset) => normalizeSpeech(words[index + offset][0]) === part)) {
        const last = words[index + wake.length - 1];
        return value.slice(last.index + last[0].length).replace(/^[\s,.:;!?…–—-]+/u, '').trim();
      }
    }
    return '';
  }

  function readRecognitionText(event) {
    if (!event?.results) return '';
    const chunks = [];
    const start = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
    for (let index = start; index < event.results.length; index += 1) {
      if (event.results[index]?.isFinal === false) continue;
      const transcript = event.results[index]?.[0]?.transcript;
      if (typeof transcript === 'string') chunks.push(transcript);
    }
    return chunks.join(' ').trim();
  }

  function normalizeRecognitionError(value) {
    return typeof value === 'string'
      ? value.trim().toLocaleLowerCase('en-US').replace(/_/g, '-')
      : 'unknown';
  }

  function classifyRecognitionError(value) {
    const code = normalizeRecognitionError(value);
    if (code === 'aborted') return Object.freeze({ code, kind: 'aborted' });
    if (code === 'no-speech') return Object.freeze({ code, kind: 'idle' });
    if (code === 'network') return Object.freeze({ code, kind: 'network' });
    if (TERMINAL_RECOGNITION_ERRORS.has(code)) return Object.freeze({ code, kind: 'terminal' });
    return Object.freeze({ code, kind: 'terminal' });
  }

  function networkRetryDelay(streak) {
    if (!Number.isInteger(streak) || streak < 1) return 0;
    return NETWORK_RETRY_DELAYS_MS[Math.min(streak, NETWORK_RETRY_DELAYS_MS.length) - 1];
  }

  function terminalRecognitionMessage(code) {
    if (code === 'audio-capture') return 'Eller serbest mikrofonu kullanamadı. Mikrofonu kontrol edip yeniden aç.';
    if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'security') {
      return 'Eller serbest için mikrofon izni kullanılamıyor. İzni kontrol edip yeniden aç.';
    }
    if (code === 'language-not-supported') return 'Eller serbest konuşma dili bu tarayıcıda desteklenmiyor.';
    return 'Eller serbest konuşma tanıma hatası nedeniyle kapatıldı. Devam etmek için yeniden aç.';
  }

  function readAttribute(element, name) {
    if (typeof element?.getAttribute === 'function') return element.getAttribute(name);
    if (element?.attrs && Object.prototype.hasOwnProperty.call(element.attrs, name)) return String(element.attrs[name]);
    return null;
  }

  function restoreAttribute(element, name, value) {
    if (!element) return;
    if (value == null) {
      if (typeof element.removeAttribute === 'function') element.removeAttribute(name);
      else if (element.attrs) delete element.attrs[name];
      return;
    }
    element.setAttribute?.(name, value);
  }

  function readClassPresence(element, name) {
    return typeof element?.classList?.contains === 'function' ? element.classList.contains(name) : null;
  }

  function restoreClassPresence(element, name, present) {
    if (!element || typeof present !== 'boolean') return;
    if (present) element.classList?.add?.(name);
    else element.classList?.remove?.(name);
  }

  function snapshotHostState(toggle, indicator, toast) {
    return Object.freeze({
      toggle: Object.freeze({
        disabled: Boolean(toggle.disabled),
        textContent: toggle.textContent,
        ariaPressed: readAttribute(toggle, 'aria-pressed')
      }),
      indicator: Object.freeze({
        hidden: Boolean(indicator.hidden),
        textContent: indicator.textContent,
        listening: readAttribute(indicator, 'data-listening'),
        handoffWaiting: readAttribute(indicator, 'data-handoff-waiting'),
        coolingDown: readAttribute(indicator, 'data-cooling-down'),
        voiceInputListening: readAttribute(indicator, 'data-voice-input-listening'),
        voiceOutputSpeaking: readAttribute(indicator, 'data-voice-output-speaking'),
        networkRetry: readAttribute(indicator, 'data-network-retry')
      }),
      toast: toast
        ? Object.freeze({
            textContent: toast.textContent,
            hiddenClass: readClassPresence(toast, 'hidden')
          })
        : null
    });
  }

  function restoreHostState(toggle, indicator, toast, snapshot) {
    toggle.disabled = snapshot.toggle.disabled;
    toggle.textContent = snapshot.toggle.textContent;
    restoreAttribute(toggle, 'aria-pressed', snapshot.toggle.ariaPressed);
    indicator.hidden = snapshot.indicator.hidden;
    indicator.textContent = snapshot.indicator.textContent;
    restoreAttribute(indicator, 'data-listening', snapshot.indicator.listening);
    restoreAttribute(indicator, 'data-handoff-waiting', snapshot.indicator.handoffWaiting);
    restoreAttribute(indicator, 'data-cooling-down', snapshot.indicator.coolingDown);
    restoreAttribute(indicator, 'data-voice-input-listening', snapshot.indicator.voiceInputListening);
    restoreAttribute(indicator, 'data-voice-output-speaking', snapshot.indicator.voiceOutputSpeaking);
    restoreAttribute(indicator, 'data-network-retry', snapshot.indicator.networkRetry);
    if (toast && snapshot.toast) {
      toast.textContent = snapshot.toast.textContent;
      restoreClassPresence(toast, 'hidden', snapshot.toast.hiddenClass);
    }
  }

  function installHandsFree(documentRef, root) {
    // The rail toggle is hidden in the chat view; the composer's icon button is the one people
    // actually click, so every [data-voice-toggle="handsfree"] button drives the same state.
    const toggle = documentRef?.querySelector?.('#handsFreeToggle') || null;
    const toggles = typeof documentRef?.querySelectorAll === 'function'
      ? [...documentRef.querySelectorAll('[data-voice-toggle="handsfree"]')]
      : [];
    if (toggle && !toggles.includes(toggle)) toggles.push(toggle);
    const composer = documentRef?.querySelector?.('#composer');
    const indicator = documentRef?.querySelector?.('#handsFreeIndicator');
    const micButton = documentRef?.querySelector?.('#micBtn');
    const input = documentRef?.querySelector?.('#messageInput');
    const toast = documentRef?.querySelector?.('#toast') || null;
    if (!toggles.length || !indicator || !micButton || !input) return null;
    const primary = toggle || toggles[0];
    if (ACTIVE_INSTALLATIONS.has(primary)) throw new Error('HANDS_FREE_ALREADY_INSTALLED');

    const hostState = snapshotHostState(primary, indicator, toast);
    const owner = Object.freeze({});
    ACTIVE_INSTALLATIONS.set(primary, owner);

    const Recognition = getRecognitionConstructor(root);
    let enabled = false;
    let listening = false;
    let recognition = null;
    let restartTimer = null;
    let handoffTimer = null;
    let sessionTimer = null;
    let cooldownTimer = null;
    let handoffWaiting = false;
    let handoffOwner = null;
    let deadline = 0;
    let coolingDown = false;
    let voiceInputListening = false;
    let voiceOutputSpeaking = false;
    let networkErrorStreak = 0;
    let restartDelayMs = RESTART_DELAY_MS;
    let lastRecognitionError = '';
    let destroyed = false;
    let observer = null;
    let listenersBound = false;
    let toastTimer = null;

    function announce(message) {
      if (!toast || !message) return;
      toast.textContent = message;
      toast.classList?.remove?.('hidden');
      if (typeof root?.setTimeout !== 'function') return;
      if (toastTimer != null) root.clearTimeout?.(toastTimer);
      toastTimer = root.setTimeout(() => {
        toastTimer = null;
        if (toast.textContent === message) toast.classList?.add?.('hidden');
      }, 5200);
    }

    function statusText() {
      if (!enabled) return '';
      if (voiceInputListening) return 'Seni dinliyorum…';
      if (handoffWaiting) return 'Mikrofon açılıyor…';
      if (voiceOutputSpeaking) return 'Hafize konuşuyor';
      if (coolingDown) return 'Yankı koruması';
      if (restartTimer && restartDelayMs > RESTART_DELAY_MS) return 'Yeniden bağlanıyor…';
      if (listening) return '“Hafize” de, dinliyorum';
      return 'Eller serbest beklemede';
    }

    function render() {
      if (destroyed) return;
      const status = statusText();
      const edge = enabled && !documentRef.hidden
        ? voiceOutputSpeaking ? 'speaking' : voiceInputListening ? 'listening' : handoffWaiting ? 'wake' : ''
        : '';
      if (edge) documentRef.documentElement?.setAttribute?.('data-hafize-edge',edge);
      else documentRef.documentElement?.removeAttribute?.('data-hafize-edge');
      if (composer) {
        composer.classList?.toggle?.('hands-free', enabled);
        composer.setAttribute?.('data-hands-free', String(enabled));
        // polish.css shows this as a small status pill above the composer.
        if (enabled) composer.setAttribute?.('data-hands-free-status', status);
        else composer.removeAttribute?.('data-hands-free-status');
        composer.setAttribute?.('data-hands-free-listening', String(enabled && listening && !voiceInputListening));
      }
      for (const target of toggles) {
        if (!target || typeof target.setAttribute !== 'function') continue;
        target.setAttribute('aria-pressed', String(enabled));
        target.disabled = !Recognition;
        target.classList?.toggle?.('is-active', enabled);
        target.setAttribute('data-hands-free-state', enabled ? 'on' : 'off');
        target.title = !Recognition
          ? 'Bu tarayıcı eller serbest modunu desteklemiyor'
          : enabled ? `Eller serbest açık · ${status}` : 'Eller serbest: “Hafize” deyince mikrofon açılır';
        if (target.id === 'handsFreeBtn') target.setAttribute('aria-label', enabled ? 'Eller serbest modu kapat' : 'Eller serbest modu aç');
        else target.textContent = enabled ? 'Eller serbest açık' : 'Eller serbest kapalı';
      }
      const label = documentRef.querySelector?.('[data-hands-free-label]');
      if (label) label.textContent = enabled ? 'Eller serbest açık' : 'Eller serbest kapalı';
      indicator.hidden = !enabled;
      indicator.textContent = enabled
        ? (voiceInputListening
            ? '○ Sesli giriş etkin'
            : handoffWaiting
              ? '○ Sesli giriş hazırlanıyor'
              : voiceOutputSpeaking
                ? '○ Hafize konuşuyor'
                : coolingDown
                  ? '○ Yankı koruması etkin'
                  : restartTimer && restartDelayMs > RESTART_DELAY_MS
                    ? '○ Konuşma servisine yeniden bağlanıyor'
                    : listening
                      ? '● “Hafize” için dinliyor'
                      : '○ Eller serbest beklemede')
        : '';
      indicator.setAttribute?.('data-listening', String(listening));
      indicator.setAttribute?.('data-handoff-waiting', String(handoffWaiting));
      indicator.setAttribute?.('data-cooling-down', String(coolingDown));
      indicator.setAttribute?.('data-voice-input-listening', String(voiceInputListening));
      indicator.setAttribute?.('data-voice-output-speaking', String(voiceOutputSpeaking));
      indicator.setAttribute?.('data-network-retry', String(networkErrorStreak));
    }

    function clearRestart() {
      if (restartTimer != null && typeof root?.clearTimeout === 'function') root.clearTimeout(restartTimer);
      restartTimer = null;
    }

    function clearHandoff() {
      if (handoffTimer != null && typeof root?.clearTimeout === 'function') root.clearTimeout(handoffTimer);
      handoffTimer = null;
      handoffWaiting = false;
      handoffOwner = null;
    }

    function clearSessionTimer() {
      if (sessionTimer != null && typeof root?.clearTimeout === 'function') root.clearTimeout(sessionTimer);
      sessionTimer = null;
    }

    function clearCooldown() {
      if (cooldownTimer != null && typeof root?.clearTimeout === 'function') root.clearTimeout(cooldownTimer);
      cooldownTimer = null;
      coolingDown = false;
    }

    function resetRecognitionRecovery() {
      networkErrorStreak = 0;
      restartDelayMs = RESTART_DELAY_MS;
      lastRecognitionError = '';
    }

    function stopRecognition({ abort = false } = {}) {
      clearRestart();
      const active = recognition;
      recognition = null;
      listening = false;
      render();
      if (!active) return;
      try {
        if (abort) active.abort?.();
        else active.stop?.();
      } catch { /* already stopped */ }
    }

    function scheduleRestart(delayMs = restartDelayMs) {
      clearRestart();
      if (
        destroyed
        || !enabled
        || handoffWaiting
        || coolingDown
        || voiceInputListening
        || voiceOutputSpeaking
        || documentRef.hidden
        || input.disabled
      ) return;
      const boundedDelay = Number.isFinite(delayMs) && delayMs >= RESTART_DELAY_MS
        ? Math.min(delayMs, NETWORK_RETRY_DELAYS_MS.at(-1))
        : RESTART_DELAY_MS;
      restartDelayMs = boundedDelay;
      if (typeof root?.setTimeout === 'function') restartTimer = root.setTimeout(startRecognition, boundedDelay);
      render();
    }

    function disableForRecognitionError(code) {
      enabled = false;
      clearSessionTimer();
      clearHandoff();
      clearCooldown();
      clearRestart();
      stopRecognition({ abort: true });
      render();
      announce(terminalRecognitionMessage(code));
    }

    function handleRecognitionError(value) {
      const classification = classifyRecognitionError(value);
      lastRecognitionError = classification.code;
      if (classification.kind === 'aborted') return classification;
      if (classification.kind === 'idle') {
        restartDelayMs = RESTART_DELAY_MS;
        return classification;
      }
      if (classification.kind === 'network') {
        networkErrorStreak += 1;
        if (networkErrorStreak > NETWORK_RETRY_DELAYS_MS.length) {
          disableForRecognitionError('network');
          return Object.freeze({ code: classification.code, kind: 'terminal' });
        }
        restartDelayMs = networkRetryDelay(networkErrorStreak);
        if (networkErrorStreak === 1) announce('Eller serbest konuşma servisine yeniden bağlanmayı deniyor.');
        return classification;
      }
      disableForRecognitionError(classification.code);
      return classification;
    }

    function expireSession() {
      sessionTimer = null;
      if (destroyed || !enabled) return;
      enabled = false;
      clearHandoff();
      clearCooldown();
      stopRecognition({ abort: true });
      render();
      announce('Eller serbest dinleme 30 dakikalık güvenlik süresi sonunda kapatıldı. Devam etmek için yeniden aç.');
    }

    function armSessionTimer() {
      clearSessionTimer();
      if (!enabled || destroyed || typeof root?.setTimeout !== 'function') return;
      deadline = Date.now() + SESSION_LIMIT_MS;
      sessionTimer = root.setTimeout(expireSession, SESSION_LIMIT_MS);
    }

    function beginPostOutputCooldown() {
      clearCooldown();
      if (!enabled || destroyed) return;
      coolingDown = true;
      render();
      if (typeof root?.setTimeout !== 'function') {
        coolingDown = false;
        render();
        scheduleRestart();
        return;
      }
      cooldownTimer = root.setTimeout(() => {
        cooldownTimer = null;
        if (destroyed || !enabled) return;
        coolingDown = false;
        render();
        scheduleRestart();
      }, POST_OUTPUT_COOLDOWN_MS);
    }

    function armHandoffFallback() {
      if (!handoffWaiting || voiceInputListening || destroyed || !enabled) return;
      if (typeof root?.setTimeout !== 'function') {
        handoffWaiting = false;
        render();
        scheduleRestart();
        return;
      }
      handoffTimer = root.setTimeout(() => {
        handoffTimer = null;
        handoffOwner = null;
        if (!handoffWaiting || voiceInputListening || destroyed || !enabled) return;
        handoffWaiting = false;
        render();
        announce('Sesli giriş başlatılamadı; “Hafize” dinlemesi yeniden açıldı.');
        scheduleRestart();
      }, HANDOFF_TIMEOUT_MS);
    }

    function beginVoiceHandoff() {
      if (handoffWaiting || coolingDown || voiceInputListening || voiceOutputSpeaking) return;
      handoffWaiting = true;
      handoffOwner = recognition;
      render();
      // Cover missing end events as well as an unresponsive dictation button.
      armHandoffFallback();
      stopRecognition();
    }

    function startRecognition() {
      clearRestart();
      if (
        destroyed
        || !enabled
        || !Recognition
        || recognition
        || handoffWaiting
        || coolingDown
        || voiceInputListening
        || voiceOutputSpeaking
        || documentRef.hidden
        || input.disabled
      ) return;
      if (deadline && Date.now() >= deadline) return expireSession();
      let current;
      try { current = new Recognition(); }
      catch { disableForRecognitionError('audio-capture'); return; }
      current.lang = documentRef.documentElement?.lang || root?.navigator?.language || 'tr-TR';
      current.continuous = true;
      current.interimResults = false;
      current.maxAlternatives = 1;
      recognition = current;

      current.onstart = () => {
        if (destroyed || recognition !== current) return;
        listening = true;
        if (lastRecognitionError !== 'network') resetRecognitionRecovery();
        render();
      };
      current.onresult = (event) => {
        if (destroyed || recognition !== current) return;
        if (documentRef.hidden || input.disabled || !enabled) return;
        if (deadline && Date.now() >= deadline) return expireSession();
        const transcript = readRecognitionText(event);
        if (transcript) resetRecognitionRecovery();
        if (coolingDown || voiceOutputSpeaking || !containsWakePhrase(transcript)) return;
        // "Hafize, yarın hava nasıl?" in one breath: keep the request instead of making the user repeat it.
        const request = textAfterWakePhrase(transcript);
        if (request && !input.disabled) {
          const before = typeof input.value === 'string' ? input.value.replace(/\s+$/u, '') : '';
          input.value = before ? `${before} ${request}` : request;
          if (input.maxLength > 0) input.value = input.value.slice(0, input.maxLength);
          if (typeof root?.Event === 'function') input.dispatchEvent?.(new root.Event('input', { bubbles: true }));
        }
        beginVoiceHandoff();
      };
      current.onerror = (event) => {
        if (destroyed || recognition !== current) return;
        handleRecognitionError(event?.error);
      };
      current.onend = () => {
        if (destroyed || (recognition !== current && handoffOwner !== current)) return;
        const intended = handoffOwner === current;
        if (intended) handoffOwner = null;
        if (recognition === current) {
          recognition = null;
          listening = false;
        }
        render();
        if (!enabled) return;
        if (handoffWaiting && intended) {
          if (documentRef.hidden || input.disabled || voiceInputListening || voiceOutputSpeaking || coolingDown) {
            clearHandoff();
            render();
            return;
          }
          if (deadline && Date.now() >= deadline) return expireSession();
          micButton.click?.();
          return;
        }
        scheduleRestart();
      };

      try { current.start(); }
      catch {
        recognition = null;
        listening = false;
        const classification = handleRecognitionError('unknown');
        render();
        if (classification.kind !== 'terminal') scheduleRestart();
      }
    }

    function setEnabled(next) {
      if (destroyed) return;
      const requested = Boolean(next) && Boolean(Recognition);
      if (enabled === requested) return;
      enabled = requested;
      clearHandoff();
      clearCooldown();
      clearSessionTimer();
      resetRecognitionRecovery();
      if (enabled) {
        announce('Eller serbest bu oturum için 30 dakika açıldı. Mikrofon görünür şekilde “Hafize” uyandırma ifadesini dinler; mesaj otomatik gönderilmez.');
        armSessionTimer();
        startRecognition();
      } else {
        stopRecognition({ abort: true });
      }
      render();
    }

    function handleToggle() {
      if (destroyed) return;
      if (!Recognition) {
        announce('Eller serbest bu tarayıcıda desteklenmiyor.');
        return;
      }
      setEnabled(!enabled);
    }

    function handleVisibility() {
      if (destroyed) return;
      if (documentRef.hidden) {
        clearHandoff();
        clearCooldown();
        stopRecognition({ abort: true });
      } else {
        scheduleRestart();
      }
    }

    function handleVoiceInputState(event) {
      if (destroyed) return;
      const detail = event?.detail;
      if (!detail || detail.source !== 'voice-input' || typeof detail.listening !== 'boolean') return;
      voiceInputListening = detail.listening;
      if (voiceInputListening) {
        clearHandoff();
        clearCooldown();
        stopRecognition({ abort: true });
      } else {
        clearHandoff();
        scheduleRestart();
      }
      render();
    }

    function handleVoiceOutputState(event) {
      if (destroyed) return;
      const detail = event?.detail;
      if (!detail || detail.source !== 'voice-output' || typeof detail.speaking !== 'boolean') return;
      const wasSpeaking = voiceOutputSpeaking;
      voiceOutputSpeaking = detail.speaking;
      if (voiceOutputSpeaking) {
        clearHandoff();
        clearCooldown();
        clearRestart();
        stopRecognition({ abort: true });
      } else if (wasSpeaking) {
        beginPostOutputCooldown();
      } else {
        scheduleRestart();
      }
      render();
    }

    function handleRevoke() {
      if (destroyed || !enabled) return;
      setEnabled(false);
    }

    function unbindListeners() {
      if (!listenersBound) return;
      listenersBound = false;
      for (const target of toggles) target.removeEventListener?.('click', handleToggle);
      documentRef.removeEventListener?.('visibilitychange', handleVisibility);
      documentRef.removeEventListener?.(VOICE_INPUT_STATE_EVENT, handleVoiceInputState);
      documentRef.removeEventListener?.(VOICE_OUTPUT_STATE_EVENT, handleVoiceOutputState);
      documentRef.removeEventListener?.(HANDS_FREE_REVOKE_EVENT, handleRevoke);
    }

    function releaseOwnership() {
      if (ACTIVE_INSTALLATIONS.get(primary) === owner) ACTIVE_INSTALLATIONS.delete(primary);
    }

    try {
      for (const target of toggles) target.addEventListener?.('click', handleToggle);
      documentRef.addEventListener?.('visibilitychange', handleVisibility);
      documentRef.addEventListener?.(VOICE_INPUT_STATE_EVENT, handleVoiceInputState);
      documentRef.addEventListener?.(VOICE_OUTPUT_STATE_EVENT, handleVoiceOutputState);
      documentRef.addEventListener?.(HANDS_FREE_REVOKE_EVENT, handleRevoke);
      listenersBound = true;

      const MutationObserverCtor = root?.MutationObserver;
      observer = typeof MutationObserverCtor === 'function'
        ? new MutationObserverCtor(() => {
            if (destroyed) return;
            if (input.disabled) {
              clearHandoff();
              clearCooldown();
              stopRecognition({ abort: true });
            } else {
              scheduleRestart();
            }
          })
        : null;
      observer?.observe?.(input, { attributes: true, attributeFilter: ['disabled'] });
      render();
    } catch (error) {
      destroyed = true;
      observer?.disconnect?.();
      unbindListeners();
      clearSessionTimer();
      clearHandoff();
      clearCooldown();
      clearRestart();
      recognition = null;
      listening = false;
      restoreHostState(primary, indicator, toast, hostState);
      releaseOwnership();
      throw error;
    }

    return Object.freeze({
      isSupported: Boolean(Recognition),
      isEnabled: () => enabled,
      isListening: () => listening,
      isHandoffWaiting: () => handoffWaiting,
      isCoolingDown: () => coolingDown,
      isVoiceInputListening: () => voiceInputListening,
      isVoiceOutputSpeaking: () => voiceOutputSpeaking,
      getNetworkErrorStreak: () => networkErrorStreak,
      getRestartDelayMs: () => restartDelayMs,
      getLastRecognitionError: () => lastRecognitionError,
      enable: () => setEnabled(true),
      disable: () => setEnabled(false),
      destroy() {
        if (destroyed) return;
        destroyed = true;
        enabled = false;
        voiceInputListening = false;
        voiceOutputSpeaking = false;
        resetRecognitionRecovery();
        clearSessionTimer();
        clearHandoff();
        clearCooldown();
        clearRestart();
        if (toastTimer != null) root?.clearTimeout?.(toastTimer);
        toastTimer = null;
        observer?.disconnect?.();
        documentRef.documentElement?.removeAttribute?.('data-hafize-edge');
        composer?.removeAttribute?.('data-hands-free-status');
        composer?.removeAttribute?.('data-hands-free-listening');
        const active = recognition;
        recognition = null;
        listening = false;
        if (active) {
          try { active.abort?.(); } catch { /* already stopped */ }
        }
        unbindListeners();
        restoreHostState(primary, indicator, toast, hostState);
        releaseOwnership();
      }
    });
  }

  return Object.freeze({
    DEFAULT_WAKE_PHRASE,
    HANDOFF_TIMEOUT_MS,
    HANDS_FREE_REVOKE_EVENT,
    NETWORK_RETRY_DELAYS_MS,
    POST_OUTPUT_COOLDOWN_MS,
    RESTART_DELAY_MS,
    SESSION_LIMIT_MS,
    VOICE_INPUT_STATE_EVENT,
    VOICE_OUTPUT_STATE_EVENT,
    classifyRecognitionError,
    containsWakePhrase,
    getRecognitionConstructor,
    installHandsFree,
    networkRetryDelay,
    normalizeRecognitionError,
    normalizeSpeech,
    readRecognitionText,
    terminalRecognitionMessage,
    textAfterWakePhrase
  });
});

// The global above stays the browser contract; these exports let the same
// module be imported directly by tests and other typed modules.
const hafizehandsfreeApi = (typeof globalThis !== 'undefined' ? globalThis : self).HafizeHandsFree;
export default hafizehandsfreeApi;
export const {
  DEFAULT_WAKE_PHRASE,
  HANDOFF_TIMEOUT_MS,
  HANDS_FREE_REVOKE_EVENT,
  NETWORK_RETRY_DELAYS_MS,
  POST_OUTPUT_COOLDOWN_MS,
  RESTART_DELAY_MS,
  SESSION_LIMIT_MS,
  VOICE_INPUT_STATE_EVENT,
  VOICE_OUTPUT_STATE_EVENT,
  classifyRecognitionError,
  containsWakePhrase,
  getRecognitionConstructor,
  installHandsFree,
  networkRetryDelay,
  normalizeRecognitionError,
  normalizeSpeech,
  readRecognitionText,
  terminalRecognitionMessage,
  textAfterWakePhrase
} = hafizehandsfreeApi;
