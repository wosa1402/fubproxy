import { renderAdminShell } from "./admin-layout";

export function renderDashboardPage(): string {
  return renderAdminShell({
    title: "总览",
    subtitle: "把总请求、总消耗、异常上游和活跃调用方放在同一工作面，首屏先给运营数据表，再给趋势。",
    activePath: "/dashboard",
    body: `
      <section class="panel">
        <div class="toolbar spread">
          <div class="muted">Production workspace</div>
          <button id="refreshBtn" type="button">刷新数据</button>
        </div>
        <div class="metric-strip" style="margin-top:8px;">
          <article class="metric"><strong>API Keys</strong><span data-stat="totalKeys">-</span></article>
          <article class="metric"><strong>Active Keys</strong><span data-stat="activeKeys">-</span></article>
          <article class="metric"><strong>24h Requests</strong><span data-stat="requests24h">-</span></article>
          <article class="metric"><strong>Total Tokens</strong><span data-stat="totalTokens">-</span></article>
        </div>
      </section>

      <section class="panel">
        <div class="ops-grid">
          <article class="card">
            <div class="table-toolbar">
              <h3>异常上游 Tokens</h3>
              <a href="/upstream-tokens" class="ghost-button button-link">打开上游管理</a>
            </div>
            <div class="table-scroll tall"><div id="upstreamExceptions"><p class="empty">正在加载...</p></div></div>
          </article>

          <article class="card">
            <div class="table-toolbar">
              <h3>API Key 总览</h3>
              <a href="/api-keys" class="ghost-button button-link">打开 API Keys</a>
            </div>
            <div class="table-scroll tall"><div id="keysSummary"><p class="empty">正在加载...</p></div></div>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="grid split">
          <article class="card">
            <h3>14 天总请求数</h3>
            <div id="totalRequestsChart"><p class="empty">正在加载...</p></div>
          </article>
          <article class="card">
            <h3>14 天总 Token 消耗</h3>
            <div id="totalTokensChart"><p class="empty">正在加载...</p></div>
          </article>
        </div>
      </section>
    `,
    script: `
      function renderBarChart(rows, valueKey, color) {
        if (!rows.length) return '<p class="empty">暂无图表数据。</p>';
        const max = Math.max(...rows.map((row) => Number(row[valueKey] || 0)), 1);
        const width = 520, height = 160, left = 24, bottom = 26, gap = 8, chartHeight = 104;
        const barWidth = Math.max(14, (width - left - 8 - gap * (rows.length - 1)) / rows.length);
        const bars = rows.map((row, index) => {
          const value = Number(row[valueKey] || 0);
          const x = left + index * (barWidth + gap);
          const h = (value / max) * chartHeight;
          const y = height - bottom - h;
          return '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + h + '" rx="3" fill="' + color + '"></rect>' +
            '<text x="' + (x + barWidth / 2) + '" y="' + (height - 8) + '" text-anchor="middle" font-size="10" fill="#667085">' + row.day.slice(5) + '</text>';
        }).join('');
        return '<svg viewBox="0 0 ' + width + ' ' + height + '">' +
          '<line x1="18" y1="' + (height - bottom) + '" x2="' + (width - 4) + '" y2="' + (height - bottom) + '" stroke="#d0d5dd" stroke-width="1"></line>' +
          bars + '</svg>';
      }

      async function loadDashboard() {
        const [overview, upstreams] = await Promise.all([
          fetchJson("/admin/api/overview"),
          fetchJson("/admin/api/upstream-tokens"),
        ]);

        document.querySelector('[data-stat="totalKeys"]').textContent = fmtInt(overview.stats.totalKeys);
        document.querySelector('[data-stat="activeKeys"]').textContent = fmtInt(overview.stats.activeKeys);
        document.querySelector('[data-stat="requests24h"]').textContent = fmtInt(overview.stats.requests24h);
        document.querySelector('[data-stat="totalTokens"]').textContent = fmtInt(overview.stats.totalTokens);

        document.getElementById("totalRequestsChart").innerHTML =
          renderBarChart(overview.dailyTotals || [], "requestCount", "#0f5bd7");
        document.getElementById("totalTokensChart").innerHTML =
          renderBarChart(overview.dailyTotals || [], "totalTokens", "#0f7a4b");

        const badTokens = (upstreams.tokens || []).filter((token) => token.lastErrorText);
        document.getElementById("upstreamExceptions").innerHTML = badTokens.length
          ? '<table class="compact-table dense-table"><thead><tr><th class="wrap">Token</th><th>状态</th><th>失败</th><th>最近使用</th><th class="wrap">最后错误</th></tr></thead><tbody>' +
            badTokens
              .sort((a, b) => (b.lastErrorAt || 0) - (a.lastErrorAt || 0))
              .map((token) => '<tr><td class="wrap"><strong>' + escapeHtml(token.name) + '</strong><br /><code class="mono-block">' + escapeHtml(token.tokenPreview) + '</code></td><td><span class="pill ' + (token.enabled ? 'warn' : 'dead') + '">' + (token.enabled ? '启用但异常' : '已禁用') + '</span></td><td>成功 ' + fmtInt(token.totalRequests) + '<br />失败 ' + fmtInt(token.totalFailures) + '</td><td>' + fmtTime(token.lastUsedAt) + '</td><td class="wrap">' + escapeHtml(token.lastErrorText || '-') + '</td></tr>').join('') +
            '</tbody></table>'
          : '<p class="empty">暂无异常上游 token。</p>';

        const hotKeys = [...(overview.keys || [])]
          .sort((a, b) => {
            const rankA = a.deletedAt ? 2 : (a.enabled ? 0 : 1);
            const rankB = b.deletedAt ? 2 : (b.enabled ? 0 : 1);
            if (rankA !== rankB) return rankA - rankB;
            return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
          })
          .slice(0, 12);
        document.getElementById("keysSummary").innerHTML = hotKeys.length
          ? '<table class="compact-table dense-table"><thead><tr><th class="wrap">API Key</th><th>状态</th><th>请求</th><th>Tokens</th><th>限额</th><th>最近使用</th></tr></thead><tbody>' +
            hotKeys.map((key) => '<tr><td class="wrap"><a href="/api-keys/' + encodeURIComponent(key.id) + '"><strong>' + escapeHtml(key.name) + '</strong></a><br /><code class="mono-block">' + escapeHtml(key.keyPrefix) + '</code></td><td><span class="pill ' + (key.deletedAt ? 'dead' : (key.enabled ? 'ok' : 'warn')) + '">' + (key.deletedAt ? '已删除' : (key.enabled ? '启用' : '禁用')) + '</span></td><td>今日 ' + fmtInt(key.todayRequests) + '<br />总计 ' + fmtInt(key.totalRequests) + '</td><td>总计 ' + fmtInt(key.totalTokens) + '<br /><span class="muted">P ' + fmtInt(key.totalPromptTokens) + ' / C ' + fmtInt(key.totalCompletionTokens) + '</span></td><td>日 ' + (key.dailyRequestLimit ? fmtInt(key.dailyRequestLimit) : '无限') + '<br />总 ' + (key.totalRequestLimit ? fmtInt(key.totalRequestLimit) : '无限') + '</td><td>' + fmtTime(key.lastUsedAt) + '</td></tr>').join('') +
            '</tbody></table>'
          : '<p class="empty">暂无 API key。</p>';
      }

      document.getElementById("refreshBtn").addEventListener("click", async () => {
        await loadDashboard();
        showBanner("总览数据已刷新");
      });

      loadDashboard().catch((error) => showBanner(error.message || String(error), "error"));
    `,
  });
}

