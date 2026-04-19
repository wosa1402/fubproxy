import type { Env } from "../_lib/env";
import { createAdminSessionCookie, verifyAdminPassword } from "../_lib/security";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.ADMIN_PASSWORD) {
    return Response.json(
      { error: { message: "ADMIN_PASSWORD is not configured" } },
      { status: 500 },
    );
  }

  const formData = await request.formData();
  const password = String(formData.get("password") || "");

  if (!(await verifyAdminPassword(env, password))) {
    return Response.redirect(new URL("/?error=invalid", request.url), 303);
  }

  return new Response(null, {
    status: 303,
    headers: {
      location: "/",
      "set-cookie": await createAdminSessionCookie(env),
    },
  });
};
