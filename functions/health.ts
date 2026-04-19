import { getDefaultModel } from "./_lib/freebuff";
import type { Env } from "./_lib/env";

export const onRequestGet: PagesFunction<Env> = ({ env }) =>
  Response.json({
    status: "ok",
    model: getDefaultModel(env),
    hasTokens: Boolean(env.FREEBUFF_TOKENS),
    hasAdminPassword: Boolean(env.ADMIN_PASSWORD),
  });
