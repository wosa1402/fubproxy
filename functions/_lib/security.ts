import type { Env } from "./env";

const ADMIN_COOKIE_NAME = "fb_admin_session";
const ADMIN_SESSION_MAX_AGE_S = 60 * 60 * 24 * 7;
const ADMIN_PASSWORD_CONFIG_KEY = "admin_password_hash";

export type ApiKeyRecord = {
  id: string;
  name: string;
  key_prefix: string;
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
};

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashAdminPassword(password: string): Promise<string> {
  return sha256Hex(`freebuff-admin:${password}`);
}

export function generateClientApiKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `fbpk_${toBase64UrlBytes(bytes)}`;
}

export function getPresentedClientApiKey(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }

  const xApiKey = request.headers.get("x-api-key");
  if (xApiKey?.trim()) {
    return xApiKey.trim();
  }

  return null;
}

export async function findActiveApiKeyByPresentedKey(
  db: D1Database,
  presentedKey: string,
): Promise<ApiKeyRecord | null> {
  const keyHash = await sha256Hex(presentedKey);
  const row = await db
    .prepare(
      `SELECT
        id,
        name,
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
      FROM api_keys
      WHERE key_hash = ? AND deleted_at IS NULL
      LIMIT 1`,
    )
    .bind(keyHash)
    .first<ApiKeyRecord>();

  return row ?? null;
}

export function getMaskedKeyPreview(value: string): string {
  if (value.length <= 12) {
    return value;
  }
  return `${value.slice(0, 8)}...${value.slice(-4)}`;
}

export async function getStoredAdminPasswordHash(env: Env): Promise<string | null> {
  const row = await env.DB
    .prepare("SELECT value FROM app_config WHERE key = ? LIMIT 1")
    .bind(ADMIN_PASSWORD_CONFIG_KEY)
    .first<{ value: string }>();

  if (row?.value) {
    return row.value;
  }

  if (env.ADMIN_PASSWORD) {
    return hashAdminPassword(env.ADMIN_PASSWORD);
  }

  return null;
}

export async function verifyAdminPassword(
  env: Env,
  presentedPassword: string,
): Promise<boolean> {
  const effectiveHash = await getStoredAdminPasswordHash(env);
  if (!effectiveHash) {
    return false;
  }

  const presentedHash = await hashAdminPassword(presentedPassword);
  return timingSafeEqual(presentedHash, effectiveHash);
}

export async function updateAdminPassword(
  env: Env,
  newPassword: string,
): Promise<void> {
  const hash = await hashAdminPassword(newPassword);
  const now = Date.now();
  await env.DB
    .prepare(
      `INSERT INTO app_config (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(ADMIN_PASSWORD_CONFIG_KEY, hash, now)
    .run();
}

export async function isAdminAuthenticated(
  request: Request,
  env: Env,
): Promise<boolean> {
  const sessionSecret = getAdminSessionSecret(env);
  const effectiveHash = await getStoredAdminPasswordHash(env);
  if (!effectiveHash || !sessionSecret) {
    return false;
  }

  const cookieValue = getCookieValue(request, ADMIN_COOKIE_NAME);
  if (!cookieValue) {
    return false;
  }

  const parts = cookieValue.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [payloadEncoded, signature] = parts;
  let payload: string;
  try {
    payload = fromBase64Url(payloadEncoded);
  } catch {
    return false;
  }

  const expected = await hmacHex(sessionSecret, payload);
  if (!timingSafeEqual(signature, expected)) {
    return false;
  }

  const [expiresAtRaw] = payload.split(":");
  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt)) {
    return false;
  }

  return Date.now() < expiresAt;
}

export function hasAdminSessionCookie(request: Request): boolean {
  return Boolean(getCookieValue(request, ADMIN_COOKIE_NAME));
}

export async function requireAdminJson(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const ok = await isAdminAuthenticated(request, env);
  if (ok) {
    return null;
  }

  return Response.json(
    { error: { message: "Admin authentication required" } },
    { status: 401 },
  );
}

export async function createAdminSessionCookie(env: Env): Promise<string> {
  const sessionSecret = getAdminSessionSecret(env);
  const effectiveHash = await getStoredAdminPasswordHash(env);
  if (!sessionSecret || !effectiveHash) {
    throw new Error("Missing ADMIN_SESSION_SECRET or admin password");
  }

  const expiresAt = Date.now() + ADMIN_SESSION_MAX_AGE_S * 1000;
  const payload = `${expiresAt}:${crypto.randomUUID()}`;
  const signature = await hmacHex(sessionSecret, payload);
  const token = `${toBase64UrlText(payload)}.${signature}`;

  return `${ADMIN_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ADMIN_SESSION_MAX_AGE_S}`;
}

export function clearAdminSessionCookie(): string {
  return `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function encryptSecretValue(env: Env, plaintext: string): Promise<string> {
  const key = await importAesKey(getAdminCryptoSecret(env));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${toBase64UrlBytes(iv)}.${toBase64UrlBytes(new Uint8Array(ciphertext))}`;
}

export async function decryptSecretValue(env: Env, stored: string): Promise<string> {
  const [ivEncoded, ciphertextEncoded] = stored.split(".");
  if (!ivEncoded || !ciphertextEncoded) {
    throw new Error("Invalid encrypted secret format");
  }

  const key = await importAesKey(getAdminCryptoSecret(env));
  const iv = fromBase64UrlBytes(ivEncoded);
  const ciphertext = fromBase64UrlBytes(ciphertextEncoded);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}

function getAdminSessionSecret(env: Env): string {
  return env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "";
}

function getAdminCryptoSecret(env: Env): string {
  return env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || "freebuff-fallback-secret";
}

async function importAesKey(secret: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  for (const chunk of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = chunk.trim().split("=");
    if (rawName === name) {
      return rawValue.join("=");
    }
  }

  return null;
}

function toBase64UrlText(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function toBase64UrlBytes(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return atob(normalized + padding);
}

function fromBase64UrlBytes(value: string): Uint8Array {
  const binary = fromBase64Url(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
}

function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}
