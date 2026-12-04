import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createTelegramBridge, escapeHtml, resolveConfig } from './telegram-bridge.mjs';

const TOKEN = 'test-token';
const ALLOWED = 11;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function scriptedFetch(responses, calls) {
  return async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error('fetch queue exhausted');
    return typeof next === 'function' ? next(url, init) : next;
  };
}

function methodFetch(handlers, calls) {
  return async (url, init) => {
    const method = init?.method === 'POST' ? 'sendMessage' : 'getUpdates';
    calls.push({ url: String(url), init: init ?? {}, method });
    const queue = handlers[method] ?? [];
    const next = queue.shift();
    if (!next) throw new Error(`${method} fetch queue exhausted`);
    return typeof next === 'function' ? next(url, init) : next;
  };
}

function blockedGetUpdates() {
  return (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    });
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error('waitFor timeout');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

async function makeTempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'telegram-bridge-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function makeConfig(dir, chatIds = String(ALLOWED)) {
  return resolveConfig({
    env: {
      TELEGRAM_BRIDGE_BOT_TOKEN: TOKEN,
      TELEGRAM_BRIDGE_ALLOWED_CHAT_IDS: chatIds,
      TELEGRAM_BRIDGE_DIR: dir,
    },
    home: dir,
  });
}

async function readInbox(dir) {
  const names = await readdir(join(dir, 'inbox')).catch(() => []);
  const rows = [];
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    rows.push(JSON.parse(await readFile(join(dir, 'inbox', name), 'utf8')));
  }
  return rows;
}

async function readState(dir) {
  return JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'));
}

function update(id, chatId, text, isBot = false, replyToMessage) {
  return {
    update_id: id,
    message: {
      text,
      chat: { id: chatId },
      from: { id: chatId, is_bot: isBot },
      ...(replyToMessage ? { reply_to_message: replyToMessage } : {}),
    },
  };
}

test('resolveConfig fail-closed khi thiếu token, không gọi fetch', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'telegram-bridge-'));
  try {
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;
    globalThis.fetch = () => {
      fetchCount += 1;
      return jsonResponse({ ok: true });
    };
    try {
      await assert.rejects(
        resolveConfig({ env: { TELEGRAM_BRIDGE_DIR: dir }, home: dir }),
        (error) => {
          assert.match(error.message, /token/i);
          assert.equal(error.message.includes(TOKEN), false);
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.equal(fetchCount, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveConfig đọc token và whitelist từ file config ngoài repo', async (t) => {
  const dir = await makeTempDir(t);
  const configPath = join(dir, 'local-config.json');
  await writeFile(configPath, JSON.stringify({ botToken: 'file-token', allowedChatIds: [22] }));

  const config = await resolveConfig({
    env: { TELEGRAM_BRIDGE_CONFIG: configPath, TELEGRAM_BRIDGE_DIR: dir },
    home: dir,
  });

  assert.equal(config.botToken, 'file-token');
  assert.deepEqual([...config.allowedChatIds], [22]);
  assert.equal(config.dir, dir);
});

test('resolveConfig ép whitelist env thành số nguyên dương, chặn rỗng', async (t) => {
  const dir = await makeTempDir(t);
  const config = await resolveConfig({
    env: {
      TELEGRAM_BRIDGE_BOT_TOKEN: TOKEN,
      TELEGRAM_BRIDGE_ALLOWED_CHAT_IDS: '11, 22, 0, -3, abc',
      TELEGRAM_BRIDGE_DIR: dir,
    },
    home: dir,
  });
  assert.deepEqual([...config.allowedChatIds], [11, 22]);

  await assert.rejects(
    resolveConfig({
      env: {
        TELEGRAM_BRIDGE_BOT_TOKEN: TOKEN,
        TELEGRAM_BRIDGE_ALLOWED_CHAT_IDS: '0, abc',
        TELEGRAM_BRIDGE_DIR: dir,
      },
      home: dir,
    }),
    /whitelist/i,
  );
});

test('chat ngoài whitelist và bot bị bỏ, chat hợp lệ ghi inbox rồi lưu offset', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  const responses = [
    jsonResponse({ result: [{ update_id: 100 }] }),
    jsonResponse({
      result: [
        update(101, 99, '/start'),
        update(102, ALLOWED, '/status now', true),
        update(103, ALLOWED, '/status now'),
      ],
    }),
    jsonResponse({ ok: false }, 409),
  ];
  const logs = [];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: (line) => logs.push(line),
  });

  await bridge.run();

  const inbox = await readInbox(dir);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].id, 103);
  assert.equal(inbox[0].chatId, ALLOWED);
  assert.equal(inbox[0].text, '/status now');
  assert.equal(inbox[0].command, 'status');
  assert.equal(inbox[0].args, 'now');
  assert.match(inbox[0].receivedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(await readState(dir), { offset: 104 });
  assert.match(logs.join('\n'), /409/);
});