export function renderApiKeysPage(): string {
  return renderAdminShell({
    title: "API Keys",
    subtitle: "左侧保留创建入口，右侧直接操作全量 API key 列表；复制、启停、限额和删除都在行内完成。",
    activePath: "/api-keys",
    body: `
      <section class="panel">
        <div class="ops-grid">
          <article class="card">
            <h3>新增 API Key</h3>
            <form class="stack" id="createKeyForm">
              <div class="form-grid">
                <input type="text" name="name" placeholder="显示名称" required />
                <input type="text" name="apiKey" placeholder="可选：手动指定 API key" />
              </div>
              <div class="form-grid two">
                <input type="number" name="dailyRequestLimit" min="1" placeholder="每日请求上限" />
                <input type="number" name="totalRequestLimit" min="1" placeholder="总请求上限" />
              </div>
              <select name="enabled">
                <option value="true">启用</option>
                <option value="false">禁用</option>
              </select>
              <button type="submit">创建 API Key</button>
            </form>
            <div class="toolbar" style="margin-top:8px;">
              <button id="copyCreatedKeyBtn" class="ghost-button" type="button" style="display:none;">复制新 Key</button>
            </div>
            <pre id="createdKey" class="empty"></pre>
          </article>

          <article class="card">
            <div class="table-toolbar">
              <h3>运营摘要</h3>
              <button id="reloadKeysBtn" class="ghost-button" type="button">刷新列表</button>
            </div>
            <div class="metric-strip">
              <article class="metric"><strong>Total Keys</strong><span data-key-stat="totalKeys">-</span></article>
              <article class="metric"><strong>Active Keys</strong><span data-key-stat="activeKeys">-</span></article>
              <article class="metric"><strong>24h Requests</strong><span data-key-stat="requests24h">-</span></article>
              <article class="metric"><strong>Total Tokens</strong><span data-key-stat="totalTokens">-</span></article>
            </div>
            <p class="section-note" style="margin:10px 0 0;">列表行内支持复制、启停、删除和保存限额。详情页只保留趋势图与完整日志。</p>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="table-toolbar">
          <h3>API Key 列表</h3>
          <div class="muted">优先显示状态、请求量、总 token、限额和最近使用时间。</div>
        </div>
        <div class="table-scroll tall"><div id="keysList"><p class="empty">正在加载...</p></div></div>
      </section>
    `,
    script: `
      let lastCreatedKey = "";

      async function updateKey(id, payload) {
        await fetchJson("/admin/api/keys/" + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
      }

      async function copyFullApiKey(id) {
        const data = await fetchJson("/admin/api/keys/" + encodeURIComponent(id) + "/secret");
        await navigator.clipboard.writeText(data.plaintextKey);
        showBanner("API key 已复制到剪贴板");
      }

      async function loadApiKeys() {
        const data = await fetchJson("/admin/api/overview");
        document.querySelector('[data-key-stat="totalKeys"]').textContent = fmtInt(data.stats.totalKeys);
        document.querySelector('[data-key-stat="activeKeys"]').textContent = fmtInt(data.stats.activeKeys);
        document.querySelector('[data-key-stat="requests24h"]').textContent = fmtInt(data.stats.requests24h);
        document.querySelector('[data-key-stat="totalTokens"]').textContent = fmtInt(data.stats.totalTokens);

        document.getElementById("keysList").innerHTML = data.keys.length
          ? '<table class="compact-table dense-table"><thead><tr><th class="wrap">名称</th><th>状态</th><th>请求</th><th>Tokens</th><th>限额</th><th>最近使用</th><th class="wrap">行内操作</th></tr></thead><tbody>' +
            data.keys
              .sort((a, b) => {
                const rankA = a.deletedAt ? 2 : (a.enabled ? 0 : 1);
                const rankB = b.deletedAt ? 2 : (b.enabled ? 0 : 1);
                if (rankA !== rankB) return rankA - rankB;
                return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
              })
              .map((key) => '<tr>' +
              '<td class="wrap"><strong>' + escapeHtml(key.name) + '</strong><br /><code class="mono-block">' + escapeHtml(key.keyPrefix) + '</code></td>' +
              '<td><span class="pill ' + (key.deletedAt ? 'dead' : (key.enabled ? 'ok' : 'warn')) + '">' + (key.deletedAt ? '已删除' : (key.enabled ? '启用' : '禁用')) + '</span></td>' +
              '<td>今日 ' + fmtInt(key.todayRequests) + '<br />总计 ' + fmtInt(key.totalRequests) + '</td>' +
              '<td>总计 ' + fmtInt(key.totalTokens) + '<br /><span class="muted">P ' + fmtInt(key.totalPromptTokens) + ' / C ' + fmtInt(key.totalCompletionTokens) + '</span></td>' +
              '<td>' +
                '<div class="stack-inline">' +
                  '<input data-daily-limit="' + escapeHtml(key.id) + '" type="number" min="1" value="' + (key.dailyRequestLimit ?? '') + '" placeholder="每日上限" />' +
                  '<input data-total-limit="' + escapeHtml(key.id) + '" type="number" min="1" value="' + (key.totalRequestLimit ?? '') + '" placeholder="总上限" />' +
                '</div>' +
              '</td>' +
              '<td>' + fmtTime(key.lastUsedAt) + '<br /><span class="muted">' + (key.deletedAt ? '已删除' : '更新时间 ' + fmtTime(key.updatedAt)) + '</span></td>' +
              '<td class="wrap"><div class="row-actions">' +
                (key.hasStoredSecret
                  ? '<button class="ghost-button" type="button" data-copy-key="' + escapeHtml(key.id) + '">复制 Key</button>'
                  : '<span class="muted">无明文</span>') +
                (key.deletedAt
                  ? '<span class="muted">已删除</span>'
                  : '<button class="ghost-button" type="button" data-toggle-key="' + escapeHtml(key.id) + '" data-enabled="' + (key.enabled ? 'true' : 'false') + '">' + (key.enabled ? '禁用' : '启用') + '</button>' +
                    '<button class="ghost-button" type="button" data-save-limits="' + escapeHtml(key.id) + '">保存限额</button>' +
                    '<button class="danger-button" type="button" data-delete-key="' + escapeHtml(key.id) + '">删除</button>') +
                '<a class="ghost-button button-link" href="/api-keys/' + encodeURIComponent(key.id) + '">日志</a>' +
              '</div></td>' +
            '</tr>').join('') +
            '</tbody></table>'
          : '<p class="empty">暂无 API key。</p>';

        document.querySelectorAll("[data-copy-key]").forEach((button) => {
          button.addEventListener("click", async () => {
            await copyFullApiKey(button.getAttribute("data-copy-key"));
          });
        });

        document.querySelectorAll("[data-toggle-key]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-toggle-key");
            const enabled = button.getAttribute("data-enabled") === "true";
            await updateKey(id, { enabled: !enabled });
            showBanner("API key 状态已更新");
            await loadApiKeys();
          });
        });

        document.querySelectorAll("[data-save-limits]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-save-limits");
            await updateKey(id, {
              dailyRequestLimit: parseLimitInput(document.querySelector('[data-daily-limit="' + id + '"]').value),
              totalRequestLimit: parseLimitInput(document.querySelector('[data-total-limit="' + id + '"]').value),
            });
            showBanner("API key 限额已更新");
            await loadApiKeys();
          });
        });

        document.querySelectorAll("[data-delete-key]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-delete-key");
            if (!confirm("删除后会立即失效，继续吗？")) return;
            await fetchJson("/admin/api/keys/" + encodeURIComponent(id), { method: "DELETE" });
            showBanner("API key 已删除");
            await loadApiKeys();
          });
        });
      }

      document.getElementById("createKeyForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        const body = {
          name: String(formData.get("name") || ""),
          apiKey: String(formData.get("apiKey") || ""),
          enabled: String(formData.get("enabled") || "true") === "true",
          dailyRequestLimit: parseLimitInput(formData.get("dailyRequestLimit")),
          totalRequestLimit: parseLimitInput(formData.get("totalRequestLimit")),
        };
        const data = await fetchJson("/admin/api/keys", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        lastCreatedKey = data.plaintextKey;
        document.getElementById("createdKey").textContent = "新 API key\\n" + lastCreatedKey;
        const copyBtn = document.getElementById("copyCreatedKeyBtn");
        copyBtn.style.display = "inline-flex";
        copyBtn.onclick = async () => {
          await navigator.clipboard.writeText(lastCreatedKey);
          showBanner("新 API key 已复制到剪贴板");
        };
        form.reset();
        await loadApiKeys();
        showBanner("API key 已创建");
      });

      document.getElementById("reloadKeysBtn").addEventListener("click", async () => {
        await loadApiKeys();
        showBanner("API key 列表已刷新");
      });

      loadApiKeys().catch((error) => showBanner(error.message || String(error), "error"));
    `,
  });
}

