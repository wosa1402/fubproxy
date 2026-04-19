import {
  autoPurgeApiRequestLogsIfDue,
  canApiKeyConsume,
  ensureSeedUpstreamTokens,
  listUsableUpstreamTokens,
  markUpstreamTokenFailure,
  markUpstreamTokenSuccess,
  recordApiRequest,
} from "./db";
import type { Env, WaitContext } from "./env";
import { findActiveApiKeyByPresentedKey, getPresentedClientApiKey } from "./security";

const MODEL_TO_AGENT: Record<string, string> = {
  "minimax/minimax-m2.7": "base2-free",
  "z-ai/glm-5.1": "base2-free",
  "google/gemini-2.5-flash-lite": "file-picker",
  "google/gemini-3.1-flash-lite-preview": "file-picker-max",
  "google/gemini-3.1-pro-preview": "thinker-with-files-gemini",
};

const JSON_HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  "user-agent": "ai-sdk/openai-compatible",
};

type OpenAIChatBody = {
  model?: string;
  stream?: boolean;
  messages?: Array<unknown>;
  [key: string]: unknown;
};

type AuthenticatedKey = {
  id: string;
  name: string;
};

type UpstreamChoice = {
  tokenId: string;
  authToken: string;
};

type ClaudeMessage = {
  role?: string;
  content?: unknown;
};

type ClaudeTool = {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
  [key: string]: unknown;
};

function getApiBase(env: Env): string {
  return env.FREEBUFF_API_BASE || "www.codebuff.com";
}

export function getDefaultModel(env: Env): string {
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

/**
 * Convert Claude messages array to OpenAI-compatible messages.
 * Handles tool_use → tool_calls, tool_result → tool role messages.
 */
function convertClaudeMessages(messages: ClaudeMessage[]): Array<Record<string, unknown>> {
  const result: Array<Record<string, unknown>> = [];
  for (const message of messages) {
    const role = message.role === "assistant" ? "assistant" : "user";
    const content = message.content;

    if (!Array.isArray(content)) {
      result.push({ role, content: typeof content === "string" ? content : String(content ?? "") });
      continue;
    }

    // Extract text parts and tool parts
    const textParts: string[] = [];
    const toolUseParts: Array<Record<string, unknown>> = [];
    const toolResultParts: Array<Record<string, unknown>> = [];

    for (const item of content) {
      if (!item || typeof item !== "object") {
        textParts.push(String(item));
        continue;
      }
      const entry = item as Record<string, unknown>;
      if (entry.type === "text") {
        textParts.push(String(entry.text || ""));
      } else if (entry.type === "tool_use") {
        toolUseParts.push(entry);
      } else if (entry.type === "tool_result") {
        toolResultParts.push(entry);
      }
    }

    if (role === "assistant") {
      // Assistant message: text + tool_calls
      const msg: Record<string, unknown> = { role: "assistant" };
      const textContent = textParts.join("");
      if (textContent || toolUseParts.length === 0) {
        msg.content = textContent;
      }
      if (toolUseParts.length > 0) {
        msg.tool_calls = toolUseParts.map((tu, i) => ({
          id: String(tu.id || `call_${i}`),
          type: "function",
          function: {
            name: String(tu.name || "unknown"),
            arguments: typeof tu.input === "string" ? tu.input : JSON.stringify(tu.input || {}),
          },
        }));
      }
      result.push(msg);
    } else {
      // User message: text parts stay as user, tool_result parts become tool role
      if (textParts.length > 0 || toolResultParts.length === 0) {
        result.push({ role: "user", content: textParts.join("") });
      }
      for (const tr of toolResultParts) {
        const toolContent = tr.content;
        result.push({
          role: "tool",
          tool_call_id: String(tr.tool_use_id || ""),
          content: typeof toolContent === "string" ? toolContent : (Array.isArray(toolContent) ? toolContent.filter((c: any) => c?.type === "text").map((c: any) => c.text).join("") || JSON.stringify(toolContent) : JSON.stringify(toolContent ?? "")),
        });
      }
    }
  }
  return result;
}

/**
 * Convert Claude tools array to OpenAI tools format.
 */
function convertClaudeTools(tools: ClaudeTool[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description || "",
      parameters: tool.input_schema,
    },
  }));
}