test('reply_to_message được lưu dưới dạng dữ liệu, không dùng làm lệnh', async (t) => {
  const dir = await makeTempDir(t);
  const longText = 'x'.repeat(1400);
  const responses = [
    jsonResponse({ result: [{ update_id: 20 }] }),
    jsonResponse({
      result: [
        update(21, ALLOWED, '/status now', false, {
          message_id: 77,
          chat: { id: ALLOWED },
          from: { id: 99, username: 'boss', first_name: 'Sếp' },
          text: `/danger ${longText}`,
        }),
        update(22, ALLOWED, 'ok', false, { text: 'không có message_id' }),
      ],
    }),
    jsonResponse({ ok: false }, 409),
  ];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, []),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: () => {},
  });

  await bridge.run();

  const inbox = await readInbox(dir);
  assert.equal(inbox.length, 2);
  assert.equal(inbox[0].command, 'status');
  assert.deepEqual(inbox[0].replyTo, {
    messageId: 77,
    chatId: ALLOWED,
    fromName: 'boss',
    text: `/danger ${'x'.repeat(992)}`,
  });
  assert.equal(inbox[0].text, '/status now');
  assert.equal('replyTo' in inbox[1], false);
});

test('update_id lặp trong cùng batch chỉ xử lý một lần', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  const responses = [
    jsonResponse({ result: [{ update_id: 10 }] }),
    jsonResponse({
      result: [update(11, ALLOWED, '/a'), update(11, ALLOWED, '/b'), update(12, ALLOWED, '/c')],
    }),
    jsonResponse({ ok: false }, 409),
  ];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: () => {},
  });

  await bridge.run();

  const inbox = await readInbox(dir);
  assert.deepEqual(inbox.map((row) => row.command), ['a', 'c']);
  assert.deepEqual(await readState(dir), { offset: 13 });
});

test('bootstrap bỏ backlog cũ, không replay sau khi chạy lại', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  const responses = [
    jsonResponse({ result: [{ update_id: 5 }, { update_id: 7 }, { update_id: 9 }] }),
    jsonResponse({ result: [update(3, ALLOWED, '/old'), update(10, ALLOWED, '/new')] }),
    jsonResponse({ ok: false }, 409),
  ];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: () => {},
  });

  await bridge.run();

  const inbox = await readInbox(dir);
  assert.deepEqual(inbox.map((row) => row.id), [10]);
  assert.deepEqual(await readState(dir), { offset: 11 });
  assert.equal(calls[0].url.includes('limit=100'), true);
  assert.equal(calls[0].url.includes('offset='), false);
  assert.equal(calls[1].url.includes('offset=10'), true);
  assert.equal(calls[1].url.includes('timeout=10'), true);

  const calls2 = [];
  const responses2 = [
    jsonResponse({ result: [update(10, ALLOWED, '/replayed')] }),
    jsonResponse({ ok: false }, 409),
  ];
  const bridge2 = createTelegramBridge({
    fetchImpl: scriptedFetch(responses2, calls2),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: () => {},
  });
  await bridge2.run();

  assert.deepEqual((await readInbox(dir)).map((row) => row.id), [10]);
  assert.deepEqual(await readState(dir), { offset: 11 });
});

test('HTTP 409 dừng poll ngay, không retry', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  const responses = [jsonResponse({ result: [] }), jsonResponse({ ok: false }, 409)];
  const logs = [];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => {
      throw new Error('sleep không được gọi');
    },
    log: (line) => logs.push(line),
  });

  await bridge.run();

  assert.equal(calls.length, 2);
  assert.match(logs.join('\n'), /Bot đang được poll bởi tiến trình khác \(409\)\. Dừng bridge\./);
});

