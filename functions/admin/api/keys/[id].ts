import { softDeleteApiKey, updateApiKeyRecord } from "../../../_lib/db";
import type { Env } from "../../../_lib/env";
import { requireAdminJson } from "../../../_lib/security";

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const authError = await requireAdminJson(context.request, context.env);
  if (authError) {
    return authError;
  }

  const rawId = context.params.id;
  const keyId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!keyId) {
    return Response.json({ error: { message: "Missing key id" } }, { status: 400 });
  }

  let body: {
    name?: string;
    enabled?: boolean;
    dailyRequestLimit?: number | null;
    totalRequestLimit?: number | null;
  };
  try {
    body = await context.request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const updated = await updateApiKeyRecord(context.env.DB, keyId, {
    name: body.name,
    enabled: body.enabled,
    dailyRequestLimit: body.dailyRequestLimit ?? undefined,
    totalRequestLimit: body.totalRequestLimit ?? undefined,
  });
  if (!updated) {
    return Response.json({ error: { message: "Key not found" } }, { status: 404 });
  }

  return Response.json({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const authError = await requireAdminJson(context.request, context.env);
  if (authError) {
    return authError;
  }

  const rawId = context.params.id;
  const keyId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!keyId) {
    return Response.json({ error: { message: "Missing key id" } }, { status: 400 });
  }

  const deleted = await softDeleteApiKey(context.env.DB, keyId);
  if (!deleted) {
    return Response.json({ error: { message: "Key not found" } }, { status: 404 });
  }

  return new Response(null, { status: 204 });
};
