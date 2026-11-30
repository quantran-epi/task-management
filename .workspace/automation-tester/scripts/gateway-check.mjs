#!/usr/bin/env node
/**
 * Gateway/model guard for TaskMate UAT runs.
 *
 * Why: the q5y wave once produced evidence on an unapproved model (glm-5.3-flash) because
 * nothing verified the alias→model mapping. This script runs FIRST on every UAT run and
 * fails early when the gateway resolves an alias to a model the boss did not approve.
 *
 * Approved: hy4-flash-free, deepseek-v4.1-flash.
 * This gateway rejects raw ids for the current key, so the runnable aliases are:
 *   cc-low  -> hy4-flash-free
 *   cc-high -> deepseek-v4-1-flash-1017
 *
 * Usage:
 *   ANTHROPIC_AUTH_TOKEN=... node gateway-check.mjs            # uses cc-low
 *   Q5Y_MODEL=cc-high node gateway-check.mjs
 *   Q5Y_MODEL=cc-low Q5Y_EXPECT_MODEL=hy4-flash-free node gateway-check.mjs
 *   ... --json                                                 # machine-readable line for evidence
 *
 * Exit 0 = alias resolves to an approved model (and the model answered).
 * Exit 1 = unresolvable alias, mismatched model, gateway error, or empty answer.
 * Exit 2 = gateway unreachable / missing token.
 */
const GW = (process.env.Q5Y_GATEWAY || 'http://localhost:3000').replace(/\/+$/, '');
const TOKEN = process.env.ANTHROPIC_AUTH_TOKEN;
// 2026-11-30: the gateway remapped cc-low/cc-medium to gemini-3.8-flash-n (not approved).
// cc-high -> deepseek-v4.1-flash is the only approved alias. Default to it here too so a
// bare invocation cannot silently land on a banned alias.
const ALIAS = process.env.Q5Y_MODEL || 'cc-high';

const APPROVED_PATTERNS = [/hy4-flash-free/i, /deepseek-v4[.-]1-flash/i];

const jsonMode = process.argv.includes('--json');
const out = { gateway: GW, alias: ALIAS, startedAt: new Date().toISOString() };
const emit = (code) => {
  const line = JSON.stringify(out);
  console.log(jsonMode ? line : JSON.stringify(out, null, 2));
  process.exit(code);
};
const fail = (code, reason, extra = {}) => {
  Object.assign(out, extra, { ok: false, reason });
  emit(code);
};

if (!TOKEN) fail(2, 'MISSING_ANTHROPIC_AUTH_TOKEN');

const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

async function withTimeout(promise, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await promise(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function listModels() {
  try {
    return await withTimeout(async (signal) => {
      const res = await fetch(`${GW}/v1/models`, { headers, signal });
      if (!res.ok) return { ok: false, status: res.status };
      const body = await res.json();
      return { ok: true, ids: (body.data ?? []).map((m) => m.id) };
    }, 20_000);
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

async function askAlias() {
  const body = {
    model: ALIAS,
    stream: false,
    messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
    max_tokens: 600,
  };
  try {
    return await withTimeout(async (signal) => {
      const res = await fetch(`${GW}/v1/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* keep raw */ }
      return { ok: res.ok, status: res.status, json, raw: text.slice(0, 400) };
    }, 180_000);
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

const models = await listModels();
out.catalog = models.ok ? models.ids : { error: models.error ?? `HTTP ${models.status}` };
if (!models.ok) fail(2, 'GATEWAY_UNREACHABLE', { catalog: out.catalog });

const answer = await askAlias();
if (!answer.ok) {
  fail(1, 'COMPLETION_FAILED', {
    status: answer.status,
    gatewayError: answer.json?.error ?? answer.error ?? answer.raw,
  });
}

const resolvedModel = String(answer.json?.model ?? '');
const content = answer.json?.choices?.[0]?.message?.content ?? null;
out.resolvedModel = resolvedModel;
out.answer = content;
out.usage = answer.json?.usage ?? null;

if (!resolvedModel) fail(1, 'NO_RESOLVED_MODEL_IN_RESPONSE', { raw: answer.raw });
if (!APPROVED_PATTERNS.some((re) => re.test(resolvedModel))) {
  fail(1, 'MODEL_NOT_APPROVED', { approved: 'hy4-flash-free | deepseek-v4.1-flash' });
}

/**
 * Normalise a model name for comparison: the gateway spells the same model both ways
 * (`deepseek-v4.1-flash` approved id vs `deepseek-v4-1-flash-1017` as resolved). Treat
 * `.` and `-` as the same separator, and compare on the approved stem so a trailing
 * snapshot suffix (`-1017`) does not matter.
 */
const normalizeModel = (name) =>
  String(name).toLowerCase().replace(/[._-]+/g, '-').replace(/-+$/, '');

const expected = process.env.Q5Y_EXPECT_MODEL || null;
const expectedNorm = expected ? normalizeModel(expected) : null;
out.expected = expected;
if (expectedNorm && !normalizeModel(resolvedModel).startsWith(expectedNorm)) {
  fail(1, 'ALIAS_RESOLVED_TO_UNEXPECTED_MODEL', {
    expected,
    resolved: resolvedModel,
    hint: `update Q5Y_EXPECT_MODEL if the gateway remapped ${ALIAS}`,
  });
}
if (!expectedNorm) out.warning = 'Q5Y_EXPECT_MODEL not set — approved-pattern check only';
if (typeof content !== 'string' || !content.trim()) fail(1, 'EMPTY_ANSWER');

out.ok = true;
out.finishedAt = new Date().toISOString();
emit(0);
