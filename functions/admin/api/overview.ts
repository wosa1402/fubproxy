import { getOverview } from "../../_lib/db";
import type { Env } from "../../_lib/env";
import { requireAdminJson } from "../../_lib/security";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authError = await requireAdminJson(request, env);
  if (authError) {
    return authError;
  }

  return Response.json(await getOverview(env.DB));
};
