import { getLogRetentionDays, setLogRetentionDays } from "../../../_lib/db";
import type { Env } from "../../../_lib/env";
import { requireAdminJson } from "../../../_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  return Response.json({ retentionDays: await getLogRetentionDays(env.DB) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  let body: { retentionDays?: number | null };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const raw = body.retentionDays;
  if (raw === null || raw === undefined) {
    const retentionDays = await setLogRetentionDays(env.DB, null);
    return Response.json({ ok: true, retentionDays });
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return Response.json(
      { error: { message: "retentionDays must be a positive number or empty" } },
      { status: 400 },
    );
  }

  const retentionDays = await setLogRetentionDays(env.DB, Math.floor(parsed));

  return Response.json({ ok: true, retentionDays });
};