export function renderApiKeyDetailPage(keyId: string): string {
  return renderAdminShell({
    title: "API Key 详情",
    subtitle: "这里只保留趋势图和完整调用日志，基础操作请回列表页完成。",
    activePath: "/api-keys",
    body: `
      <section class="panel">
        <div class="grid split">
          <article class="card">
            <h3>Key 信息</h3>
            <div id="keyEditor"><p class="empty">正在加载...</p></div>
          </article>
          <article class="card">
            <h3>最近 14 天趋势</h3>
            <div id="charts"><p class="empty">正在加载...</p></div>
          </article>
        </div>
      </section>
      <section class="panel">
        <article class="card">
          <h3>调用记录</h3>
          <div class="table-scroll"><div id="logs"><p class="empty">正在加载...</p></div></div>
        </article>
      </section>
    `,
    script: `
      const keyId = ${JSON.stringify(keyId)};

      function renderBarChart(rows, valueKey, color, label) {
        if (!rows.length) return '<p class="empty">暂无图表数据。</p>';
        const max = Math.max(...rows.map((row) => Number(row[valueKey] || 0)), 1);
        const width = 520, height = 160, left = 24, bottom = 26, gap = 8, chartHeight = 104;
        const barWidth = Math.max(14, (width - left - 8 - gap * (rows.length - 1)) / rows.length);
        const bars = rows.map((row, index) => {
          const value = Number(row[valueKey] || 0);
          const x = left + index * (barWidth + gap);
          const h = (value / max) * chartHeight;
          const y = height - bottom - h;
          return '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + h + '" rx="3" fill="' + color + '"></rect>' +
            '<text x="' + (x + barWidth / 2) + '" y="' + (height - 8) + '" text-anchor="middle" font-size="10" fill="#667085">' + row.day.slice(5) + '</text>';
        }).join('');
        return '<div class="stack"><div class="card"><h3 style="font-size:14px;">' + label + '</h3><svg viewBox="0 0 ' + width + ' ' + height + '">' +
          '<line x1="18" y1="' + (height - bottom) + '" x2="' + (width - 4) + '" y2="' + (height - bottom) + '" stroke="#d0d5dd" stroke-width="1"></line>' +
          bars + '</svg></div></div>';
      }

      async function loadDetail() {
        const data = await fetchJson("/admin/api/keys/" + encodeURIComponent(keyId) + "/logs");
        const key = data.key;
        document.querySelector(".page-head h2").textContent = key.name;
        document.getElementById("keyEditor").innerHTML =
          '<div class="stack">' +
            '<div><strong>' + escapeHtml(key.name) + '</strong><br /><code>' + escapeHtml(key.keyPrefix) + '</code></div>' +
            '<div class="muted">状态：' + (key.deletedAt ? '已删除' : (key.enabled ? '启用' : '禁用')) + '</div>' +
            '<div class="muted">今日 ' + fmtInt(key.todayRequests) + ' 次，总计 ' + fmtInt(key.totalRequests) + ' 次</div>' +
            '<div class="muted">每日上限：' + (key.dailyRequestLimit ? fmtInt(key.dailyRequestLimit) : '无限') + '</div>' +
            '<div class="muted">总上限：' + (key.totalRequestLimit ? fmtInt(key.totalRequestLimit) : '无限') + '</div>' +
            '<div class="toolbar"><a class="ghost-button button-link" href="/api-keys">回 API Key 列表</a></div>' +
          '</div>';

        document.getElementById("charts").innerHTML =
          renderBarChart(data.dailyStats || [], "requestCount", "#0f5bd7", "最近 14 天请求数") +
          renderBarChart(data.dailyStats || [], "totalTokens", "#0f7a4b", "最近 14 天 Token 消耗");

        document.getElementById("logs").innerHTML = data.logs.length
          ? '<table class="compact-table"><thead><tr><th>时间</th><th>路径</th><th>模型</th><th>状态</th><th>Tokens</th></tr></thead><tbody>' +
            data.logs.map((log) => '<tr><td>' + fmtTime(log.requestAt) + '<br /><span class="muted">' + escapeHtml(log.clientIp || '-') + '</span></td><td><code>' + escapeHtml(log.path) + '</code><br /><span class="muted">' + escapeHtml(log.method) + ' / ' + (log.stream ? 'stream' : 'json') + '</span></td><td>' + escapeHtml(log.model || '-') + '</td><td><strong>' + escapeHtml(String(log.statusCode)) + '</strong>' + (log.errorText ? '<br /><span class="muted">' + escapeHtml(log.errorText) + '</span>' : '') + '</td><td>' + fmtInt(log.totalTokens) + '<br /><span class="muted">' + fmtInt(log.durationMs) + ' ms</span></td></tr>').join('') +
            '</tbody></table>'
          : '<p class="empty">暂无日志。</p>';
      }

      loadDetail().catch((error) => showBanner(error.message || String(error), "error"));
    `,
  });
}

