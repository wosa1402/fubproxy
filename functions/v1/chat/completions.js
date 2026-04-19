import { handleChatCompletions } from "../../_lib/freebuff";
export const onRequestPost = async (context) => {
    try {
        return await handleChatCompletions(context.request, context.env, context);
    }
    catch (error) {
        return Response.json({ error: { message: error instanceof Error ? error.message : String(error) } }, { status: 500 });
    }
};
