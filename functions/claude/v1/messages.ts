import { handleClaudeMessages } from "../../_lib/freebuff";
import type { Env } from "../../_lib/env";
import { buildCorsPreflightResponse } from "../../_lib/http";

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    return await handleClaudeMessages(context.request, context.env, context);
  } catch (error) {
    return Response.json(
      { error: { message: error instanceof Error ? error.message : String(error) } },
      { status: 500 },
    );
  }
};

export const onRequestOptions: PagesFunction<Env> = async (context) =>
  buildCorsPreflightResponse(context.request);