export function renderUpstreamTokensPage(): string {
  return renderAdminShell({
    title: "上游 Tokens",
    subtitle: "把轮询池的可用性、优先级、最近错误和行内编辑收敛到同一个页面，避免来回跳转。",
    activePath: "/upstream-tokens",
    body: `
      <section class="panel">
        <div class="ops-grid">
          <article class="card">
            <h3>新增上游 Token</h3>
            <form id="createTokenForm" class="stack">
              <input type="text" name="name" placeholder="token 名称" required />
              <input type="text" name="token" placeholder="Freebuff auth token" required />
              <div class="form-grid two">
                <input type="number" name="priority" min="0" placeholder="优先级，越小越靠前" />
                <select name="enabled">
                  <option value="true">启用</option>
                  <option value="false">禁用</option>
                </select>
              </div>
              <button type="submit">新增 Token</button>
            </form>
          </article>

          <article class="card">
            <div class="table-toolbar">
              <h3>轮询摘要</h3>
              <button id="reloadTokensBtn" class="ghost-button" type="button">刷新列表</button>
            </div>
            <div class="metric-strip">
              <article class="metric"><strong>Total Tokens</strong><span data-token-stat="total">-</span></article>
              <article class="metric"><strong>Enabled</strong><span data-token-stat="enabled">-</span></article>
              <article class="metric"><strong>Success</strong><span data-token-stat="success">-</span></article>
              <article class="metric"><strong>Failures</strong><span data-token-stat="failures">-</span></article>
            </div>
            <p class="section-note" style="margin:10px 0 0;">系统按优先级排序后轮询启用中的 token；某个 token 在 <code>create run</code> 或 completion 失败时，会记录错误并继续尝试下一个。</p>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="table-toolbar">
          <h3>上游 Token 列表</h3>
          <div class="muted">优先查看最近错误、成功失败计数和轮询优先级。</div>
        </div>
        <div class="table-scroll tall"><div id="tokenList"><p class="empty">正在加载...</p></div></div>
      </section>
    `,
    script: `
      async function loadTokens() {
        const data = await fetchJson("/admin/api/upstream-tokens");
        const total = data.tokens.length;
        const enabled = data.tokens.filter((token) => token.enabled).length;
        const success = data.tokens.reduce((sum, token) => sum + Number(token.totalRequests || 0), 0);
        const failures = data.tokens.reduce((sum, token) => sum + Number(token.totalFailures || 0), 0);
        document.querySelector('[data-token-stat="total"]').textContent = fmtInt(total);
        document.querySelector('[data-token-stat="enabled"]').textContent = fmtInt(enabled);
        document.querySelector('[data-token-stat="success"]').textContent = fmtInt(success);
        document.querySelector('[data-token-stat="failures"]').textContent = fmtInt(failures);

        document.getElementById("tokenList").innerHTML = data.tokens.length
          ? '<table class="compact-table dense-table"><thead><tr><th class="wrap">Token</th><th>状态</th><th>优先级</th><th>调用</th><th>最近使用</th><th class="wrap">最近错误</th><th class="wrap">行内编辑</th><th class="wrap">行内操作</th></tr></thead><tbody>' +
            data.tokens
              .sort((a, b) => {
                if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
                if (a.priority !== b.priority) return a.priority - b.priority;
                return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
              })
              .map((token) => '<tr>' +
              '<td class="wrap"><strong>' + escapeHtml(token.name) + '</strong><br /><code class="mono-block">' + escapeHtml(token.tokenPreview) + '</code></td>' +
              '<td><span class="pill ' + (token.enabled ? 'ok' : 'warn') + '">' + (token.enabled ? '启用' : '禁用') + '</span></td>' +
              '<td>' + fmtInt(token.priority) + '</td>' +
              '<td>成功 ' + fmtInt(token.totalRequests) + '<br />失败 ' + fmtInt(token.totalFailures) + '</td>' +
              '<td>' + fmtTime(token.lastUsedAt) + '</td>' +
              '<td class="wrap">' + escapeHtml(token.lastErrorText || '无') + '</td>' +
              '<td class="wrap"><div class="stack-inline">' +
                '<input data-token-name="' + escapeHtml(token.id) + '" type="text" value="' + escapeHtml(token.name) + '" placeholder="名称" />' +
                '<input data-token-priority="' + escapeHtml(token.id) + '" type="number" min="0" value="' + escapeHtml(String(token.priority)) + '" placeholder="优先级" />' +
                '<input data-token-secret="' + escapeHtml(token.id) + '" type="text" placeholder="留空则不改 token 值" />' +
              '</div></td>' +
              '<td class="wrap"><div class="row-actions">' +
                '<button class="ghost-button" type="button" data-toggle-token="' + escapeHtml(token.id) + '" data-enabled="' + (token.enabled ? 'true' : 'false') + '">' + (token.enabled ? '禁用' : '启用') + '</button>' +
                '<button class="ghost-button" type="button" data-save-token="' + escapeHtml(token.id) + '">保存</button>' +
                '<button class="danger-button" type="button" data-delete-token="' + escapeHtml(token.id) + '">删除</button>' +
              '</div></td>' +
            '</tr>').join('') +
            '</tbody></table>'
          : '<p class="empty">暂无上游 token。</p>';

        document.querySelectorAll("[data-toggle-token]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-toggle-token");
            const enabled = button.getAttribute("data-enabled") === "true";
            await fetchJson("/admin/api/upstream-tokens/" + encodeURIComponent(id), {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ enabled: !enabled }),
            });
            showBanner("上游 token 状态已更新");
            await loadTokens();
          });
        });

        document.querySelectorAll("[data-save-token]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-save-token");
            await fetchJson("/admin/api/upstream-tokens/" + encodeURIComponent(id), {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                name: document.querySelector('[data-token-name="' + id + '"]').value,
                priority: parseLimitInput(document.querySelector('[data-token-priority="' + id + '"]').value),
                token: document.querySelector('[data-token-secret="' + id + '"]').value || null,
              }),
            });
            showBanner("上游 token 已更新");
            await loadTokens();
          });
        });

        document.querySelectorAll("[data-delete-token]").forEach((button) => {
          button.addEventListener("click", async () => {
            const id = button.getAttribute("data-delete-token");
            if (!confirm("删除后会立即退出轮询池，继续吗？")) return;
            await fetchJson("/admin/api/upstream-tokens/" + encodeURIComponent(id), { method: "DELETE" });
            showBanner("上游 token 已删除");
            await loadTokens();
          });
        });
      }

      document.getElementById("createTokenForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        await fetchJson("/admin/api/upstream-tokens", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: String(formData.get("name") || ""),
            token: String(formData.get("token") || ""),
            priority: parseLimitInput(formData.get("priority")),
            enabled: String(formData.get("enabled") || "true") === "true",
          }),
        });
        form.reset();
        showBanner("上游 token 已创建");
        await loadTokens();
      });

      document.getElementById("reloadTokensBtn").addEventListener("click", async () => {
        await loadTokens();
        showBanner("上游 token 列表已刷新");
      });

      loadTokens().catch((error) => showBanner(error.message || String(error), "error"));
    `,
  });
}

