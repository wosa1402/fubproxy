import type { Env } from "../../_lib/env";
import { requireAdminJson, updateAdminPassword, verifyAdminPassword } from "../../_lib/security";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  let body: { currentPassword?: string; newPassword?: string };
  try {
    body = await request.json<{ currentPassword?: string; newPassword?: string }>();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const currentPassword = body.currentPassword?.trim() || "";
  const newPassword = body.newPassword?.trim() || "";

  if (!currentPassword || !newPassword) {
    return Response.json(
      { error: { message: "currentPassword and newPassword are required" } },
      { status: 400 },
    );
  }

  if (newPassword.length < 8) {
    return Response.json(
      { error: { message: "newPassword must be at least 8 characters" } },
      { status: 400 },
    );
  }

  if (!(await verifyAdminPassword(env, currentPassword))) {
    return Response.json(
      { error: { message: "Current admin password is incorrect" } },
      { status: 400 },
    );
  }

  await updateAdminPassword(env, newPassword);
  return Response.json({ ok: true });
};
