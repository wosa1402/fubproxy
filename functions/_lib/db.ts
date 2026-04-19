import type { Env } from "./env";
import {
  decryptSecretValue,
  encryptSecretValue,
  generateClientApiKey,
  getMaskedKeyPreview,
  sha256Hex,
} from "./security";

export type OverviewStats = {
  totalKeys: number;
  activeKeys: number;
  totalRequests: number;
  totalTokens: number;
  requests24h: number;
};

export type DailyAggregateStat = {
  day: string;
  requestCount: number;
  totalTokens: number;
};

export type KeySummary = {
  id: string;
  name: string;
  keyPrefix: string;
  hasStoredSecret: boolean;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
  deletedAt: number | null;
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  enabled: boolean;
  dailyRequestLimit: number | null;
  totalRequestLimit: number | null;
  todayRequests: number;
};

export type RequestLogRecord = {
  apiKeyId: string;
  apiKeyNameSnapshot: string;
  method: string;
  path: string;
  model: string | null;
  stream: boolean;
  statusCode: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  clientIp: string | null;
  userAgent: string | null;
  errorText: string | null;
  requestAt: number;
};

export type DailyKeyStat = {
  day: string;
  requestCount: number;
  totalTokens: number;
};

export type TokenSummary = {
  id: string;
  name: string;
  tokenPreview: string;
  enabled: boolean;
  priority: number;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
  lastErrorAt: number | null;
  lastErrorText: string | null;
  totalRequests: number;
  totalFailures: number;
};

export type TokenCandidate = TokenSummary & {
  plaintextToken: string;
};

type OverviewRow = {
  totalKeys: number | null;
  activeKeys: number | null;
  totalRequests: number | null;
  totalTokens: number | null;
};

type Requests24hRow = {
  requests24h: number | null;
};

type KeySummaryRow = {
  id: string;
  name: string;
  key_prefix: string;
  key_ciphertext: string | null;
  created_at: number;
  updated_at: number;
  last_used_at: number | null;
  deleted_at: number | null;
  total_requests: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  enabled: number;
  daily_request_limit: number | null;
  total_request_limit: number | null;
  today_requests?: number | null;
};

type LogRow = {
  id: string;
  api_key_id: string;
  api_key_name_snapshot: string;
  request_at: number;
  method: string;
  path: string;
  model: string | null;
  stream: number;
  status_code: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  duration_ms: number;
  client_ip: string | null;
  user_agent: string | null;
  error_text: string | null;
};

type DailyStatRow = {
  day: string;
  request_count: number;
  total_tokens: number;
};

type TokenRow = {
  id: string;
  name: string;
  token_preview: string;
  token_ciphertext: string;
  enabled: number;
  priority: number;
  created_at: number;
  updated_at: number;
  last_used_at: number | null;
  last_error_at: number | null;
  last_error_text: string | null;
  total_requests: number;
  total_failures: number;
};

const LOG_RETENTION_DAYS_KEY = "log_retention_days";
const LOG_RETENTION_LAST_RUN_AT_KEY = "log_retention_last_run_at";
const LOG_RETENTION_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

