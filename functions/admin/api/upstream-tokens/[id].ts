import { deleteUpstreamToken, updateUpstreamToken } from "../../../_lib/db";
import type { Env } from "../../../_lib/env";
import { requireAdminJson } from "../../../_lib/security";

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const authError = await requireAdminJson(context.request, context.env);
  if (authError) {
    return authError;
  }

  const rawId = context.params.id;
  const tokenId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!tokenId) {
    return Response.json({ error: { message: "Missing token id" } }, { status: 400 });
  }

  let body: {
    name?: string;
    token?: string | null;
    enabled?: boolean;
    priority?: number | null;
  };
  try {
    body = await context.request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const updated = await updateUpstreamToken(context.env, tokenId, {
    name: body.name,
    plaintextToken: body.token ?? undefined,
    enabled: body.enabled,
    priority: body.priority ?? undefined,
  });
  if (!updated) {
    return Response.json({ error: { message: "Token not found" } }, { status: 404 });
  }

  return Response.json({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const authError = await requireAdminJson(context.request, context.env);
  if (authError) {
    return authError;
  }

  const rawId = context.params.id;
  const tokenId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!tokenId) {
    return Response.json({ error: { message: "Missing token id" } }, { status: 400 });
  }

  const deleted = await deleteUpstreamToken(context.env, tokenId);
  if (!deleted) {
    return Response.json({ error: { message: "Token not found" } }, { status: 404 });
  }

  return new Response(null, { status: 204 });
};
