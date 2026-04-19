type LoginPageOptions = {
  error?: string | null;
};

export function renderLoginPage(options: LoginPageOptions = {}): string {
  const errorBlock = options.error
    ? `<p class="login-error">${escapeHtml(options.error)}</p>`
    : "";

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Freebuff Proxy Admin</title>
    <style>
      :root {
        --bg: #f5efe2;
        --panel: rgba(255, 251, 244, 0.86);
        --ink: #1d2f28;
        --muted: #647067;
        --line: rgba(29, 47, 40, 0.14);
        --accent: #1f7a5c;
        --accent-strong: #145441;
        --danger: #9f3d2e;
        --shadow: 0 30px 80px rgba(23, 33, 29, 0.14);
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        font-family: "Avenir Next", "Segoe UI Variable", "Helvetica Neue", sans-serif;
        color: var(--ink);
        background:
          radial-gradient(circle at top left, rgba(31, 122, 92, 0.18), transparent 28%),
          radial-gradient(circle at bottom right, rgba(201, 130, 66, 0.16), transparent 30%),
          linear-gradient(160deg, #f6efe2, #ebe2d2 55%, #f3ede3);
        display: grid;
        place-items: center;
        padding: 24px;
      }
      .card {
        width: min(520px, 100%);
        background: var(--panel);
        backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.55);
        border-radius: 28px;
        box-shadow: var(--shadow);
        padding: 32px;
      }
      .eyebrow {
        font-size: 12px;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        color: var(--accent);
        margin: 0 0 12px;
      }
      h1 {
        margin: 0 0 10px;
        font-size: clamp(32px, 5vw, 46px);
        line-height: 0.95;
      }
      p {
        margin: 0 0 18px;
        color: var(--muted);
        line-height: 1.6;
      }
      form {
        display: grid;
        gap: 14px;
      }
      input {
        width: 100%;
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 14px 16px;
        font-size: 16px;
        background: rgba(255, 255, 255, 0.84);
      }
      button {
        border: 0;
        border-radius: 999px;
        padding: 14px 18px;
        font-size: 15px;
        font-weight: 700;
        color: #fff;
        background: linear-gradient(135deg, var(--accent), var(--accent-strong));
        cursor: pointer;
      }
      .login-error {
        margin: 0 0 14px;
        padding: 12px 14px;
        border-radius: 14px;
        background: rgba(159, 61, 46, 0.1);
        color: var(--danger);
      }
    </style>
  </head>
  <body>
    <section class="card">
      <p class="eyebrow">Freebuff Proxy</p>
      <h1>管理台登录</h1>
      <p>先通过管理员密码验证，再管理上游 Freebuff token、调用方 API key、限额和统计。</p>
      ${errorBlock}
      <form method="post" action="/admin/login">
        <input type="password" name="password" placeholder="管理员密码" autocomplete="current-password" required />
        <button type="submit">进入管理台</button>
      </form>
    </section>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
