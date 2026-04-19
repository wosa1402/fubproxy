import { renderApiKeyDetailPage } from "../_lib/admin-pages";
import type { Env } from "../_lib/env";
import { hasAdminSessionCookie } from "../_lib/security";

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!hasAdminSessionCookie(context.request)) {
    return Response.redirect(new URL("/", context.request.url), 302);
  }
  const rawId = context.params.id;
  const keyId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!keyId) {
    return Response.redirect(new URL("/api-keys", context.request.url), 302);
  }
  return new Response(renderApiKeyDetailPage(keyId), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
};