function convertClaudeToolChoice(toolChoice: unknown): string | Record<string, unknown> | undefined {
  if (!toolChoice) return undefined;
  if (typeof toolChoice === "string") return toolChoice;
  if (typeof toolChoice === "object" && toolChoice !== null) {
    const tc = toolChoice as Record<string, unknown>;
    // Claude: { type: "auto" } or { type: "any" } or { type: "tool", name: "..." }
    // OpenAI: "auto" | "none" | { type: "function", function: { name: "..." } }
    const tcType = String(tc.type || "");
    if (tcType === "auto" || tcType === "any") return "auto";
    if (tcType === "none") return "none";
    if (tcType === "tool") {
      return {
        type: "function",
        function: { name: String(tc.name || "") },
      };
    }
  }
  return undefined;
}

function getAgentId(model: string): string {
  return MODEL_TO_AGENT[model] || "base2-free";
}

async function apiRequest(
  env: Env,
  path: string,
  authToken: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`https://${getApiBase(env)}${path}`, {
    ...init,
    headers: {
      ...JSON_HEADERS,
      authorization: `Bearer ${authToken}`,
      "x-codebuff-api-key": authToken,
      ...(init?.headers || {}),
    },
  });
}

async function createRun(
  env: Env,
  authToken: string,
  model: string,
): Promise<string> {
  const resp = await apiRequest(env, "/api/v1/agent-runs", authToken, {
    method: "POST",
    body: JSON.stringify({
      action: "START",
      agentId: getAgentId(model),
    }),
  });

  const data = await resp.json<any>();
  if (!resp.ok || !data?.runId) {
    throw new Error(`create run failed: ${JSON.stringify(data)}`);
  }
  return data.runId;
}

