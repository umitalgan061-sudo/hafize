import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertShippedStylesheet } from './shell-cache-contract.mjs';

const composer = await readFile(new URL('../public/typed/chat-composer-features.ts', import.meta.url), 'utf8');
const shell = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const serviceWorkerPolicy = await readFile(new URL('../public/sw-policy.ts', import.meta.url), 'utf8');
const style = await readFile(new URL('../public/chat-composer-features.css', import.meta.url), 'utf8');

// The browser checks the final UTF-8 text, including content expanded from office files,
// before calling the existing authenticated document-upload API.
assert.match(composer, /MAX_DOCUMENT_BYTES = 16 \* 1024 \* 1024/);
assert.match(composer, /MAX_FILE_BYTES = MAX_DOCUMENT_BYTES/);
assert.match(composer, /MAX_ATTACHMENTS = 20/);
assert.match(composer, /async function uploadTextDocument\(content, name, mime\)/);
assert.match(composer, /new TextEncoder\(\)\.encode\(content\)\.byteLength/);
assert.match(composer, /bytes > MAX_DOCUMENT_BYTES/);
assert.match(composer, /hafizeApi\.uploadDocument\(content, name, mime\)/);
assert.match(composer, /INLINE_FALLBACK_FILE_BYTES = 64 \* 1024/);
assert.match(composer, /INLINE_FALLBACK_TOTAL_BYTES = 128 \* 1024/);
assert.match(composer, /INLINE_FALLBACK_MESSAGE_CHARS = 160_000/);
assert.match(composer, /alreadyInlineChars/);
assert.match(composer, /DOCUMENT_STORAGE_CAPACITY/);
assert.match(composer, /function isStorageFallbackError\(error\)/);
assert.match(composer, /async function saveTextAttachment\(file, content, mime, files\)/);
assert.match(composer, /DOCUMENT_STORAGE_QUOTA/);
assert.match(composer, /Geçici ek:/);
assert.match(composer, /kalıcı depoya kaydedilmedi/);
assert.match(composer, /inlineBytes/);
assert.match(composer, /ACCEPTED_EXTENSIONS/);
assert.match(composer, /file\.text\(\)/);
assert.match(composer, /input\.multiple = true/);
assert.match(composer, /input\.addEventListener\('change'/);
assert.match(composer, /dataTransfer\?\.files/);
assert.match(composer, /clipboardData\?\.files/);
assert.match(composer, /ui\.messageInput\.addEventListener\('paste'/);
assert.match(composer, /ui\.composer\.addEventListener\('submit', sendAttachments, true\)/);
assert.match(composer, /navigator\.clipboard\.writeText/);
assert.match(composer, /document\.execCommand\('copy'\)/);
assert.match(composer, /Hafize yanıtını kopyala/);
assert.match(composer, /Bu kullanıcı isteğini yeniden gönder/);
assert.match(composer, /ui\.composer\.requestSubmit\(\)/);
assert.doesNotMatch(composer, /MAX_DOCUMENT_BYTES = Infinity/);
assert.doesNotMatch(composer, /fetch\(/, 'composer must use the shared authenticated API client');

assert.match(shell, /chat-composer-features\.css/);
assert.match(shell, /chat-composer-features\.js/);
assert.match(shell, /title="Metin veya kod dosyası ekle"/);
assert.ok(shell.indexOf('/chat-composer-features.js') > shell.indexOf('/app.js'));

assert.match(style, /\.attachment-strip/);
assert.match(style, /\.attachment-chip/);
assert.match(style, /\.attachment-remove/);
assert.match(style, /\.composer\.drag-active/);
assert.match(style, /\.message-actions/);
assert.match(style, /\.message-action/);

assert.match(serviceWorkerPolicy, /CURRENT_CACHE = `\$\{CACHE_PREFIX\}v\d+`/);
assertShippedStylesheet('chat-composer-features.css');
assert.match(serviceWorkerPolicy, /"\/typed-build\/chat-composer-features\.js"/);

assert.match(composer, /\[Ekli dosya: \$\{file\.name\}\]/);
assert.ok(composer.includes('MAX_DOCUMENT_BYTES'));
assert.ok(composer.includes('MAX_ATTACHMENTS'));

console.log('chat composer contract passed: UTF-8 upload-size preflight, authenticated uploads, PWA shell and message actions');