test('stop() abort fetch đang treo và resolve run()', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  let sawAbort = false;
  const responses = [
    jsonResponse({ result: [] }),
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          sawAbort = true;
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
  ];
  const logs = [];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: (line) => logs.push(line),
  });

  const running = bridge.run();
  await new Promise((resolve) => setTimeout(resolve, 10));
  bridge.stop();
  await running;

  assert.equal(sawAbort, true);
  assert.match(logs.join('\n'), /Đã dừng bridge\./);
});

async function runOutboxTest(dir, htmlText, sendResponses, logs = []) {
  await mkdir(join(dir, 'outbox'), { recursive: true });
  const outboxFile = join(dir, 'outbox', 'report-1.json');
  await writeFile(outboxFile, JSON.stringify({ id: 'report-1', chatId: ALLOWED, text: htmlText }));
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      {
        getUpdates: [jsonResponse({ result: [] }), jsonResponse({ ok: false }, 409)],
        sendMessage: sendResponses,
      },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: (line) => logs.push(line),
  });
  await bridge.run();
  return { calls: calls.filter((call) => call.method === 'sendMessage'), outboxFile };
}

test('escapeHtml thoát đúng ký tự đặc biệt cho nội dung lạ', () => {
  assert.equal(escapeHtml(`<b>A &amp; "B" 'C'</b>`), '&lt;b&gt;A &amp;amp; &quot;B&quot; &#39;C&#39;&lt;/b&gt;');
  assert.equal(escapeHtml(undefined), '');
});

test('outbox gửi HTML parse_mode, cắt 4000 ký tự rồi xoá file', async (t) => {
  const dir = await makeTempDir(t);
  const { calls, outboxFile } = await runOutboxTest(dir, `<b>TIÊU ĐỀ</b>\n• ${'x'.repeat(4100)}`, [
    jsonResponse({ ok: true }),
  ]);

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/sendMessage$/);
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    chat_id: ALLOWED,
    text: `<b>TIÊU ĐỀ</b>\n• ${'x'.repeat(4100)}`.slice(0, 4000),
    parse_mode: 'HTML',
  });
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('outbox 400 do parse → fallback plain text đúng 1 lần rồi xoá file', async (t) => {
  const dir = await makeTempDir(t);
  const logs = [];
  const { calls, outboxFile } = await runOutboxTest(
    dir,
    '<b>TIÊU ĐỀ</b>\n• A &amp; B',
    [jsonResponse({ ok: false }, 400), jsonResponse({ ok: true })],
    logs,
  );

  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    chat_id: ALLOWED,
    text: '<b>TIÊU ĐỀ</b>\n• A &amp; B',
    parse_mode: 'HTML',
  });
  assert.deepEqual(JSON.parse(calls[1].init.body), { chat_id: ALLOWED, text: 'TIÊU ĐỀ\n• A & B' });
  assert.match(logs.join('\n'), /400.*plain/);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('outbox 400 ở cả hai lần thử → dừng, không retry vô hạn', async (t) => {
  const dir = await makeTempDir(t);
  const logs = [];
  const { calls, outboxFile } = await runOutboxTest(
    dir,
    '<b>LỖI</b>',
    [jsonResponse({ ok: false }, 400), jsonResponse({ ok: false }, 400)],
    logs,
  );

  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1].init.body).parse_mode, undefined);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), true);
  assert.match(logs.join('\n'), /400 sau 2 lần thử/);
  assert.deepEqual(await readdir(join(dir, 'quarantine')), []);
});

test('outbox chat lạ bị bỏ, không gửi sendMessage', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  const outboxFile = join(dir, 'outbox', 'foreign.json');
  await writeFile(outboxFile, JSON.stringify({ id: 'foreign', chatId: 99, text: 'không được gửi' }));

  const calls = [];
  const responses = [
    jsonResponse({ result: [] }),
    jsonResponse({ result: [] }),
    jsonResponse({ ok: false }, 409),
  ];
  const bridge = createTelegramBridge({
    fetchImpl: scriptedFetch(responses, calls),
    config: await makeConfig(dir),
    dir,
    sleep: async () => true,
    log: () => {},
  });

  await bridge.run();

  assert.equal(calls.some((call) => call.init.method === 'POST'), false);
  assert.equal((await readdir(join(dir, 'outbox'))).includes('foreign.json'), true);
});

