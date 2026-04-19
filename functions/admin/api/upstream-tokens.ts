import {
  createUpstreamToken,
  ensureSeedUpstreamTokens,
  listUpstreamTokens,
} from "../../_lib/db";
import type { Env } from "../../_lib/env";
import { requireAdminJson } from "../../_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  await ensureSeedUpstreamTokens(env);
  return Response.json({ tokens: await listUpstreamTokens(env) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  let body: {
    name?: string;
    token?: string;
    enabled?: boolean;
    priority?: number | null;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const name = body.name?.trim() || "";
  const token = body.token?.trim() || "";
  if (!name || !token) {
    return Response.json(
      { error: { message: "name and token are required" } },
      { status: 400 },
    );
  }

  const created = await createUpstreamToken(env, {
    name,
    plaintextToken: token,
    enabled: body.enabled,
    priority: body.priority ?? null,
  });
  return Response.json(created, { status: 201 });
};