async function finishRun(
  env: Env,
  authToken: string,
  runId: string,
): Promise<void> {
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

function makeBody(openaiBody: OpenAIChatBody, runId: string) {
  const body = sanitizeOpenAIBody(openaiBody);
  return {
    ...body,
    codebuff_metadata: {
      run_id: runId,
      client_id: `codebuff-cli-${Math.random().toString(36).substring(2, 15)}`,
      cost_mode: "free",
    },
  };
}

function sanitizeOpenAIBody(openaiBody: OpenAIChatBody): OpenAIChatBody {
  const body: OpenAIChatBody = { ...openaiBody };

  // Freebuff upstream chat endpoint rejects this OpenAI-style extension.
  delete body.verbosity;

  return body;
}

function buildOpenAIResponse(
  runId: string,
  model: string,
  data: any,
): Response {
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

export async function handleChatCompletions(
  request: Request,
  env: Env,
  ctx: WaitContext,
): Promise<Response> {
  await ensureSeedUpstreamTokens(env);
  await autoPurgeApiRequestLogsIfDue(env.DB).catch(() => {});

  const auth = await authenticateApiRequest(request, env);
  if (auth instanceof Response) {
    return auth;
  }

  const quota = await canApiKeyConsume(env.DB, auth.id);
  if (!quota.ok) {
    return Response.json({ error: { message: quota.message } }, { status: quota.status });
  }

  const startedAt = Date.now();
  let body: OpenAIChatBody;
  try {
    body = await request.json<OpenAIChatBody>();
  } catch {
    await recordApiRequestSafe(env, request, auth, {
      startedAt,
      model: null,
      stream: false,
      statusCode: 400,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      errorText: "Invalid JSON body",
    });
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const model = body.model || getDefaultModel(env);
  const upstreamChoices = await getUpstreamChoices(env, request);
  if (upstreamChoices.length === 0) {
    return Response.json(
      { error: { message: "No enabled Freebuff upstream token available" } },
      { status: 503 },
    );
  }

  const stream = Boolean(body.stream);
  let lastError: string | null = null;
  let lastStatus = 500;

  for (const choice of upstreamChoices) {
    const runStart = Date.now();
    try {
      const runId = await createRun(env, choice.authToken, model);
      const freebuffBody = makeBody(body, runId);

      if (stream) {
        const upstream = await apiRequest(env, "/api/v1/chat/completions", choice.authToken, {
          method: "POST",
          headers: {
            accept: "text/event-stream",
            "content-type": "application/json",
          },
          body: JSON.stringify(freebuffBody),
        });

        if (!upstream.ok || !upstream.body) {
          const errorText = await upstream.text();
          await safeFinishRun(env, choice.authToken, runId);
          await markUpstreamTokenFailure(env, choice.tokenId, Date.now(), errorText || `HTTP ${upstream.status}`);
          lastError = errorText || "upstream stream failed";
          lastStatus = upstream.status;
          if (shouldRetryWithNextToken(upstream.status)) {
            continue;
          }
          await recordApiRequestSafe(env, request, auth, {
            startedAt,
            model,
            stream: true,
            statusCode: upstream.status,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            errorText: lastError,
          });
          return Response.json({ error: { message: lastError } }, { status: upstream.status });
        }

        await markUpstreamTokenSuccess(env, choice.tokenId, runStart);

        // Use a single-pass metrics transform instead of tee() to avoid backpressure stalls.
        // tee() links backpressure: if the metrics reader is slow, the client stream stalls.
        const metricsTransform = createMetricsExtractTransform();
        const metricsBody = upstream.body!
          .pipeThrough(metricsTransform) as unknown as ReadableStream<Uint8Array>;
        const decoded = metricsBody
          .pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>) as unknown as ReadableStream<string>;
        const transformed = decoded
          .pipeThrough(createSseTransform(model))
          .pipeThrough(new TextEncoderStream());

        ctx.waitUntil(
          metricsTransform.metricsReady
            .then(async (metrics) => {
              await safeFinishRun(env, choice.authToken, runId);
              await recordApiRequest(env.DB, buildRequestLog(request, {
                startedAt,
                model,
                stream: true,
                statusCode: 200,
                promptTokens: metrics.promptTokens,
                completionTokens: metrics.completionTokens,
                totalTokens: metrics.totalTokens,
                errorText: null,
              }, auth));
            })
            .catch(() => {}),
        );

        return new Response(transformed, {
          headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-cache",
            connection: "keep-alive",
          },
        });
      }

      const upstream = await apiRequest(env, "/api/v1/chat/completions", choice.authToken, {
        method: "POST",
        body: JSON.stringify(freebuffBody),
      });
      const data = await upstream.json<any>();
      await safeFinishRun(env, choice.authToken, runId);

      if (!upstream.ok) {
        lastError = JSON.stringify(data);
        lastStatus = upstream.status;
        await markUpstreamTokenFailure(env, choice.tokenId, Date.now(), lastError);
        if (shouldRetryWithNextToken(upstream.status)) {
          continue;
        }
        await recordApiRequestSafe(env, request, auth, {
          startedAt,
          model,
          stream: false,
          statusCode: upstream.status,
          promptTokens: Number(data?.usage?.prompt_tokens || 0),
          completionTokens: Number(data?.usage?.completion_tokens || 0),
          totalTokens: Number(data?.usage?.total_tokens || 0),
          errorText: lastError,
        });
        return Response.json({ error: { message: data } }, { status: upstream.status });
      }

      await markUpstreamTokenSuccess(env, choice.tokenId, runStart);
      await recordApiRequestSafe(env, request, auth, {
        startedAt,
        model,
        stream: false,
        statusCode: upstream.status,
        promptTokens: Number(data?.usage?.prompt_tokens || 0),
        completionTokens: Number(data?.usage?.completion_tokens || 0),
        totalTokens: Number(data?.usage?.total_tokens || 0),
        errorText: null,
      });
      return buildOpenAIResponse(runId, model, data);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      lastStatus = 500;
      await markUpstreamTokenFailure(env, choice.tokenId, Date.now(), lastError);
      continue;
    }
  }

  await recordApiRequestSafe(env, request, auth, {
    startedAt,
    model,
    stream,
    statusCode: lastStatus,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    errorText: lastError || "All upstream Freebuff tokens failed",
  });
  return Response.json(
    { error: { message: lastError || "All upstream Freebuff tokens failed" } },
    { status: lastStatus || 500 },
  );
}

export async function handleModelsRequest(
  request: Request,
  env: Env,
  _ctx: WaitContext,
): Promise<Response> {
  await autoPurgeApiRequestLogsIfDue(env.DB).catch(() => {});

  const auth = await authenticateApiRequest(request, env);
  if (auth instanceof Response) {
    return auth;
  }

  const quota = await canApiKeyConsume(env.DB, auth.id);
  if (!quota.ok) {
    return Response.json({ error: { message: quota.message } }, { status: quota.status });
  }

  await recordApiRequestSafe(env, request, auth, {
    startedAt: Date.now(),
    model: null,
    stream: false,
    statusCode: 200,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    errorText: null,
  });

  return Response.json({
    object: "list",
    data: getModels(),
    default_model: env.FREEBUFF_DEFAULT_MODEL || "minimax/minimax-m2.7",
  });
}

export async function handleClaudeMessages(
  request: Request,
  env: Env,
  ctx: WaitContext,
): Promise<Response> {
  let body: {
    model?: string;
    messages?: ClaudeMessage[];
    stream?: boolean;
    max_tokens?: number;
    tools?: ClaudeTool[];
    [key: string]: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { message: "Invalid JSON body" } }, { status: 400 });
  }

  const openaiLikeBody: OpenAIChatBody = {
    model:
      body.model && (body.model.startsWith("claude-") || body.model.startsWith("anthropic/"))
        ? getDefaultModel(env)
        : body.model || getDefaultModel(env),
    messages: convertClaudeMessages(body.messages || []),
    stream: Boolean(body.stream),
    max_tokens: body.max_tokens || 4096,
    ...(body.tools ? { tools: convertClaudeTools(body.tools) } : {}),
    ...(body.tool_choice ? { tool_choice: convertClaudeToolChoice(body.tool_choice) } : {}),
  };

  const proxyRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify(openaiLikeBody),
  });

  const response = await handleChatCompletions(proxyRequest, env, ctx);
  if (body.stream) {
    if (!response.ok || !response.body) {
      return response;
    }
    return new Response(convertOpenAiSseToClaudeSse(response.body, openaiLikeBody.model || getDefaultModel(env)), {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
      status: response.status,
    });
  }

  if (!response.ok) {
    return response;
  }

  const openaiJson: Record<string, unknown> = await response.json();
  const choices = Array.isArray(openaiJson.choices) ? openaiJson.choices : [];
  const choice: Record<string, unknown> = (choices[0] as Record<string, unknown>) || {};
  const message: Record<string, unknown> = (choice.message as Record<string, unknown>) || {};
  const contentText = String(message.content || "");

  // Build Claude content array from OpenAI response
  const claudeContent: Array<Record<string, unknown>> = [];
  if (contentText) {
    claudeContent.push({ type: "text", text: contentText });
  }
  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      const fn = tc.function || {};
      const toolName =
        String(fn.name || (typeof tc.name === "string" ? tc.name : "") || "").trim() || "unknown";
      let input: unknown;
      try {
        input = typeof fn.arguments === "string" ? JSON.parse(fn.arguments) : fn.arguments;
      } catch {
        input = fn.arguments;
      }
      claudeContent.push({
        type: "tool_use",
        id: String(tc.id || ""),
        name: toolName,
        input: input || {},
      });
    }
  }
  if (claudeContent.length === 0) {
    claudeContent.push({ type: "text", text: "" });
  }

  return Response.json({
    id: `msg_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`,
    type: "message",
    role: "assistant",
    content: claudeContent.length > 0 ? claudeContent : [{ type: "text", text: "" }],
    model: openaiLikeBody.model,
    stop_reason: Array.isArray(message?.tool_calls) && message.tool_calls.length > 0 ? "tool_use" : mapFinishReasonToClaude(String(choice.finish_reason || "end_turn")),
    usage: {
      input_tokens: Number(((openaiJson.usage ?? {}) as Record<string, unknown>).prompt_tokens || 0),
      output_tokens: Number(((openaiJson.usage ?? {}) as Record<string, unknown>).completion_tokens || 0),
    },
  });
}

