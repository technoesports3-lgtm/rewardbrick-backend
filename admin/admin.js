(() => {
  const loginView = document.querySelector("#login");
  const appView = document.querySelector("#app");
  const content = document.querySelector("#content");
  const notice = document.querySelector("#notice");
  const title = document.querySelector("#page-title");
  const dialog = document.querySelector("#task-dialog");
  const taskForm = document.querySelector("#task-form");
  const bannerDialog = document.querySelector("#banner-dialog");
  const bannerForm = document.querySelector("#banner-form");
  const affiliateDialog = document.querySelector("#affiliate-dialog");
  const affiliateForm = document.querySelector("#affiliate-form");
  const socialLinkDialog = document.querySelector("#social-link-dialog");
  const socialLinkForm = document.querySelector("#social-link-form");
  const dailyTaskDialog = document.querySelector("#daily-task-dialog");
  const dailyTaskForm = document.querySelector("#daily-task-form");
  const userHistoryDialog = document.querySelector("#user-history-dialog");
  const userHistoryContent = document.querySelector("#user-history-content");
  const redeemCardDialog = document.querySelector("#redeem-card-dialog");
  const redeemCardForm = document.querySelector("#redeem-card-form");
  const state = {
    page: "overview", userPage: 1, withdrawalPage: 1, providers: [],
    dailySubmissionStatus: "pending",
  };
  const titles = {
    overview: "Overview",
    users: "Users",
    tasks: "Tasks & rewards",
    "daily-tasks": "Daily tasks",
    banners: "Posters",
    affiliate: "Affiliate posts",
    "social-links": "Social links",
    "redeem-cards": "Redeem cards",
    withdrawals: "Redemption requests",
    notifications: "Notifications",
    "app-content": "App information",
    providers: "Providers",
    audit: "Audit log",
  };
  let noticeTimer;

  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[char]);

  const number = (value) =>
    new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(value) || 0);

  const api = async (path, options = {}) => {
    const method = options.method || "GET";
    const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}) };
    if (method !== "GET" && method !== "HEAD") headers["X-Admin-Request"] = "true";
    let response;
    try {
      response = await fetch(`/admin/api${path}`, {
        ...options,
        method,
        headers: { ...headers, ...(options.headers || {}) },
        credentials: "same-origin",
      });
    } catch {
      throw new Error("Could not reach the backend. Check your connection and try again.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && path !== "/login" && path !== "/session") showLogin();
      throw new Error(data.message || `Request failed (${response.status}).`);
    }
    return data;
  };

  const notify = (message, isError = false) => {
    notice.textContent = message;
    notice.classList.toggle("error", isError);
    notice.classList.remove("hidden");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.add("hidden"), 5000);
  };

  const showLogin = () => {
    appView.classList.add("hidden");
    loginView.classList.remove("hidden");
  };

  const showApp = () => {
    loginView.classList.add("hidden");
    appView.classList.remove("hidden");
    renderPage();
  };

  const showError = (error) => {
    content.innerHTML = `<div class="panel empty">${escapeHtml(error.message || "Something went wrong.")}<p><button class="button" id="retry">Try again</button></p></div>`;
    document.querySelector("#retry")?.addEventListener("click", renderPage);
  };

  const statCard = (label, value, foot = "") => `
    <article class="stat-card"><p class="stat-label">${escapeHtml(label)}</p>
      <p class="stat-value">${escapeHtml(number(value))}</p>
      <p class="stat-foot">${escapeHtml(foot)}</p></article>`;

  async function renderOverview() {
    const { stats } = await api("/dashboard");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Business at a glance</h2><p>Live totals from your RewardBrick database.</p></div></div>
      <section class="stats-grid">
        ${statCard("Total users", stats.total_users, `${number(stats.active_users)} active accounts`)}
        ${statCard("Coins outstanding", stats.outstanding_coins, "Current combined user balances")}
        ${statCard("Pending payouts", stats.pending_withdrawals, `${number(stats.completed_withdrawals)} completed`)}
        ${statCard("Managed tasks", stats.active_managed_tasks, `${number(stats.total_managed_tasks)} total tasks`)}
        ${statCard("Lifetime coin credits", stats.lifetime_credits, "All positive ledger entries")}
        ${statCard("Lifetime coin debits", stats.lifetime_debits, "All negative ledger entries")}
      </section>
      <section class="panel"><h3>Before launch</h3>
        <p class="muted small">Set ADMIN_PANEL_PASSWORD on the backend and deploy this backend. AdMob production IDs, provider postback secrets, payment operations and Android/iOS store setup still need your own verified accounts and configuration.</p>
      </section>`;
  }

  async function renderUsers() {
    const query = new URLSearchParams({
      page: String(state.userPage),
      limit: "20",
      q: document.querySelector("#user-search")?.value || "",
      status: document.querySelector("#user-status")?.value || "all",
    });
    const data = await api(`/users?${query}`);
    content.innerHTML = `
      <div class="page-heading"><div><h2>Account management</h2><p>Search user accounts, suspend access, or record a reasoned coin adjustment.</p></div></div>
      <section class="panel">
        <div class="panel-head"><h3>${number(data.total)} accounts</h3>
          <form id="user-filters" class="toolbar">
            <input id="user-search" name="q" placeholder="Search name, email or ID" value="${escapeHtml(document.querySelector("#user-search")?.value || "")}">
            <select id="user-status" name="status">
              <option value="all">All users</option><option value="active">Active</option><option value="suspended">Suspended</option>
            </select>
            <button class="button" type="submit">Search</button>
          </form>
        </div>
        <div class="table-wrap"><table><thead><tr><th>User</th><th>Balance</th><th>Joined</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${data.users.map((user) => `
          <tr><td><strong>${escapeHtml(user.full_name || "Unnamed user")}</strong><span class="subline">${escapeHtml(user.email || user.user_id)}<br>${escapeHtml(user.user_id)}</span></td>
          <td>${number(user.wallet_balance)} coins</td><td>${escapeHtml(date(user.created_at))}</td>
          <td><span class="badge ${user.is_active ? "" : "off"}">${user.is_active ? "Active" : "Suspended"}</span></td>
          <td><div class="actions">
            <button class="button small-button" data-history="${escapeHtml(user.user_id)}">History</button>
            <button class="button small-button" data-adjust="${escapeHtml(user.user_id)}">Adjust coins</button>
            <button class="button small-button ${user.is_active ? "danger" : ""}" data-status="${escapeHtml(user.user_id)}" data-active="${!user.is_active}">${user.is_active ? "Suspend" : "Reactivate"}</button>
          </div></td></tr>`).join("") || `<tr><td colspan="5" class="empty">No matching accounts.</td></tr>`}
        </tbody></table></div>
        ${pagination(state.userPage, data.total, 20, "user-page")}</section>`;

    document.querySelector("#user-status").value =
      new URLSearchParams(query).get("status") || "all";
    document.querySelector("#user-filters").addEventListener("submit", (event) => {
      event.preventDefault();
      state.userPage = 1;
      renderUsers().catch(showError);
    });
    document.querySelectorAll("[data-status]").forEach((button) => {
      button.addEventListener("click", async () => {
        const active = button.dataset.active === "true";
        if (!confirm(`${active ? "Reactivate" : "Suspend"} this account?`)) return;
        try {
          await api(`/users/${encodeURIComponent(button.dataset.status)}/status`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: active }),
          });
          notify(`Account ${active ? "reactivated" : "suspended"}.`);
          renderUsers().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelectorAll("[data-history]").forEach((button) => {
      button.addEventListener("click", async () => {
        userHistoryContent.innerHTML = `<p class="muted">Loading user history…</p>`;
        userHistoryDialog.showModal();
        try {
          const history = await api(`/users/${encodeURIComponent(button.dataset.history)}/history`);
          const transactions = history.transactions.map((item) => `
            <tr><td>${escapeHtml(date(item.created_at))}</td>
              <td>${escapeHtml(item.transaction_type)}</td><td class="linewise">${escapeHtml(item.source || "—")}</td>
              <td>${number(item.amount)}</td><td>${number(item.balance_after)}</td></tr>`).join("");
          const submissions = history.task_submissions.map((item) => `
            <tr><td>${escapeHtml(date(item.task_day))}</td><td>${escapeHtml(item.task_title)}</td>
              <td><span class="badge ${item.status === "rejected" ? "off" : ""}">${escapeHtml(item.status)}</span></td>
              <td>${number(item.reward_coins)}</td><td>${item.proof_url ? `<a href="${escapeHtml(item.proof_url)}" target="_blank" rel="noopener noreferrer">Screenshot</a>` : "—"}</td></tr>`).join("");
          const diamonds = history.diamond_history.map((item) => `
            <tr><td>${escapeHtml(date(item.created_at))}</td><td>${escapeHtml(item.entry_type)}</td>
              <td>${number(item.amount)}</td><td>${item.source_month ? escapeHtml(date(item.source_month)) : "—"}</td></tr>`).join("");
          userHistoryContent.innerHTML = `
            <p><strong>${escapeHtml(history.user.full_name || "Unnamed user")}</strong>
              <span class="subline">${escapeHtml(history.user.email || history.user.user_id)} · ${number(history.user.wallet_balance)} coins</span></p>
            <h3>Wallet transactions</h3><div class="table-wrap"><table><thead><tr><th>When</th><th>Type</th><th>Source</th><th>Coins</th><th>Balance</th></tr></thead>
              <tbody>${transactions || `<tr><td colspan="5" class="empty">No transactions.</td></tr>`}</tbody></table></div>
            <h3>Daily task history</h3><div class="table-wrap"><table><thead><tr><th>Day</th><th>Task</th><th>Status</th><th>Coins</th><th>Proof</th></tr></thead>
              <tbody>${submissions || `<tr><td colspan="5" class="empty">No task submissions.</td></tr>`}</tbody></table></div>
            <h3>Diamond history</h3><div class="table-wrap"><table><thead><tr><th>When</th><th>Type</th><th>Diamonds</th><th>Month</th></tr></thead>
              <tbody>${diamonds || `<tr><td colspan="4" class="empty">No diamond activity.</td></tr>`}</tbody></table></div>`;
        } catch (error) {
          userHistoryContent.innerHTML = `<p class="notice error">${escapeHtml(error.message)}</p>`;
        }
      });
    });
    document.querySelectorAll("[data-adjust]").forEach((button) => {
      button.addEventListener("click", async () => {
        const rawAmount = prompt("Enter a whole number of coins (use a minus sign to remove coins):");
        if (rawAmount === null) return;
        const amount = Number(rawAmount);
        if (!Number.isSafeInteger(amount) || amount === 0) {
          notify("Enter a non-zero whole number of coins.", true);
          return;
        }
        const reason = prompt("Why are you adjusting this balance? This is saved to the audit log:");
        if (reason === null) return;
        try {
          await api(`/users/${encodeURIComponent(button.dataset.adjust)}/coins`, {
            method: "POST",
            body: JSON.stringify({ amount, reason }),
          });
          notify("Coin adjustment saved to the transaction ledger.");
          renderUsers().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelectorAll("[data-user-page]").forEach((button) => {
      button.addEventListener("click", () => {
        state.userPage = Number(button.dataset.userPage);
        renderUsers().catch(showError);
      });
    });
  }

  async function renderTasks() {
    const [data, providers, legacy] = await Promise.all([
      api("/tasks"),
      api("/providers"),
      api("/tasks/legacy"),
    ]);
    state.providers = providers.providers;
    content.innerHTML = `
      <div class="page-heading"><div><h2>Tasks &amp; rewards</h2><p>Manage manual offers here. Live AdMantum offers appear automatically; adjust their tracking and reward under Providers.</p></div>
      <button id="add-task" class="button primary">Add task</button></div>
      <section class="panel"><div class="panel-head"><h3>Admin-managed offers</h3><span class="badge">${number(data.tasks.length)} offers</span></div><div class="table-wrap"><table><thead><tr><th>Task</th><th>Provider</th><th>Open in</th><th>Reward</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${data.tasks.map((task) => `<tr>
        <td><strong>${escapeHtml(task.title)}</strong><span class="subline">${escapeHtml(task.offer_url)}</span>
          ${task.video_url ? `<span class="subline">YouTube video configured</span>` : ""}</td>
        <td>${escapeHtml(task.provider_name)}</td><td>${escapeHtml(task.open_in || "auto")}</td><td>${number(task.reward_coins)} coins</td>
        <td><span class="badge ${task.is_active ? "" : "off"}">${task.is_active ? "Active" : "Paused"}</span>${task.show_in_daily_tasks ? `<span class="subline">+ Daily tasks</span>` : ""}</td>
        <td><div class="actions"><button class="button small-button" data-edit-task="${task.id}">Edit</button><button class="button small-button danger" data-delete-task="${task.id}">Delete</button></div></td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">No managed tasks yet. Add one to display it in the app.</td></tr>`}</tbody>
      </table></div></section>
      <section class="panel"><div class="panel-head"><div><h3>Existing backend tasks</h3><p class="muted small">Legacy task rows already used by the Flutter app; at most 200 shown.</p></div></div>
      ${legacy.editable ? `<div class="table-wrap"><table><thead><tr><th>Task</th><th>Provider</th><th>Link</th><th>Fallback reward</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${legacy.tasks.map((task) => `<tr>
        <td><strong>${escapeHtml(task.title)}</strong><span class="subline">ID: ${escapeHtml(task.id)}</span></td>
        <td>${escapeHtml(task.provider || "—")}</td><td class="subline">${escapeHtml(task.offer_url || "—")}</td>
        <td>${number(task.reward_coins)} coins</td>
        <td><span class="badge ${task.is_active ? "" : "off"}">${task.is_active ? "Active" : "Paused"}</span></td>
        <td><div class="actions">
          ${task.can_toggle ? `<button class="button small-button ${task.is_active ? "danger" : ""}" data-legacy-status="${escapeHtml(task.id)}" data-active="${!task.is_active}">${task.is_active ? "Pause" : "Activate"}</button>` : ""}
          ${task.can_edit_reward ? `<button class="button small-button" data-legacy-reward="${escapeHtml(task.id)}">Set coins</button>` : ""}
        </div></td></tr>`).join("") || `<tr><td colspan="6" class="empty">No legacy tasks found.</td></tr>`}</tbody></table></div>`
        : `<p class="muted small">${escapeHtml(legacy.message || "Legacy task rows could not be edited.")}</p>`}
      </section>
      <section class="panel" id="admantum-offers-panel">
        <div class="panel-head">
          <div><h3>Live AdMantum Offers (India)</h3><p class="muted small">Load live India offers from AdMantum, set your custom Brick Coin reward (100 coins = ₹1), and publish them to users.</p></div>
          <button id="load-admantum-offers" class="button primary" type="button">Load AdMantum offers</button>
        </div>
        <div id="admantum-offers-body" class="muted small">Click "Load AdMantum offers" to fetch all available India offers.</div>
      </section>
      <section class="panel"><h3>Reward flow note</h3><p class="muted small">Configured providers credit the exact Brick Coins you set on imported offers (or your configured share on general postbacks) after a valid server-side provider postback.</p></section>`;
    document.querySelector("#load-admantum-offers").addEventListener("click", async () => {
      const btn = document.querySelector("#load-admantum-offers");
      const box = document.querySelector("#admantum-offers-body");
      btn.disabled = true;
      box.innerHTML = `<p class="muted">Loading live AdMantum offers for India…</p>`;
      try {
        const res = await api("/admantum/offers");
        if (!res.configured) {
          box.innerHTML = `<p class="notice error">${escapeHtml(res.message)}</p>`;
          return;
        }
        if (!res.offers || res.offers.length === 0) {
          box.innerHTML = `<p class="muted">${escapeHtml(res.message || "No India offers returned right now.")}</p>`;
          return;
        }
        box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Offer</th><th>AdMantum Payout</th><th>Suggested Coins</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${res.offers.map((offer, idx) => `<tr>
            <td><strong>${escapeHtml(offer.title)}</strong><span class="subline linewise">${escapeHtml(offer.description || "")}</span><span class="subline">ID: ${escapeHtml(offer.offer_id)}</span></td>
            <td>₹${escapeHtml(offer.payout_inr)} (${number(offer.gross_coins)} coins)</td>
            <td>${number(offer.suggested_coins)} Brick Coins</td>
            <td><span class="badge ${offer.already_imported ? "" : "off"}">${offer.already_imported ? "Imported" : "Not added"}</span></td>
            <td><button class="button small-button primary" data-import-admantum="${idx}">Set coins &amp; add</button></td>
          </tr>`).join("")}</tbody></table></div>`;
        box.querySelectorAll("[data-import-admantum]").forEach((impBtn) => {
          impBtn.addEventListener("click", () => {
            const offer = res.offers[Number(impBtn.dataset.importAdmantum)];
            if (!offer) return;
            openTaskDialog({
              title: offer.title,
              description: offer.description,
              provider_name: "admantum",
              offer_url: offer.offer_url,
              image_url: offer.image_url,
              reward_coins: offer.suggested_coins,
              external_offer_id: offer.offer_id,
              is_active: true,
              show_in_daily_tasks: false,
            });
          });
        });
      } catch (error) {
        box.innerHTML = `<p class="notice error">${escapeHtml(error.message)}</p>`;
      } finally {
        btn.disabled = false;
      }
    });
    document.querySelector("#add-task").addEventListener("click", () => openTaskDialog(null));
    document.querySelectorAll("[data-edit-task]").forEach((button) => {
      button.addEventListener("click", () => {
        const task = data.tasks.find((item) => item.id === Number(button.dataset.editTask));
        openTaskDialog(task);
      });
    });
    document.querySelectorAll("[data-delete-task]").forEach((button) => {
      button.addEventListener("click", async () => {
        const task = data.tasks.find((item) => item.id === Number(button.dataset.deleteTask));
        if (!task || !confirm(`Delete "${task.title}"?`)) return;
        try {
          await api(`/tasks/${task.id}`, { method: "DELETE" });
          notify("Task deleted.");
          renderTasks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelectorAll("[data-legacy-status]").forEach((button) => {
      button.addEventListener("click", async () => {
        const active = button.dataset.active === "true";
        try {
          await api(`/tasks/legacy/${encodeURIComponent(button.dataset.legacyStatus)}`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: active }),
          });
          notify(`Existing task ${active ? "activated" : "paused"}.`);
          renderTasks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelectorAll("[data-legacy-reward]").forEach((button) => {
      button.addEventListener("click", async () => {
        const rawReward = prompt("Set the display reward in whole coins:");
        if (rawReward === null) return;
        const reward = Number(rawReward);
        if (!Number.isSafeInteger(reward) || reward < 0) {
          notify("Enter a non-negative whole number of coins.", true);
          return;
        }

        try {
          await api(`/tasks/legacy/${encodeURIComponent(button.dataset.legacyReward)}`, {
            method: "PATCH",
            body: JSON.stringify({ reward_coins: reward }),
          });
          notify("Fallback reward updated.");
          renderTasks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  async function renderDailyTasks() {
    const [taskData, submissionData] = await Promise.all([
      api("/daily-tasks"),
      api(`/daily-task-submissions?status=${encodeURIComponent(state.dailySubmissionStatus)}`),
    ]);
    content.innerHTML = `
      <div class="page-heading"><div><h2>Daily tasks &amp; screenshot reviews</h2>
        <p>Set user-facing coin rewards. Approve proof before coins are credited.</p></div>
        <button id="add-daily-task" class="button primary">Add daily task</button></div>
      <section class="panel"><div class="panel-head"><h3>Daily task catalog</h3><span class="badge">${number(taskData.tasks.length)} tasks</span></div>
        <div class="table-wrap"><table><thead><tr><th>Task</th><th>Reward</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${taskData.tasks.map((task) => `<tr>
            <td><strong>${escapeHtml(task.title)}</strong><span class="subline linewise">${escapeHtml(task.description || "")}</span>
              <a class="subline" href="${escapeHtml(task.task_url)}" target="_blank" rel="noopener noreferrer">Open task link</a>
              ${task.instruction_video_url ? `<a class="subline" href="${escapeHtml(task.instruction_video_url)}" target="_blank" rel="noopener noreferrer">Instruction video</a>` : ""}
            </td><td>${number(task.reward_coins)} coins</td><td>${number(task.sort_order)}</td>
            <td><span class="badge ${task.is_active ? "" : "off"}">${task.is_active ? "Active" : "Paused"}</span></td>
            <td><div class="actions"><button class="button small-button" data-edit-daily-task="${task.id}">Edit</button><button class="button small-button danger" data-delete-daily-task="${task.id}">Delete</button></div></td>
          </tr>`).join("") || `<tr><td colspan="5" class="empty">No daily tasks yet. Add the tasks users can complete.</td></tr>`}</tbody>
        </table></div></section>
      <section class="panel"><div class="panel-head"><div><h3>Screenshot submissions</h3>
        <p class="muted small">Approved rewards are credited immediately; rejected proof can be resubmitted once per day.</p></div>
        <select id="daily-submission-status" aria-label="Submission status">
          <option value="pending">Pending</option><option value="all">All</option>
          <option value="approved">Approved</option><option value="rejected">Rejected</option>
        </select></div>
        <div class="table-wrap"><table><thead><tr><th>User</th><th>Task / day</th><th>Proof</th><th>Reward</th><th>Status</th><th>Review</th></tr></thead>
          <tbody>${submissionData.submissions.map((item) => `<tr>
            <td><strong>${escapeHtml(item.full_name || "Unnamed user")}</strong>
              <span class="subline">${escapeHtml(item.email || item.user_id)}</span>
              <span class="subline">${escapeHtml(item.user_id)}</span></td>
            <td><strong>${escapeHtml(item.task_title)}</strong><span class="subline">${escapeHtml(date(item.task_day))}</span></td>
            <td><a href="${escapeHtml(item.proof_url)}" target="_blank" rel="noopener noreferrer">View screenshot</a></td>
            <td>${number(item.reward_coins)} coins</td>
            <td><span class="badge ${item.status === "rejected" ? "off" : ""}">${escapeHtml(item.status)}</span>
              ${item.admin_note ? `<span class="subline linewise">${escapeHtml(item.admin_note)}</span>` : ""}</td>
            <td>${item.status === "pending" ? `<div class="actions">
              <button class="button small-button" data-review="${item.id}" data-review-status="approved">Approve</button>
              <button class="button small-button danger" data-review="${item.id}" data-review-status="rejected">Reject</button>
            </div>` : "—"}</td>
          </tr>`).join("") || `<tr><td colspan="6" class="empty">No submissions in this view.</td></tr>`}</tbody>
        </table></div></section>`;
    document.querySelector("#daily-submission-status").value = state.dailySubmissionStatus;
    document.querySelector("#add-daily-task").addEventListener("click", () => openDailyTaskDialog());
    document.querySelectorAll("[data-edit-daily-task]").forEach((button) => {
      button.addEventListener("click", () => {
        const task = taskData.tasks.find((item) => item.id === Number(button.dataset.editDailyTask));
        if (task) openDailyTaskDialog(task);
      });
    });
    document.querySelectorAll("[data-delete-daily-task]").forEach((button) => {
      button.addEventListener("click", async () => {
        const task = taskData.tasks.find((item) => item.id === Number(button.dataset.deleteDailyTask));
        if (!task || !confirm(`Delete daily task "${task.title}"?`)) return;
        try {
          await api(`/daily-tasks/${task.id}`, { method: "DELETE" });
          notify("Daily task deleted.");
          renderDailyTasks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelector("#daily-submission-status").addEventListener("change", (event) => {
      state.dailySubmissionStatus = event.currentTarget.value;
      renderDailyTasks().catch(showError);
    });
    document.querySelectorAll("[data-review]").forEach((button) => {
      button.addEventListener("click", async () => {
        const decision = button.dataset.reviewStatus;
        const adminNote = decision === "rejected"
          ? prompt("Reason for rejection (optional):") : "";
        if (adminNote === null) return;
        try {
          const result = await api(`/daily-task-submissions/${button.dataset.review}`, {
            method: "PATCH",
            body: JSON.stringify({ status: decision, admin_note: adminNote }),
          });
          notify(result.message);
          renderDailyTasks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  function openDailyTaskDialog(task) {
    dailyTaskForm.reset();
    dailyTaskForm.elements.id.value = task?.id || "";
    dailyTaskForm.elements.title.value = task?.title || "";
    dailyTaskForm.elements.description.value = task?.description || "";
    dailyTaskForm.elements.task_url.value = task?.task_url || "";
    dailyTaskForm.elements.instruction_video_url.value = task?.instruction_video_url || "";
    dailyTaskForm.elements.reward_coins.value = task?.reward_coins ?? 100;
    dailyTaskForm.elements.sort_order.value = task?.sort_order ?? 0;
    dailyTaskForm.elements.is_active.checked = task?.is_active ?? true;
    document.querySelector("#daily-task-dialog-title").textContent =
      task ? "Edit daily task" : "Add daily task";
    dailyTaskDialog.showModal();
  }

  async function renderWithdrawals() {
    const status = document.querySelector("#withdrawal-status")?.value || "pending";
    const query = new URLSearchParams({ page: String(state.withdrawalPage), limit: "20", status });
    const data = await api(`/withdrawals?${query}`);
    content.innerHTML = `
      <div class="page-heading"><div><h2>Gift-card redemption queue</h2><p>Review requests by user. Add the voucher code/reference when you have sent the gift card; failed requests refund coins.</p></div>
        <div class="toolbar"><select id="withdrawal-status"><option value="pending">Pending</option><option value="completed">Completed</option><option value="failed">Failed</option><option value="all">All</option></select></div>
      </div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>User</th><th>Coins</th><th>Method / destination</th><th>Requested</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${data.withdrawals.map((item) => `<tr>
        <td><strong>${escapeHtml(item.full_name || "User")}</strong><span class="subline">${escapeHtml(item.email || item.user_id)}</span></td>
        <td>${number(item.amount_coins)} coins</td>
        <td>${escapeHtml(item.card_title || (item.method === "upi" ? "UPI Withdrawal" : item.method))}<span class="subline">₹${number(item.denomination_inr || item.amount_in_rupees || Math.floor(Number(item.amount_coins || 0) / 100))} · ${number(item.amount_coins)} coins</span>${item.upi_id ? `<span class="subline">UPI: ${escapeHtml(item.upi_id)}</span>` : ""}${item.qr_code_url ? `<span class="subline"><a href="${escapeHtml(item.qr_code_url)}" target="_blank" rel="noopener"><img src="${escapeHtml(item.qr_code_url)}" alt="UPI QR" style="width:52px;height:52px;object-fit:cover;border-radius:8px;border:1px solid #cbd5e1;margin-top:4px;display:block">View QR code</a></span>` : ""}${item.voucher_reference ? `<span class="subline">Ref: ${escapeHtml(item.voucher_reference)}</span>` : ""}</td>
        <td>${escapeHtml(date(item.created_at))}</td><td><span class="badge ${item.status === "pending" ? "warn" : item.status === "failed" ? "off" : ""}">${escapeHtml(item.status)}</span></td>
        <td>${item.status === "pending" ? `<div class="actions"><button class="button small-button" data-withdrawal="${item.id}" data-next="completed">${item.redeem_card_id ? "Send voucher" : "Mark paid"}</button><button class="button small-button danger" data-withdrawal="${item.id}" data-next="failed">Fail &amp; refund</button></div>` : "—"}</td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">No withdrawal requests found.</td></tr>`}</tbody></table></div>
      ${pagination(state.withdrawalPage, data.total, 20, "withdrawal-page")}</section>`;
    document.querySelector("#withdrawal-status").value = status;
    document.querySelector("#withdrawal-status").addEventListener("change", () => {
      state.withdrawalPage = 1;
      renderWithdrawals().catch(showError);
    });
    document.querySelectorAll("[data-withdrawal]").forEach((button) => {
      button.addEventListener("click", async () => {
        const next = button.dataset.next;
      const voucherReference = next === "completed"
        ? prompt("Enter the voucher code/reference that you have sent to this user:")
        : "";
      if (next === "completed" && voucherReference === null) return;
      if (next === "completed" && voucherReference.trim().length < 4) {
        notify("Enter the voucher code/reference before completing the request.", true);
        return;
      }
      if (!confirm(next === "completed"
        ? "Confirm that this voucher has been sent to the user?"
        : "Mark this request failed and refund the coins to the user?")) return;
      try {
        await api(`/withdrawals/${button.dataset.withdrawal}`, {
          method: "PATCH",
          body: JSON.stringify({ status: next, voucher_reference: voucherReference }),
        });
        notify(next === "failed" ? "Request failed; coins were refunded." : "Voucher recorded and request completed.");
          renderWithdrawals().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
    document.querySelectorAll("[data-withdrawal-page]").forEach((button) => {
      button.addEventListener("click", () => {
        state.withdrawalPage = Number(button.dataset.withdrawalPage);
        renderWithdrawals().catch(showError);
      });
    });
  }

  async function renderProviders() {
    const { providers } = await api("/providers");
    state.providers = providers;
    content.innerHTML = `
      <div class="page-heading"><div><h2>Provider configuration</h2><p>Set callback URLs, coin rewards and provider postback secrets.</p></div></div>
      <section class="provider-grid">${providers.map((provider) => `
        <article class="provider-card"><h3>${escapeHtml(provider.provider_name.replaceAll("_", " "))}</h3>
          <form data-provider="${escapeHtml(provider.provider_name)}">
            <label>Offer / tracking base URL<input name="base_url" type="url" value="${escapeHtml(provider.base_url)}" required></label>
            <label>Gross payout basis in coins<input name="reward_coins" type="number" min="0" max="1000000" step="1" value="${provider.reward_coins == null ? "" : escapeHtml(provider.reward_coins)}" placeholder="Gross coins at 100 coins = ₹1"></label>
            <label>User share % (your profit = 100 - share)<input name="user_share_percent" type="number" min="1" max="100" step="1" value="${escapeHtml(provider.user_share_percent ?? 50)}" required></label>
            <label>New postback secret<input name="secret_key" type="password" minlength="12" autocomplete="new-password" placeholder="${provider.secret_configured ? "Secret is configured; leave blank to keep it" : "Enter the provider callback secret"}"></label>
            <p class="muted small">Current secret: ${provider.secret_configured ? "configured (hidden)" : "not configured"}</p>
            <button class="button primary" type="submit">Save provider</button>
          </form>
        </article>`).join("")}</section>
      <section class="panel"><h3>Conversion and share</h3><p class="muted small">100 coins = ₹1. Enter the gross rupee payout converted to coins; users receive 25% (rounded down), and RewardBrick retains 75%. AdMantum defaults to 400 gross coins (₹4), so a valid completion credits 100 coins (₹1) to the user. Confirm each provider's payout currency and terms before configuring it.</p></section>`;
    document.querySelectorAll("[data-provider]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        const body = {
          base_url: values.get("base_url"),
          reward_coins: values.get("reward_coins") === "" ? null : Number(values.get("reward_coins")),
          user_share_percent: Number(values.get("user_share_percent") || 50),
        };
        const secret = values.get("secret_key");
        if (secret) body.secret_key = secret;
        try {
          await api(`/providers/${encodeURIComponent(form.dataset.provider)}`, {
            method: "PUT",
            body: JSON.stringify(body),
          });
          form.elements.secret_key.value = "";
          notify("Provider settings saved. Secrets remain hidden.");
          renderProviders().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  async function renderAudit() {
    const { events } = await api("/audit-log?page=1&limit=100");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Admin audit log</h2><p>Recent account, wallet, withdrawal, task and provider changes.</p></div></div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>When</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
      <tbody>${events.map((event) => `<tr><td>${escapeHtml(date(event.created_at))}</td><td><span class="badge">${escapeHtml(event.action)}</span></td>
      <td>${escapeHtml(event.target_type)}<span class="subline">${escapeHtml(event.target_id)}</span></td>
      <td class="audit-details">${escapeHtml(JSON.stringify(event.details))}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">No admin actions recorded yet.</td></tr>`}</tbody></table></div></section>`;
  }

  async function renderAffiliatePosts() {
    const { posts } = await api("/affiliate-posts");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Affiliate marketing</h2><p>Only posts created here are shown in the app. Add real product text, imagery and tracked destination links.</p></div>
        <button class="button primary" id="add-affiliate-post">Add post</button></div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>Post</th><th>Destination</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${posts.map((post) => `<tr>
        <td><strong>${escapeHtml(post.title)}</strong><span class="subline linewise">${escapeHtml(post.message)}</span>${post.promo_code ? `<span class="subline">Code: ${escapeHtml(post.promo_code)}</span>` : ""}${post.image_url ? `<span class="subline">Image configured</span>` : ""}</td>
        <td class="audit-details">${escapeHtml(post.destination_url)}</td><td>${number(post.sort_order)}</td>
        <td><span class="badge ${post.is_active ? "" : "off"}">${post.is_active ? "Active" : "Paused"}</span></td>
        <td><div class="actions"><button class="button small-button" data-edit-affiliate="${post.id}">Edit</button><button class="button small-button danger" data-delete-affiliate="${post.id}">Delete</button></div></td>
      </tr>`).join("") || `<tr><td colspan="5" class="empty">No affiliate posts created. Add verified content to publish it to the app.</td></tr>`}</tbody></table></div></section>`;
    document.querySelector("#add-affiliate-post").addEventListener("click", () => openAffiliateDialog());
    document.querySelectorAll("[data-edit-affiliate]").forEach((button) => {
      button.addEventListener("click", () => {
        const post = posts.find((item) => item.id === Number(button.dataset.editAffiliate));
        if (post) openAffiliateDialog(post);
      });
    });
    document.querySelectorAll("[data-delete-affiliate]").forEach((button) => {
      button.addEventListener("click", async () => {
        const post = posts.find((item) => item.id === Number(button.dataset.deleteAffiliate));
        if (!post || !confirm(`Delete "${post.title}"?`)) return;
        try {
          await api(`/affiliate-posts/${post.id}`, { method: "DELETE" });
          notify("Affiliate post deleted.");
          renderAffiliatePosts().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  async function renderSocialLinks() {
    const { social_links: links } = await api("/social-links");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Follow us</h2><p>Manage social media cards shown on the app home page.</p></div>
        <button class="button primary" id="add-social-link">Add social link</button></div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>Title</th><th>Image</th><th>Destination</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${links.map((link) => `<tr>
        <td><strong>${escapeHtml(link.title)}</strong></td>
        <td>${link.image_url ? "Configured" : "Default icon"}</td>
        <td class="audit-details">${escapeHtml(link.link_url)}</td><td>${number(link.sort_order)}</td>
        <td><span class="badge ${link.is_active ? "" : "off"}">${link.is_active ? "Active" : "Paused"}</span></td>
        <td><div class="actions"><button class="button small-button" data-edit-social-link="${link.id}">Edit</button><button class="button small-button danger" data-delete-social-link="${link.id}">Delete</button></div></td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">No social links configured. Add a link to show the Follow us section on home.</td></tr>`}</tbody></table></div></section>`;
    document.querySelector("#add-social-link").addEventListener("click", () => openSocialLinkDialog());
    document.querySelectorAll("[data-edit-social-link]").forEach((button) => {
      button.addEventListener("click", () => {
        const link = links.find((item) => item.id === Number(button.dataset.editSocialLink));
        if (link) openSocialLinkDialog(link);
      });
    });
    document.querySelectorAll("[data-delete-social-link]").forEach((button) => {
      button.addEventListener("click", async () => {
        const link = links.find((item) => item.id === Number(button.dataset.deleteSocialLink));
        if (!link || !confirm(`Delete "${link.title}"?`)) return;
        try {
          await api(`/social-links/${link.id}`, { method: "DELETE" });
          notify("Social link deleted.");
          renderSocialLinks().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  function openSocialLinkDialog(link) {
    socialLinkForm.reset();
    socialLinkForm.elements.id.value = link?.id || "";
    socialLinkForm.elements.title.value = link?.title || "";
    socialLinkForm.elements.image_url.value = link?.image_url || "";
    socialLinkForm.elements.link_url.value = link?.link_url || "";
    socialLinkForm.elements.sort_order.value = link?.sort_order ?? 0;
    socialLinkForm.elements.is_active.checked = link?.is_active ?? true;
    document.querySelector("#social-link-dialog-title").textContent = link ? "Edit social link" : "Add social link";
    socialLinkDialog.showModal();
  }

  function openAffiliateDialog(post) {
    affiliateForm.reset();
    affiliateForm.elements.id.value = post?.id || "";
    affiliateForm.elements.title.value = post?.title || "";
    affiliateForm.elements.message.value = post?.message || "";
    affiliateForm.elements.promo_code.value = post?.promo_code || "";
    affiliateForm.elements.image_url.value = post?.image_url || "";
    affiliateForm.elements.destination_url.value = post?.destination_url || "";
    affiliateForm.elements.sort_order.value = post?.sort_order ?? 0;
    affiliateForm.elements.is_active.checked = post?.is_active ?? true;
    document.querySelector("#affiliate-dialog-title").textContent = post ? "Edit post" : "Add post";
    affiliateDialog.showModal();
  }

  async function renderRedeemCards() {
    const { cards } = await api("/redeem-cards");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Gift-card catalog</h2><p>Active cards are offered in the app. Conversion is 100 coins per ₹1; fulfilled vouchers are entered in the redemption queue.</p></div>
        <button class="button primary" id="add-redeem-card">Add gift card</button></div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>Provider</th><th>Value</th><th>Coins</th><th>Minimum balance</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${cards.map((card) => `<tr>
        <td><strong>${escapeHtml(card.title)}</strong>${card.image_url ? `<span class="subline">Image configured</span>` : ""}</td><td>₹${number(card.denomination_inr)}</td>
        <td>${number(card.coins_required)}</td><td>${number(card.minimum_coins)}</td>
        <td><span class="badge ${card.is_active ? "" : "off"}">${card.is_active ? "Available" : "Paused"}</span></td>
        <td>${card.is_active ? `<div class="actions"><button class="button small-button" data-edit-redeem-card="${card.id}">Edit</button><button class="button small-button danger" data-disable-redeem-card="${card.id}">Disable</button></div>` : "—"}</td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">No gift cards configured. Add only vouchers you can fulfill.</td></tr>`}</tbody></table></div></section>`;
    document.querySelector("#add-redeem-card").addEventListener("click", () => openRedeemCardDialog());
    document.querySelectorAll("[data-edit-redeem-card]").forEach((button) => {
      button.addEventListener("click", () => {
        const card = cards.find((item) => item.id === Number(button.dataset.editRedeemCard));
        if (card) openRedeemCardDialog(card);
      });
    });
    document.querySelectorAll("[data-disable-redeem-card]").forEach((button) => {
      button.addEventListener("click", async () => {
        const card = cards.find((item) => item.id === Number(button.dataset.disableRedeemCard));
        if (!card || !confirm(`Stop offering "${card.title}"? Existing requests are not changed.`)) return;
        try {
          await api(`/redeem-cards/${card.id}`, { method: "DELETE" });
          notify("Gift card disabled.");
          renderRedeemCards().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  async function renderNotifications() {
    const data = await api("/notifications");
    content.innerHTML = `
      <div class="page-heading"><div><h2>Push notifications</h2><p>Send a message to users subscribed to RewardBrick through OneSignal.</p></div></div>
      <section class="panel">
        ${data.configured ? "" : `<p class="notice error">OneSignal is not configured. Add ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY to the backend environment.</p>`}
        ${data.configured ? `<p class="muted small">Sending through OneSignal app <code>${escapeHtml(data.app_id)}</code>. This App ID must match the app configured in your OneSignal dashboard.</p>` : ""}
        <form id="notification-form" class="provider-card">
          <label>Notification title<input name="title" maxlength="80" required></label>
          <label>Message<textarea name="message" rows="4" maxlength="500" required></textarea></label>
          <label>Optional HTTPS destination<input name="target_url" type="url" placeholder="https://"></label>
          <button class="button primary" type="submit" ${data.configured ? "" : "disabled"}>Send notification</button>
        </form>
      </section>
      <section class="panel"><div class="panel-head"><h3>Recent notifications</h3></div>
        <div class="table-wrap"><table><thead><tr><th>Sent</th><th>Title</th><th>Message</th><th>Recipients</th></tr></thead>
        <tbody>${data.notifications.map((item) => `<tr><td>${escapeHtml(date(item.created_at))}</td>
          <td><strong>${escapeHtml(item.title)}</strong></td><td>${escapeHtml(item.message)}</td>
          <td>${number(item.recipients)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">No notifications have been sent.</td></tr>`}</tbody></table></div>
      </section>`;
    document.querySelector("#notification-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('button[type="submit"]');
      const body = Object.fromEntries(new FormData(form));
      submit.disabled = true;
      try {
        const result = await api("/notifications", {
          method: "POST",
          body: JSON.stringify(body),
        });
        const recipients = Number(result.recipients) || 0;
        notify(
          recipients > 0
            ? `${result.message} Recipients: ${number(recipients)}.`
            : `OneSignal accepted the message but found no subscribers for App ID ${data.app_id}. Confirm this matches the app in OneSignal and that the phone has enabled notifications for RewardBrick.`,
          recipients === 0
        );
        renderNotifications().catch(showError);
      } catch (error) {
        notify(error.message, true);
      } finally {
        submit.disabled = false;
      }
    });
  }

  async function renderAppContent() {
    const { content: items = [] } = await api("/app-content");
    const values = Object.fromEntries(items.map((item) => [item.content_key, item.content]));
    const sections = [
      ["terms", "Terms & conditions", "Published terms displayed in the app profile."],
      ["about", "About us", "Published About Us information displayed in the app profile."],
      ["support_email", "Support email", "Used by the app's Bug report action. Leave blank to disable it."],
      ["store_url", "App store URL", "HTTPS Play Store or App Store URL used by Rate us. Leave blank to disable it."],
    ];
    content.innerHTML = `
      <div class="page-heading"><div><h2>App information</h2><p>Only content entered here is shown to users; blank content stays unpublished.</p></div></div>
      <section class="provider-grid">${sections.map(([key, label, help]) => `
        <article class="provider-card"><h3>${escapeHtml(label)}</h3>
          <form data-app-content="${key}">
            <label>${escapeHtml(help)}<textarea name="content" rows="${key === "terms" || key === "about" ? "8" : "2"}" maxlength="20000">${escapeHtml(values[key] || "")}</textarea></label>
            <button class="button primary" type="submit">Save ${escapeHtml(label.toLowerCase())}</button>
          </form>
        </article>`).join("")}</section>`;
    document.querySelectorAll("[data-app-content]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          await api(`/app-content/${encodeURIComponent(form.dataset.appContent)}`, {
            method: "PUT",
            body: JSON.stringify({ content: form.elements.content.value }),
          });
          notify(`${form.dataset.appContent.replaceAll("_", " ")} saved.`);
          renderAppContent().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  function openRedeemCardDialog(card) {
    redeemCardForm.reset();
    redeemCardForm.elements.id.value = card?.id || "";
    redeemCardForm.elements.title.value = card?.title || "";
    redeemCardForm.elements.image_url.value = card?.image_url || "";
    redeemCardForm.elements.denomination_inr.value = card?.denomination_inr || "";
    redeemCardForm.elements.minimum_coins.value = card?.minimum_coins ?? 2500;
    redeemCardForm.elements.sort_order.value = card?.sort_order ?? 0;
    redeemCardForm.elements.is_active.checked = card?.is_active ?? true;
    document.querySelector("#redeem-card-dialog-title").textContent = card ? "Edit gift card" : "Add gift card";
    redeemCardDialog.showModal();
  }

  async function renderBanners() {
    const { banners } = await api("/banners");
    content.innerHTML = `
      <div class="page-heading"><div><h2>App posters</h2><p>Active posters configured here are shown in the app home carousel.</p></div>
        <button class="button primary" id="add-banner">Add poster</button></div>
      <section class="panel"><div class="table-wrap"><table><thead><tr><th>Poster</th><th>Destination</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${banners.map((banner) => `<tr>
        <td>${banner.image_url ? `<a href="${escapeHtml(banner.image_url)}" target="_blank" rel="noopener noreferrer">View poster image</a>` : "No image"}</td>
        <td>${banner.target_url ? `<span class="subline">${escapeHtml(banner.target_url)}</span>` : "—"}</td>
        <td>${number(banner.sort_order)}</td>
        <td><span class="badge ${banner.is_active ? "" : "off"}">${banner.is_active ? "Active" : "Paused"}</span></td>
        <td><div class="actions"><button class="button small-button" data-edit-banner="${banner.id}">Edit</button><button class="button small-button danger" data-delete-banner="${banner.id}">Delete</button></div></td>
      </tr>`).join("") || `<tr><td colspan="5" class="empty">No posters created. Add approved poster content here.</td></tr>`}</tbody></table></div></section>`;
    document.querySelector("#add-banner").addEventListener("click", () => openBannerDialog());
    document.querySelectorAll("[data-edit-banner]").forEach((button) => {
      button.addEventListener("click", () => {
        const banner = banners.find((item) => item.id === Number(button.dataset.editBanner));
        if (banner) openBannerDialog(banner);
      });
    });
    document.querySelectorAll("[data-delete-banner]").forEach((button) => {
      button.addEventListener("click", async () => {
        const banner = banners.find((item) => item.id === Number(button.dataset.deleteBanner));
        if (!banner || !confirm(`Delete "${banner.title}" from the dashboard?`)) return;
        try {
          await api(`/banners/${banner.id}`, { method: "DELETE" });
          notify("Dashboard card deleted.");
          renderBanners().catch(showError);
        } catch (error) { notify(error.message, true); }
      });
    });
  }

  function openBannerDialog(banner) {
    bannerForm.reset();
    bannerForm.elements.id.value = banner?.id || "";
    bannerForm.elements.sort_order.value = banner?.sort_order ?? 0;
    bannerForm.elements.is_active.checked = banner?.is_active ?? true;
    bannerForm.elements.image_url.value = banner?.image_url || "";
    bannerForm.elements.target_url.value = banner?.target_url || "";
    document.querySelector("#banner-dialog-title").textContent = banner ? "Edit poster" : "Add poster";
    bannerDialog.showModal();
  }

  function pagination(page, total, pageSize, attribute) {
    if (total === undefined) {
      return `<div class="pagination"><button class="button small-button" data-${attribute}="${page + 1}">Next page</button></div>`;
    }
    const pages = Math.max(1, Math.ceil(total / pageSize));
    return `<div class="pagination"><span>Page ${page} of ${pages}</span>
      <button class="button small-button" data-${attribute}="${page - 1}" ${page <= 1 ? "disabled" : ""}>Previous</button>
      <button class="button small-button" data-${attribute}="${page + 1}" ${page >= pages ? "disabled" : ""}>Next</button></div>`;
  }

  function date(value) {
    if (!value) return "—";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
  }

  function openTaskDialog(task) {
    taskForm.reset();
    const providerSelect = taskForm.elements.provider_name;
    providerSelect.innerHTML = state.providers.map((provider) =>
      `<option value="${escapeHtml(provider.provider_name)}">${escapeHtml(provider.provider_name.replaceAll("_", " "))}</option>`
    ).join("");
    taskForm.elements.id.value = task?.id || "";
    taskForm.elements.external_offer_id.value = task?.external_offer_id || "";
    taskForm.elements.title.value = task?.title || "";
    taskForm.elements.description.value = task?.description || "";
    taskForm.elements.provider_name.value = task?.provider_name || state.providers[0]?.provider_name || "";
    taskForm.elements.offer_url.value = task?.offer_url || "";
    taskForm.elements.image_url.value = task?.image_url || "";
    taskForm.elements.video_url.value = task?.video_url || "";
    taskForm.elements.open_in.value = task?.open_in || "auto";
    taskForm.elements.reward_coins.value = task?.reward_coins ?? 0;
    taskForm.elements.is_active.checked = task?.is_active ?? true;
    taskForm.elements.show_in_daily_tasks.checked = task?.show_in_daily_tasks ?? false;
    document.querySelector("#task-dialog-title").textContent = task ? "Edit task" : "Add task";
    dialog.showModal();
  }

  async function renderPage() {
    title.textContent = titles[state.page];
    document.querySelectorAll(".nav-link").forEach((link) =>
      link.classList.toggle("active", link.dataset.page === state.page)
    );
    const renderers = {
      overview: renderOverview,
      users: renderUsers,
      tasks: renderTasks,
      "daily-tasks": renderDailyTasks,
      banners: renderBanners,
      affiliate: renderAffiliatePosts,
      "social-links": renderSocialLinks,
      "redeem-cards": renderRedeemCards,
      withdrawals: renderWithdrawals,
      notifications: renderNotifications,
      "app-content": renderAppContent,
      providers: renderProviders,
      audit: renderAudit,
    };
    try { await renderers[state.page](); } catch (error) { showError(error); }
  }

  document.querySelector("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorLabel = document.querySelector("#login-error");
    const password = document.querySelector("#admin-password").value;
    errorLabel.textContent = "";
    try {
      await api("/login", { method: "POST", body: JSON.stringify({ password }) });
      document.querySelector("#admin-password").value = "";
      showApp();
    } catch (error) { errorLabel.textContent = error.message; }
  });

  document.querySelector("#logout").addEventListener("click", async () => {
    try {
      await api("/logout", { method: "POST", body: "{}" });
    } catch (error) {
      notify(error.message, true);
    }
    showLogin();
  });

  document.querySelector("#navigation").addEventListener("click", (event) => {
    const link = event.target.closest("[data-page]");
    if (!link) return;
    state.page = link.dataset.page;
    renderPage();
  });

  document.querySelectorAll("[data-close-dialog]").forEach((button) =>
    button.addEventListener("click", () => dialog.close())
  );
  document.querySelectorAll("[data-close-banner-dialog]").forEach((button) =>
    button.addEventListener("click", () => bannerDialog.close())
  );
  document.querySelectorAll("[data-close-affiliate-dialog]").forEach((button) =>
    button.addEventListener("click", () => affiliateDialog.close())
  );
  document.querySelectorAll("[data-close-social-link-dialog]").forEach((button) =>
    button.addEventListener("click", () => socialLinkDialog.close())
  );
  document.querySelectorAll("[data-close-redeem-card-dialog]").forEach((button) =>
    button.addEventListener("click", () => redeemCardDialog.close())
  );
  document.querySelectorAll("[data-close-daily-task-dialog]").forEach((button) =>
    button.addEventListener("click", () => dailyTaskDialog.close())
  );
  document.querySelectorAll("[data-close-user-history]").forEach((button) =>
    button.addEventListener("click", () => userHistoryDialog.close())
  );
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const input = event.target.closest("[data-cloudinary-upload]");
    if (input && !input.disabled) input.value = "";
  });
  document.addEventListener("change", async (event) => {
    const input = event.target.closest("[data-cloudinary-upload]");
    const file = input?.files?.[0];
    if (!input || !file) return;
    const status = input.parentElement.querySelector(".upload-status");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      if (status) {
        status.textContent = "Choose a PNG, JPEG or WebP image smaller than 10 MB.";
        status.classList.add("error-text");
      }
      notify("Choose a PNG, JPEG or WebP image smaller than 10 MB.", true);
      return;
    }

    input.disabled = true;
    if (status) {
      status.textContent = `Uploading ${file.name}…`;
      status.classList.remove("error-text");
      status.classList.add("uploading");
    }
    const submitButton = input.form.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    try {
      let response;
      try {
        response = await fetch("/admin/api/cloudinary/upload", {
          method: "POST",
          headers: {
            "Content-Type": file.type,
            "X-Admin-Request": "true",
          },
          credentials: "same-origin",
          body: file,
        });
      } catch {
        throw new Error("Could not reach the RewardBrick backend. Check your connection and try again.");
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.secure_url !== "string") {
        throw new Error(result.message || `Image upload failed (${response.status}).`);
      }
      const urlField = input.form.elements[input.dataset.cloudinaryTarget];
      if (!urlField) throw new Error("The image URL field was not found.");
      urlField.value = result.secure_url;
      urlField.dispatchEvent(new Event("input", { bubbles: true }));
      if (status) {
        status.textContent = `${file.name} uploaded successfully. Save the form to publish it.`;
        status.classList.remove("uploading", "error-text");
        status.classList.add("success-text");
      }
      notify("Image uploaded. Save the form to publish it.");
    } catch (error) {
      if (status) {
        status.textContent = error.message || "Image upload failed. Try again.";
        status.classList.remove("uploading", "success-text");
        status.classList.add("error-text");
      }
      notify(error.message, true);
    } finally {
      input.disabled = false;
      if (submitButton) submitButton.disabled = false;
    }
  });
  bannerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(bannerForm);
    const id = bannerForm.elements.id.value;
    const body = {
      image_url: values.get("image_url"),
      target_url: values.get("target_url"),
      sort_order: Number(values.get("sort_order")),
      is_active: bannerForm.elements.is_active.checked,
    };
    try {
      await api(id ? `/banners/${id}` : "/banners", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      bannerDialog.close();
      notify("Poster saved.");
      renderBanners().catch(showError);
    } catch (error) { notify(error.message, true); }
  });
  affiliateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(affiliateForm);
    const id = affiliateForm.elements.id.value;
    const body = {
      title: values.get("title"),
      message: values.get("message"),
      promo_code: values.get("promo_code"),
      image_url: values.get("image_url"),
      destination_url: values.get("destination_url"),
      sort_order: Number(values.get("sort_order")),
      is_active: affiliateForm.elements.is_active.checked,
    };
    try {
      await api(id ? `/affiliate-posts/${id}` : "/affiliate-posts", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      affiliateDialog.close();
      notify("Affiliate post saved.");
      renderAffiliatePosts().catch(showError);
    } catch (error) { notify(error.message, true); }
  });
  socialLinkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(socialLinkForm);
    const id = socialLinkForm.elements.id.value;
    const body = {
      title: values.get("title"),
      image_url: values.get("image_url"),
      link_url: values.get("link_url"),
      sort_order: Number(values.get("sort_order")),
      is_active: socialLinkForm.elements.is_active.checked,
    };
    try {
      await api(id ? `/social-links/${id}` : "/social-links", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      socialLinkDialog.close();
      notify("Social link saved.");
      renderSocialLinks().catch(showError);
    } catch (error) { notify(error.message, true); }
  });
  redeemCardForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(redeemCardForm);
    const id = redeemCardForm.elements.id.value;
    const body = {
      title: values.get("title"),
      image_url: values.get("image_url"),
      denomination_inr: Number(values.get("denomination_inr")),
      minimum_coins: Number(values.get("minimum_coins")),
      sort_order: Number(values.get("sort_order")),
      is_active: redeemCardForm.elements.is_active.checked,
    };
    try {
      await api(id ? `/redeem-cards/${id}` : "/redeem-cards", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      redeemCardDialog.close();
      notify("Gift card saved.");
      renderRedeemCards().catch(showError);
    } catch (error) { notify(error.message, true); }
  });
  taskForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(taskForm);
    const body = {
      title: values.get("title"),
      description: values.get("description"),
      provider_name: values.get("provider_name"),
      offer_url: values.get("offer_url"),
      image_url: values.get("image_url"),
      video_url: values.get("video_url"),
      open_in: values.get("open_in"),
      reward_coins: Number(values.get("reward_coins")),
      is_active: taskForm.elements.is_active.checked,
      show_in_daily_tasks: taskForm.elements.show_in_daily_tasks.checked,
      external_offer_id: values.get("external_offer_id") || "",
    };
    const id = taskForm.elements.id.value;
    try {
      await api(id ? `/tasks/${id}` : "/tasks", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      dialog.close();
      notify("Task saved. Verify the offer and postback before promoting it.");
      state.page = "tasks";
      renderPage();
    } catch (error) { notify(error.message, true); }
  });
  dailyTaskForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(dailyTaskForm);
    const body = {
      title: values.get("title"),
      description: values.get("description"),
      task_url: values.get("task_url"),
      instruction_video_url: values.get("instruction_video_url"),
      reward_coins: Number(values.get("reward_coins")),
      sort_order: Number(values.get("sort_order")),
      is_active: dailyTaskForm.elements.is_active.checked,
    };
    const id = dailyTaskForm.elements.id.value;
    try {
      await api(id ? `/daily-tasks/${id}` : "/daily-tasks", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      dailyTaskDialog.close();
      notify("Daily task saved.");
      state.page = "daily-tasks";
      renderPage();
    } catch (error) { notify(error.message, true); }
  });

  api("/session").then(showApp).catch(showLogin);
})();
