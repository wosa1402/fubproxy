import { getKeySummaryById, listDailyKeyStats, listKeyLogs } from "../../../../_lib/db";
import type { Env } from "../../../../_lib/env";
import { requireAdminJson } from "../../../../_lib/security";

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const authError = await requireAdminJson(context.request, context.env);
  if (authError) {
    return authError;
  }

  const rawId = context.params.id;
  const keyId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!keyId) {
    return Response.json({ error: { message: "Missing key id" } }, { status: 400 });
  }

  const key = await getKeySummaryById(context.env.DB, keyId);
  if (!key) {
    return Response.json({ error: { message: "Key not found" } }, { status: 404 });
  }

  const logs = await listKeyLogs(context.env.DB, keyId);
  const dailyStats = await listDailyKeyStats(context.env.DB, keyId, 14);
  return Response.json({
    key,
    dailyStats,
    logs: logs.map((log) => ({
      id: log.id,
      requestAt: log.request_at,
      method: log.method,
      path: log.path,
      model: log.model,
      stream: Boolean(log.stream),
      statusCode: log.status_code,
      promptTokens: log.prompt_tokens,
      completionTokens: log.completion_tokens,
      totalTokens: log.total_tokens,
      durationMs: log.duration_ms,
      clientIp: log.client_ip,
      userAgent: log.user_agent,
      errorText: log.error_text,
    })),
  });
};
