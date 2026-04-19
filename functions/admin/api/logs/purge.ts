import { purgeApiRequestLogs } from "../../../_lib/db";
import type { Env } from "../../../_lib/env";
import { requireAdminJson } from "../../../_lib/security";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  let body: { olderThanDays?: number | null; confirm?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  if (String(body.confirm || "").trim().toLowerCase() !== "purge") {
    return Response.json(
      { error: { message: "confirm must be 'purge'" } },
      { status: 400 },
    );
  }

  const rawDays = body.olderThanDays;
  const hasDays = rawDays !== null && rawDays !== undefined;
  const parsedDays = hasDays ? Number(rawDays) : null;

  if (hasDays && !Number.isFinite(parsedDays)) {
    return Response.json(
      { error: { message: "olderThanDays must be a positive number or empty" } },
      { status: 400 },
    );
  }

  const olderThanDays = hasDays ? Math.max(1, Math.floor(parsedDays as number)) : null;

  const result = await purgeApiRequestLogs(env.DB, { olderThanDays });
  return Response.json({ ok: true, ...result });
};
