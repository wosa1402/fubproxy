const MODEL_TO_AGENT = {
    "minimax/minimax-m2.7": "base2-free",
    "z-ai/glm-5.1": "base2-free",
    "google/gemini-2.5-flash-lite": "file-picker",
    "google/gemini-3.1-flash-lite-preview": "file-picker-max",
    "google/gemini-3.1-pro-preview": "thinker-with-files-gemini",
};
const JSON_HEADERS = {
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "freebuff-pages-proxy/0.1",
};
function getApiBase(env) {
    return env.FREEBUFF_API_BASE || "www.codebuff.com";
}
export function getDefaultModel(env) {
    return env.FREEBUFF_DEFAULT_MODEL || "minimax/minimax-m2.7";
}
export function getModels() {
    return Object.keys(MODEL_TO_AGENT).map((id) => ({
        id,
        object: "model",
        created: 1700000000,
        owned_by: "freebuff",
    }));
}
export function pickToken(env, request) {
    const headerToken = request.headers.get("x-freebuff-token");
    if (headerToken) {
        return headerToken.trim();
    }
    const raw = env.FREEBUFF_TOKENS?.trim();
    if (!raw) {
        throw new Error("Missing FREEBUFF_TOKENS env var");
    }
    let tokens = [];
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            tokens = parsed.map((item) => String(item).trim()).filter(Boolean);
        }
    }
    catch {
        tokens = raw.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
    }
    if (tokens.length === 0) {
        throw new Error("FREEBUFF_TOKENS did not contain any usable token");
    }
    const seed = request.headers.get("cf-connecting-ip") || crypto.randomUUID();
    const index = Math.abs(hashString(seed)) % tokens.length;
    return tokens[index];
}
function hashString(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
        hash = (hash << 5) - hash + input.charCodeAt(i);
        hash |= 0;
    }
    return hash;
}
function getAgentId(model) {
    return MODEL_TO_AGENT[model] || "base2-free";
}
async function apiRequest(env, path, authToken, init) {
    return fetch(`https://${getApiBase(env)}${path}`, {
        ...init,
        headers: {
            ...JSON_HEADERS,
            authorization: `Bearer ${authToken}`,
            ...(init?.headers || {}),
        },
    });
}
export async function createRun(env, authToken, model) {
    const resp = await apiRequest(env, "/api/v1/agent-runs", authToken, {
        method: "POST",
        body: JSON.stringify({
            action: "START",
            agentId: getAgentId(model),
        }),
    });
    const data = await resp.json();
    if (!resp.ok || !data?.runId) {
        throw new Error(`create run failed: ${JSON.stringify(data)}`);
    }
    return data.runId;
}
export async function finishRun(env, authToken, runId) {
    await apiRequest(env, "/api/v1/agent-runs", authToken, {
        method: "POST",
        body: JSON.stringify({
            action: "FINISH",
            runId,
            status: "completed",
            totalSteps: 1,
            directCredits: 0,
            totalCredits: 0,
        }),
    });
}
function makeBody(openaiBody, runId) {
    return {
        ...openaiBody,
        codebuff_metadata: {
            run_id: runId,
            client_id: `freebuff-pages-${crypto.randomUUID().slice(0, 8)}`,
            cost_mode: "free",
        },
    };
}
function buildOpenAIResponse(runId, model, data) {
    const choice = (data?.choices || [{}])[0] || {};
    const message = choice.message || {};
    return Response.json({
        id: `freebuff-${runId}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
            {
                index: 0,
                message: {
                    role: "assistant",
                    content: message.content || "",
                    ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
                },
                finish_reason: choice.finish_reason || "stop",
            },
        ],
        usage: {
            prompt_tokens: data?.usage?.prompt_tokens || 0,
            completion_tokens: data?.usage?.completion_tokens || 0,
            total_tokens: data?.usage?.total_tokens || 0,
        },
    });
}
export async function handleChatCompletions(request, env, ctx) {
    let body;
    try {
        body = await request.json();
    }
    catch {
        return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
    }
    const model = body.model || getDefaultModel(env);
    const authToken = pickToken(env, request);
    const runId = await createRun(env, authToken, model);
    const freebuffBody = makeBody(body, runId);
    if (body.stream) {
        const upstream = await apiRequest(env, "/api/v1/chat/completions", authToken, {
            method: "POST",
            headers: {
                accept: "text/event-stream",
                "content-type": "application/json",
            },
            body: JSON.stringify(freebuffBody),
        });
        if (!upstream.ok || !upstream.body) {
            const errorText = await upstream.text();
            ctx.waitUntil(finishRun(env, authToken, runId));
            return Response.json({ error: { message: errorText || "upstream stream failed" } }, { status: upstream.status });
        }
        const [clientStream, drainStream] = upstream.body.tee();
        const transformed = clientStream
            .pipeThrough(new TextDecoderStream())
            .pipeThrough(createSseTransform(model))
            .pipeThrough(new TextEncoderStream());
        ctx.waitUntil(drainStream
            .pipeTo(new WritableStream({ write() { } }))
            .catch(() => { })
            .then(() => finishRun(env, authToken, runId)));
        return new Response(transformed, {
            headers: {
                "content-type": "text/event-stream",
                "cache-control": "no-cache",
                connection: "keep-alive",
            },
        });
    }
    const upstream = await apiRequest(env, "/api/v1/chat/completions", authToken, {
        method: "POST",
        body: JSON.stringify(freebuffBody),
    });
    const data = await upstream.json();
    ctx.waitUntil(finishRun(env, authToken, runId));
    if (!upstream.ok) {
        return Response.json({ error: { message: data } }, { status: upstream.status });
    }
    return buildOpenAIResponse(runId, model, data);
}
function createSseTransform(model) {
    const responseId = `freebuff-${Date.now()}`;
    let buffer = "";
    let finishReason = "stop";
    return new TransformStream({
        transform(chunk, controller) {
            buffer += chunk;
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data: ")) {
                    continue;
                }
                const payload = trimmed.slice(6).trim();
                if (payload === "[DONE]") {
                    continue;
                }
                try {
                    const parsed = JSON.parse(payload);
                    const choice = (parsed.choices || [{}])[0] || {};
                    const delta = choice.delta || {};
                    if (choice.finish_reason) {
                        finishReason = choice.finish_reason;
                    }
                    const deltaObj = {};
                    if (delta.role)
                        deltaObj.role = delta.role;
                    if (delta.content)
                        deltaObj.content = delta.content;
                    if (delta.tool_calls)
                        deltaObj.tool_calls = delta.tool_calls;
                    if (Object.keys(deltaObj).length > 0) {
                        controller.enqueue(`data: ${JSON.stringify({
                            id: responseId,
                            object: "chat.completion.chunk",
                            created: Math.floor(Date.now() / 1000),
                            model,
                            choices: [{ index: 0, delta: deltaObj, finish_reason: null }],
                        })}\n\n`);
                    }
                }
                catch {
                    // Ignore malformed upstream chunks.
                }
            }
        },
        flush(controller) {
            controller.enqueue(`data: ${JSON.stringify({
                id: responseId,
                object: "chat.completion.chunk",
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
            })}\n\n`);
            controller.enqueue("data: [DONE]\n\n");
        },
    });
}