function createSseTransform(model: string): TransformStream<string, string> {
  const responseId = `freebuff-${Date.now()}`;
  let buffer = "";
  let finishReason = "stop";
  let usage:
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      }
    | null = null;

  return new TransformStream<string, string>({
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
          const parsed = JSON.parse(payload) as any;
          const choice = (parsed.choices || [{}])[0] || {};
          const delta = choice.delta || {};
          if (parsed.usage) {
            usage = {
              prompt_tokens: Number(parsed.usage.prompt_tokens || 0),
              completion_tokens: Number(parsed.usage.completion_tokens || 0),
              total_tokens: Number(parsed.usage.total_tokens || 0),
            };
          }
          if (choice.finish_reason) {
            finishReason = choice.finish_reason;
          }

          const deltaObj: Record<string, unknown> = {};
          if (delta.role) deltaObj.role = delta.role;
          if (delta.content) deltaObj.content = delta.content;
          if (delta.tool_calls) deltaObj.tool_calls = delta.tool_calls;

          if (Object.keys(deltaObj).length > 0) {
            controller.enqueue(`data: ${JSON.stringify({
              id: responseId,
              object: "chat.completion.chunk",
              created: Math.floor(Date.now() / 1000),
              model,
              choices: [{ index: 0, delta: deltaObj, finish_reason: null }],
            })}\n\n`);
          }
        } catch {
          // Ignore malformed upstream chunks.
        }
      }
    },
    flush(controller) {
      if (usage) {
        controller.enqueue(`data: ${JSON.stringify({
          id: responseId,
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [],
          usage,
        })}\n\n`);
      }
      controller.enqueue(`data: ${JSON.stringify({
        id: responseId,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
        ...(usage ? { usage } : {}),
      })}\n\n`);
      controller.enqueue("data: [DONE]\n\n");
    },
  });
}

