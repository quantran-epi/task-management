#!/usr/bin/env node
/**
 * Telegram control bridge — zero dependencies, Node 24+.
 * Long-polling getUpdates, whitelist, file inbox/outbox. Not part of TaskMate runtime.
 */

import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { chmod, mkdir, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_DIR_NAME = join('.taskmate', 'telegram-bridge');
const POLL_TIMEOUT = 10;
const BOOTSTRAP_LIMIT = 100;
const MAX_TEXT = 4000;
const MAX_REPLY_TEXT = 1000;
const MAX_OUTBOX_FAILURES = 3;
const BACKOFF_MIN = 2000;
const BACKOFF_MAX = 30000;
const FLUSH_INTERVAL_MS = 2000;
const SEND_TIMEOUT_MS = 10000;
const DOWNLOAD_TIMEOUT_MS = 30000;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
// Telegram Bot API caps bot downloads at 20 MB; anything bigger cannot be fetched at all.
const MAX_INCOMING_FILE_BYTES = 20 * 1024 * 1024;
const PHOTO_EXTENSIONS = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg']]);
const QUARANTINE_DIR_NAME = 'quarantine';
const INBOX_FILES_DIR_NAME = 'files';
const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const PLAIN_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

function photoRoots({ env = process.env, workdir = process.cwd(), home = homedir(), dir } = {}) {
  const roots = [resolve(workdir), dir ? resolve(dir) : join(home, DEFAULT_DIR_NAME), resolve(tmpdir())];
  const extra = typeof env.TELEGRAM_BRIDGE_PHOTO_DIRS === 'string' ? env.TELEGRAM_BRIDGE_PHOTO_DIRS : '';
  for (const entry of extra.split(/[:\n]/).filter(Boolean)) {
    if (isAbsolute(entry)) roots.push(resolve(entry));
  }
  return [...new Set(roots)];
}

function withinRoots(path, roots) {
  return roots.some((root) => {
    const rel = relative(root, path);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..'));
  });
}

async function resolvedRoots(roots) {
  const result = [];
  for (const root of roots) {
    try {
      result.push(await realpath(root));
    } catch {
      // Root may not exist yet; keep the absolute path for containment checks.
      result.push(resolve(root));
    }
  }
  return [...new Set(result)];
}

async function readPhotoFile({ photo, roots, fileReader }) {
  if (typeof photo !== 'string' || photo.trim() === '') throw new Error('photo path rỗng');
  if (!isAbsolute(photo)) throw new Error('photo path không tuyệt đối');
  if (photo.includes('\0') || photo.split(/[\\/]/).includes('..')) throw new Error('photo path không hợp lệ');

  const expected = PHOTO_EXTENSIONS.get(extname(photo).toLowerCase());
  if (!expected) throw new Error('photo extension không được hỗ trợ');

  const reader = fileReader ?? ((path) => openAsBlob(path, { type: expected }));
  const real = await realpath(photo);
  const safeRoots = await resolvedRoots(roots);
  if (!withinRoots(real, safeRoots)) throw new Error('photo path ngoài allowlist');

  const info = await stat(real);
  if (!info.isFile() || info.size === 0 || info.size > MAX_PHOTO_BYTES) throw new Error('photo kích thước không hợp lệ');

  const blob = await reader(real);
  if (!(blob instanceof Blob)) throw new Error('photo reader không trả Blob');
  if (blob.type !== expected) throw new Error('photo MIME không khớp extension');
  if (blob.size === 0 || blob.size > MAX_PHOTO_BYTES) throw new Error('photo Blob kích thước không hợp lệ');
  return { blob, filename: basename(real) || 'photo' };
}

function codePoint(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : null;
}

function htmlToPlain(value) {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&(#[0-9]+|#x[0-9a-f]+|[a-z]+);/gi, (match, name) => {
      const key = name.toLowerCase();
      if (Object.hasOwn(PLAIN_ENTITIES, key)) return PLAIN_ENTITIES[key];
      if (key.startsWith('#x')) return codePoint(Number.parseInt(key.slice(2), 16)) ?? match;
      if (key.startsWith('#')) return codePoint(Number(key.slice(1))) ?? match;
      return match;
    });
}

function positiveIds(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => Number(value)).filter((id) => Number.isSafeInteger(id) && id > 0))];
}

function idsFromEnv(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  return positiveIds(raw.split(','));
}