export function renderSettingsPage(): string {
  return renderAdminShell({
    title: "设置",
    subtitle: "管理员密码、登录授权方式和日志清理都集中在这里处理。",
    activePath: "/settings",
    body: `
      <section class="panel">
        <div class="grid split">
          <article class="card">
            <h3>修改管理员密码</h3>
            <form id="passwordForm" class="stack">
              <input type="password" name="currentPassword" placeholder="当前管理员密码" required />
              <input type="password" name="newPassword" placeholder="新管理员密码，至少 8 位" required />
              <button type="submit">更新密码</button>
            </form>
          </article>

          <article class="card">
            <h3>换号授权方式</h3>
            <p class="section-note">无需先在 CLI 里退出登录。直接调用 Freebuff 的 CLI 登录接口即可拿到新的浏览器授权链接。</p>
            <pre><code>python3 scripts/freebuff_login_and_print.py</code></pre>
            <p class="section-note">脚本会打印：login_url、auth_token、fingerprint_id、fingerprint_hash、expires_at，以及可直接用于 Pages secret 的 JSON。</p>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="grid split">
          <article class="card">
            <h3>自动清理日志</h3>
            <form id="retentionForm" class="stack">
              <input type="number" name="retentionDays" min="1" placeholder="例如 7；留空表示关闭自动清理" />
              <button type="submit">保存保留天数</button>
            </form>
            <p class="section-note">设置后，系统会在正常请求流量中自动清理 N 天前的旧日志。</p>
            <div class="muted" id="retentionStatus">正在加载当前设置...</div>
          </article>

          <article class="card">
            <h3>清理请求日志</h3>
            <form id="purgeLogsForm" class="stack">
              <input type="number" name="olderThanDays" min="1" placeholder="留空表示清空全部日志；填写 7 表示清理 7 天前日志" />
              <input type="text" name="confirm" placeholder="输入 purge 确认执行" required />
              <button type="submit" class="danger-button">执行清理</button>
            </form>
            <p class="section-note">只清理 <code>api_request_logs</code> 明细日志，不会清空 API key 累计统计。</p>
          </article>

          <article class="card">
            <h3>说明</h3>
            <p class="section-note">当前累计统计保存在 <code>api_keys</code> 表。清理明细日志后，总请求数和总 token 数不会回退。</p>
            <p class="section-note">如果你希望长期运行，建议定期手动清理旧日志，例如只保留最近 7 天或 30 天。</p>
          </article>
        </div>
      </section>
    `,
    script: `
      async function loadRetention() {
        const data = await fetchJson("/admin/api/logs/retention");
        const input = document.querySelector('#retentionForm input[name="retentionDays"]');
        const status = document.getElementById("retentionStatus");
        input.value = data.retentionDays ?? "";
        status.textContent = data.retentionDays
          ? ("当前自动清理策略：只保留最近 " + fmtInt(data.retentionDays) + " 天日志")
          : "当前自动清理策略：关闭";
      }

      document.getElementById("passwordForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        await fetchJson("/admin/api/password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            currentPassword: String(formData.get("currentPassword") || ""),
            newPassword: String(formData.get("newPassword") || ""),
          }),
        });
        form.reset();
        showBanner("管理员密码已更新");
      });

      document.getElementById("retentionForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        const raw = String(formData.get("retentionDays") || "").trim();
        const result = await fetchJson("/admin/api/logs/retention", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            retentionDays: raw ? Number(raw) : null,
          }),
        });
        await loadRetention();
        showBanner(
          result.retentionDays
            ? ("已设置自动清理：只保留最近 " + fmtInt(result.retentionDays) + " 天日志")
            : "已关闭自动清理",
        );
      });

      document.getElementById("purgeLogsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        const olderThanDaysRaw = String(formData.get("olderThanDays") || "").trim();
        const confirmValue = String(formData.get("confirm") || "").trim();

        if (!confirm("确定执行日志清理吗？这个操作不能撤销。")) return;

        const result = await fetchJson("/admin/api/logs/purge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            olderThanDays: olderThanDaysRaw ? Number(olderThanDaysRaw) : null,
            confirm: confirmValue,
          }),
        });

        form.reset();
        const actionText = result.mode === "all"
          ? "全部日志已清理"
          : ("已清理 " + String(olderThanDaysRaw) + " 天前日志");
        showBanner(actionText + "，共删除 " + fmtInt(result.deletedCount) + " 条记录");
      });

      loadRetention().catch((error) => showBanner(error.message || String(error), "error"));
    `,
  });
}