export async function createApiKeyRecord(
  db: D1Database,
  env: Env,
  input: {
    name: string;
    providedKey?: string | null;
    enabled?: boolean;
    dailyRequestLimit?: number | null;
    totalRequestLimit?: number | null;
  },
): Promise<{ key: KeySummary; plaintextKey: string }> {
  const now = Date.now();
  const plaintextKey = normalizeProvidedKey(input.providedKey) || generateClientApiKey();
  const keyHash = await sha256Hex(plaintextKey);
  const keyCiphertext = await encryptSecretValue(env, plaintextKey);
  const id = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO api_keys (
        id,
        name,
        key_hash,
        key_ciphertext,
        key_prefix,
        created_at,
        updated_at,
        last_used_at,
        deleted_at,
        total_requests,
        total_prompt_tokens,
        total_completion_tokens,
        total_tokens,
        enabled,
        daily_request_limit,
        total_request_limit
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, 0, 0, 0, ?, ?, ?)`,
    )
    .bind(
      id,
      input.name.trim(),
      keyHash,
      keyCiphertext,
      getMaskedKeyPreview(plaintextKey),
      now,
      now,
      input.enabled === false ? 0 : 1,
      normalizeLimit(input.dailyRequestLimit),
      normalizeLimit(input.totalRequestLimit),
    )
    .run();

  const key = await getKeySummaryById(db, id);
  if (!key) {
    throw new Error("Failed to read back created API key");
  }

  return { key, plaintextKey };
}

export async function updateApiKeyRecord(
  db: D1Database,
  keyId: string,
  patch: {
    name?: string;
    enabled?: boolean;
    dailyRequestLimit?: number | null;
    totalRequestLimit?: number | null;
  },
): Promise<boolean> {
  const existing = await db
    .prepare(
      `SELECT id, name, enabled, daily_request_limit, total_request_limit
      FROM api_keys
      WHERE id = ?
      LIMIT 1`,
    )
    .bind(keyId)
    .first<{
      id: string;
      name: string;
      enabled: number;
      daily_request_limit: number | null;
      total_request_limit: number | null;
    }>();

  if (!existing) {
    return false;
  }

  const now = Date.now();
  await db
    .prepare(
      `UPDATE api_keys
      SET name = ?,
          enabled = ?,
          daily_request_limit = ?,
          total_request_limit = ?,
          updated_at = ?
      WHERE id = ?`,
    )
    .bind(
      patch.name?.trim() || existing.name,
      patch.enabled === undefined ? existing.enabled : (patch.enabled ? 1 : 0),
      patch.dailyRequestLimit === undefined ? existing.daily_request_limit : normalizeLimit(patch.dailyRequestLimit),
      patch.totalRequestLimit === undefined ? existing.total_request_limit : normalizeLimit(patch.totalRequestLimit),
      now,
      keyId,
    )
    .run();

  return true;
}

export async function softDeleteApiKey(
  db: D1Database,
  keyId: string,
): Promise<boolean> {
  const now = Date.now();
  const result = await db
    .prepare(
      `UPDATE api_keys
      SET deleted_at = COALESCE(deleted_at, ?),
          updated_at = ?
      WHERE id = ?`,
    )
    .bind(now, now, keyId)
    .run();

  return Number(result.meta.changes || 0) > 0;
}

export async function listKeySummaries(db: D1Database): Promise<KeySummary[]> {
  const todayStart = getTodayStartUtc(Date.now());
  const result = await db
    .prepare(
      `SELECT
        k.id,
        k.name,
        k.key_prefix,
        k.key_ciphertext,
        k.created_at,
        k.updated_at,
        k.last_used_at,
        k.deleted_at,
        k.total_requests,
        k.total_prompt_tokens,
        k.total_completion_tokens,
        k.total_tokens,
        k.enabled,
        k.daily_request_limit,
        k.total_request_limit,
        COALESCE((
          SELECT COUNT(*)
          FROM api_request_logs l
          WHERE l.api_key_id = k.id AND l.request_at >= ?
        ), 0) AS today_requests
      FROM api_keys k
      ORDER BY k.created_at DESC`,
    )
    .bind(todayStart)
    .all<KeySummaryRow>();

  return (result.results || []).map(mapKeySummaryRow);
}

export async function getKeySummaryById(
  db: D1Database,
  keyId: string,
): Promise<KeySummary | null> {
  const todayStart = getTodayStartUtc(Date.now());
  const row = await db
    .prepare(
      `SELECT
        k.id,
        k.name,
        k.key_prefix,
        k.key_ciphertext,
        k.created_at,
        k.updated_at,
        k.last_used_at,
        k.deleted_at,
        k.total_requests,
        k.total_prompt_tokens,
        k.total_completion_tokens,
        k.total_tokens,
        k.enabled,
        k.daily_request_limit,
        k.total_request_limit,
        COALESCE((
          SELECT COUNT(*)
          FROM api_request_logs l
          WHERE l.api_key_id = k.id AND l.request_at >= ?
        ), 0) AS today_requests
      FROM api_keys k
      WHERE k.id = ?
      LIMIT 1`,
    )
    .bind(todayStart, keyId)
    .first<KeySummaryRow>();

  return row ? mapKeySummaryRow(row) : null;
}

export async function getOverview(db: D1Database): Promise<{
  stats: OverviewStats;
  keys: KeySummary[];
  dailyTotals: DailyAggregateStat[];
}> {
  const now = Date.now();
  const overview = await db
    .prepare(
      `SELECT
        COUNT(*) AS totalKeys,
        SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS activeKeys,
        COALESCE(SUM(total_requests), 0) AS totalRequests,
        COALESCE(SUM(total_tokens), 0) AS totalTokens
      FROM api_keys`,
    )
    .first<OverviewRow>();

  const requests24h = await db
    .prepare(
      `SELECT COUNT(*) AS requests24h
      FROM api_request_logs
      WHERE request_at >= ?`,
    )
    .bind(now - 24 * 60 * 60 * 1000)
    .first<Requests24hRow>();

  const keys = await listKeySummaries(db);
  const dailyTotals = await listDailyAggregateStats(db, 14);

  return {
    stats: {
      totalKeys: Number(overview?.totalKeys || 0),
      activeKeys: Number(overview?.activeKeys || 0),
      totalRequests: Number(overview?.totalRequests || 0),
      totalTokens: Number(overview?.totalTokens || 0),
      requests24h: Number(requests24h?.requests24h || 0),
    },
    keys,
    dailyTotals,
  };
}

export async function listKeyLogs(
  db: D1Database,
  keyId: string,
  limit = 100,
): Promise<LogRow[]> {
  const safeLimit = Math.max(1, Math.min(limit, 200));
  const result = await db
    .prepare(
      `SELECT
        id,
        api_key_id,
        api_key_name_snapshot,
        request_at,
        method,
        path,
        model,
        stream,
        status_code,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        duration_ms,
        client_ip,
        user_agent,
        error_text
      FROM api_request_logs
      WHERE api_key_id = ?
      ORDER BY request_at DESC
      LIMIT ?`,
    )
    .bind(keyId, safeLimit)
    .all<LogRow>();

  return result.results || [];
}

export async function listDailyKeyStats(
  db: D1Database,
  keyId: string,
  days = 14,
): Promise<DailyKeyStat[]> {
  const safeDays = Math.max(1, Math.min(days, 90));
  const start = getTodayStartUtc(Date.now()) - (safeDays - 1) * 24 * 60 * 60 * 1000;
  const result = await db
    .prepare(
      `SELECT
        strftime('%Y-%m-%d', request_at / 1000, 'unixepoch') AS day,
        COUNT(*) AS request_count,
        COALESCE(SUM(total_tokens), 0) AS total_tokens
      FROM api_request_logs
      WHERE api_key_id = ? AND request_at >= ?
      GROUP BY day
      ORDER BY day ASC`,
    )
    .bind(keyId, start)
    .all<DailyStatRow>();

  return (result.results || []).map((row) => ({
    day: row.day,
    requestCount: row.request_count,
    totalTokens: row.total_tokens,
  }));
}

export async function listDailyAggregateStats(
  db: D1Database,
  days = 14,
): Promise<DailyAggregateStat[]> {
  const safeDays = Math.max(1, Math.min(days, 90));
  const start = getTodayStartUtc(Date.now()) - (safeDays - 1) * 24 * 60 * 60 * 1000;
  const result = await db
    .prepare(
      `SELECT
        strftime('%Y-%m-%d', request_at / 1000, 'unixepoch') AS day,
        COUNT(*) AS request_count,
        COALESCE(SUM(total_tokens), 0) AS total_tokens
      FROM api_request_logs
      WHERE request_at >= ?
      GROUP BY day
      ORDER BY day ASC`,
    )
    .bind(start)
    .all<DailyStatRow>();

  return (result.results || []).map((row) => ({
    day: row.day,
    requestCount: row.request_count,
    totalTokens: row.total_tokens,
  }));
}

export async function recordApiRequest(
  db: D1Database,
  record: RequestLogRecord,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO api_request_logs (
        id,
        api_key_id,
        api_key_name_snapshot,
        request_at,
        method,
        path,
        model,
        stream,
        status_code,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        duration_ms,
        client_ip,
        user_agent,
        error_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      record.apiKeyId,
      record.apiKeyNameSnapshot,
      record.requestAt,
      record.method,
      record.path,
      record.model,
      record.stream ? 1 : 0,
      record.statusCode,
      record.promptTokens,
      record.completionTokens,
      record.totalTokens,
      record.durationMs,
      record.clientIp,
      record.userAgent,
      record.errorText,
    )
    .run();

  await db
    .prepare(
      `UPDATE api_keys
      SET updated_at = ?,
          last_used_at = ?,
          total_requests = total_requests + 1,
          total_prompt_tokens = total_prompt_tokens + ?,
          total_completion_tokens = total_completion_tokens + ?,
          total_tokens = total_tokens + ?
      WHERE id = ?`,
    )
    .bind(
      record.requestAt,
      record.requestAt,
      record.promptTokens,
      record.completionTokens,
      record.totalTokens,
      record.apiKeyId,
    )
    .run();
}

export async function purgeApiRequestLogs(
  db: D1Database,
  options: {
    olderThanDays?: number | null;
  } = {},
): Promise<{ deletedCount: number; mode: "all" | "older_than_days"; cutoff: number | null }> {
  const days = options.olderThanDays ?? null;

  if (days === null) {
    const result = await db.prepare("DELETE FROM api_request_logs").run();
    return {
      deletedCount: Number(result.meta.changes || 0),
      mode: "all",
      cutoff: null,
    };
  }

  const safeDays = Math.max(1, Math.floor(Number(days)));
  const cutoff = Date.now() - safeDays * 24 * 60 * 60 * 1000;
  const result = await db
    .prepare("DELETE FROM api_request_logs WHERE request_at < ?")
    .bind(cutoff)
    .run();

  return {
    deletedCount: Number(result.meta.changes || 0),
    mode: "older_than_days",
    cutoff,
  };
}

export async function getLogRetentionDays(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare("SELECT value FROM app_config WHERE key = ? LIMIT 1")
    .bind(LOG_RETENTION_DAYS_KEY)
    .first<{ value: string }>();

  if (!row?.value) {
    return null;
  }

  const days = Number(row.value);
  if (!Number.isFinite(days) || days <= 0) {
    return null;
  }

  return Math.floor(days);
}

export async function setLogRetentionDays(
  db: D1Database,
  days: number | null,
): Promise<number | null> {
  const now = Date.now();

  if (days === null) {
    await db.prepare("DELETE FROM app_config WHERE key = ?").bind(LOG_RETENTION_DAYS_KEY).run();
    return null;
  }

  const safeDays = Math.max(1, Math.floor(Number(days)));
  await db
    .prepare(
      `INSERT INTO app_config (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(LOG_RETENTION_DAYS_KEY, String(safeDays), now)
    .run();

  return safeDays;
}

export async function autoPurgeApiRequestLogsIfDue(
  db: D1Database,
): Promise<{ ran: boolean; deletedCount: number; retentionDays: number | null }> {
  const retentionDays = await getLogRetentionDays(db);
  if (retentionDays === null) {
    return { ran: false, deletedCount: 0, retentionDays: null };
  }

  const lastRunRow = await db
    .prepare("SELECT value FROM app_config WHERE key = ? LIMIT 1")
    .bind(LOG_RETENTION_LAST_RUN_AT_KEY)
    .first<{ value: string }>();

  const lastRunAt = Number(lastRunRow?.value || 0);
  const now = Date.now();

  if (Number.isFinite(lastRunAt) && now - lastRunAt < LOG_RETENTION_MIN_INTERVAL_MS) {
    return { ran: false, deletedCount: 0, retentionDays };
  }

  const purgeResult = await purgeApiRequestLogs(db, { olderThanDays: retentionDays });

  await db
    .prepare(
      `INSERT INTO app_config (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(LOG_RETENTION_LAST_RUN_AT_KEY, String(now), now)
    .run();

  return {
    ran: true,
    deletedCount: purgeResult.deletedCount,
    retentionDays,
  };
}

export async function createUpstreamToken(
  env: Env,
  input: {
    name: string;
    plaintextToken: string;
    enabled?: boolean;
    priority?: number | null;
  },
): Promise<TokenSummary> {
  const now = Date.now();
  const id = crypto.randomUUID();
  const ciphertext = await encryptSecretValue(env, input.plaintextToken.trim());
  const preview = getMaskedKeyPreview(input.plaintextToken.trim());

  await env.DB
    .prepare(
      `INSERT INTO upstream_tokens (
        id,
        name,
        token_ciphertext,
        token_preview,
        enabled,
        priority,
        created_at,
        updated_at,
        last_used_at,
        last_error_at,
        last_error_text,
        total_requests,
        total_failures
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, 0)`,
    )
    .bind(
      id,
      input.name.trim(),
      ciphertext,
      preview,
      input.enabled === false ? 0 : 1,
      normalizePriority(input.priority),
      now,
      now,
    )
    .run();

  const created = await getUpstreamTokenById(env, id);
  if (!created) {
    throw new Error("Failed to read back created token");
  }
  return created;
}

export async function updateUpstreamToken(
  env: Env,
  id: string,
  patch: {
    name?: string;
    plaintextToken?: string | null;
    enabled?: boolean;
    priority?: number | null;
  },
): Promise<boolean> {
  const existing = await env.DB
    .prepare(
      `SELECT id, name, token_ciphertext, token_preview, enabled, priority
      FROM upstream_tokens
      WHERE id = ?
      LIMIT 1`,
    )
    .bind(id)
    .first<{
      id: string;
      name: string;
      token_ciphertext: string;
      token_preview: string;
      enabled: number;
      priority: number;
    }>();

  if (!existing) {
    return false;
  }

  const now = Date.now();
  let ciphertext = existing.token_ciphertext;
  let preview = existing.token_preview;
  if (patch.plaintextToken?.trim()) {
    ciphertext = await encryptSecretValue(env, patch.plaintextToken.trim());
    preview = getMaskedKeyPreview(patch.plaintextToken.trim());
  }

  await env.DB
    .prepare(
      `UPDATE upstream_tokens
      SET name = ?,
          token_ciphertext = ?,
          token_preview = ?,
          enabled = ?,
          priority = ?,
          updated_at = ?
      WHERE id = ?`,
    )
    .bind(
      patch.name?.trim() || existing.name,
      ciphertext,
      preview,
      patch.enabled === undefined ? existing.enabled : (patch.enabled ? 1 : 0),
      patch.priority === undefined ? existing.priority : normalizePriority(patch.priority),
      now,
      id,
    )
    .run();

  return true;
}

export async function deleteUpstreamToken(
  env: Env,
  id: string,
): Promise<boolean> {
  const result = await env.DB
    .prepare("DELETE FROM upstream_tokens WHERE id = ?")
    .bind(id)
    .run();

  return Number(result.meta.changes || 0) > 0;
}

export async function listUpstreamTokens(env: Env): Promise<TokenSummary[]> {
  const result = await env.DB
    .prepare(
      `SELECT
        id,
        name,
        token_preview,
        token_ciphertext,
        enabled,
        priority,
        created_at,
        updated_at,
        last_used_at,
        last_error_at,
        last_error_text,
        total_requests,
        total_failures
      FROM upstream_tokens
      ORDER BY priority ASC, created_at ASC`,
    )
    .all<TokenRow>();

  return (result.results || []).map(mapTokenRow);
}

export async function getUpstreamTokenById(
  env: Env,
  id: string,
): Promise<TokenSummary | null> {
  const row = await env.DB
    .prepare(
      `SELECT
        id,
        name,
        token_preview,
        token_ciphertext,
        enabled,
        priority,
        created_at,
        updated_at,
        last_used_at,
        last_error_at,
        last_error_text,
        total_requests,
        total_failures
      FROM upstream_tokens
      WHERE id = ?
      LIMIT 1`,
    )
    .bind(id)
    .first<TokenRow>();

  return row ? mapTokenRow(row) : null;
}

export async function listUsableUpstreamTokens(env: Env): Promise<TokenCandidate[]> {
  const dbTokens = await env.DB
    .prepare(
      `SELECT
        id,
        name,
        token_preview,
        token_ciphertext,
        enabled,
        priority,
        created_at,
        updated_at,
        last_used_at,
        last_error_at,
        last_error_text,
        total_requests,
        total_failures
      FROM upstream_tokens
      WHERE enabled = 1
      ORDER BY
        priority ASC,
        COALESCE(last_used_at, 0) ASC,
        COALESCE(last_error_at, 0) ASC,
        created_at ASC`,
    )
    .all<TokenRow>();

  const fromDb = await Promise.all(
    (dbTokens.results || []).map(async (row) => ({
      ...mapTokenRow(row),
      plaintextToken: await decryptSecretValue(env, row.token_ciphertext),
    })),
  );

  if (fromDb.length > 0) {
    return fromDb;
  }

  return parseLegacyTokens(env).map((token, index) => ({
    id: `legacy-${index}`,
    name: `legacy-token-${index + 1}`,
    tokenPreview: getMaskedKeyPreview(token),
    enabled: true,
    priority: index + 1,
    createdAt: 0,
    updatedAt: 0,
    lastUsedAt: null,
    lastErrorAt: null,
    lastErrorText: null,
    totalRequests: 0,
    totalFailures: 0,
    plaintextToken: token,
  }));
}

export async function markUpstreamTokenSuccess(
  env: Env,
  tokenId: string,
  usedAt: number,
): Promise<void> {
  if (tokenId.startsWith("legacy-")) {
    return;
  }

  await env.DB
    .prepare(
      `UPDATE upstream_tokens
      SET updated_at = ?,
          last_used_at = ?,
          total_requests = total_requests + 1
      WHERE id = ?`,
    )
    .bind(usedAt, usedAt, tokenId)
    .run();
}

export async function markUpstreamTokenFailure(
  env: Env,
  tokenId: string,
  failedAt: number,
  errorText: string,
): Promise<void> {
  if (tokenId.startsWith("legacy-")) {
    return;
  }

  await env.DB
    .prepare(
      `UPDATE upstream_tokens
      SET updated_at = ?,
          last_error_at = ?,
          last_error_text = ?,
          total_failures = total_failures + 1
      WHERE id = ?`,
    )
    .bind(failedAt, failedAt, errorText.slice(0, 500), tokenId)
    .run();
}

export async function canApiKeyConsume(
  db: D1Database,
  keyId: string,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const key = await getKeySummaryById(db, keyId);
  if (!key) {
    return { ok: false, status: 401, message: "API key not found" };
  }
  if (key.deletedAt) {
    return { ok: false, status: 401, message: "API key has been deleted" };
  }
  if (!key.enabled) {
    return { ok: false, status: 403, message: "API key is disabled" };
  }
  if (key.totalRequestLimit !== null && key.totalRequests >= key.totalRequestLimit) {
    return { ok: false, status: 429, message: "API key total request quota exceeded" };
  }
  if (key.dailyRequestLimit !== null && key.todayRequests >= key.dailyRequestLimit) {
    return { ok: false, status: 429, message: "API key daily request quota exceeded" };
  }
  return { ok: true };
}

function mapKeySummaryRow(row: KeySummaryRow): KeySummary {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    hasStoredSecret: Boolean(row.key_ciphertext),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    deletedAt: row.deleted_at,
    totalRequests: row.total_requests,
    totalPromptTokens: row.total_prompt_tokens,
    totalCompletionTokens: row.total_completion_tokens,
    totalTokens: row.total_tokens,
    enabled: Boolean(row.enabled),
    dailyRequestLimit: row.daily_request_limit,
    totalRequestLimit: row.total_request_limit,
    todayRequests: Number(row.today_requests || 0),
  };
}

export async function getApiKeyPlaintext(
  env: Env,
  keyId: string,
): Promise<string | null> {
  const row = await env.DB
    .prepare(
      `SELECT key_ciphertext
      FROM api_keys
      WHERE id = ?
      LIMIT 1`,
    )
    .bind(keyId)
    .first<{ key_ciphertext: string | null }>();

  if (!row?.key_ciphertext) {
    return null;
  }

  return decryptSecretValue(env, row.key_ciphertext);
}

function mapTokenRow(row: TokenRow): TokenSummary {
  return {
    id: row.id,
    name: row.name,
    tokenPreview: row.token_preview,
    enabled: Boolean(row.enabled),
    priority: row.priority,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    lastErrorAt: row.last_error_at,
    lastErrorText: row.last_error_text,
    totalRequests: row.total_requests,
    totalFailures: row.total_failures,
  };
}

function parseLegacyTokens(env: Env): string[] {
  const raw = env.FREEBUFF_TOKENS?.trim();
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item).trim()).filter(Boolean);
    }
  } catch {
    return raw.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
  }

  return [];
}

function normalizeProvidedKey(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeLimit(value?: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (value === undefined) {
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return null;
  }
  return Math.floor(number);
}

function normalizePriority(value?: number | null): number {
  if (value === null || value === undefined) {
    return 100;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 100;
  }
  return Math.floor(number);
}

function getTodayStartUtc(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export async function ensureSeedUpstreamTokens(env: Env): Promise<void> {
  const countRow = await env.DB
    .prepare("SELECT COUNT(*) AS count FROM upstream_tokens")
    .first<{ count: number | null }>();

  if (Number(countRow?.count || 0) > 0) {
    return;
  }

  const legacyTokens = parseLegacyTokens(env);
  for (let index = 0; index < legacyTokens.length; index += 1) {
    const token = legacyTokens[index];
    await createUpstreamToken(env, {
      name: `freebuff-${index + 1}`,
      plaintextToken: token,
      enabled: true,
      priority: index + 1,
    });
  }
}