async function readConfigFile(path) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error(`Không đọc được file cấu hình bridge tại ${path}.`);
  }
  return {
    botToken: typeof parsed?.botToken === 'string' ? parsed.botToken.trim() : '',
    allowedChatIds: positiveIds(parsed?.allowedChatIds),
  };
}

export async function resolveConfig({ env = process.env, home = homedir() } = {}) {
  const dir = (typeof env.TELEGRAM_BRIDGE_DIR === 'string' && env.TELEGRAM_BRIDGE_DIR.trim())
    ? env.TELEGRAM_BRIDGE_DIR.trim()
    : join(home, DEFAULT_DIR_NAME);
  const configPath = (typeof env.TELEGRAM_BRIDGE_CONFIG === 'string' && env.TELEGRAM_BRIDGE_CONFIG.trim())
    ? env.TELEGRAM_BRIDGE_CONFIG.trim()
    : join(dir, 'config.json');

  let fileConfig = { botToken: '', allowedChatIds: [] };
  try {
    fileConfig = await readConfigFile(configPath);
  } catch (error) {
    if (env.TELEGRAM_BRIDGE_CONFIG?.trim()) throw error;
  }

  const botToken = (typeof env.TELEGRAM_BRIDGE_BOT_TOKEN === 'string' ? env.TELEGRAM_BRIDGE_BOT_TOKEN.trim() : '') || fileConfig.botToken;
  if (!botToken) {
    throw new Error('Thiếu bot token Telegram. Cấp TELEGRAM_BRIDGE_BOT_TOKEN hoặc file cấu hình ngoài repo.');
  }

  const envIds = idsFromEnv(env.TELEGRAM_BRIDGE_ALLOWED_CHAT_IDS);
  const allowedChatIds = new Set(envIds ?? fileConfig.allowedChatIds);
  if (allowedChatIds.size === 0) {
    throw new Error('Whitelist chat ID rỗng hoặc không hợp lệ. Cấp TELEGRAM_BRIDGE_ALLOWED_CHAT_IDS hoặc file cấu hình.');
  }

  for (const path of [dir, join(dir, 'inbox'), join(dir, 'outbox'), join(dir, INBOX_FILES_DIR_NAME), join(dir, QUARANTINE_DIR_NAME)]) {
    await mkdir(path, { recursive: true, mode: 0o700 });
  }
  return { botToken, allowedChatIds, dir };
}