test('log không chứa token, chat ID hay response body', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  await writeFile(join(dir, 'outbox', 'secret.json'), JSON.stringify({ id: 'secret', chatId: 771234, text: '<b>BAO CÁO</b>' }));
  const CHAT_ID = '771234';
  const logs = [];
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      {
        getUpdates: [
          jsonResponse({ result: [] }),
          jsonResponse({ result: [{ update_id: 1, secret_body: TOKEN }] }),
          jsonResponse({ ok: false }, 409),
        ],
        sendMessage: [
          jsonResponse({ ok: false, detail: CHAT_ID }, 400),
          jsonResponse({ ok: false, detail: TOKEN }, 400),
        ],
      },
      calls,
    ),
    config: await makeConfig(dir, `${ALLOWED},${CHAT_ID}`),
    dir,
    sleep: async () => true,
    log: (line) => logs.push(line),
  });

  await bridge.run();
  const joined = logs.join('\n');
  assert.equal(joined.includes(TOKEN), false);
  assert.equal(joined.includes(CHAT_ID), false);
  assert.equal(joined.includes('secret_body'), false);
  assert.equal(joined.includes('detail'), false);
  assert.equal(joined.includes('409'), true);
});

test('getUpdates treo vẫn flush outbox độc lập', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  const outboxFile = join(dir, 'outbox', 'ack.json');
  await writeFile(outboxFile, JSON.stringify({ chatId: ALLOWED, text: 'ack' }));
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      { getUpdates: [blockedGetUpdates()], sendMessage: [jsonResponse({ ok: true })] },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    log: () => {},
  });

  const running = bridge.run();
  await waitFor(() => calls.some((call) => call.method === 'sendMessage'));
  bridge.stop();
  await running;

  assert.equal(calls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('getUpdates lỗi HTTP kéo dài vẫn flush outbox', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  const outboxFile = join(dir, 'outbox', 'ack.json');
  await writeFile(outboxFile, JSON.stringify({ chatId: ALLOWED, text: 'ack' }));
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      {
        getUpdates: [() => jsonResponse({ ok: false }, 500)],
        sendMessage: [jsonResponse({ ok: true })],
      },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    sleep: async (ms, signal) => {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1);
        signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
      return true;
    },
    log: () => {},
  });

  const running = bridge.run();
  await waitFor(() => calls.some((call) => call.method === 'sendMessage'));
  bridge.stop();
  await running;

  assert.equal(calls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('file outbox parse lỗi bị chuyển quarantine, không mất', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  await writeFile(join(dir, 'outbox', 'broken.json'), '{not-json');
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch({ getUpdates: [blockedGetUpdates()] }, calls),
    config: await makeConfig(dir),
    dir,
    log: () => {},
  });

  const running = bridge.run();
  await waitFor(async () => (await readdir(join(dir, 'quarantine'))).length === 1);
  bridge.stop();
  await running;

  assert.deepEqual(await readdir(join(dir, 'outbox')), []);
  assert.equal(calls.some((call) => call.method === 'sendMessage'), false);
});

test('gửi hỏng retry bounded rồi quarantine, không gửi vô hạn', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  await writeFile(join(dir, 'outbox', 'ack.json'), JSON.stringify({ chatId: ALLOWED, text: 'ack' }));
  const calls = [];
  let clock = 1000;
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      {
        getUpdates: [blockedGetUpdates()],
        sendMessage: [
          jsonResponse({ ok: false }, 500),
          jsonResponse({ ok: false }, 500),
          jsonResponse({ ok: false }, 500),
          jsonResponse({ ok: true }),
        ],
      },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    now: () => { clock += 5000; return clock; },
    flushIntervalMs: 5,
    log: () => {},
  });

  const running = bridge.run();
  await waitFor(async () => (await readdir(join(dir, 'quarantine'))).length === 1);
  await new Promise((resolve) => setTimeout(resolve, 30));
  bridge.stop();
  await running;

  const sends = calls.filter((call) => call.method === 'sendMessage');
  assert.equal(sends.length, 3);
  assert.deepEqual(await readdir(join(dir, 'outbox')), []);
});

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nScAAAAASUVORK5CYII=',
  'base64',
);
const JPEG_BYTES = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=',
  'base64',
);
const PHOTO_MIME = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg']]);

