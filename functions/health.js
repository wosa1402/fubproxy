import { getDefaultModel } from "./_lib/freebuff";
export const onRequestGet = ({ env }) => Response.json({
    status: "ok",
    model: getDefaultModel(env),
    hasTokens: Boolean(env.FREEBUFF_TOKENS),
});