async function writeJsonAtomic(path, value) {
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(value)}\n`, { mode: 0o600 });
    if (process.platform !== 'win32') await chmod(temp, 0o600);
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseCommand(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return { command: '', args: trimmed };
  const [head, ...rest] = trimmed.slice(1).split(/\s+/);
  const command = (head ?? '').split('@')[0] ?? '';
  return { command, args: rest.join(' ').trim() };
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return undefined;
}

/** Quote metadata only — never parsed as a command or instruction. */
function readReplyContext(reply) {
  const messageId = Number(reply?.message_id);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) return undefined;
  const chatId = Number(reply?.chat?.id);
  const fromName = firstString(reply?.from?.username, reply?.from?.first_name, reply?.from?.last_name);
  const rawText = typeof reply?.text === 'string' ? reply.text : '';
  return {
    messageId,
    ...(Number.isSafeInteger(chatId) && chatId > 0 ? { chatId } : {}),
    ...(fromName ? { fromName } : {}),
    ...(rawText !== '' ? { text: rawText.slice(0, MAX_REPLY_TEXT) } : {}),
  };
}

export function createTelegramBridge({
  fetchImpl = fetch,
  config,
  dir = config.dir,
  signal,
  sleep = defaultSleep,
  log = (line) => console.log(`[telegram-bridge] ${line}`),
  flushIntervalMs = FLUSH_INTERVAL_MS,
  now = () => Date.now(),
  fileReader,
  formDataImpl = FormData,
  env = process.env,
  photoRoots: allowedPhotoRoots = photoRoots({ dir, env }),
} = {}) {
  const inboxDir = join(dir, 'inbox');
  const inboxFilesDir = join(dir, INBOX_FILES_DIR_NAME);
  const outboxDir = join(dir, 'outbox');
  const quarantineDir = join(dir, QUARANTINE_DIR_NAME);
  const statePath = join(dir, 'state.json');
  const controller = new AbortController();
  const flushController = new AbortController();
  const flushTimerController = new AbortController();
  const outboxFailures = new Map();
  let stopped = false;
  let flushQueue = Promise.resolve();
  let backoffMs = BACKOFF_MIN;

  const onExternalAbort = () => stop();
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', onExternalAbort, { once: true });

  function stop() {
    if (stopped) return;
    stopped = true;
    controller.abort();
    flushController.abort();
    flushTimerController.abort();
    signal?.removeEventListener('abort', onExternalAbort);
    log('Đã dừng bridge.');
  }

  function apiUrl(method, params = {}) {
    const url = new URL(`https://api.telegram.org/bot${config.botToken}/${method}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    return url;
  }

  async function waitBackoff() {
    await sleep(backoffMs, controller.signal);
    backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX);
  }

  async function requestUpdates(params) {
    try {
      return await fetchImpl(apiUrl('getUpdates', params), { signal: controller.signal });
    } catch {
      if (!stopped) {
        log('getUpdates lỗi mạng.');
        await waitBackoff();
      }
      return null;
    }
  }

  async function readBody(response) {
    try {
      return await response.json();
    } catch {
      log('getUpdates trả phản hồi không đọc được.');
      await waitBackoff();
      return null;
    }
  }

  async function readOffset() {
    try {
      const state = JSON.parse(await readFile(statePath, 'utf8'));
      if (Number.isSafeInteger(state?.offset) && state.offset >= 0) return state.offset;
    } catch {
      return null;
    }
    throw new Error('State bridge không hợp lệ; không xử lý update để tránh replay.');
  }

  /** Pick the single "main" attachment of a message: document/photo/video/audio/voice. */
  function pickAttachment(message) {
    const doc = message.document;
    if (doc && typeof doc.file_id === 'string') {
      return { fileId: doc.file_id, kind: 'document', name: doc.file_name, size: Number(doc.file_size) };
    }
    const photo = Array.isArray(message.photo) && message.photo.length > 0
      ? message.photo.reduce((big, p) => (Number(p?.file_size) || 0) > (Number(big?.file_size) || 0) ? p : big)
      : null;
    if (photo && typeof photo.file_id === 'string') {
      return { fileId: photo.file_id, kind: 'photo', name: `photo-${message.message_id}.jpg`, size: Number(photo.file_size) };
    }
    for (const [kind, ext] of [['video', 'mp4'], ['audio', 'mp3'], ['voice', 'ogg']]) {
      const media = message[kind];
      if (media && typeof media.file_id === 'string') {
        return { fileId: media.file_id, kind, name: media.file_name ?? `${kind}-${message.message_id}.${ext}`, size: Number(media.file_size) };
      }
    }
    return null;
  }

  /** Telegram-supplied paths must stay relative; never trust them as absolute or traversal. */
  function safeAttachName(updateId, rawName) {
    const base = basename(String(rawName ?? '')).replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').replace(/^\.+/, '');
    const trimmed = base.slice(0, 120) || 'file';
    return `${updateId}-${trimmed}`;
  }

  /** Download the attachment; returns saved path relative to the bridge dir, or undefined. */
  async function downloadAttachment({ updateId, attachment }) {
    if (!attachment) return undefined;
    if (Number.isFinite(attachment.size) && attachment.size > MAX_INCOMING_FILE_BYTES) {
      log(`File ${attachment.kind} vượt 20MB (Telegram bot không tải được), chỉ lưu metadata.`);
      return undefined;
    }
    try {
      const res = await fetchImpl(apiUrl('getFile', { file_id: attachment.fileId }), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]),
      });
      const body = res.ok ? await res.json().catch(() => null) : null;
      const remotePath = typeof body?.result?.file_path === 'string' ? body.result.file_path : '';
      if (!remotePath || isAbsolute(remotePath) || remotePath.split('/').includes('..')) {
        log(`getFile không trả file_path hợp lệ cho ${attachment.kind}.`);
        return undefined;
      }
      const name = safeAttachName(updateId, attachment.name ?? basename(remotePath));
      const dest = join(inboxFilesDir, name);
      const fileRes = await fetchImpl(
        new URL(`https://api.telegram.org/file/bot${config.botToken}/${remotePath.split('/').map(encodeURIComponent).join('/')}`),
        { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]) },
      );
      if (!fileRes.ok) {
        log(`Tải file ${attachment.kind} lỗi HTTP ${fileRes.status}.`);
        return undefined;
      }
      const bytes = Buffer.from(await fileRes.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_INCOMING_FILE_BYTES) {
        log(`File ${attachment.kind} rỗng hoặc vượt 20MB sau khi tải.`);
        return undefined;
      }
      await writeFile(dest, bytes, { mode: 0o600 });
      return join(INBOX_FILES_DIR_NAME, name);
    } catch {
      if (!stopped) log(`Tải file ${attachment.kind} thất bại; tin vẫn được ghi kèm file.name.`);
      return undefined;
    }
  }

  async function handleUpdates(updates, offset) {
    const seen = new Set();
    let nextOffset = offset;
    for (const update of updates) {
      if (stopped) break;
      const id = Number(update?.update_id);
      if (!Number.isSafeInteger(id) || id < nextOffset || seen.has(id)) continue;
      seen.add(id);

      const message = update.message;
      if (!message) continue;
      const attachment = pickAttachment(message);
      const caption = typeof message.caption === 'string' ? message.caption.trim() : '';
      const rawText = typeof message.text === 'string' ? message.text : '';
      // Text-only is the old rule; now a caption or a bare file also counts as a message.
      if (rawText.trim() === '' && !attachment) continue;
      if (message.from?.is_bot === true) continue;
      const chatId = Number(message.chat?.id);
      if (!config.allowedChatIds.has(chatId)) continue;

      const text = rawText !== '' ? rawText : caption;
      const { command, args } = parseCommand(text);
      const replyTo = readReplyContext(message.reply_to_message);
      const storedFile = await downloadAttachment({ updateId: id, attachment });
      await writeJsonAtomic(join(inboxDir, `${id}.json`), {
        id,
        chatId,
        text,
        command,
        args,
        ...(replyTo ? { replyTo } : {}),
        ...(attachment
          ? {
              file: {
                kind: attachment.kind,
                name: attachment.name ?? null,
                ...(Number.isFinite(attachment.size) ? { size: attachment.size } : {}),
                ...(storedFile ? { path: storedFile } : { downloaded: false }),
              },
            }
          : {}),
        receivedAt: new Date().toISOString(),
      });
      nextOffset = Math.max(nextOffset, id + 1);
      await writeJsonAtomic(statePath, { offset: nextOffset });
    }
    return nextOffset;
  }

  async function quarantineOutboxFile(name, path) {
    try {
      await rename(path, join(quarantineDir, `${name}.${randomUUID()}`));
    } catch {
      await unlink(path).catch(() => {});
    }
    outboxFailures.delete(name);
  }

  async function noteOutboxFailure(name, path) {
    const count = (outboxFailures.get(name)?.count ?? 0) + 1;
    if (count >= MAX_OUTBOX_FAILURES) {
      await quarantineOutboxFile(name, path);
      log(`Bỏ file outbox ${name} vào quarantine sau ${count} lần gửi hỏng.`);
      return;
    }
    const notBefore = now() + Math.min(BACKOFF_MIN * 2 ** (count - 1), BACKOFF_MAX);
    outboxFailures.set(name, { count, notBefore });
  }

  async function sendMessage(body) {
    return fetchImpl(apiUrl('sendMessage'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([flushController.signal, AbortSignal.timeout(SEND_TIMEOUT_MS)]),
    });
  }

  async function flushOutboxOnce() {
    const names = (await readdir(outboxDir)).filter((name) => name.endsWith('.json')).sort();
    for (const name of names) {
      if (stopped || flushController.signal.aborted) return;
      const failure = outboxFailures.get(name);
      if (failure && now() < failure.notBefore) continue;
      const path = join(outboxDir, name);
      let payload;
      try {
        payload = JSON.parse(await readFile(path, 'utf8'));
      } catch {
        await quarantineOutboxFile(name, path);
        log(`Bỏ file outbox ${name} vào quarantine do parse lỗi.`);
        continue;
      }
      const chatId = Number(payload?.chatId);
      if (!config.allowedChatIds.has(chatId)) continue;
      if (typeof payload?.text !== 'string' || payload.text.length === 0) {
        await quarantineOutboxFile(name, path);
        log(`Bỏ file outbox ${name} vào quarantine do nội dung không hợp lệ.`);
        continue;
      }
      const htmlText = payload.text.slice(0, MAX_TEXT);
      const hasPhoto = payload.photo !== undefined && payload.photo !== null && payload.photo !== '';
      let photo;
      if (hasPhoto) {
        try {
          photo = await readPhotoFile({ photo: payload.photo, roots: allowedPhotoRoots, fileReader });
        } catch {
          if (stopped || flushController.signal.aborted) return;
          log('Không đọc được ảnh outbox, chuyển quarantine thay vì gửi caption trơ.');
          await quarantineOutboxFile(name, path);
          continue;
        }
      }

      const attempts = [];
      const send = hasPhoto
        ? (caption) => {
            const form = new formDataImpl();
            form.set('chat_id', String(chatId));
            form.set('photo', photo.blob, photo.filename);
            if (caption.length > 0) form.set('caption', caption);
            return fetchImpl(apiUrl('sendPhoto'), {
              method: 'POST',
              body: form,
              signal: AbortSignal.any([flushController.signal, AbortSignal.timeout(SEND_TIMEOUT_MS)]),
            });
          }
        : (text, parseMode) => sendMessage({ chat_id: chatId, text, ...(parseMode ? { parse_mode: parseMode } : {}) });

      const firstCaption = hasPhoto ? htmlToPlain(htmlText).slice(0, MAX_TEXT) : htmlText;
      try {
        attempts.push(firstCaption);
        let response = await send(firstCaption, hasPhoto ? undefined : 'HTML');
        if (response.status === 400) {
          const plainCaption = htmlToPlain(firstCaption).slice(0, MAX_TEXT);
          log(hasPhoto ? 'sendPhoto từ chối caption (400), thử lại caption plain.' : 'sendMessage từ chối HTML (400), thử lại plain text.');
          attempts.push(plainCaption);
          response = await send(plainCaption);
        }
        if (response.ok) {
          await unlink(path).catch(() => {});
          outboxFailures.delete(name);
        } else {
          log(`${hasPhoto ? 'sendPhoto' : 'sendMessage'} lỗi HTTP ${response.status} sau ${attempts.length} lần thử.`);
          await noteOutboxFailure(name, path);
        }
      } catch {
        if (stopped || flushController.signal.aborted) return;
        log(`${hasPhoto ? 'sendPhoto' : 'sendMessage'} lỗi mạng.`);
        await noteOutboxFailure(name, path);
      }
    }
  }

  function flushOutbox() {
    if (stopped || flushController.signal.aborted) return Promise.resolve();
    flushQueue = flushQueue.then(async () => {
      if (stopped || flushController.signal.aborted) return;
      try {
        await flushOutboxOnce();
      } catch {
        log('Lỗi khi quét outbox; sẽ thử lại ở chu kỳ sau.');
      }
    });
    return flushQueue;
  }

  async function runFlushLoop() {
    await flushOutbox();
    while (!flushTimerController.signal.aborted) {
      await defaultSleep(flushIntervalMs, flushTimerController.signal);
      if (flushTimerController.signal.aborted) break;
      await flushOutbox();
    }
  }

  async function pollLoop() {
    let offset = await readOffset();
    if (offset === null) {
      while (!stopped) {
        const response = await requestUpdates({ limit: BOOTSTRAP_LIMIT, timeout: POLL_TIMEOUT, allowed_updates: ['message'] });
        if (!response || stopped) continue;
        if (response.status === 409) {
          log('Bot đang được poll bởi tiến trình khác (409). Dừng bridge.');
          return;
        }
        if (!response.ok) {
          log(`getUpdates lỗi HTTP ${response.status}.`);
          await waitBackoff();
          continue;
        }
        const body = await readBody(response);
        if (!body || stopped) continue;
        const updates = Array.isArray(body.result) ? body.result : [];
        offset = updates.reduce((max, update) => Math.max(max, Number(update?.update_id) + 1 || 0), 0);
        await writeJsonAtomic(statePath, { offset });
        break;
      }
    }

    while (!stopped) {
      const response = await requestUpdates({ offset, timeout: POLL_TIMEOUT, allowed_updates: ['message'] });
      if (!response || stopped) continue;
      if (response.status === 409) {
        log('Bot đang được poll bởi tiến trình khác (409). Dừng bridge.');
        return;
      }
      if (!response.ok) {
        log(`getUpdates lỗi HTTP ${response.status}.`);
        await waitBackoff();
        continue;
      }
      const body = await readBody(response);
      if (!body || stopped) continue;
      backoffMs = BACKOFF_MIN;
      const updates = Array.isArray(body.result) ? body.result : [];
      offset = await handleUpdates(updates, offset);
    }
  }

  async function run() {
    const flushTask = runFlushLoop();
    try {
      await pollLoop();
    } finally {
      flushTimerController.abort();
      await flushTask;
    }
  }

  return { run, stop, flushOutbox };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const controller = new AbortController();
  const onSignal = () => controller.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    const config = await resolveConfig({ env: process.env, home: homedir() });
    const bridge = createTelegramBridge({ config, signal: controller.signal });
    await bridge.run();
  } catch (error) {
    console.error(`[telegram-bridge] ${error instanceof Error ? error.message : 'Lỗi khởi động bridge.'}`);
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}
