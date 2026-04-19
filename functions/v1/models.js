import { getModels } from "../_lib/freebuff";
export const onRequestGet = ({ env }) => Response.json({
    object: "list",
    data: getModels(),
    default_model: env.FREEBUFF_DEFAULT_MODEL || "minimax/minimax-m2.7",
});
