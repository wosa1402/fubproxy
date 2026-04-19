export function buildCorsPreflightResponse(request: Request): Response {
  const origin = request.headers.get("origin") || "*";
  const requestedHeaders = request.headers.get("access-control-request-headers");

  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": requestedHeaders || "authorization, content-type, x-api-key, anthropic-version",
      "access-control-max-age": "86400",
      vary: "Origin, Access-Control-Request-Headers",
    },
  });
}
