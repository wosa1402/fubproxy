import { getApiKeyPlaintext } from "../../../../_lib/db";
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

  const plaintextKey = await getApiKeyPlaintext(context.env, keyId);
  if (!plaintextKey) {
    return Response.json(
      { error: { message: "Stored API key secret not found" } },
      { status: 404 },
    );
  }

  return Response.json({ plaintextKey });
};
