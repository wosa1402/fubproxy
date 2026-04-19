import { createApiKeyRecord, listKeySummaries } from "../../_lib/db";
import type { Env } from "../../_lib/env";
import { requireAdminJson } from "../../_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  return Response.json({ keys: await listKeySummaries(env.DB) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  let body: {
    name?: string;
    apiKey?: string;
    enabled?: boolean;
    dailyRequestLimit?: number | null;
    totalRequestLimit?: number | null;
  };
  try {
    body = await request.json<{ name?: string; apiKey?: string }>();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const name = body.name?.trim();
  if (!name) {
    return Response.json({ error: { message: "name is required" } }, { status: 400 });
  }

  try {
    const created = await createApiKeyRecord(env.DB, env, {
      name,
      providedKey: body.apiKey?.trim() || null,
      enabled: body.enabled,
      dailyRequestLimit: body.dailyRequestLimit ?? null,
      totalRequestLimit: body.totalRequestLimit ?? null,
    });
    return Response.json(created, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: { message: error instanceof Error ? error.message : String(error) } },
      { status: 400 },
    );
  }
};
