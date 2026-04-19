import { renderDashboardPage } from "./_lib/admin-pages";
import { renderLoginPage } from "./_lib/admin-pages-login";
import type { Env } from "./_lib/env";
import { isAdminAuthenticated } from "./_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authenticated = await isAdminAuthenticated(request, env);
  if (authenticated) {
    return Response.redirect(new URL("/dashboard", request.url), 302);
  }

  const url = new URL(request.url);
  const html = renderLoginPage({
    error: url.searchParams.get("error") === "invalid" ? "管理员密码不正确" : null,
  });

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
};