function createMetricsExtractTransform(): TransformStream<Uint8Array, Uint8Array> & {
  metricsReady: Promise<{
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }>;
} {
  let resolveMetrics: (value: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }) => void;
  const metricsReady = new Promise<{
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }>((resolve) => {
    resolveMetrics = resolve;
  });

  const decoder = new TextDecoder();
  let buffer = "";
  let latestUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null = null;

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      // Forward the chunk immediately — no backpressure delay
      controller.enqueue(chunk);

      // Extract metrics from the chunk (best-effort, non-blocking)
      try {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data: ")) continue;

          const payload = trimmed.slice(6).trim();
          if (!payload || payload === "[DONE]") continue;

          try {
            const parsed = JSON.parse(payload) as any;
            if (parsed?.usage) {
              latestUsage = {
                promptTokens: Number(parsed.usage.prompt_tokens || 0),
                completionTokens: Number(parsed.usage.completion_tokens || 0),
                totalTokens: Number(parsed.usage.total_tokens || 0),
              };
            }
          } catch {
            // Ignore malformed upstream chunks.
          }
        }
      } catch {
        // Ignore extraction errors — forwarding must not be affected.
      }
    },
    flush() {
      resolveMetrics(latestUsage || {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      });
    },
  });

  return Object.assign(transform, { metricsReady });
}