async function makePhotoFile(dir, name = 'sample.png', bytes = PNG_BYTES) {
  const path = join(dir, name);
  await writeFile(path, bytes, { mode: 0o600 });
  return path;
}

function blobFileReader(bytes) {
  return async (path) => {
    const ext = join(path).slice(path.lastIndexOf('.')).toLowerCase();
    return new Blob([bytes], { type: PHOTO_MIME.get(ext) ?? 'application/octet-stream' });
  };
}

function methodFetchWithPhotos(handlers, calls) {
  return async (url, init) => {
    const method = init?.method === 'POST'
      ? String(url).endsWith('/sendPhoto') ? 'sendPhoto' : 'sendMessage'
      : 'getUpdates';
    calls.push({ url: String(url), init: init ?? {}, method });
    const queue = handlers[method] ?? [];
    const next = queue.shift();
    if (!next) throw new Error(`${method} fetch queue exhausted`);
    return typeof next === 'function' ? next(url, init) : next;
  };
}

async function runPhotoTest(t, {
  photo,
  sendResponses = [jsonResponse({ ok: true })],
  bytes = PNG_BYTES,
  fileReader,
  extraRoots = [],
  logs = [],
  text = '<b>TIÊU ĐỀ</b>',
  dir: existingDir,
}) {
  const dir = existingDir ?? await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  const outboxFile = join(dir, 'outbox', 'photo.json');
  await writeFile(outboxFile, JSON.stringify({ id: 'photo', chatId: ALLOWED, text, ...(photo ? { photo } : {}) }));
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetchWithPhotos(
      { getUpdates: [blockedGetUpdates()], sendPhoto: sendResponses, sendMessage: sendResponses },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    fileReader: fileReader ?? blobFileReader(bytes),
    photoRoots: [dir, ...extraRoots],
    log: (line) => logs.push(line),
  });
  const running = bridge.run();
  await waitFor(async () => logs.length > 0 || !await readFile(outboxFile, 'utf8').then(() => true, () => false).catch(() => false));
  await new Promise((resolve) => setTimeout(resolve, 10));
  bridge.stop();
  await running;
  return {
    calls: calls.filter((call) => call.method === 'sendPhoto' || call.method === 'sendMessage'),
    outboxFile,
    dir,
  };
}

test('outbox có photo → sendPhoto multipart đúng whitelist, caption plain slice 4000', async (t) => {
  const dir = await makeTempDir(t);
  const photo = await makePhotoFile(dir);
  const longText = `<b>TIÊU ĐỀ</b>\n• ${'x'.repeat(4100)}`;
  const { calls, outboxFile } = await runPhotoTest(t, { dir, photo, text: longText });

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/sendPhoto$/);
  assert.equal(calls[0].init.headers, undefined);
  const form = calls[0].init.body;
  assert.equal(form instanceof FormData, true);
  assert.equal(form.get('chat_id'), String(ALLOWED));
  assert.equal(form.get('caption'), `<b>TIÊU ĐỀ</b>\n• ${'x'.repeat(4100)}`.slice(0, 4000).replace(/<[^>]*>/g, '').slice(0, 4000));
  const photoPart = form.get('photo');
  assert.equal(photoPart instanceof Blob, true);
  assert.equal(photoPart.type, 'image/png');
  assert.equal(photoPart.size, PNG_BYTES.length);
  assert.equal(form.get('parse_mode'), null);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('outbox photo với jpg MIME khớp → sendPhoto có photo Blob', async (t) => {
  const dir = await makeTempDir(t);
  const photo = await makePhotoFile(dir, 'shot.jpg', JPEG_BYTES);
  const { calls } = await runPhotoTest(t, { dir, photo, bytes: JPEG_BYTES });

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/sendPhoto$/);
  const photoPart = calls[0].init.body.get('photo');
  assert.equal(photoPart.type, 'image/jpeg');
  assert.equal(photoPart.size, JPEG_BYTES.length);
});

