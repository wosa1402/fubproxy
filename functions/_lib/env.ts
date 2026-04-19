export type Env = {
  DB: D1Database;
  FREEBUFF_TOKENS?: string;
  FREEBUFF_API_BASE?: string;
  FREEBUFF_DEFAULT_MODEL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
};

export type WaitContext = {
  waitUntil(promise: Promise<unknown>): void;
};