function convertOpenAiSseToClaudeSse(
  stream: ReadableStream<Uint8Array>,
  model: string,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const messageId = `msg_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
  let buffer = "";
  let started = false;
  let textBlockStarted = false;
  let textBlockIndex = -1;
  let nextContentBlockIndex = 0;
  // Reconstruct fragmented OpenAI tool_call deltas into stable Claude tool_use blocks.
  const activeToolBlocks = new Map<number, {
    blockIndex: number;
    id: string;
    name: string;
    started: boolean;
  }>();
  let inputTokens = 0;
  let outputTokens = 0;
  let finished = false;

  const emitEvent = (event: string, data: Record<string, unknown>) =>
    `event: ${event}
data: ${JSON.stringify(data)}

`;

  let controller: ReadableStreamDefaultController<Uint8Array>;

  const ensureStarted = () => {
    if (started) return;
    started = true;
    controller.enqueue(encoder.encode(emitEvent("message_start", {
      type: "message_start",
      message: {
        id: messageId,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
      },
    })));
  };

  const ensureTextBlock = () => {
    ensureStarted();
    if (textBlockStarted) return;
    textBlockStarted = true;
    textBlockIndex = nextContentBlockIndex++;
    controller.enqueue(encoder.encode(emitEvent("content_block_start", {
      type: "content_block_start",
      index: textBlockIndex,
      content_block: { type: "text", text: "" },
    })));
  };

  const closeTextBlock = () => {
    if (!textBlockStarted) return;
    textBlockStarted = false;
    controller.enqueue(encoder.encode(emitEvent("content_block_stop", {
      type: "content_block_stop",
      index: textBlockIndex,
    })));
  };

  return new ReadableStream<Uint8Array>({
    async start(ctrl) {
      controller = ctrl;
      const reader = stream.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data: ")) continue;

            const payload = trimmed.slice(6).trim();
            if (!payload || payload === "[DONE]") continue;

            try {
              const parsed = JSON.parse(payload) as any;
              const choice = (parsed.choices || [{}])[0] || {};
              const delta = choice.delta || {};

              if (parsed.usage) {
                inputTokens = Number(parsed.usage.prompt_tokens || 0);
                outputTokens = Number(parsed.usage.completion_tokens || 0);
              }

              // Handle text content
              if (typeof delta.content === "string" && delta.content.length > 0) {
                ensureTextBlock();
                controller.enqueue(encoder.encode(emitEvent("content_block_delta", {
                  type: "content_block_delta",
                  index: textBlockIndex,
                  delta: { type: "text_delta", text: delta.content },
                })));
              }

              // Handle tool_calls
              if (Array.isArray(delta.tool_calls)) {
                for (const tc of delta.tool_calls) {
                  const tcIndex = Number(tc.index ?? 0);
                  const fn = tc.function || {};
                  const existing = activeToolBlocks.get(tcIndex);
                  const mergedId = String(tc.id || existing?.id || "").trim();
                  const mergedName = String(fn.name || existing?.name || "").trim();
                  const block =
                    existing ||
                    {
                      blockIndex: nextContentBlockIndex++,
                      id: mergedId,
                      name: mergedName,
                      started: false,
                    };

                  block.id = mergedId || block.id;
                  block.name = mergedName || block.name;
                  activeToolBlocks.set(tcIndex, block);

                  // Only emit a Claude tool_use block after we know the actual tool name.
                  if (!block.started && block.id && block.name) {
                    closeTextBlock();
                    ensureStarted();
                    controller.enqueue(encoder.encode(emitEvent("content_block_start", {
                      type: "content_block_start",
                      index: block.blockIndex,
                      content_block: {
                        type: "tool_use",
                        id: block.id,
                        name: block.name,
                      },
                    })));
                    block.started = true;
                  }

                  if (block.started && typeof fn.arguments === "string" && fn.arguments.length > 0) {
                    controller.enqueue(encoder.encode(emitEvent("content_block_delta", {
                      type: "content_block_delta",
                      index: block.blockIndex,
                      delta: {
                        type: "input_json_delta",
                        partial_json: fn.arguments,
                      },
                    })));
                  }
                }
              }

              // Handle finish
              if (choice.finish_reason) {
                ensureStarted();
                // Close text block if open
                closeTextBlock();
                // Close any open tool_use blocks
                for (const [, block] of activeToolBlocks) {
                  if (block.started) {
                    controller.enqueue(encoder.encode(emitEvent("content_block_stop", {
                      type: "content_block_stop",
                      index: block.blockIndex,
                    })));
                  }
                }
                activeToolBlocks.clear();

                controller.enqueue(encoder.encode(emitEvent("message_delta", {
                  type: "message_delta",
                  delta: {
                    stop_reason: mapFinishReasonToClaude(choice.finish_reason),
                    stop_sequence: null,
                  },
                  usage: { input_tokens: inputTokens, output_tokens: outputTokens },
                })));
                controller.enqueue(encoder.encode(emitEvent("message_stop", {
                  type: "message_stop",
                })));
                finished = true;
              }
            } catch {
              // Ignore malformed upstream chunks.
            }
          }
        }
      } catch (error) {
        // Close any open content blocks before erroring
        if (textBlockStarted) closeTextBlock();
        for (const [, block] of activeToolBlocks) {
          if (block.started) {
            try {
              controller.enqueue(encoder.encode(emitEvent("content_block_stop", {
                type: "content_block_stop",
                index: block.blockIndex,
              })));
            } catch { /* best effort */ }
          }
        }
        activeToolBlocks.clear();
        controller.error(error);
        return;
      }

      // If finish_reason was already handled, the stream is complete
      if (finished) {
        controller.close();
        return;
      }

      // If nothing was ever emitted, send a minimal message
      if (!started) {
        ensureStarted();
        ensureTextBlock();
        closeTextBlock();
      } else if (textBlockStarted) {
        // Text block was started but never closed (no finish_reason received)
        closeTextBlock();
      }

      // Close any remaining tool_use blocks (shouldn't normally happen)
      if (activeToolBlocks.size > 0) {
        for (const [, block] of activeToolBlocks) {
          if (block.started) {
            controller.enqueue(encoder.encode(emitEvent("content_block_stop", {
              type: "content_block_stop",
              index: block.blockIndex,
            })));
          }
        }
        activeToolBlocks.clear();
      }

      // Emit final message_delta + message_stop if not already done
      controller.enqueue(encoder.encode(emitEvent("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
      })));
      controller.enqueue(encoder.encode(emitEvent("message_stop", {
        type: "message_stop",
      })));

      controller.close();
    },
  });
}


function mapFinishReasonToClaude(reason: string): string {
  if (reason === "length") {
    return "max_tokens";
  }
  if (reason === "tool_calls" || reason === "function_call") {
    return "tool_use";
  }
  return "end_turn";
}

async function authenticateApiRequest(
  request: Request,
  env: Env,
): Promise<AuthenticatedKey | Response> {
  const presentedKey = getPresentedClientApiKey(request);
  if (!presentedKey) {
    return Response.json(
      { error: { message: "Missing API key. Use Authorization: Bearer <key> or x-api-key." } },
      { status: 401 },
    );
  }

  const key = await findActiveApiKeyByPresentedKey(env.DB, presentedKey);
  if (!key) {
    return Response.json(
      { error: { message: "Invalid or deleted API key." } },
      { status: 401 },
    );
  }

  return { id: key.id, name: key.name };
}

function buildRequestLog(
  request: Request,
  details: {
    startedAt: number;
    model: string | null;
    stream: boolean;
    statusCode: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    errorText: string | null;
  },
  auth: AuthenticatedKey,
) {
  return {
    apiKeyId: auth.id,
    apiKeyNameSnapshot: auth.name,
    method: request.method,
    path: new URL(request.url).pathname,
    model: details.model,
    stream: details.stream,
    statusCode: details.statusCode,
    promptTokens: details.promptTokens,
    completionTokens: details.completionTokens,
    totalTokens: details.totalTokens,
    durationMs: Date.now() - details.startedAt,
    clientIp: request.headers.get("cf-connecting-ip"),
    userAgent: request.headers.get("user-agent"),
    errorText: details.errorText,
    requestAt: Date.now(),
  };
}

async function recordApiRequestSafe(
  env: Env,
  request: Request,
  auth: AuthenticatedKey,
  details: {
    startedAt: number;
    model: string | null;
    stream: boolean;
    statusCode: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    errorText: string | null;
  },
): Promise<void> {
  try {
    await recordApiRequest(env.DB, buildRequestLog(request, details, auth));
  } catch {
    // Ignore logging failure.
  }
}

async function getUpstreamChoices(env: Env, request: Request): Promise<UpstreamChoice[]> {
  const tokens = await listUsableUpstreamTokens(env);
  if (tokens.length === 0) {
    return [];
  }

  return tokens.map((token) => ({
    tokenId: token.id,
    authToken: token.plaintextToken,
  }));
}

function shouldRetryWithNextToken(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 404 || status >= 500;
}

async function safeFinishRun(
  env: Env,
  authToken: string,
  runId: string,
): Promise<void> {
  try {
    await finishRun(env, authToken, runId);
  } catch {
    // Ignore cleanup failure.
  }
}