test('outbox photo 400 → retry caption plain 1 lần rồi xoá file', async (t) => {
  const dir = await makeTempDir(t);
  const logs = [];
  const photo = await makePhotoFile(dir);
  const { calls, outboxFile } = await runPhotoTest(t, {
    dir,
    photo,
    sendResponses: [jsonResponse({ ok: false }, 400), jsonResponse({ ok: true })],
    logs,
  });

  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/sendPhoto$/);
  assert.match(calls[1].url, /\/sendPhoto$/);
  assert.match(logs.join('\n'), /sendPhoto.*400.*plain/);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
});

test('outbox photo nằm ngoài allowlist → quarantine, không gọi sendPhoto', async (t) => {
  const outside = await makeTempDir(t);
  const photo = await makePhotoFile(outside);
  const { calls, outboxFile, dir } = await runPhotoTest(t, { photo });

  assert.equal(calls.length, 0);
  assert.equal(await readFile(outboxFile, 'utf8').then(() => true, () => false), false);
  const quarantined = await readdir(join(dir, 'quarantine'));
  assert.equal(quarantined.length, 1);
});

test('outbox photo path traversal → quarantine, không đọc file ngoài allowlist', async (t) => {
  const outside = await makeTempDir(t);
  const photo = await makePhotoFile(outside);
  const { calls, dir } = await runPhotoTest(t, { photo: `${outside}/../${outside.split('/').pop()}/sample.png` });

  assert.equal(calls.length, 0);
  assert.equal((await readdir(join(dir, 'quarantine'))).length, 1);
});

test('outbox photo extension/MIME sai → quarantine, không gửi', async (t) => {
  const dir = await makeTempDir(t);
  const badExt = await makePhotoFile(dir, 'malware.txt');
  const badMime = await makePhotoFile(dir, 'mismatch.png');
  const first = await runPhotoTest(t, { photo: badExt });
  assert.equal(first.calls.length, 0);
  assert.equal((await readdir(join(first.dir, 'quarantine'))).length, 1);

  const second = await runPhotoTest(t, {
    photo: badMime,
    fileReader: async () => new Blob([PNG_BYTES], { type: 'application/octet-stream' }),
  });
  assert.equal(second.calls.length, 0);
  assert.equal((await readdir(join(second.dir, 'quarantine'))).length, 1);
});

test('outbox photo > 10MB → quarantine, không gọi sendPhoto', async (t) => {
  const dir = await makeTempDir(t);
  const big = await makePhotoFile(dir, 'big.png', Buffer.alloc(10 * 1024 * 1024 + 1, 1));
  const { calls, dir: bridgeDir } = await runPhotoTest(t, { photo: big, bytes: big });

  assert.equal(calls.length, 0);
  assert.equal((await readdir(join(bridgeDir, 'quarantine'))).length, 1);
});

test('outbox photo đọc hỏng → quarantine, không gửi caption trơ', async (t) => {
  const dir = await makeTempDir(t);
  const photo = await makePhotoFile(dir);
  const { calls, dir: bridgeDir } = await runPhotoTest(t, {
    photo,
    fileReader: async () => { throw new Error('read failed'); },
  });

  assert.equal(calls.length, 0);
  assert.equal((await readdir(join(bridgeDir, 'quarantine'))).length, 1);
});

test('outbox text-only vẫn sendMessage HTML, không gọi sendPhoto', async (t) => {
  const { calls } = await runPhotoTest(t, { text: '<b>BÁO CÁO</b>' });

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/sendMessage$/);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    chat_id: ALLOWED,
    text: '<b>BÁO CÁO</b>',
    parse_mode: 'HTML',
  });
});

test('gọi flushOutbox đồng thời chỉ gửi mỗi file một lần', async (t) => {
  const dir = await makeTempDir(t);
  await mkdir(join(dir, 'outbox'), { recursive: true });
  await writeFile(join(dir, 'outbox', 'ack.json'), JSON.stringify({ chatId: ALLOWED, text: 'ack' }));
  const calls = [];
  const bridge = createTelegramBridge({
    fetchImpl: methodFetch(
      {
        sendMessage: [async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return jsonResponse({ ok: true });
        }],
      },
      calls,
    ),
    config: await makeConfig(dir),
    dir,
    log: () => {},
  });

  await Promise.all([bridge.flushOutbox(), bridge.flushOutbox(), bridge.flushOutbox()]);
  bridge.stop();

  assert.equal(calls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.deepEqual(await readdir(join(dir, 'outbox')), []);
});

