export function renderAdminShell(options: {
  title: string;
  subtitle: string;
  activePath: string;
  body: string;
  script?: string;
}): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(options.title)} · Freebuff Proxy Admin</title>
    <style>
      :root {
        --app-bg: #e8ecf1;
        --content-bg: #f4f6f8;
        --panel: #ffffff;
        --panel-alt: #eef2f6;
        --line: #d0d7e2;
        --line-strong: #b8c2d0;
        --ink: #101828;
        --muted: #475467;
        --muted-soft: #667085;
        --sidebar-bg: #0b1220;
        --sidebar-line: #162033;
        --sidebar-ink: #f9fafb;
        --sidebar-muted: #98a2b3;
        --accent: #0f5bd7;
        --accent-soft: #d8e6ff;
        --ok: #0f7a4b;
        --ok-soft: #dcfae6;
        --warn: #b54708;
        --warn-soft: #fef0c7;
        --danger: #b42318;
        --danger-soft: #fee4e2;
        --shadow: none;
        --radius: 6px;
      }

      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: "IBM Plex Sans", "Segoe UI Variable", "Helvetica Neue", sans-serif;
        color: var(--ink);
        background: var(--app-bg);
        min-height: 100vh;
      }

      .app {
        width: min(1960px, calc(100% - 16px));
        margin: 8px auto;
        display: grid;
        grid-template-columns: 264px 1fr;
        gap: 8px;
      }

      .sidebar,
      .panel {
        border: 1px solid var(--line);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
      }

      .sidebar {
        background: var(--sidebar-bg);
        border-color: var(--sidebar-line);
        padding: 12px;
        position: sticky;
        top: 8px;
        align-self: start;
      }

      .brand {
        padding: 6px 6px 12px;
        border-bottom: 1px solid var(--sidebar-line);
        margin-bottom: 10px;
      }

      .brand strong {
        display: block;
        font-size: 11px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: #93c5fd;
        margin-bottom: 6px;
      }

      .brand h1 {
        margin: 0;
        font-size: 20px;
        line-height: 1.1;
        color: var(--sidebar-ink);
      }

      .brand p {
        margin: 8px 0 0;
        color: var(--sidebar-muted);
        line-height: 1.5;
        font-size: 12px;
      }

      nav {
        display: grid;
        gap: 4px;
      }

      .nav-link {
        display: block;
        padding: 9px 10px;
        border-radius: 4px;
        color: var(--sidebar-ink);
        text-decoration: none;
        border: 1px solid transparent;
      }

      .nav-link.active {
        background: #121c2d;
        border-color: #2d3b55;
      }

      .nav-link strong {
        display: block;
        font-size: 14px;
        font-weight: 600;
      }

      .nav-link span {
        display: block;
        margin-top: 3px;
        font-size: 12px;
        color: var(--sidebar-muted);
        line-height: 1.4;
      }

      .sidebar-footer {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--sidebar-line);
      }

      .sidebar-footer form {
        margin: 0;
      }

      button,
      .button,
      .ghost-button,
      .danger-button {
        border: 0;
        border-radius: 6px;
        padding: 8px 12px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }

      button,
      .button {
        color: #fff;
        background: var(--accent);
      }

      .ghost-button {
        color: var(--ink);
        background: #eef2f6;
        border: 1px solid var(--line);
      }

      .danger-button {
        color: var(--danger);
        background: var(--danger-soft);
        border: 1px solid #fecdca;
      }

      .content {
        display: grid;
        gap: 8px;
        min-width: 0;
      }

      .panel {
        background: var(--content-bg);
        padding: 12px;
      }

      .page-head {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        align-items: flex-start;
      }

      .page-head strong {
        display: block;
        font-size: 11px;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--muted-soft);
        margin-bottom: 6px;
      }

      .page-head h2 {
        margin: 0;
        font-size: 30px;
        line-height: 1.1;
        font-weight: 700;
      }

      .page-head p {
        margin: 6px 0 0;
        color: var(--muted);
        line-height: 1.5;
        max-width: 72ch;
        font-size: 14px;
      }

      .banner {
        display: none;
        padding: 8px 10px;
        border-radius: 4px;
        line-height: 1.5;
        border: 1px solid transparent;
        font-size: 13px;
      }

      .banner.success {
        display: block;
        background: var(--ok-soft);
        color: var(--ok);
        border-color: #a6f4c5;
      }

      .banner.error {
        display: block;
        background: var(--danger-soft);
        color: var(--danger);
        border-color: #fecdca;
      }

      .grid {
        display: grid;
        gap: 8px;
      }

      .stats {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }

      .split {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .triple {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }

      .card {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        padding: 12px;
      }

      .card h3 {
        margin: 0 0 6px;
        font-size: 15px;
        font-weight: 600;
      }

      .section-note,
      .muted {
        color: var(--muted);
      }

      .section-note {
        line-height: 1.45;
        font-size: 13px;
      }

      .stat-label {
        margin: 0 0 6px;
        font-size: 11px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--muted-soft);
      }

      .stat-value {
        margin: 0;
        font-size: 32px;
        line-height: 1;
        font-weight: 700;
      }

      .stack {
        display: grid;
        gap: 8px;
      }

      .form-grid {
        display: grid;
        gap: 6px;
      }

      .form-grid.two {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      input,
      select,
      textarea {
        width: 100%;
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 8px 10px;
        font-size: 13px;
        background: #fff;
        color: var(--ink);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
      }

      th, td {
        padding: 9px 8px;
        border-bottom: 1px solid var(--line);
        text-align: left;
        vertical-align: top;
      }

      th {
        font-size: 11px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted-soft);
        font-weight: 600;
        background: #edf1f5;
        position: sticky;
        top: 0;
        z-index: 1;
      }

      td {
        font-size: 13px;
        line-height: 1.45;
      }

      code {
        font-family: "IBM Plex Mono", "SFMono-Regular", "Cascadia Code", "Menlo", monospace;
        font-size: 12px;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 600;
      }

      .pill.ok {
        background: var(--ok-soft);
        color: var(--ok);
      }

      .pill.dead {
        background: var(--danger-soft);
        color: var(--danger);
      }

      .pill.warn {
        background: var(--warn-soft);
        color: var(--warn);
      }

      .empty {
        color: var(--muted);
        padding: 8px 0;
        font-size: 13px;
      }

      .toolbar {
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
      }

      .toolbar.spread {
        justify-content: space-between;
      }

      .row-actions {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        align-items: center;
      }

      .stack-inline {
        display: grid;
        gap: 4px;
      }

      .ops-grid {
        display: grid;
        grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
        gap: 8px;
      }

      .dense-table td,
      .dense-table th {
        white-space: nowrap;
      }

      .dense-table td.wrap,
      .dense-table th.wrap {
        white-space: normal;
      }

      .mono-block {
        display: inline-block;
        max-width: 100%;
        overflow-wrap: anywhere;
      }

      .table-toolbar {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        align-items: center;
        margin-bottom: 8px;
      }

      .table-toolbar h3 {
        margin: 0;
      }

      .subtle-panel {
        background: var(--panel-alt);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        padding: 10px;
      }

      .metric-strip {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
      }

      .metric {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 4px;
        padding: 10px;
      }

      .metric strong {
        display: block;
        font-size: 10px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--muted-soft);
        margin-bottom: 6px;
      }

      .metric span {
        display: block;
        font-size: 24px;
        font-weight: 700;
      }

      .compact-table td code {
        display: inline-block;
        max-width: 100%;
        overflow-wrap: anywhere;
      }

      .table-scroll {
        overflow-x: auto;
        max-width: 100%;
      }

      .table-scroll.tall {
        max-height: calc(100vh - 240px);
        overflow: auto;
      }

      @media (max-width: 1180px) {
        .app {
          grid-template-columns: 1fr;
        }
        .sidebar {
          position: static;
        }
        .stats,
        .split,
        .triple,
        .ops-grid,
        .metric-strip,
        .form-grid.two {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <main class="app">
      <aside class="sidebar">
        <section class="brand">
          <strong>Freebuff Proxy</strong>
          <h1>管理台</h1>
          <p>把总览、上游 token、调用方 API key 和设置拆成独立页面，避免单页继续膨胀。</p>
        </section>

        <nav>
          ${renderNavLink("/dashboard", "总览", "整体请求与资源状态", options.activePath)}
          ${renderNavLink("/api-keys", "API Keys", "调用方 key 列表、限额、启停", options.activePath)}
          ${renderNavLink("/upstream-tokens", "上游 Tokens", "Freebuff 上游 token 池与轮询", options.activePath)}
          ${renderNavLink("/settings", "设置", "管理员密码与系统配置", options.activePath)}
        </nav>

        <section class="sidebar-footer">
          <form method="post" action="/admin/logout">
            <button type="submit">退出管理台</button>
          </form>
        </section>
      </aside>

      <section class="content">
        <section class="panel">
          <div class="page-head">
            <div>
              <strong>Admin</strong>
              <h2>${escapeHtml(options.title)}</h2>
              <p>${escapeHtml(options.subtitle)}</p>
            </div>
          </div>
        </section>

        <div id="globalBanner" class="banner"></div>
        ${options.body}
      </section>
    </main>
    <script>
      function showBanner(message, type = "success") {
        const banner = document.getElementById("globalBanner");
        if (!banner) return;
        banner.className = "banner " + type;
        banner.textContent = message;
      }

      function fmtInt(value) {
        return new Intl.NumberFormat("zh-CN").format(Number(value || 0));
      }

      function fmtTime(value) {
        if (!value) return "未使用";
        return new Date(Number(value)).toLocaleString("zh-CN", { hour12: false });
      }

      function escapeHtml(value) {
        return String(value)
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;");
      }

      async function fetchJson(url, init) {
        const resp = await fetch(url, init);
        const text = await resp.text();
        const data = text ? JSON.parse(text) : null;
        if (!resp.ok) {
          throw new Error(data?.error?.message || "请求失败");
        }
        return data;
      }

      function parseLimitInput(value) {
        const trimmed = String(value || "").trim();
        if (!trimmed) return null;
        const num = Number(trimmed);
        return Number.isFinite(num) && num > 0 ? Math.floor(num) : null;
      }

      ${options.script || ""}
    </script>
  </body>
</html>`;
}

function renderNavLink(path: string, title: string, desc: string, activePath: string): string {
  const active = activePath === path;
  return `<a class="nav-link${active ? " active" : ""}" href="${path}">
    <strong>${escapeHtml(title)}</strong>
    <span>${escapeHtml(desc)}</span>
  </a>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
