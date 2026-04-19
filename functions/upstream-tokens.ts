import { renderUpstreamTokensPage } from "./_lib/admin-pages";
import type { Env } from "./_lib/env";
import { hasAdminSessionCookie } from "./_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!hasAdminSessionCookie(request)) {
    return Response.redirect(new URL("/", request.url), 302);
  }
  return new Response(renderUpstreamTokensPage(), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
};