function fileUpdate(id, chatId, message) {
  return { update_id: id, message: { chat: { id: chatId }, from: { id: chatId, is_bot: false }, ...message } };
}

function fileFetch({ updates, filePath = 'documents/abc.pdf', bytes = Buffer.from('%PDF-1.4') }) {
  const calls = [];
  let polls = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    const u = String(url);
    if (u.includes('/getUpdates')) {
      polls += 1;
      if (polls === 1) return jsonResponse({ result: [] }); // bootstrap: no backlog
      if (polls === 2) return jsonResponse({ result: updates });
      return jsonResponse({ ok: false }, 409);
    }
    if (u.includes('/getFile')) return jsonResponse({ result: { file_path: filePath } });
    if (u.includes('/file/bot')) return new Response(bytes, { status: 200 });
    throw new Error(`unexpected fetch ${u}`);
  };
  return { fetchImpl, calls };
}

test('tin có file: tải về files/, ghi metadata, caption thành text', async (t) => {
  const dir = await makeTempDir(t);
  const { fetchImpl } = fileFetch({
    updates: [
      { update_id: 1 },
      fileUpdate(2, ALLOWED, {
        caption: '@learn-and-earn xem file này',
        document: { file_id: 'f1', file_name: 'báo cáo.pdf', file_size: 8 },
      }),
    ],
  });
  const bridge = createTelegramBridge({ fetchImpl, config: await makeConfig(dir), dir, sleep: async () => true, log: () => {} });
  await bridge.run();

  const [row] = await readInbox(dir);
  assert.equal(row.text, '@learn-and-earn xem file này');
  assert.equal(row.file.kind, 'document');
  assert.equal(row.file.name, 'báo cáo.pdf');
  assert.equal(row.file.size, 8);
  assert.match(row.file.path, /^files\/2-/);
  assert.deepEqual(await readFile(join(dir, row.file.path)), Buffer.from('%PDF-1.4'));
});

test('tin chỉ có file (không caption) vẫn vào inbox, text rỗng', async (t) => {
  const dir = await makeTempDir(t);
  const { fetchImpl } = fileFetch({
    updates: [{ update_id: 1 }, fileUpdate(9, ALLOWED, { photo: [{ file_id: 'small', file_size: 10 }, { file_id: 'big', file_size: 99 }] })],
  });
  const bridge = createTelegramBridge({ fetchImpl, config: await makeConfig(dir), dir, sleep: async () => true, log: () => {} });
  await bridge.run();

  const [row] = await readInbox(dir);
  assert.equal(row.text, '');
  assert.equal(row.file.kind, 'photo');
  assert.equal(row.file.size, 99);
  assert.ok(row.file.path);
});

test('getFile trả path traversal → không tải, lưu downloaded:false', async (t) => {
  const dir = await makeTempDir(t);
  const calls = [];
  const { fetchImpl } = fileFetch({
    updates: [{ update_id: 1 }, fileUpdate(4, ALLOWED, { document: { file_id: 'f1', file_name: 'a.txt', file_size: 3 } })],
    filePath: '../../etc/passwd',
  });
  const bridge = createTelegramBridge({ fetchImpl, config: await makeConfig(dir), dir, sleep: async () => true, log: (l) => calls.push(l) });
  await bridge.run();

  const [row] = await readInbox(dir);
  assert.equal(row.file.downloaded, false);
  assert.equal('path' in row.file, false);
  assert.deepEqual(await readdir(join(dir, 'files')), []);
  assert.match(calls.join('\n'), /file_path hợp lệ/);
});

test('file > 20MB: không gọi getFile, lưu metadata size', async (t) => {
  const dir = await makeTempDir(t);
  const { fetchImpl, calls } = fileFetch({
    updates: [{ update_id: 1 }, fileUpdate(5, ALLOWED, { document: { file_id: 'f1', file_name: 'big.zip', file_size: 21 * 1024 * 1024 } })],
  });
  const bridge = createTelegramBridge({ fetchImpl, config: await makeConfig(dir), dir, sleep: async () => true, log: () => {} });
  await bridge.run();

  const [row] = await readInbox(dir);
  assert.equal(row.file.downloaded, false);
  assert.equal(row.file.size, 21 * 1024 * 1024);
  assert.equal(calls.filter((c) => String(c.url).includes('/getFile')).length, 0);
});
