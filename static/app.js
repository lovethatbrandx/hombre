const App = {
  state: {
    activeTab: 'overview',
    workspace: null,
    workspaces: [],
    peers: [],
    sessions: [],
    sessionPage: 1,
    sessionPageSize: 50,
    conclusionPage: 1,
    conclusionPageSize: 25,
    user: null,
    supabaseConfigured: false,
  },

  async init() {
    this.bindNav();
    this.bindEventDelegation();
    this.bindWorkspaceSelect();
    await this.checkSupabaseAuth();
    await this.loadWorkspaces();
    this.initSyncIndicator();
    await this.loadPeersAndSessions();
    this.renderTab('overview');
  },

  bindNav() {
    document.querySelectorAll('.nav-item[data-tab]').forEach(el => {
      const activate = () => {
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        el.classList.add('active');
        this.state.activeTab = el.dataset.tab;
        this.renderTab(el.dataset.tab);
      };
      el.addEventListener('click', activate);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
    });
  },

  bindEventDelegation() {
    document.getElementById('main-content').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      if (action === 'toggle-card') PeersTab.toggleCard(id);
      else if (action === 'toggle-messages') SessionsTab.toggleMessages(id);
      else if (action === 'toggle-summary') SessionsTab.toggleSummary(id);
      else if (action === 'search-conclusions') ConclusionsTab.search();
      else if (action === 'load-messages') MessagesTab.load();
      else if (action === 'send-chat') ChatTab.send();
      else if (action === 'load-more-messages') MessagesTab.loadMore();
      else if (action === 'delete-conclusion') ConclusionsTab.deleteItem(id, btn);
      else if (action === 'delete-message') MessagesTab.deleteItem(id, btn);
      else if (action === 'delete-peer') PeersTab.deletePeer(id, btn);
      else if (action === 'compare-peers') PeersTab.openCompare();
      else if (action === 'sessions-page-goto') { const p = parseInt(btn.dataset.page, 10); if (!isNaN(p)) SessionsTab.goToPage(p); }
      else if (action === 'conclusions-page-goto') { const p = parseInt(btn.dataset.page, 10); if (!isNaN(p)) ConclusionsTab.goToPage(p); }
      else if (action === 'view-dream') DreamsTab.viewDetail(id);
      else if (action === 'dreams-page-goto') { const p = parseInt(btn.dataset.page, 10); if (!isNaN(p)) DreamsTab.goToPage(p); }
      else if (action === 'back-to-dreams') DreamsTab.backToList();
      else if (action === 'view-trash') ConclusionsTab.viewTrash();
      else if (action === 'restore-conclusion') ConclusionsTab.restoreItem(id);
      else if (action === 'permanent-delete-conclusion') ConclusionsTab.permanentDeleteItem(id);
      else if (action === 'sync-trigger') SettingsTab.triggerSync();
      else if (action === 'sync-refresh') SettingsTab.refreshSyncStatus();
      else if (action === 'log-start') HonchoLogs.start();
      else if (action === 'log-stop') HonchoLogs.stop();
      else if (action === 'log-clear') HonchoLogs.clear();
    });

    document.getElementById('modal-root').addEventListener('click', (e) => {
      const overlay = e.target.closest('.modal-overlay');
      if (e.target === overlay) { Modal.close(); return; }
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      if (action === 'restore-conclusion') ConclusionsTab.restoreItem(id);
      else if (action === 'permanent-delete-conclusion') ConclusionsTab.permanentDeleteItem(id);
    });

    document.querySelector('.sidebar-footer').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'show-login') App.showLogin();
      else if (action === 'logout') App.logout();
    });
  },

  bindWorkspaceSelect() {
    const select = document.getElementById('workspace-select');
    select.addEventListener('change', async () => {
      const wsId = select.value;
      this.state.workspace = this.state.workspaces.find(w => w.id === wsId) || null;
      if (this.state.workspace) {
        localStorage.setItem('hombre_workspace', wsId);
        this.state.sessionPage = 1;
        this.state.conclusionPage = 1;
        await this.loadPeersAndSessions();
        this.renderTab(this.state.activeTab);
        this.refreshSyncIndicator();
      }
    });

    document.querySelector('[data-action="create-workspace"]').addEventListener('click', () => {
      const label = document.createElement('label');
      label.textContent = 'Workspace ID';
      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'modal-input';
      input.className = 'input mt-2';
      input.placeholder = 'e.g. my-workspace';
      Modal.show('Create Workspace', [label, input], async () => {
        const id = document.getElementById('modal-input').value.trim();
        if (!id) return;
        await App.api('workspaces', { body: { id } });
        Modal.close();
        await App.loadWorkspaces();
        App.renderWorkspaceSelect();
        App.renderTab(App.state.activeTab);
      });
    });
  },

  async checkHealth() {
    // Health status is now displayed by the sidebar sync indicator
  },

  async checkSupabaseAuth() {
    try {
      const r = await fetch('/api/auth/status');
      if (!r.ok) {
        this.state.supabaseConfigured = false;
        this.state.user = null;
      } else {
        const d = await r.json();
        this.state.supabaseConfigured = d.configured || false;
        this.state.user = d.user || null;
      }
    } catch {
      this.state.supabaseConfigured = false;
      this.state.user = null;
    }
    this.updateAuthUI();
  },

  async loadWorkspaces() {
    try {
      const r = await fetch('/api/workspaces/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (!r.ok) {
        let msg = `API error: ${r.status}`;
        try { const e = await r.json(); msg = e.detail || e.error || msg; } catch {}
        throw new Error(msg);
      }
      const d = await r.json();
      this.state.workspaces = d.items || [];
      const savedWs = localStorage.getItem('hombre_workspace');
      if (savedWs && this.state.workspaces.find(w => w.id === savedWs)) {
        this.state.workspace = this.state.workspaces.find(w => w.id === savedWs);
      } else if (this.state.workspaces.length > 0) {
        this.state.workspace = this.state.workspaces[0];
      }
    } catch (err) {
      if (this.isRateLimited(err)) {
        this.toast('Rate limited — try again in a moment', 'warning');
      } else {
        this.state.workspaces = [];
      }
    }
    this.renderWorkspaceSelect();
  },

  renderWorkspaceSelect() {
    const select = document.getElementById('workspace-select');
    const wsId = this.state.workspace?.id || '';
    select.innerHTML = this.state.workspaces.length === 0
      ? '<option value="">No workspaces</option>'
      : this.state.workspaces.map(w => `<option value="${this.escapeHtml(w.id)}" ${w.id === wsId ? 'selected' : ''}>${this.escapeHtml(w.id)}</option>`).join('');
  },

  async loadPeersAndSessions() {
    const ws = this.state.workspace;
    if (!ws) return;
    try {
      const [peers, sessions] = await Promise.all([
        this.api(`workspaces/${ws.id}/peers/list`, { body: {} }),
        this.api(`workspaces/${ws.id}/sessions/list/all`, { body: {} }),
      ]);
      this.state.peers = peers.items || [];
      this.state.sessions = sessions.sessions || [];
    } catch (err) {
      if (this.isRateLimited(err)) {
        this.toast('Rate limited — try again in a moment', 'warning');
      } else {
        this.state.peers = [];
        this.state.sessions = [];
      }
    }
  },

  renderTab(tab) {
    // Clean up Honcho log stream when re-rendering (DOM will be cleared)
    HonchoLogs.stop();
    const main = document.getElementById('main-content');
    main.innerHTML = '';
    switch (tab) {
      case 'overview': OverviewTab.render(main); break;
      case 'peers': PeersTab.render(main); break;
      case 'sessions': SessionsTab.render(main); break;
      case 'chat': ChatTab.render(main); break;
      case 'conclusions': ConclusionsTab.render(main); break;
      case 'dreams': DreamsTab.render(main); break;
      case 'messages': MessagesTab.render(main); break;
      case 'settings': SettingsTab.render(main); break;
      case 'logs': LogsTab.render(main); break;
    }
  },

  async api(path, opts = {}) {
    const method = opts.method || 'POST';
    const fetchOpts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      // Bypass the HTTP cache for every request so polls always see fresh
      // data. Safe to set unconditionally — `no-store` is a no-op for
      // non-cacheable methods/responses (e.g. POST).
      cache: 'no-store',
    };
    const token = localStorage.getItem('hombre_auth_token');
    if (token) {
      fetchOpts.headers['Authorization'] = `Bearer ${token}`;
    }
    if (opts.body !== undefined && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      fetchOpts.body = JSON.stringify(opts.body);
    }
    const r = await fetch(`/api/${path}`, fetchOpts);
    if (!r.ok) {
      let msg = `API error: ${r.status}`;
      try { const e = await r.json(); msg = e.detail || e.error || msg; } catch {}
      throw new Error(msg);
    }
    return r.json();
  },

  /* ─── Auth Methods ─── */
  showLogin() {
    if (!this.state.supabaseConfigured) {
      this.toast('Supabase auth is not configured', 'warning');
      return;
    }

    const emailLabel = document.createElement('label');
    emailLabel.textContent = 'Email';
    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.id = 'modal-email';
    emailInput.className = 'input mt-2';
    emailInput.placeholder = 'you@example.com';

    const passLabel = document.createElement('label');
    passLabel.className = 'mt-3';
    passLabel.textContent = 'Password';
    const passInput = document.createElement('input');
    passInput.type = 'password';
    passInput.id = 'modal-password';
    passInput.className = 'input mt-2';
    passInput.placeholder = 'Your password';

    const divider = document.createElement('div');
    divider.className = 'mt-3 mb-2';
    divider.style.cssText = 'display:flex;align-items:center;gap:8px;color:var(--text-dim);font-size:11px';
    divider.innerHTML = '<span style="flex:1;border-top:1px solid var(--border)"></span><span>or</span><span style="flex:1;border-top:1px solid var(--border)"></span>';

    const magicBtn = document.createElement('button');
    magicBtn.className = 'btn btn-ghost w-full mt-2';
    magicBtn.textContent = 'Send Magic Link';
    magicBtn.addEventListener('click', () => this.sendMagicLink());

    Modal.show('Sign In', [emailLabel, emailInput, passLabel, passInput, divider, magicBtn], () => this.loginWithEmail());
  },

  async loginWithEmail() {
    const email = document.getElementById('modal-email')?.value.trim();
    const password = document.getElementById('modal-password')?.value;
    if (!email || !password) {
      this.toast('Email and password are required', 'warning');
      return;
    }

    try {
      const data = await this.api('auth/login', { body: { email, password } });
      if (data.token) {
        localStorage.setItem('hombre_auth_token', data.token);
      }
      this.state.user = data.user || { email };
      this.updateAuthUI();
      Modal.close();
      this.toast('Signed in successfully', 'success');
    } catch (e) {
      this.toast(`Login failed: ${e.message}`, 'error');
    }
  },

  async sendMagicLink() {
    const email = document.getElementById('modal-email')?.value.trim();
    if (!email) {
      this.toast('Enter your email first', 'warning');
      return;
    }

    try {
      await this.api('auth/magic-link', { body: { email } });
      this.toast('Magic link sent! Check your inbox.', 'success');
    } catch (e) {
      this.toast(`Failed to send magic link: ${e.message}`, 'error');
    }
  },

  async logout() {
    try {
      await this.api('auth/logout', { body: {} });
    } catch {}
    localStorage.removeItem('hombre_auth_token');
    this.state.user = null;
    this.updateAuthUI();
    this.toast('Signed out', 'info');
  },

  updateAuthUI() {
    const container = document.getElementById('auth-section');
    if (!container) return;

    if (!this.state.supabaseConfigured || !this.state.user) {
      container.innerHTML = '';
      container.classList.add('hidden');
      return;
    }

    container.classList.remove('hidden');

    const email = this.state.user.email || 'user';
    const initials = email.charAt(0).toUpperCase();
    const isBasicAuth = !this.state.supabaseConfigured && (this.state.basicAuthUser || false);
    
    container.innerHTML = `
      <div class="auth-user">
        <div class="auth-avatar">${this.escapeHtml(initials)}</div>
        <span class="auth-name">${this.escapeHtml(email)}</span>
      </div>
      <div class="text-xs text-muted mb-2" style="text-align:center">
        ${isBasicAuth ? 'Basic Auth — close browser to fully log out' : 'Supabase Auth'}
      </div>
      <button class="btn btn-ghost btn-sm w-full" data-action="logout">${isBasicAuth ? 'Clear Session' : 'Sign Out'}</button>
    `;
  },

  formatDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  },

  formatDateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  },

  escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  },

  escapeAttr(s) {
    return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  },

  /* ─── Shared Pagination Helper ─── */
  renderPaginationControls(currentPage, totalPages, totalItems, tabName, label) {
    if (totalPages <= 1) return '';
    label = label || tabName;
    const prevDisabled = currentPage <= 1;
    const nextDisabled = currentPage >= totalPages;

    // Calculate page number window (max 5, centered on currentPage)
    const maxVisible = 5;
    const half = Math.floor(maxVisible / 2);
    let start = Math.max(1, currentPage - half);
    let end = Math.min(totalPages, start + maxVisible - 1);
    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    // Exclude page 1 and last page from number buttons (covered by « / »)
    // unless they are the current page
    const pages = [];
    for (let p = start; p <= end; p++) {
      if (p === 1 && currentPage !== 1) continue;
      if (p === totalPages && currentPage !== totalPages) continue;
      pages.push(p);
    }

    let html = '<div class="pagination-controls">';
    // « first page
    html += `<button class="btn btn-ghost btn-sm" data-action="${tabName}-page-goto" data-page="1" ${prevDisabled ? 'disabled' : ''} aria-label="First page">\u00AB</button>`;
    // ‹ previous
    html += `<button class="btn btn-ghost btn-sm" data-action="${tabName}-page-goto" data-page="${currentPage - 1}" ${prevDisabled ? 'disabled' : ''} aria-label="Previous page">\u2039</button>`;
    // page numbers
    for (const p of pages) {
      html += `<button class="page-btn${p === currentPage ? ' active' : ''}" data-action="${tabName}-page-goto" data-page="${p}">${p}</button>`;
    }
    // › next
    html += `<button class="btn btn-ghost btn-sm" data-action="${tabName}-page-goto" data-page="${currentPage + 1}" ${nextDisabled ? 'disabled' : ''} aria-label="Next page">\u203A</button>`;
    // » last page
    html += `<button class="btn btn-ghost btn-sm" data-action="${tabName}-page-goto" data-page="${totalPages}" ${nextDisabled ? 'disabled' : ''} aria-label="Last page">\u00BB</button>`;
    // info
    html += `<span class="pagination-info text-sm text-muted">Page ${currentPage} of ${totalPages} (${totalItems} total ${label})</span>`;
    html += '</div>';
    return html;
  },

  /* ─── Error Helpers ─── */
  isRateLimited(err) {
    return err && err.message && err.message.includes('API error: 429');
  },

  /* ─── Toast Notifications ─── */
  toast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-exit');
      toast.addEventListener('animationend', () => toast.remove());
    }, 3000);
  },

  /* ─── Soft Delete ─── */
  async softDelete(type, id) {
    const ws = this.state.workspace;
    if (!ws) return;
    try {
      await this.api('soft-delete', { body: { type, id, workspace_id: ws.id } });
      this.toast(`${type.charAt(0).toUpperCase() + type.slice(1)} deleted`, 'success');
      return true;
    } catch (e) {
      this.toast(`Delete failed: ${e.message}`, 'error');
      return false;
    }
  },

  /* ─── Sync Indicator (Sidebar) ─── */
  _syncIndicatorTimer: null,
  _syncIndicatorTickTimer: null,
  _syncIndicatorLastUpdate: null,
  _syncIndicatorPrevPending: null,
  _syncIndicatorInFlight: false,
  _syncIndicatorFailureStreak: 0,

  initSyncIndicator() {
    // Tear down any prior instance — safe to call multiple times
    if (this._syncIndicatorTimer) {
      clearInterval(this._syncIndicatorTimer);
      this._syncIndicatorTimer = null;
    }
    if (this._syncIndicatorTickTimer) {
      clearInterval(this._syncIndicatorTickTimer);
      this._syncIndicatorTickTimer = null;
    }
    const existing = document.getElementById('sidebar-sync-indicator');
    if (existing) existing.remove();

    const indicator = document.createElement('div');
    indicator.id = 'sidebar-sync-indicator';
    indicator.innerHTML = `
      <div class="sidebar-sync-row">
        <span id="sidebar-conn-icon" class="sidebar-sync-icon is-idle" aria-hidden="true">…</span>
        <span id="sidebar-conn-dot" class="sidebar-sync-dot"></span>
        <span id="sidebar-conn-text" class="sidebar-sync-row-text">Checking...</span>
      </div>
      <div class="sidebar-sync-row">
        <span id="sidebar-sync-icon" class="sidebar-sync-icon is-idle" aria-hidden="true">…</span>
        <span id="sidebar-sync-dot" class="sidebar-sync-dot"></span>
        <span id="sidebar-sync-text" class="sidebar-sync-row-text">Checking sync...</span>
      </div>
      <div class="sidebar-sync-progress-wrap">
        <div class="sidebar-sync-progress-track">
          <div id="sidebar-sync-progress-fill" class="sidebar-sync-progress-fill"></div>
        </div>
        <div class="sidebar-sync-progress-meta">
          <span id="sidebar-sync-progress-pct" class="sidebar-sync-progress-pct">0%</span>
          <span id="sidebar-sync-progress-counts" class="sidebar-sync-progress-counts">— pending</span>
        </div>
      </div>
      <div class="sidebar-sync-footer">
        <span id="sidebar-sync-updated" class="sidebar-sync-updated">Updating…</span>
        <button id="sidebar-sync-refresh-btn" class="btn btn-ghost btn-sm sidebar-sync-refresh-btn" data-action="sync-refresh" title="Refresh sync status" aria-label="Refresh sync status">
          <svg class="sidebar-sync-refresh-icon" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="23 4 23 10 17 10"></polyline>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
          </svg>
          <span>Refresh</span>
        </button>
      </div>
      <div id="sidebar-sync-actions" class="sidebar-sync-actions">
        <button class="btn btn-ghost btn-sm w-full" data-action="sync-trigger" style="font-size:11px;padding:4px 8px">Sync Now</button>
      </div>
    `;

    const footer = document.querySelector('.sidebar-footer');
    footer.parentNode.insertBefore(indicator, footer);

    // Event delegation for sync actions
    indicator.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      const action = btn.dataset.action;
      if (action === 'sync-trigger') SettingsTab.triggerSync();
      else if (action === 'sync-refresh') this.refreshSyncIndicator();
    });

    // Reset state
    this._syncIndicatorLastUpdate = null;
    this._syncIndicatorPrevPending = null;
    this._syncIndicatorInFlight = false;
    this._syncIndicatorFailureStreak = 0;
    this._syncIndicatorCurrentIntervalMs = 30000;

    // Initial fetch (so the user sees something change immediately)
    this.refreshSyncIndicator();

    // Periodic full refresh — fetches latest from the server every 30s.
    // The cadence adapts: if the backend is unreachable the interval backs
    // off (60s → 120s → capped at 120s) to keep the browser console quiet
    // and avoid hammering a down server. A successful check resets to 30s.
    this._syncIndicatorTimer = setInterval(() => this.refreshSyncIndicator(), 30000);

    // 1s UI tick — keeps the "X seconds ago" label alive so the user can
    // see at a glance that the indicator is doing something, even between
    // network refreshes.
    this._syncIndicatorTickTimer = setInterval(() => this._tickSyncIndicator(), 1000);
  },

  _tickSyncIndicator() {
    const el = document.getElementById('sidebar-sync-updated');
    if (!el) return;
    if (!this._syncIndicatorLastUpdate) {
      el.textContent = 'Updating…';
      el.classList.add('is-stale');
      return;
    }
    const ageSec = Math.floor((Date.now() - this._syncIndicatorLastUpdate) / 1000);
    let label;
    if (ageSec < 5) label = 'just now';
    else if (ageSec < 60) label = `${ageSec}s ago`;
    else label = `${Math.floor(ageSec / 60)}m ago`;
    el.textContent = `Updated ${label}`;
    el.classList.toggle('is-stale', ageSec > 60);
  },

  _rescheduleSyncIndicator(intervalMs) {
    if (this._syncIndicatorCurrentIntervalMs === intervalMs) return;
    this._syncIndicatorCurrentIntervalMs = intervalMs;
    if (this._syncIndicatorTimer) {
      clearInterval(this._syncIndicatorTimer);
      this._syncIndicatorTimer = setInterval(() => this.refreshSyncIndicator(), intervalMs);
    }
  },

  async refreshSyncIndicator() {
    const ws = this.state.workspace;
    const indicator = document.getElementById('sidebar-sync-indicator');
    const connIcon = document.getElementById('sidebar-conn-icon');
    const connDot = document.getElementById('sidebar-conn-dot');
    const connText = document.getElementById('sidebar-conn-text');
    const syncIcon = document.getElementById('sidebar-sync-icon');
    const syncDot = document.getElementById('sidebar-sync-dot');
    const syncText = document.getElementById('sidebar-sync-text');
    const progressFill = document.getElementById('sidebar-sync-progress-fill');
    const progressPct = document.getElementById('sidebar-sync-progress-pct');
    const progressCounts = document.getElementById('sidebar-sync-progress-counts');
    const refreshBtn = document.getElementById('sidebar-sync-refresh-btn');
    if (!connDot || !syncDot) return;

    // Prevent overlapping requests
    if (this._syncIndicatorInFlight) return;
    this._syncIndicatorInFlight = true;

    // Loading state — gives the user immediate feedback that work is happening
    if (refreshBtn) refreshBtn.classList.add('is-loading');
    if (indicator) indicator.classList.add('is-loading');

    try {
      if (!ws) {
        this._setIndicatorState('conn', 'no-workspace');
        this._setIndicatorState('sync', 'no-workspace');
        if (progressFill) {
          progressFill.style.width = '0%';
          progressFill.classList.remove('is-pending', 'is-done');
        }
        if (progressPct) progressPct.textContent = '—';
        if (progressCounts) progressCounts.textContent = 'Select a workspace to begin';
        this._syncIndicatorLastUpdate = Date.now();
        return;
      }

      // Row 1: Check Honcho health (connection status)
      // We explicitly build the URL from window.location.origin instead of
      // using a bare relative path. In normal deployments these are identical,
      // but if the page is being served through a reverse proxy / tunnel that
      // only forwards certain prefixes, the explicit origin keeps the request
      // routed to whatever served the page rather than letting a service
      // worker, <base> tag, or a misbehaving proxy intercept the resolution.
      // We also short-circuit when the browser knows it's offline so we
      // don't spam ERR_CONNECTION_REFUSED into the console on every tick.
      let connected = false;
      if (navigator.onLine === false) {
        connected = false;
      } else {
        try {
          const hr = await fetch(`${window.location.origin}/api/health`, { cache: 'no-store' });
          const hd = await hr.json();
          connected = hd.status === 'ok';
        } catch {
          connected = false;
        }
      }

      if (connected) {
        this._setIndicatorState('conn', 'connected');
        // Reset backoff on any successful health probe.
        if (this._syncIndicatorFailureStreak > 0) {
          this._syncIndicatorFailureStreak = 0;
          this._rescheduleSyncIndicator(30000);
        }
      } else {
        // navigator.onLine === false is the only reliable "client is offline"
        // signal; otherwise assume the server is the unreachable party.
        // Offline uses the neutral gray state; Unreachable uses the red
        // error state (different conditions, different affordances).
        this._setIndicatorState('conn', navigator.onLine === false ? 'offline' : 'unreachable');
        // Back off: 30s → 60s → 120s (capped). Keeps the console from
        // drowning in ERR_CONNECTION_REFUSED lines when the backend is down.
        this._syncIndicatorFailureStreak += 1;
        const next = Math.min(120000, 30000 * Math.pow(2, Math.min(2, this._syncIndicatorFailureStreak - 1)));
        this._rescheduleSyncIndicator(next);
      }

      // Row 2: Check sync queue status
      if (!connected) {
        this._setIndicatorState('sync', 'offline');
        if (progressFill) {
          progressFill.style.width = '0%';
          progressFill.classList.remove('is-pending', 'is-done');
        }
        if (progressPct) progressPct.textContent = '—';
        if (progressCounts) progressCounts.textContent = 'Backend unreachable';
        return;
      }

      const data = await this.api(`sync/status/${ws.id}`, { method: 'GET' });
      const totalPending = parseInt(data.pending_work_units ?? 0, 10) || 0;
      const totalCompleted = parseInt(data.completed_work_units ?? 0, 10) || 0;
      const totalWork = parseInt(data.total_work_units ?? 0, 10) || 0;

      // Status line — choose state, then build the text via the helper.
      if (totalPending > 0) {
        this._setIndicatorState('sync', 'syncing', { pending: totalPending });
      } else if (totalWork > 0) {
        this._setIndicatorState('sync', 'all-synced');
      } else {
        this._setIndicatorState('sync', 'idle');
      }

      // Progress bar
      const pct = totalWork > 0
        ? Math.max(0, Math.min(100, (totalCompleted / totalWork) * 100))
        : 0;
      if (progressFill) {
        progressFill.style.width = `${pct.toFixed(1)}%`;
        progressFill.classList.toggle('is-pending', totalPending > 0);
        progressFill.classList.toggle('is-done', totalPending === 0 && totalWork > 0);
      }
      if (progressPct) {
        progressPct.textContent = totalWork > 0 ? `${Math.round(pct)}%` : '—';
      }
      if (progressCounts) {
        progressCounts.textContent = totalWork > 0
          ? `${totalCompleted} / ${totalWork}  ·  ${totalPending} pending`
          : 'No work queued';
      }

      // Pulse the counts line if the pending value actually changed —
      // this is the most important affordance: it tells the user
      // "yes, something just updated, the sync is making progress."
      if (
        this._syncIndicatorPrevPending !== null &&
        this._syncIndicatorPrevPending !== totalPending &&
        progressCounts
      ) {
        progressCounts.classList.remove('pulse-update');
        // Force reflow so the animation restarts even when the class is re-added
        void progressCounts.offsetWidth;
        progressCounts.classList.add('pulse-update');
      }
      this._syncIndicatorPrevPending = totalPending;

      this._syncIndicatorLastUpdate = Date.now();
    } catch (err) {
      this._setIndicatorState('sync', 'error');
      if (progressFill) {
        progressFill.style.width = '0%';
        progressFill.classList.remove('is-pending', 'is-done');
      }
      if (progressPct) progressPct.textContent = '—';
      if (progressCounts) progressCounts.textContent = 'Failed to check sync status';
    } finally {
      this._syncIndicatorInFlight = false;
      if (refreshBtn) refreshBtn.classList.remove('is-loading');
      if (indicator) indicator.classList.remove('is-loading');
      this._tickSyncIndicator();
    }
  },

  /* Centralized state setter for the two sidebar rows (conn, sync).
     Color is one signal; the icon is the primary accessibility signal.
     Pairs dot color class, icon character + class, and visible text. */
  _INDICATOR_STATES: {
    conn: {
      'no-workspace': { dot: 'is-idle',     icon: 'is-idle',     glyph: '○', text: 'No workspace' },
      'connected':    { dot: 'is-blue',     icon: 'is-synced',   glyph: '✓', text: 'Connected' },
      'unreachable':  { dot: 'is-error',    icon: 'is-error',    glyph: '⚠', text: 'Unreachable' },
      'offline':      { dot: 'is-offline',  icon: 'is-offline',  glyph: '⚠', text: 'Offline' },
    },
    sync: {
      'no-workspace': { dot: 'is-idle',     icon: 'is-idle',     glyph: '○', text: 'No workspace' },
      'syncing':      { dot: 'is-amber',    icon: 'is-syncing',  glyph: '⟳', text: 'Syncing' },
      'all-synced':   { dot: 'is-blue',     icon: 'is-synced',   glyph: '✓', text: 'All synced' },
      'idle':         { dot: 'is-idle',     icon: 'is-idle',     glyph: '○', text: 'Idle' },
      'offline':      { dot: 'is-offline',  icon: 'is-offline',  glyph: '⚠', text: 'Offline' },
      'error':        { dot: 'is-error',    icon: 'is-error',    glyph: '⚠', text: 'Sync error' },
    },
  },

  _setIndicatorState(indicator, stateKey, ctx = {}) {
    const cfg = this._INDICATOR_STATES[indicator]?.[stateKey];
    if (!cfg) return;
    const dot = document.getElementById(`sidebar-${indicator}-dot`);
    const icon = document.getElementById(`sidebar-${indicator}-icon`);
    const text = document.getElementById(`sidebar-${indicator}-text`);
    if (!dot || !text) return;

    // Clear all state classes so previously-set state never bleeds in.
    dot.classList.remove('is-blue', 'is-amber', 'is-offline', 'is-error', 'is-idle');
    if (icon) icon.classList.remove('is-synced', 'is-syncing', 'is-offline', 'is-error', 'is-idle');

    dot.classList.add(cfg.dot);
    if (icon) {
      icon.textContent = cfg.glyph;
      icon.classList.add(cfg.icon);
    }
    text.textContent = typeof cfg.text === 'function' ? cfg.text(ctx) : cfg.text;
  },

};

/* ─── Modal ─── */
const Modal = {
  show(title, bodyParts, onConfirm, { confirmText = 'Confirm', confirmClass = 'btn btn-primary' } = {}) {
    const root = document.getElementById('modal-root');
    root.innerHTML = '';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'modal-title');

    const modal = document.createElement('div');
    modal.className = 'modal';

    const h3 = document.createElement('h3');
    h3.id = 'modal-title';
    h3.textContent = title;
    modal.appendChild(h3);

    const body = document.createElement('div');
    body.className = 'modal-body';
    if (typeof bodyParts === 'string') {
      const p = document.createElement('p');
      p.textContent = bodyParts;
      body.appendChild(p);
    } else {
      bodyParts.forEach(node => body.appendChild(node));
    }
    modal.appendChild(body);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => Modal.close());
    actions.appendChild(cancelBtn);

    const confirmBtn = document.createElement('button');
    confirmBtn.className = confirmClass;
    confirmBtn.textContent = confirmText;
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      try { await onConfirm(); } finally { confirmBtn.disabled = false; }
    });
    actions.appendChild(confirmBtn);

    modal.appendChild(actions);
    overlay.appendChild(modal);
    root.appendChild(overlay);

    const input = root.querySelector('#modal-input');
    if (input) {
      input.focus();
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') onConfirm();
      });
    }
  },

  confirm(title, bodyParts, onConfirm) {
    this.show(title, bodyParts, onConfirm, { confirmText: 'Delete', confirmClass: 'btn btn-danger' });
  },

  close() {
    document.getElementById('modal-root').innerHTML = '';
  }
};

/* ─── Export/Import Helpers ─── */
const ExportImport = {
  async exportWorkspace(wsId) {
    const btn = document.getElementById('export-workspace-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Exporting...';
    }

    try {
      const response = await fetch(`/api/export/workspace/${encodeURIComponent(wsId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        let msg = `Export failed: ${response.status}`;
        try { const e = await response.json(); msg = e.detail || msg; } catch {}
        throw new Error(msg);
      }

      const data = await response.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hombre-export-${wsId}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);

      if (btn) {
        btn.textContent = 'Exported!';
        setTimeout(() => { btn.textContent = 'Export Workspace'; btn.disabled = false; }, 2000);
      }
    } catch (e) {
      if (btn) {
        btn.textContent = 'Failed';
        setTimeout(() => { btn.textContent = 'Export Workspace'; btn.disabled = false; }, 2000);
      }
      App.toast(`Export failed: ${e.message}`, 'error');
    }
  },

  async importWorkspace(file) {
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('/api/export/import/workspace', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        let msg = `Import preview failed: ${response.status}`;
        try { const e = await response.json(); msg = e.detail || msg; } catch {}
        throw new Error(msg);
      }

      return await response.json();
    } catch (e) {
      App.toast(`Import preview failed: ${e.message}`, 'error');
      return null;
    }
  },

  async confirmImport(workspaceId, data, strategy, idMapping) {
    try {
      const response = await fetch('/api/export/import/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: workspaceId,
          data: data,
          conflict_strategy: strategy,
          id_mapping: idMapping || {},
        }),
      });

      if (!response.ok) {
        let msg = `Import failed: ${response.status}`;
        try { const e = await response.json(); msg = e.detail || msg; } catch {}
        throw new Error(msg);
      }

      return await response.json();
    } catch (e) {
      App.toast(`Import failed: ${e.message}`, 'error');
      return null;
    }
  },

  showImportPreview(preview) {
    const conflictItems = [];
    if (preview.conflicts.peer_conflicts.length > 0) {
      conflictItems.push(`<div class="mb-2"><strong>Peer conflicts:</strong> ${preview.conflicts.peer_conflicts.map(id => `<code>${App.escapeHtml(id)}</code>`).join(', ')}</div>`);
    }
    if (preview.conflicts.session_conflicts.length > 0) {
      conflictItems.push(`<div class="mb-2"><strong>Session conflicts:</strong> ${preview.conflicts.session_conflicts.map(id => `<code>${App.escapeHtml(id)}</code>`).join(', ')}</div>`);
    }
    if (preview.conflicts.workspace_exists) {
      conflictItems.push(`<div class="mb-2"><strong>Note:</strong> Target workspace <code>${App.escapeHtml(preview.source_workspace)}</code> already exists</div>`);
    }

    const bodyParts = [];
    const summary = document.createElement('div');
    summary.innerHTML = `
      <div class="mb-3">
        <div class="text-sm text-muted mb-2">Export from <code>${App.escapeHtml(preview.source_workspace)}</code> (${App.formatDate(preview.export_date)})</div>
        <div class="flex gap-4">
          <div><strong>${preview.summary.peers}</strong> peers</div>
          <div><strong>${preview.summary.sessions}</strong> sessions</div>
          <div><strong>${preview.summary.conclusions}</strong> conclusions</div>
          <div><strong>${preview.summary.message_sessions}</strong> message sessions</div>
        </div>
      </div>
    `;
    bodyParts.push(summary);

    if (preview.conflicts.has_conflicts) {
      const conflicts = document.createElement('div');
      conflicts.className = 'mb-3';
      conflicts.innerHTML = `
        <div class="text-sm font-medium mb-2" style="color:var(--amber)">Conflicts Detected</div>
        ${conflictItems.join('')}
        <div class="text-xs text-muted mt-2">Choose a conflict resolution strategy below.</div>
      `;
      bodyParts.push(conflicts);
    } else {
      const noConflicts = document.createElement('div');
      noConflicts.className = 'mb-3';
      noConflicts.innerHTML = '<div class="text-sm" style="color:var(--green)">No conflicts detected. Ready to import.</div>';
      bodyParts.push(noConflicts);
    }

    // Strategy selector
    const strategyDiv = document.createElement('div');
    strategyDiv.innerHTML = `
      <label class="text-xs font-medium text-muted mb-1">Conflict Resolution</label>
      <select class="input mt-1" id="import-strategy">
        <option value="skip">Skip conflicting resources</option>
        <option value="rename">Rename with -imported suffix</option>
      </select>
    `;
    bodyParts.push(strategyDiv);

    Modal.show('Import Preview', bodyParts, async () => {
      const strategy = document.getElementById('import-strategy').value;
      Modal.close();

      // Show progress
      const progressDiv = document.createElement('div');
      progressDiv.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Importing...</div>';
      document.getElementById('modal-root').appendChild(progressDiv);

      const result = await ExportImport.confirmImport(preview.source_workspace, preview.data, strategy);
      progressDiv.remove();

      if (result) {
        const notesHtml = result.notes.length > 0
          ? `<div class="mt-3"><div class="text-xs text-muted mb-1">Notes</div>${result.notes.map(n => `<div class="text-xs mb-1">- ${App.escapeHtml(n)}</div>`).join('')}</div>`
          : '';

        const resultParts = [];
        const resultDiv = document.createElement('div');
        resultDiv.innerHTML = `
          <div class="mb-2">
            <strong>${result.imported.peers_created.length}</strong> peers created,
            <strong>${result.imported.peers_skipped.length}</strong> skipped
          </div>
          <div class="mb-2">
            <strong>${result.imported.sessions_created.length}</strong> sessions created,
            <strong>${result.imported.sessions_skipped.length}</strong> skipped
          </div>
          ${result.imported.errors.length > 0 ? `<div class="mb-2" style="color:var(--destructive)">${result.imported.errors.length} errors</div>` : ''}
          ${notesHtml}
        `;
        resultParts.push(resultDiv);

        Modal.show('Import Complete', resultParts, () => {
          Modal.close();
          App.loadWorkspaces().then(() => App.renderTab(App.state.activeTab));
        }, { confirmText: 'Done' });
      }
    }, { confirmText: 'Import', confirmClass: 'btn btn-primary' });
  }
};

/* ─── Overview Tab ─── */
const OverviewTab = {
  async render(el) {
    el.innerHTML = `
      <div class="tab-header">
        <h2>Overview</h2>
        <p>Workspace summary and health status</p>
      </div>
      <div class="loading-overlay"><div class="spinner"></div> Loading...</div>
    `;

    const ws = App.state.workspace;
    if (!ws) {
      el.innerHTML = `
        <div class="tab-header"><h2>Overview</h2><p>Workspace summary and health status</p></div>
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
          <h3>No workspaces found</h3>
          <p>Make sure your Honcho server is running at localhost:8000</p>
        </div>`;
      return;
    }

    // Use Honcho's `total` from raw list endpoints instead of counting
    // paginated arrays — the /list/all routes cap at 5000 items and understate
    // large workspaces. `total` is the true server-side count.
    let peerCount = 0, sessionCount = 0, conclusionCount = 0, dreamCount = 0;
    try {
      const [peersData, sessionsData, conclusions, dreamsData] = await Promise.all([
        App.api(`workspaces/${ws.id}/peers/list`, { body: {} }),
        App.api(`workspaces/${ws.id}/sessions/list`, { body: {} }),
        App.api(`workspaces/${ws.id}/conclusions/list`, { body: {} }),
        App.api(`workspaces/${ws.id}/dreams/list`, { body: {} }),
      ]);
      peerCount = peersData.total || (peersData.items || []).length;
      sessionCount = sessionsData.total || (sessionsData.items || []).length;
      conclusionCount = conclusions.total || (conclusions.items || []).length;
      dreamCount = dreamsData.total || (dreamsData.items || []).length;
    } catch {}

    el.innerHTML = `
      <div class="tab-header">
        <h2>Overview</h2>
        <p>Workspace summary and health status</p>
      </div>
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Workspace</div>
          <div class="stat-value" style="font-size:16px">${App.escapeHtml(ws.id)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Peers</div>
          <div class="stat-value">${peerCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Sessions</div>
          <div class="stat-value">${sessionCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Conclusions</div>
          <div class="stat-value">${conclusionCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Dreams</div>
          <div class="stat-value">${dreamCount}</div>
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Export / Import</div>
            <div class="card-subtitle">Backup and restore workspace data</div>
          </div>
        </div>
        <div class="flex gap-2 p-3">
          <button class="btn btn-primary" id="export-workspace-btn">Export Workspace</button>
          <button class="btn btn-ghost" id="import-workspace-btn">Import Workspace</button>
          <input type="file" id="import-file-input" accept=".json" style="display:none">
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">All Workspaces</div>
            <div class="card-subtitle">${App.state.workspaces.length} total</div>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Created</th><th></th></tr></thead>
            <tbody>
              ${App.state.workspaces.map(w => `
                <tr>
                  <td><code>${App.escapeHtml(w.id)}</code></td>
                  <td class="mono">${App.formatDate(w.created_at)}</td>
                  <td>
                    <button class="btn btn-ghost btn-sm" data-action="delete-workspace" data-id="${App.escapeAttr(w.id)}">Delete</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelectorAll('[data-action="delete-workspace"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const wsId = btn.dataset.id;
        Modal.confirm('Delete Workspace', `Delete workspace "${wsId}"? This action cannot be undone.`, async () => {
          try {
            await App.api(`workspaces/${wsId}`, { method: 'DELETE' });
            Modal.close();
            App.state.workspaces = App.state.workspaces.filter(w => w.id !== wsId);
            if (App.state.workspace?.id === wsId) {
              App.state.workspace = App.state.workspaces[0] || null;
            }
            App.renderWorkspaceSelect();
            App.renderTab(App.state.activeTab);
          } catch (e) {
            Modal.close();
            App.toast(`Delete failed: ${e.message}`, 'error');
          }
        });
      });
    });

    // Export/Import handlers
    const exportBtn = document.getElementById('export-workspace-btn');
    const importBtn = document.getElementById('import-workspace-btn');
    const fileInput = document.getElementById('import-file-input');

    if (exportBtn) {
      exportBtn.addEventListener('click', () => ExportImport.exportWorkspace(ws.id));
    }

    if (importBtn) {
      importBtn.addEventListener('click', () => fileInput.click());
    }

    if (fileInput) {
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        fileInput.value = '';

        const preview = await ExportImport.importWorkspace(file);
        if (preview) {
          ExportImport.showImportPreview(preview);
        }
      });
    }
  }
};

/* ─── Peers Tab ─── */
const PeersTab = {
  async render(el) {
    el.innerHTML = `
      <div class="tab-header">
        <h2>Peers</h2>
        <p>All participants in this workspace</p>
      </div>
      <div class="loading-overlay"><div class="spinner"></div> Loading...</div>
    `;

    const ws = App.state.workspace;
    if (!ws) { el.innerHTML = '<div class="empty-state"><h3>No workspace selected</h3></div>'; return; }

    try {
      const data = await App.api(`workspaces/${ws.id}/peers/list`, { body: {} });
      App.state.peers = data.items || [];
    } catch { App.state.peers = []; }

    if (App.state.peers.length === 0) {
      el.innerHTML = `
        <div class="tab-header">
          <h2>Peers</h2>
          <p>No peers yet</p>
        </div>
        <button class="btn btn-primary mb-3" id="create-peer-btn">+ New Peer</button>
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
          <h3>No peers yet</h3>
          <p>Peers represent participants (humans or AI) in your workspace</p>
        </div>`;
      document.getElementById('create-peer-btn').addEventListener('click', () => this.createPeer());
      return;
    }

    const compareBtnHtml = App.state.peers.length >= 2
      ? `<button class="btn btn-ghost" data-action="compare-peers">Compare</button>`
      : '';

    el.innerHTML = `
      <div class="tab-header">
        <div class="flex items-center justify-between">
          <div>
            <h2>Peers</h2>
            <p>${App.state.peers.length} participant${App.state.peers.length !== 1 ? 's' : ''}</p>
          </div>
          <div class="flex gap-2">
            ${compareBtnHtml}
            <button class="btn btn-primary" id="create-peer-btn">+ New Peer</button>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Peer ID</th><th>Created</th><th></th></tr></thead>
          <tbody>
            ${App.state.peers.map(p => `
              <tr class="clickable" data-peer="${App.escapeAttr(p.id)}">
                <td><code>${App.escapeHtml(p.id)}</code></td>
                <td class="mono">${App.formatDate(p.created_at)}</td>
                <td class="flex gap-2">
                  <button class="btn btn-ghost btn-sm" data-action="toggle-card" data-id="${App.escapeAttr(p.id)}">Card</button>
                  <button class="btn-delete-inline" data-action="delete-peer" data-id="${App.escapeAttr(p.id)}" title="Delete peer">&times;</button>
                </td>
              </tr>
              <tr class="hidden" id="peer-expand-${App.escapeHtml(p.id)}">
                <td colspan="3">
                  <div class="expand-content">
                    <div class="flex gap-4">
                      <div style="flex:1">
                        <div class="text-xs font-medium text-muted mb-2">Representation</div>
                        <div class="representation-box" id="peer-repr-${App.escapeHtml(p.id)}">
                          <div class="loading-overlay"><div class="spinner"></div></div>
                        </div>
                      </div>
                      <div style="flex:1">
                        <div class="text-xs font-medium text-muted mb-2">Peer Card</div>
                        <div id="peer-card-${App.escapeHtml(p.id)}">
                          <div class="loading-overlay"><div class="spinner"></div></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById('create-peer-btn').addEventListener('click', () => this.createPeer());
  },

  createPeer() {
    Modal.show('Create Peer', (() => {
      const label = document.createElement('label');
      label.textContent = 'Peer ID';
      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'modal-input';
      input.className = 'input mt-2';
      input.placeholder = 'e.g. alice';
      return [label, input];
    })(), async () => {
      const id = document.getElementById('modal-input').value.trim();
      if (!id) return;
      const ws = App.state.workspace;
      await App.api(`workspaces/${ws.id}/peers/create`, { body: { id } });
      Modal.close();
      await App.loadPeersAndSessions();
      App.renderTab(App.state.activeTab);
    });
  },

  async deletePeer(id, btnEl) {
    const ws = App.state.workspace;
    Modal.confirm('Delete Peer', `Delete peer "${id}"? This will be removed locally (Honcho does not support native peer deletion).`, async () => {
      const ok = await App.softDelete('peer', id);
      if (ok) {
        Modal.close();
        // Gray out or hide the peer
        const row = document.querySelector(`tr[data-peer="${id}"]`);
        const expandRow = document.getElementById(`peer-expand-${id}`);
        if (row) {
          row.classList.add('peer-soft-deleted');
          row.classList.remove('clickable');
        }
        if (expandRow) expandRow.classList.add('hidden');
        // Remove from peers list so it won't show on re-render
        App.state.peers = App.state.peers.filter(p => p.id !== id);
      }
    });
  },

  openCompare() {
    const peers = App.state.peers;
    if (peers.length < 2) {
      App.toast('Need at least 2 peers to compare', 'warning');
      return;
    }

    const select1 = document.createElement('select');
    select1.className = 'input';
    select1.id = 'compare-peer-1';
    select1.innerHTML = `<option value="">Select peer...</option>${peers.map(p => `<option value="${App.escapeHtml(p.id)}">${App.escapeHtml(p.id)}</option>`).join('')}`;

    const select2 = document.createElement('select');
    select2.className = 'input';
    select2.id = 'compare-peer-2';
    select2.innerHTML = `<option value="">Select peer...</option>${peers.map(p => `<option value="${App.escapeHtml(p.id)}">${App.escapeHtml(p.id)}</option>`).join('')}`;

    const selectContainer = document.createElement('div');
    selectContainer.className = 'comparison-selects';
    selectContainer.appendChild(select1);
    selectContainer.appendChild(select2);

    const pane1 = document.createElement('div');
    pane1.className = 'comparison-pane';
    pane1.id = 'compare-pane-1';
    pane1.innerHTML = '<div class="text-sm text-muted">Select a peer above</div>';

    const pane2 = document.createElement('div');
    pane2.className = 'comparison-pane';
    pane2.id = 'compare-pane-2';
    pane2.innerHTML = '<div class="text-sm text-muted">Select a peer above</div>';

    const grid = document.createElement('div');
    grid.className = 'comparison-container';
    grid.appendChild(pane1);
    grid.appendChild(pane2);

    const container = document.createElement('div');
    container.appendChild(selectContainer);
    container.appendChild(grid);

    Modal.show('Compare Peers', container, () => { Modal.close(); });

    // Bind change events after modal is shown
    const loadPeer = async (peerId, paneId) => {
      const pane = document.getElementById(paneId);
      if (!peerId || !pane) {
        if (pane) pane.innerHTML = '<div class="text-sm text-muted">Select a peer above</div>';
        return;
      }
      const ws = App.state.workspace;
      pane.innerHTML = '<div class="loading-overlay"><div class="spinner"></div></div>';

      try {
        const [repr, card] = await Promise.all([
          App.api(`workspaces/${ws.id}/peers/${peerId}/representation`, { body: {} }),
          App.api(`workspaces/${ws.id}/peers/${peerId}/card`, { method: 'GET' }),
        ]);

        let html = `<div class="comparison-pane-header">${App.escapeHtml(peerId)}</div>`;
        html += `<div class="text-xs font-medium text-muted">Representation</div>`;
        html += `<div class="representation-box">${App.escapeHtml(repr.representation || 'No representation yet')}</div>`;
        html += `<div class="text-xs font-medium text-muted mt-2">Card</div>`;
        if (card.peer_card && card.peer_card.length > 0) {
          html += `<div class="peer-card-list">${card.peer_card.map(c => `<div class="peer-card-item">${App.escapeHtml(c)}</div>`).join('')}</div>`;
        } else {
          html += '<div class="text-sm text-muted">No card yet</div>';
        }
        pane.innerHTML = html;
      } catch {
        pane.innerHTML = '<div class="text-sm text-muted">Failed to load peer data</div>';
      }
    };

    select1.addEventListener('change', () => loadPeer(select1.value, 'compare-pane-1'));
    select2.addEventListener('change', () => loadPeer(select2.value, 'compare-pane-2'));
  },

  async toggleCard(peerId) {
    const expandRow = document.getElementById(`peer-expand-${peerId}`);
    if (!expandRow) return;

    if (!expandRow.classList.contains('hidden')) {
      expandRow.classList.add('hidden');
      return;
    }

    expandRow.classList.remove('hidden');

    const ws = App.state.workspace;
    const reprBox = document.getElementById(`peer-repr-${peerId}`);
    const cardBox = document.getElementById(`peer-card-${peerId}`);

    try {
      const [repr, card] = await Promise.all([
        App.api(`workspaces/${ws.id}/peers/${peerId}/representation`, { body: {} }),
        App.api(`workspaces/${ws.id}/peers/${peerId}/card`, { method: 'GET' }),
      ]);

      reprBox.textContent = repr.representation || 'No representation yet';

      if (card.peer_card && card.peer_card.length > 0) {
        cardBox.innerHTML = `<div class="peer-card-list">${card.peer_card.map(c =>
          `<div class="peer-card-item">${App.escapeHtml(c)}</div>`
        ).join('')}</div>`;
      } else {
        cardBox.innerHTML = '<div class="text-sm text-muted">No card yet</div>';
      }
    } catch {
      reprBox.textContent = 'Failed to load';
      cardBox.innerHTML = '<div class="text-sm text-muted">Failed to load</div>';
    }
  }
};

/* ─── Sessions Tab ─── */
const SessionsTab = {
  async render(el) {
    el.innerHTML = `
      <div class="tab-header">
        <h2>Sessions</h2>
        <p>All conversation sessions</p>
      </div>
      <div class="loading-overlay"><div class="spinner"></div> Loading...</div>
    `;

    const ws = App.state.workspace;
    if (!ws) { el.innerHTML = '<div class="empty-state"><h3>No workspace selected</h3></div>'; return; }

    try {
      const data = await App.api(`workspaces/${ws.id}/sessions/list/all`, { body: {} });
      App.state.sessions = data.sessions || [];
    } catch { App.state.sessions = []; }

    if (App.state.sessions.length === 0) {
      el.innerHTML = `
        <div class="tab-header">
          <h2>Sessions</h2>
          <p>No sessions yet</p>
        </div>
        <button class="btn btn-primary mb-3" id="create-session-btn">+ New Session</button>
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          <h3>No sessions yet</h3>
          <p>Sessions are created when conversations begin between peers</p>
        </div>`;
      document.getElementById('create-session-btn').addEventListener('click', () => this.createSession());
      return;
    }

    const total = App.state.sessions.length;
    const totalPages = Math.max(1, Math.ceil(total / App.state.sessionPageSize));
    if (App.state.sessionPage > totalPages) App.state.sessionPage = totalPages;
    const pageStart = (App.state.sessionPage - 1) * App.state.sessionPageSize;
    const pageSessions = App.state.sessions.slice(pageStart, pageStart + App.state.sessionPageSize);

    el.innerHTML = `
      <div class="tab-header">
        <div class="flex items-center justify-between">
          <div>
            <h2>Sessions</h2>
            <p>${total} session${total !== 1 ? 's' : ''}</p>
          </div>
          <button class="btn btn-primary" id="create-session-btn">+ New Session</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Session ID</th><th>Status</th><th>Created</th><th></th></tr></thead>
          <tbody>
            ${pageSessions.map(s => `
              <tr class="clickable" data-session="${App.escapeAttr(s.id)}">
                <td><code>${App.escapeHtml(s.id)}</code></td>
                <td><span class="badge ${s.is_active ? 'badge-green' : 'badge-accent'}">${s.is_active ? 'Active' : 'Inactive'}</span></td>
                <td class="mono">${App.formatDate(s.created_at)}</td>
                <td class="flex gap-2">
                  <button class="btn btn-ghost btn-sm" data-action="toggle-messages" data-id="${App.escapeAttr(s.id)}">Messages</button>
                  <button class="btn btn-ghost btn-sm" data-action="delete-session" data-id="${App.escapeAttr(s.id)}" style="color:var(--destructive)">Delete</button>
                </td>
              </tr>
              <tr class="hidden" id="session-expand-${App.escapeHtml(s.id)}">
                <td colspan="4">
                  <div class="expand-content">
                    <div class="flex items-center justify-between mb-3">
                      <div class="text-xs font-medium text-muted">Messages</div>
                      <div class="flex gap-2">
                        <button class="btn btn-ghost btn-sm" data-action="toggle-summary" data-id="${App.escapeAttr(s.id)}">Summary</button>
                      </div>
                    </div>
                    <div id="session-messages-${App.escapeHtml(s.id)}">
                      <div class="loading-overlay"><div class="spinner"></div></div>
                    </div>
                    <div id="session-summary-${App.escapeHtml(s.id)}" class="hidden mt-3"></div>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      ${total > App.state.sessionPageSize ? App.renderPaginationControls(App.state.sessionPage, totalPages, total, 'sessions') : ''}
    `;

    document.getElementById('create-session-btn').addEventListener('click', () => this.createSession());

    el.querySelectorAll('[data-action="delete-session"]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const sessionId = btn.dataset.id;
        Modal.confirm('Delete Session', `Delete session "${sessionId}"? This action cannot be undone.`, async () => {
          try {
            await App.api(`workspaces/${ws.id}/sessions/${sessionId}`, { method: 'DELETE' });
            Modal.close();
            App.state.sessions = App.state.sessions.filter(s => s.id !== sessionId);
            App.renderTab(App.state.activeTab);
          } catch (e) {
            Modal.close();
            App.toast(`Delete failed: ${e.message}`, 'error');
          }
        });
      });
    });
  },

  goToPage(page) {
    const totalPages = Math.max(1, Math.ceil(App.state.sessions.length / App.state.sessionPageSize));
    App.state.sessionPage = Math.max(1, Math.min(page, totalPages));
    App.renderTab(App.state.activeTab);
  },

  createSession() {
    Modal.show('Create Session', (() => {
      const label = document.createElement('label');
      label.textContent = 'Session ID';
      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'modal-input';
      input.className = 'input mt-2';
      input.placeholder = 'e.g. chat-001';
      return [label, input];
    })(), async () => {
      const id = document.getElementById('modal-input').value.trim();
      if (!id) return;
      const ws = App.state.workspace;
      await App.api(`workspaces/${ws.id}/sessions/create`, { body: { id } });
      Modal.close();
      await App.loadPeersAndSessions();
      App.renderTab(App.state.activeTab);
    });
  },

  async toggleMessages(sessionId) {
    const expandRow = document.getElementById(`session-expand-${sessionId}`);
    if (!expandRow) return;

    if (!expandRow.classList.contains('hidden')) {
      expandRow.classList.add('hidden');
      return;
    }

    expandRow.classList.remove('hidden');
    const msgBox = document.getElementById(`session-messages-${sessionId}`);
    const ws = App.state.workspace;

    try {
      const data = await App.api(`workspaces/${ws.id}/sessions/${sessionId}/messages/list`, { body: {} });
      const messages = data.items || [];

      if (messages.length === 0) {
        msgBox.innerHTML = '<div class="text-sm text-muted">No messages in this session</div>';
        return;
      }

      msgBox.innerHTML = `
        <div class="table-wrap" style="max-height:300px;overflow-y:auto">
          <table>
            <thead><tr><th>Peer</th><th>Content</th><th>Tokens</th><th>Time</th></tr></thead>
            <tbody>
              ${messages.map(m => `
                <tr>
                  <td><code>${App.escapeHtml(m.peer_id)}</code></td>
                  <td class="truncate" title="${App.escapeHtml(m.content)}">${App.escapeHtml(m.content.substring(0, 120))}${m.content.length > 120 ? '...' : ''}</td>
                  <td class="mono">${m.token_count || '—'}</td>
                  <td class="mono">${App.formatDateTime(m.created_at)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch {
      msgBox.innerHTML = '<div class="text-sm text-muted">Failed to load messages</div>';
    }
  },

  async toggleSummary(sessionId) {
    const summaryBox = document.getElementById(`session-summary-${sessionId}`);
    if (!summaryBox) return;

    if (!summaryBox.classList.contains('hidden')) {
      summaryBox.classList.add('hidden');
      return;
    }

    summaryBox.classList.remove('hidden');
    const ws = App.state.workspace;

    try {
      const data = await App.api(`workspaces/${ws.id}/sessions/${sessionId}/summaries`, { method: 'GET' });
      const parts = [];
      if (data.short_summary) {
        parts.push(`<div class="mb-2"><div class="text-xs font-medium text-muted mb-1">Short Summary</div><div class="representation-box">${App.escapeHtml(data.short_summary.content)}</div></div>`);
      }
      if (data.long_summary) {
        parts.push(`<div><div class="text-xs font-medium text-muted mb-1">Long Summary</div><div class="representation-box">${App.escapeHtml(data.long_summary.content)}</div></div>`);
      }
      summaryBox.innerHTML = parts.length > 0 ? parts.join('') : '<div class="text-sm text-muted">No summaries available</div>';
    } catch {
      summaryBox.innerHTML = '<div class="text-sm text-muted">Failed to load summaries</div>';
    }
  }
};

/* ─── Chat Tab ─── */
const ChatTab = {
  streaming: false,

  render(el) {
    el.innerHTML = `
      <div class="tab-header">
        <h2>Chat</h2>
        <p>Dialectic query against a peer's representation</p>
      </div>
      <div class="chat-container">
        <div class="chat-controls">
          <select class="input" id="chat-peer" aria-label="Select peer">
            <option value="">Select peer...</option>
            ${App.state.peers.map(p => `<option value="${App.escapeHtml(p.id)}">${App.escapeHtml(p.id)}</option>`).join('')}
          </select>
          <select class="input" id="chat-session" aria-label="Select session">
            <option value="">All sessions (optional)</option>
            ${App.state.sessions.map(s => `<option value="${App.escapeHtml(s.id)}">${App.escapeHtml(s.id)}</option>`).join('')}
          </select>
          <select class="input" id="chat-reasoning" style="max-width:150px" aria-label="Reasoning level">
            <option value="low">Reasoning: Low</option>
            <option value="minimal">Minimal</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="max">Max</option>
          </select>
        </div>
        <div class="chat-messages" id="chat-messages">
          <div class="empty-state" style="padding:32px 0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:32px;height:32px"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/></svg>
            <h3>Ask a question</h3>
            <p>Select a peer and type a question about them</p>
          </div>
        </div>
        <div class="chat-input-bar">
          <input type="text" class="input" id="chat-input" placeholder="What do you want to know?" disabled aria-label="Chat message">
          <button class="btn btn-primary" id="chat-send" data-action="send-chat" disabled>Send</button>
        </div>
      </div>
    `;

    const peerSelect = document.getElementById('chat-peer');
    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send');

    peerSelect.addEventListener('change', () => {
      const enabled = peerSelect.value !== '';
      input.disabled = !enabled;
      sendBtn.disabled = !enabled;
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !sendBtn.disabled) {
        e.preventDefault();
        this.send();
      }
    });
  },

  async send() {
    if (this.streaming) return;

    const peerId = document.getElementById('chat-peer').value;
    const sessionId = document.getElementById('chat-session').value || null;
    const reasoning = document.getElementById('chat-reasoning').value;
    const input = document.getElementById('chat-input');
    const query = input.value.trim();
    if (!query || !peerId) return;

    input.value = '';
    this.addMessage('user', query);
    this.streaming = true;
    document.getElementById('chat-send').disabled = true;

    // Show typing indicator
    const typingEl = this.addMessage('assistant', '');
    typingEl.classList.add('typing');
    typingEl.innerHTML = '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';

    const ws = App.state.workspace;
    let gotFirstChunk = false;

    try {
      const body = { query, stream: true, reasoning_level: reasoning };
      if (sessionId) body.session_id = sessionId;

      const response = await fetch(`/api/workspaces/${ws.id}/peers/${peerId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';
      let lastScroll = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        const clearTypingIndicator = () => {
          if (!gotFirstChunk) {
            typingEl.classList.remove('typing');
            typingEl.innerHTML = '';
            gotFirstChunk = true;
          }
        };

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') continue;
            try {
              const parsed = JSON.parse(data);
              const chunk = parsed.delta?.content || parsed.content || '';
              if (chunk) {
                clearTypingIndicator();
                content += chunk;
                typingEl.textContent = content;
                const now = Date.now();
                if (now - lastScroll > 100) {
                  typingEl.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  lastScroll = now;
                }
              }
            } catch {
              clearTypingIndicator();
              content += data;
              typingEl.textContent = content;
            }
          } else if (line.trim() && !line.startsWith(':')) {
            clearTypingIndicator();
            content += line;
            typingEl.textContent = content;
          }
        }
      }

      if (!content) typingEl.textContent = '(No response)';
    } catch (e) {
      typingEl.classList.remove('typing');
      typingEl.textContent = `Error: ${e.message}`;
    }

    this.streaming = false;
    document.getElementById('chat-send').disabled = false;
  },

  addMessage(role, content) {
    const container = document.getElementById('chat-messages');
    const empty = container.querySelector('.empty-state');
    if (empty) empty.remove();

    const el = document.createElement('div');
    el.className = `chat-msg ${role}`;
    el.textContent = content;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
    return el;
  }
};

/* ─── Conclusions Tab ─── */
const ConclusionsTab = {
  state: {
    items: [],
    currentPeerId: null,
    currentQuery: null,
  },

  resetState() {
    this.state.items = [];
    this.state.serverTotal = 0;
    this.state.currentPeerId = null;
    App.state.conclusionPage = 1;
  },

  async render(el) {
    this.resetState();
    el.innerHTML = `
      <div class="tab-header">
        <div class="flex items-center justify-between">
          <div>
            <h2>Conclusions</h2>
            <p>Reasoning and memories extracted by Honcho</p>
          </div>
          <button class="btn btn-ghost" data-action="view-trash">View Trash</button>
        </div>
      </div>
      <div class="search-bar">
        <select class="input" id="conclusion-peer" style="max-width:250px" aria-label="Select peer">
          <option value="">Select peer...</option>
          ${App.state.peers.map(p => `<option value="${App.escapeHtml(p.id)}">${App.escapeHtml(p.id)}</option>`).join('')}
        </select>
        <input type="text" class="input" id="conclusion-search" placeholder="Semantic search (select a peer first)..." disabled aria-label="Search conclusions">
        <button class="btn btn-primary" id="conclusion-search-btn" data-action="search-conclusions" disabled>Search</button>
      </div>
      <div id="conclusion-results">
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:32px;height:32px"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          <h3>Select a peer</h3>
          <p>Choose a peer to view their conclusions, or use semantic search</p>
        </div>
      </div>
    `;

    const peerSelect = document.getElementById('conclusion-peer');
    const searchInput = document.getElementById('conclusion-search');
    const searchBtn = document.getElementById('conclusion-search-btn');

    peerSelect.addEventListener('change', () => {
      const enabled = peerSelect.value !== '';
      searchInput.disabled = !enabled;
      searchBtn.disabled = !enabled;
      if (enabled) {
        this.resetState();
        this.state.currentPeerId = peerSelect.value;
        App.state.conclusionPage = 1;
        this.loadConclusions(peerSelect.value);
      }
    });
  },

  async loadConclusions(peerId) {
    const ws = App.state.workspace;
    const results = document.getElementById('conclusion-results');
    if (!results) return;

    results.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Loading...</div>';

    try {
      const data = await App.api(`workspaces/${ws.id}/conclusions/list/all`, {
        body: {
          filters: { observer_id: peerId },
        }
      });
      this.state.items = data.conclusions || [];
      this.state.serverTotal = data.total || this.state.items.length;
      this.state.currentQuery = null;
      this.renderResults(results, this.state.items);
    } catch {
      results.innerHTML = '<div class="text-sm text-muted">Failed to load conclusions</div>';
    }
  },

  async search() {
    const peerId = document.getElementById('conclusion-peer').value;
    const query = document.getElementById('conclusion-search').value.trim();
    if (!query || !peerId) return;

    const ws = App.state.workspace;
    const results = document.getElementById('conclusion-results');
    if (!results) return;

    // Reset state for new search
    this.state.items = [];
    this.state.currentQuery = query;
    App.state.conclusionPage = 1;

    results.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Searching...</div>';

    try {
      // Step 1: Semantic search for top 100 most relevant
      const semanticItems = await App.api(`workspaces/${ws.id}/conclusions/query`, {
        body: { query, top_k: 100, filters: { observer: peerId, observed: peerId } }
      });
      const semanticResults = Array.isArray(semanticItems) ? semanticItems : [];

      // Filter semantic results to only keep items that actually contain the keyword
      const queryLower = query.toLowerCase();
      const filteredSemanticResults = semanticResults.filter(item =>
        item.content && item.content.toLowerCase().includes(queryLower)
      );
      const filteredIds = new Set(filteredSemanticResults.map(c => c.id));

      // Step 2: Fetch ALL conclusions and find text matches
      const extraMatches = [];
      const allData = await App.api(`workspaces/${ws.id}/conclusions/list/all`, {
        body: { filters: { observer_id: peerId } }
      });
      const allItems = allData.conclusions || [];

      for (const item of allItems) {
        if (!filteredIds.has(item.id) && item.content && item.content.toLowerCase().includes(queryLower)) {
          extraMatches.push(item);
          filteredIds.add(item.id);
        }
      }

      // Combine: filtered semantic results first (more relevant), then additional text matches
      const allResults = [...filteredSemanticResults, ...extraMatches];
      this.state.items = allResults;
      this.state.serverTotal = allResults.length;
      this.renderResults(results, allResults);
    } catch {
      this.state.items = [];
      this.state.currentQuery = null;
      results.innerHTML = '<div class="text-sm text-muted">Search failed — try a different term</div>';
    }
  },

  highlightKeyword(text, keyword) {
    if (!text || !keyword) return App.escapeHtml(text);
    const escaped = App.escapeHtml(text);
    const escapedKeyword = App.escapeHtml(keyword).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escapedKeyword})`, 'gi');
    return escaped.replace(regex, '<mark class="search-highlight">$1</mark>');
  },

  renderResults(container, items) {
    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No conclusions found</h3>
          <p>Honcho hasn't drawn any conclusions about this peer yet</p>
        </div>`;
      return;
    }

    const query = this.state.currentQuery;
    const loaded = items.length;
    const total = this.state.serverTotal || loaded;
    const pageSize = App.state.conclusionPageSize;
    // Paginate over loaded items; the true total may exceed the /list/all cap.
    const totalPages = Math.max(1, Math.ceil(loaded / pageSize));
    if (App.state.conclusionPage > totalPages) App.state.conclusionPage = totalPages;
    const pageStart = (App.state.conclusionPage - 1) * pageSize;
    const pageItems = items.slice(pageStart, pageStart + pageSize);
    const capped = total > loaded ? ` \u2014 showing first ${loaded.toLocaleString()}` : '';

    container.innerHTML = `
      <div class="text-sm text-muted mb-3">${total.toLocaleString()} conclusion${total !== 1 ? 's' : ''}${capped}</div>
      <div class="flex flex-col gap-2" id="conclusion-list">
        ${pageItems.map((c, idx) => {
          const type = this.guessType(c.content);
          const cid = c.id || `c-${idx + pageStart}`;
          const contentHtml = query ? this.highlightKeyword(c.content, query) : App.escapeHtml(c.content);
          return `
            <div class="card" data-conclusion-id="${App.escapeAttr(cid)}">
              <div class="card-header">
                <div class="flex items-center gap-2">
                  <span class="conclusion-type ${type}">
                    <span class="dot"></span>
                    ${type}
                  </span>
                  <span class="text-xs text-muted">${App.formatDate(c.created_at)}</span>
                </div>
                <button class="btn-delete-inline" data-action="delete-conclusion" data-id="${App.escapeAttr(cid)}" title="Delete conclusion">&times;</button>
              </div>
              <div style="font-size:12px;line-height:1.6;color:var(--text)">${contentHtml}</div>
              <div class="mt-2 flex gap-2">
                <span class="text-xs text-muted">Observer: <code>${App.escapeHtml(c.observer_id)}</code></span>
                <span class="text-xs text-muted">Observed: <code>${App.escapeHtml(c.observed_id)}</code></span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${total > pageSize ? App.renderPaginationControls(App.state.conclusionPage, totalPages, total, 'conclusions') : ''}
    `;
  },

  goToPage(page) {
    const total = this.state.items.length;
    const totalPages = Math.max(1, Math.ceil(total / App.state.conclusionPageSize));
    App.state.conclusionPage = Math.max(1, Math.min(page, totalPages));
    const results = document.getElementById('conclusion-results');
    if (results && this.state.items.length > 0) {
      this.renderResults(results, this.state.items);
      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  },

  async deleteItem(id, btnEl) {
    const card = btnEl.closest('.card');
    if (!card) return;
    const ws = App.state.workspace;

    Modal.confirm('Delete Conclusion', `Delete this conclusion? ${ws ? `This will attempt to remove it from Honcho via ${ws.id}.` : ''}`, async () => {
      let ok = false;
      try {
        // Try real deletion via Honcho API first
        await App.api(`workspaces/${ws.id}/conclusions/${id}`, { method: 'DELETE' });
        ok = true;
        App.toast('Conclusion deleted', 'success');
      } catch {
        // Honcho may not support conclusion deletion — fall back to soft-delete
        ok = await App.softDelete('conclusion', id);
      }
      if (ok) {
        Modal.close();
        card.style.transition = 'opacity 0.2s ease';
        card.style.opacity = '0';
        setTimeout(() => {
          card.remove();
          this.state.items = this.state.items.filter((c, i) => (c.id || `c-${i}`) !== id);
          const list = document.getElementById('conclusion-list');
          if (list && list.children.length === 0) {
            const results = document.getElementById('conclusion-results');
            results.innerHTML = `
              <div class="empty-state">
                <h3>No conclusions found</h3>
                <p>Honcho hasn't drawn any conclusions about this peer yet</p>
              </div>`;
          }
        }, 200);
      }
    });
  },

  guessType(content) {
    const lower = (content || '').toLowerCase();
    if (lower.startsWith('always ') || lower.startsWith('never ') || lower.includes('prefers ')) return 'explicit';
    if (lower.includes('therefore') || lower.includes('because') || lower.includes('likely ') || lower.includes('must ')) return 'deductive';
    return 'inductive';
  },

  async viewTrash() {
    try {
      const data = await App.api('trash/conclusions', { method: 'GET' });
      const items = data.conclusions || [];

      if (items.length === 0) {
        const body = document.createElement('div');
        body.innerHTML = `
          <div class="empty-state" style="padding:32px 0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:32px;height:32px"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            <h3>Trash is empty</h3>
            <p>No deleted conclusions</p>
          </div>`;
        Modal.show('Trashed Conclusions', [body], () => Modal.close(), { confirmText: 'Close', confirmClass: 'btn btn-ghost' });
        return;
      }

      const container = document.createElement('div');
      container.className = 'trash-list';
      container.innerHTML = items.map(item => {
        const c = item.conclusion || {};
        const cid = c.id || 'unknown';
        const content = (c.content || '(no content)').substring(0, 200);
        const wid = item.workspace_id || '?';
        const deletedAt = item.deleted_at ? App.formatDateTime(item.deleted_at) : '—';
        const type = this.guessType(c.content);
        const isTruncated = content.length < (c.content || '').length;
        return `
          <div class="trash-item" data-trash-cid="${App.escapeAttr(cid)}">
            <div class="trash-item-meta">
              <span class="conclusion-type ${type}"><span class="dot"></span> ${type}</span>
              <span class="text-xs text-muted">from <code>${App.escapeHtml(wid)}</code></span>
              <span class="text-xs text-muted">${deletedAt}</span>
            </div>
            <div class="trash-item-content">${App.escapeHtml(content)}${isTruncated ? '...' : ''}</div>
            <div class="trash-item-actions">
              <button class="btn btn-restore btn-sm" data-action="restore-conclusion" data-id="${App.escapeAttr(cid)}">Restore</button>
              <button class="btn btn-danger-ghost btn-sm" data-action="permanent-delete-conclusion" data-id="${App.escapeAttr(cid)}">Delete Forever</button>
            </div>
          </div>
        `;
      }).join('');

      Modal.show('Trashed Conclusions', [container], () => Modal.close(), { confirmText: 'Close', confirmClass: 'btn btn-ghost' });
    } catch (e) {
      App.toast(`Failed to load trash: ${e.message}`, 'error');
    }
  },

  async restoreItem(id) {
    try {
      await App.api(`trash/conclusions/${encodeURIComponent(id)}/restore`, { method: 'POST' });
      App.toast('Conclusion restored', 'success');
      // Re-render the trash modal
      Modal.close();
      this.viewTrash();
    } catch (e) {
      App.toast(`Restore failed: ${e.message}`, 'error');
    }
  },

  async permanentDeleteItem(id) {
    Modal.confirm('Delete Forever', `Permanently delete this conclusion from trash? This cannot be undone.`, async () => {
      try {
        await App.api(`trash/conclusions/${encodeURIComponent(id)}`, { method: 'DELETE' });
        App.toast('Conclusion permanently deleted', 'success');
        Modal.close();
        // Re-render the trash modal
        this.viewTrash();
      } catch (e) {
        App.toast(`Delete failed: ${e.message}`, 'error');
      }
    });
  },
};

/* ─── Messages Tab ─── */
const MessagesTab = {
  state: {
    items: [],
    offset: 0,
    limit: 20,
    allLoaded: false,
    currentSessionId: null,
    currentPeerFilter: null,
  },

  resetState() {
    this.state.items = [];
    this.state.offset = 0;
    this.state.allLoaded = false;
    this.state.currentSessionId = null;
    this.state.currentPeerFilter = null;
  },

  async render(el) {
    this.resetState();
    el.innerHTML = `
      <div class="tab-header">
        <h2>Messages</h2>
        <p>Browse messages across sessions</p>
      </div>
      <div class="search-bar">
        <select class="input" id="msg-session" style="max-width:300px" aria-label="Select session">
          <option value="">All sessions</option>
          ${App.state.sessions.map(s => `<option value="${App.escapeHtml(s.id)}">${App.escapeHtml(s.id)}</option>`).join('')}
        </select>
        <select class="input" id="msg-peer" style="max-width:200px" aria-label="Filter by peer">
          <option value="">All peers</option>
          ${App.state.peers.map(p => `<option value="${App.escapeHtml(p.id)}">${App.escapeHtml(p.id)}</option>`).join('')}
        </select>
        <button class="btn btn-primary" data-action="load-messages">Load</button>
      </div>
      <div id="msg-results">
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:32px;height:32px"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/></svg>
          <h3>Select a session</h3>
          <p>Choose a session to browse its messages</p>
        </div>
      </div>
    `;
  },

  async load() {
    const sessionId = document.getElementById('msg-session').value;
    const peerFilter = document.getElementById('msg-peer').value;
    const results = document.getElementById('msg-results');

    if (!sessionId) {
      results.innerHTML = '<div class="text-sm text-muted">Please select a session</div>';
      return;
    }

    // Reset state when loading fresh
    this.state.items = [];
    this.state.offset = 0;
    this.state.allLoaded = false;
    this.state.currentSessionId = sessionId;
    this.state.currentPeerFilter = peerFilter;

    await this.fetchMessages();
  },

  async fetchMessages() {
    const results = document.getElementById('msg-results');
    if (!results) return;

    const ws = App.state.workspace;
    const { currentSessionId, currentPeerFilter, offset, limit } = this.state;

    if (this.state.offset === 0) {
      results.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Loading...</div>';
    }

    try {
      const filters = {};
      if (currentPeerFilter) filters.peer_id = currentPeerFilter;

      const data = await App.api(`workspaces/${ws.id}/sessions/${currentSessionId}/messages/list`, {
        body: { filters, limit, offset },
      });

      const newMessages = data.items || [];
      this.state.items = offset === 0 ? newMessages : [...this.state.items, ...newMessages];
      this.state.allLoaded = newMessages.length < limit;
      this.renderMessages(results, this.state.items);
    } catch {
      results.innerHTML = '<div class="text-sm text-muted">Failed to load messages</div>';
    }
  },

  async loadMore() {
    this.state.offset = this.state.items.length;
    await this.fetchMessages();
  },

  renderMessages(container, messages) {
    if (messages.length === 0) {
      container.innerHTML = '<div class="text-sm text-muted">No messages found</div>';
      return;
    }

    const loadMoreHtml = this.state.allLoaded ? '' : `
      <div class="load-more-wrap">
        <button class="btn-load-more" data-action="load-more-messages">Load More</button>
      </div>
    `;

    container.innerHTML = `
      <div class="text-sm text-muted mb-3">${messages.length} message${messages.length !== 1 ? 's' : ''}</div>
      <div class="table-wrap" style="max-height:calc(100vh - 280px);overflow-y:auto">
        <table>
          <thead><tr><th>Peer</th><th>Content</th><th>Tokens</th><th>Time</th><th></th></tr></thead>
          <tbody>
            ${messages.map((m, idx) => {
              const mid = m.id || `m-${idx}`;
              return `
                <tr data-message-id="${App.escapeAttr(mid)}">
                  <td><code>${App.escapeHtml(m.peer_id)}</code></td>
                  <td class="truncate" title="${App.escapeHtml(m.content)}">${App.escapeHtml(m.content.substring(0, 150))}${m.content.length > 150 ? '...' : ''}</td>
                  <td class="mono">${m.token_count || '—'}</td>
                  <td class="mono">${App.formatDateTime(m.created_at)}</td>
                  <td>
                    <button class="btn-delete-inline" data-action="delete-message" data-id="${App.escapeAttr(mid)}" title="Delete message">&times;</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${loadMoreHtml}
    `;
  },

  async deleteItem(id, btnEl) {
    const row = btnEl.closest('tr');
    if (!row) return;
    const ws = App.state.workspace;

    Modal.confirm('Delete Message', `Delete this message? This will be removed locally.`, async () => {
      // Honcho does not natively support message deletion — use soft-delete
      const ok = await App.softDelete('message', id);
      if (ok) {
        Modal.close();
        row.style.transition = 'opacity 0.2s ease';
        row.style.opacity = '0';
        setTimeout(() => {
          row.remove();
          this.state.items = this.state.items.filter((m, i) => (m.id || `m-${i}`) !== id);
          const tbody = document.querySelector('#msg-results tbody');
          if (tbody && tbody.children.length === 0) {
            const results = document.getElementById('msg-results');
            results.innerHTML = '<div class="text-sm text-muted">No messages found</div>';
          }
        }, 200);
      }
    });
  }
};

/* ─── Honcho Logs ─── */
const HonchoLogs = {
  _eventSource: null,

  start() {
    const container = document.getElementById('log-container');
    const tail = document.getElementById('log-tail');
    const output = document.getElementById('log-output');
    const startBtn = document.getElementById('log-start');
    const stopBtn = document.getElementById('log-stop');
    if (!container || !tail || !output) return;

    // Close any existing stream first
    this.stop();

    const containerName = container.value;
    const tailLines = tail.value;
    const url = `/api/honcho/logs/${encodeURIComponent(containerName)}?tail=${tailLines}`;

    output.innerHTML = '<div class="log-line text-muted">Connecting to log stream...</div>';

    try {
      this._eventSource = new EventSource(url);
    } catch (e) {
      output.innerHTML = `<div class="log-line error">Failed to connect: ${App.escapeHtml(e.message)}</div>`;
      return;
    }

    this._eventSource.onopen = () => {
      // Clear the "Connecting..." message
      const firstLine = output.querySelector('.log-line.text-muted');
      if (firstLine && firstLine.textContent.includes('Connecting')) {
        firstLine.remove();
      }
    };

    this._eventSource.onmessage = (event) => {
      const text = event.data;
      if (!text) return;

      // Remove "Connecting..." placeholder if still present
      const placeholder = output.querySelector('.log-line.text-muted');
      if (placeholder && placeholder.textContent.includes('Connecting')) {
        placeholder.remove();
      }

      // Split multi-line data into individual lines
      const lines = text.split('\n');
      for (const line of lines) {
        const div = document.createElement('div');
        div.className = 'log-line';
        const upper = line.toUpperCase();
        if (upper.includes('ERROR')) div.classList.add('error');
        else if (upper.includes('WARNING') || upper.includes('WARN')) div.classList.add('warning');
        div.textContent = line;
        output.appendChild(div);
      }

      // Auto-scroll only if user is already near the bottom
      const threshold = 80;
      const nearBottom = output.scrollHeight - output.scrollTop - output.clientHeight < threshold;
      if (nearBottom) {
        output.scrollTop = output.scrollHeight;
      }
    };

    this._eventSource.onerror = () => {
      // EventSource auto-retries; only show error if we were connected and then lost it
      if (this._eventSource && this._eventSource.readyState === EventSource.CLOSED) {
        const div = document.createElement('div');
        div.className = 'log-line warning';
        div.textContent = '--- Connection lost. Click Start to reconnect. ---';
        output.appendChild(div);
        output.scrollTop = output.scrollHeight;
      }
    };

    // Update button states
    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = false;
    container.disabled = true;
    tail.disabled = true;
  },

  stop() {
    if (this._eventSource) {
      this._eventSource.close();
      this._eventSource = null;
    }

    const startBtn = document.getElementById('log-start');
    const stopBtn = document.getElementById('log-stop');
    const container = document.getElementById('log-container');
    const tail = document.getElementById('log-tail');

    if (startBtn) startBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = true;
    if (container) container.disabled = false;
    if (tail) tail.disabled = false;
  },

  clear() {
    const output = document.getElementById('log-output');
    if (output) output.innerHTML = '';
  },
};

/* ─── Settings Tab ─── */
const SettingsTab = {
  dirty: {},
  original: {},
  users: [],
  usersDirty: false,
  _syncTimer: null,
  mergeState: {
    sourceWorkspace: '',
    targetWorkspace: '',
    conflictStrategy: 'rename',
    previewResult: null,
    canExecute: false,
  },

  async render(el) {
    // Clear any existing sync timer
    if (this._syncTimer) {
      clearInterval(this._syncTimer);
      this._syncTimer = null;
    }

    el.innerHTML = `
      <div class="tab-header">
        <h2>Settings</h2>
        <p>Configure dashboard access and Honcho server models</p>
      </div>
      <div class="loading-overlay"><div class="spinner"></div> Loading settings...</div>
    `;

    // Load users and settings in parallel
    const [settingsResult, usersResult, supabaseResult] = await Promise.allSettled([
      fetch('/api/settings/read'),
      fetch('/api/settings/users'),
      fetch('/api/settings/supabase'),
    ]);

    // Handle settings load
    if (settingsResult.status === 'rejected' || !settingsResult.value.ok) {
      let msg = 'Failed to load settings';
      try {
        const err = settingsResult.value ? await settingsResult.value.json() : {};
        if (err.detail === 'env_file_not_found') msg = 'env_file_not_found';
      } catch {}
      if (msg === 'env_file_not_found') {
        el.innerHTML = `
          <div class="tab-header"><h2>Settings</h2><p>Configure dashboard access and Honcho server models</p></div>
          <div class="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
            <h3>Configuration file not found</h3>
            <p>Set HONCHO_ENV_PATH to point to your .env file</p>
          </div>`;
        return;
      }
      el.innerHTML = `
        <div class="tab-header"><h2>Settings</h2><p>Configure dashboard access and Honcho server models</p></div>
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
          <h3>Failed to load settings</h3>
          <p>${App.escapeHtml(msg)}</p>
        </div>`;
      return;
    }

    // Parse users
    this.users = [];
    this.usersDirty = false;
    if (usersResult.status === 'fulfilled' && usersResult.value.ok) {
      try {
        const uData = await usersResult.value.json();
        this.users = (uData.users || []).map(u => ({
          username: u.username || '',
          role: u.role || 'viewer',
          password: '',
          _existing: true,
          _deleted: false,
        }));
      } catch {}
    }

    // Parse Supabase config
    this._supabaseConfigured = false;
    this._supabaseData = {};
    if (supabaseResult.status === 'fulfilled' && supabaseResult.value.ok) {
      try {
        const sbData = await supabaseResult.value.json();
        this._supabaseConfigured = sbData.configured || false;
        this._supabaseData = sbData.supabase || {};
      } catch {}
    }

    try {
      const data = await settingsResult.value.json();
      this.original = this.flattenSections(data.sections);
      this.dirty = {};
      this.renderSections(el, data.sections);

      // Populate Supabase fields
      const sbUrl = document.getElementById('supabase-url');
      const sbKey = document.getElementById('supabase-key');
      const sbServiceKey = document.getElementById('supabase-service-key');
      if (sbUrl) sbUrl.value = this._supabaseData.SUPABASE_URL || '';
      if (sbKey) sbKey.value = this._supabaseData.SUPABASE_KEY || '';
      if (sbServiceKey) sbServiceKey.value = this._supabaseData.SUPABASE_SERVICE_KEY || '';
    } catch (e) {
      el.innerHTML = `
        <div class="tab-header"><h2>Settings</h2><p>Configure dashboard access and Honcho server models</p></div>
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
          <h3>Failed to load settings</h3>
          <p>${App.escapeHtml(e.message)}</p>
        </div>`;
    }
  },

  flattenSections(sections) {
    const flat = {};
    for (const [key, val] of Object.entries(sections)) {
      if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
        // Flat sections (all values are strings) — store directly
        const allStrings = Object.values(val).every(v => typeof v === 'string');
        if (allStrings && Object.keys(val).length > 0) {
          Object.assign(flat, val);
        } else if ('MODEL_CONFIG__MODEL' in val || Object.keys(val).some(k => k.startsWith('LLM_'))) {
          Object.assign(flat, val);
        } else {
          for (const [subKey, subVal] of Object.entries(val)) {
            if (typeof subVal === 'object' && subVal !== null) {
              Object.assign(flat, subVal);
            } else {
              flat[`${key}.${subKey}`] = subVal;
            }
          }
        }
      }
    }
    return flat;
  },

  renderSections(el, sections) {
    const sectionDefs = [
      { key: 'llm', title: 'LLM Provider', icon: '🔑', expanded: true },
      { key: 'embeddings', title: 'Embeddings', icon: '📐', expanded: true },
      { key: 'deriver', title: 'Deriver (Background Worker)', icon: '⚙️', expanded: false },
      { key: 'dialectic', title: 'LLM Model (Dialectic)', icon: '💬', expanded: false },
      { key: 'summary', title: 'Summary', icon: '📝', expanded: false },
      { key: 'dream', title: 'Dream', icon: '💤', expanded: false },
      { key: 'advanced', title: 'Advanced (Read-only)', icon: '🔧', expanded: false },
    ];

    let html = '<div class="flex flex-col gap-2">';

    // Dashboard Credentials section (at the very top)
    html += this.renderCredentialsSection();

    // Supabase section
    html += this.renderSupabaseSection();

    for (const def of sectionDefs) {
      const sectionData = sections[def.key];
      const dirtyKeys = this.getSectionDirtyKeys(def.key, sectionData);
      const dirtyDot = dirtyKeys.length > 0 ? '<span class="settings-dirty-dot"></span>' : '';

      html += `
        <div class="accordion ${def.expanded ? 'open' : ''}" data-section="${def.key}">
          <div class="accordion-header" data-action="toggle-accordion">
            <div class="flex items-center gap-2">
              <span>${def.title}</span>
              ${dirtyDot}
            </div>
            <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </div>
          <div class="accordion-body">
            <div class="accordion-content">
              ${this.renderSectionFields(def.key, sectionData)}
            </div>
          </div>
        </div>
      `;
    }

    // Workspace Merge section (between advanced and sticky bar)
    html += this.renderMergeSection();

    // Sync section
    html += this.renderSyncSection();

    // Honcho Logs section
    html += this.renderHonchoLogsSection();

    html += `
      <div class="settings-sticky-bar">
        <button class="btn btn-ghost" data-action="settings-backup">Create Backup</button>
        <button class="btn btn-ghost" data-action="settings-restore">Restore Backup</button>
        <button class="btn btn-primary" data-action="settings-apply" style="background:var(--green);color:var(--surface)">Save & Restart</button>
      </div>
    </div>`;

    el.innerHTML = html;
    this.bindEvents(el);
    this.updateDirtyIndicators(el);
  },

  renderCredentialsSection() {
    const visibleUsers = this.users.filter(u => !u._deleted);
    const rows = visibleUsers.map((u, idx) => {
      const isNew = !u._existing;
      const displayName = isNew ? '' : App.escapeHtml(u.username);
      const pwPlaceholder = isNew ? '' : '••••';
      return `
        <div class="credentials-row" data-credential-idx="${idx}">
          <input type="text" class="input" placeholder="username" value="${displayName}" data-cred-field="username" ${u._existing ? 'readonly' : ''}>
          <select class="input" data-cred-field="role">
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
            <option value="editor" ${u.role === 'editor' ? 'selected' : ''}>Editor</option>
            <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>Viewer</option>
          </select>
          <input type="password" class="input" placeholder="${pwPlaceholder}" value="" data-cred-field="password">
          <button class="btn-delete-inline" data-action="credential-delete" data-credential-idx="${idx}" title="Remove user">&times;</button>
        </div>
      `;
    }).join('');

    const noUsers = visibleUsers.length === 0
      ? '<div class="text-sm text-muted" style="padding:8px 0">No users configured. Add a user to enable dashboard access.</div>'
      : '';

    return `
      <div class="accordion open" data-section="credentials">
        <div class="accordion-header" data-action="toggle-accordion">
          <div class="flex items-center gap-2">
            <span>🔐 Dashboard Access</span>
          </div>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="accordion-body">
          <div class="accordion-content">
            <div class="credentials-list" id="credentials-list">
              ${rows}
            </div>
            ${noUsers}
            <div class="flex gap-2 mt-3">
              <button class="btn btn-ghost" data-action="credential-add">+ Add User</button>
              <button class="btn btn-primary" data-action="credential-save">Save Credentials</button>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  renderSupabaseSection() {
    const statusDot = this._supabaseConfigured
      ? '<span class="status-dot status-dot-green"></span><span class="text-xs" style="color:var(--green)">Configured</span>'
      : '<span class="status-dot status-dot-gray"></span><span class="text-xs text-muted">Not Configured</span>';

    return `
      <div class="accordion" data-section="supabase">
        <div class="accordion-header" data-action="toggle-accordion">
          <div class="flex items-center gap-2">
            <span>⚡ Supabase</span>
            ${statusDot}
          </div>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="accordion-body">
          <div class="accordion-content">
            <div class="text-xs text-muted mb-2">Supabase credentials for dashboard auth and database storage. Changes take effect immediately.</div>
            <div class="flex flex-col gap-2">
              <div class="settings-field">
                <label>Project URL</label>
                <input type="text" class="input" id="supabase-url" placeholder="https://your-project.supabase.co" value="">
              </div>
              <div class="settings-field">
                <label>Anon Key (public)</label>
                <div class="settings-masked">
                  <input type="password" class="input" id="supabase-key" data-key="supabase-key" value="" placeholder="••••">
                  <button class="settings-mask-toggle" data-action="toggle-mask" data-key="supabase-key">show</button>
                </div>
              </div>
              <div class="settings-field">
                <label>Service Role Key (secret)</label>
                <div class="settings-masked">
                  <input type="password" class="input" id="supabase-service-key" data-key="supabase-service-key" value="" placeholder="••••">
                  <button class="settings-mask-toggle" data-action="toggle-mask" data-key="supabase-service-key">show</button>
                </div>
              </div>
            </div>
            <div class="flex gap-2 mt-3">
              <button class="btn btn-primary" data-action="supabase-save">Save Supabase Config</button>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  getSectionDirtyKeys(sectionKey, sectionData) {
    if (!sectionData) return [];
    if (typeof sectionData === 'object' && !Array.isArray(sectionData)) {
      const keys = [];
      for (const [k, v] of Object.entries(sectionData)) {
        if (typeof v === 'object' && v !== null) {
          for (const [subK, subV] of Object.entries(v)) {
            if (this.dirty[subK] !== undefined && this.dirty[subK] !== subV) {
              keys.push(subK);
            }
          }
        } else {
          if (this.dirty[k] !== undefined && this.dirty[k] !== v) {
            keys.push(k);
          }
        }
      }
      return keys;
    }
    return [];
  },

  renderSectionFields(sectionKey, data) {
    if (!data) return '';

    if (sectionKey === 'dream') {
      let html = '';
      const groups = [
        { title: 'Deduction', prefix: 'DREAM_DEDUCTION' },
        { title: 'Induction', prefix: 'DREAM_INDUCTION' },
      ];
      for (const group of groups) {
        const groupData = {};
        for (const [k, v] of Object.entries(data)) {
          if (k.includes(group.prefix)) groupData[k] = v;
        }
        html += `
          <div class="mb-3">
            <div class="text-xs font-medium text-muted mb-2" style="text-transform:uppercase;letter-spacing:0.05em">${group.title}</div>
            <div class="flex flex-col gap-2">
              ${Object.entries(groupData).map(([key, val]) => this.renderField(key, val)).join('')}
            </div>
          </div>
        `;
      }
      return html;
    }

    if (typeof data === 'object' && !Array.isArray(data)) {
      return `<div class="flex flex-col gap-2">${Object.entries(data).map(([key, val]) => this.renderField(key, val)).join('')}</div>`;
    }

    return '';
  },

  addUser() {
    // Before adding, save any current form state
    this.collectUsersFromDOM();
    this.users.push({ username: '', role: 'viewer', password: '', _existing: false, _deleted: false });
    this.renderCredentialList();
  },

  deleteUser(idx) {
    this.collectUsersFromDOM();
    const visibleUsers = this.users.filter(u => !u._deleted);
    const target = visibleUsers[idx];
    if (target) {
      if (target._existing) {
        target._deleted = true;
      } else {
        // Remove brand-new users entirely
        const realIdx = this.users.indexOf(target);
        this.users.splice(realIdx, 1);
      }
    }
    this.renderCredentialList();
  },

  collectUsersFromDOM() {
    const visibleUsers = this.users.filter(u => !u._deleted);
    const rows = document.querySelectorAll('.credentials-row');
    rows.forEach((row, idx) => {
      const u = visibleUsers[idx];
      if (!u) return;
      const usernameInput = row.querySelector('[data-cred-field="username"]');
      const roleSelect = row.querySelector('[data-cred-field="role"]');
      const passwordInput = row.querySelector('[data-cred-field="password"]');
      if (usernameInput) u.username = usernameInput.value.trim();
      if (roleSelect) u.role = roleSelect.value;
      if (passwordInput && passwordInput.value) u.password = passwordInput.value;
    });
  },

  renderCredentialList() {
    const container = document.getElementById('credentials-list');
    if (!container) return;
    const visibleUsers = this.users.filter(u => !u._deleted);
    if (visibleUsers.length === 0) {
      container.innerHTML = '';
      // Also re-render to show the "no users" message
      const section = container.closest('[data-section="credentials"]');
      if (section) {
        const content = section.querySelector('.accordion-content');
        if (content) {
          // Replace just the list and no-users msg
          const existingMsg = content.querySelector('.text-sm.text-muted');
          if (existingMsg) existingMsg.remove();
          const msg = document.createElement('div');
          msg.className = 'text-sm text-muted';
          msg.style.cssText = 'padding:8px 0';
          msg.textContent = 'No users configured. Add a user to enable dashboard access.';
          content.insertBefore(msg, content.querySelector('.flex.gap-2.mt-3'));
        }
      }
      return;
    }
    container.innerHTML = visibleUsers.map((u, idx) => {
      const isNew = !u._existing;
      const displayName = isNew ? '' : App.escapeHtml(u.username);
      const pwPlaceholder = isNew ? '' : '••••';
      return `
        <div class="credentials-row" data-credential-idx="${idx}">
          <input type="text" class="input" placeholder="username" value="${displayName}" data-cred-field="username" ${u._existing ? 'readonly' : ''}>
          <select class="input" data-cred-field="role">
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
            <option value="editor" ${u.role === 'editor' ? 'selected' : ''}>Editor</option>
            <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>Viewer</option>
          </select>
          <input type="password" class="input" placeholder="${pwPlaceholder}" value="" data-cred-field="password">
          <button class="btn-delete-inline" data-action="credential-delete" data-credential-idx="${idx}" title="Remove user">&times;</button>
        </div>
      `;
    }).join('');
    // Remove "no users" message if present
    const section = container.closest('[data-section="credentials"]');
    if (section) {
      const noMsg = section.querySelector('.accordion-content > .text-sm.text-muted');
      if (noMsg) noMsg.remove();
    }
    // Re-bind delete buttons
    container.querySelectorAll('[data-action="credential-delete"]').forEach(btn => {
      btn.addEventListener('click', () => this.deleteUser(parseInt(btn.dataset.credentialIdx)));
    });
  },

  async saveUsers() {
    this.collectUsersFromDOM();
    // Filter out users with no username (empty new rows)
    const payload = this.users
      .filter(u => !u._deleted && u.username)
      .map(u => {
        const entry = { username: u.username, role: u.role };
        // Only send password if it was changed (not the placeholder)
        if (u.password && u.password !== '••••') {
          entry.password = u.password;
        }
        return entry;
      });

    try {
      const res = await fetch('/api/settings/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: payload }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);

      // Refresh users from server
      const freshRes = await fetch('/api/settings/users');
      if (freshRes.ok) {
        const freshData = await freshRes.json();
        this.users = (freshData.users || []).map(u => ({
          username: u.username || '',
          role: u.role || 'viewer',
          password: '',
          _existing: true,
          _deleted: false,
        }));
      }
      this.usersDirty = false;
      App.toast('Credentials saved', 'success');
      this.renderCredentialList();
    } catch (e) {
      App.toast(`Failed to save credentials: ${e.message}`, 'error');
    }
  },

  async saveSupabase() {
    const url = document.getElementById('supabase-url')?.value.trim() || '';
    const key = document.getElementById('supabase-key')?.value.trim() || '';
    const serviceKey = document.getElementById('supabase-service-key')?.value.trim() || '';

    try {
      const res = await fetch('/api/settings/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          SUPABASE_URL: url,
          SUPABASE_KEY: key,
          SUPABASE_SERVICE_KEY: serviceKey,
        }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);

      this._supabaseConfigured = !!(url && key && serviceKey);
      this._supabaseData = { SUPABASE_URL: url, SUPABASE_KEY: key, SUPABASE_SERVICE_KEY: serviceKey };

      // Update status indicator
      const accordion = document.querySelector('[data-section="supabase"]');
      if (accordion) {
        const header = accordion.querySelector('.accordion-header > .flex');
        if (header) {
          const dot = header.querySelector('.status-dot');
          const label = header.querySelector('.text-xs');
          if (dot && label) {
            if (this._supabaseConfigured) {
              dot.className = 'status-dot status-dot-green';
              label.className = 'text-xs';
              label.style.color = 'var(--green)';
              label.textContent = 'Configured';
            } else {
              dot.className = 'status-dot status-dot-gray';
              label.className = 'text-xs text-muted';
              label.style.color = '';
              label.textContent = 'Not Configured';
            }
          }
        }
      }

      App.toast('Supabase config saved', 'success');
    } catch (e) {
      App.toast(`Failed to save Supabase config: ${e.message}`, 'error');
    }
  },

  renderMergeSection() {
    const workspaces = App.state.workspaces;
    const ms = this.mergeState;

    const wsOptions = workspaces.map(w =>
      `<option value="${App.escapeAttr(w.id)}">${App.escapeHtml(w.id)}</option>`
    ).join('');

    const strategyOptions = [
      { value: 'skip', label: 'Skip (don\'t merge conflicting items)' },
      { value: 'rename', label: 'Rename (add -merged suffix)' },
    ];

    const strategyRadios = strategyOptions.map(opt => `
      <label class="merge-strategy-option">
        <input type="radio" name="merge-strategy" value="${opt.value}" ${ms.conflictStrategy === opt.value ? 'checked' : ''}>
        <span>${opt.label}</span>
      </label>
    `).join('');

    const previewHtml = ms.previewResult ? this.renderMergePreview(ms.previewResult) : '';

    return `
      <div class="accordion" data-section="merge">
        <div class="accordion-header" data-action="toggle-accordion">
          <div class="flex items-center gap-2">
            <span>🔀 Workspace Merge</span>
          </div>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="accordion-body">
          <div class="accordion-content">
            <div class="merge-warning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              <span>Merging workspaces is a destructive operation. Preview before executing.</span>
            </div>

            <div class="merge-fields">
              <div class="settings-field">
                <label>Source Workspace</label>
                <select class="input" id="merge-source-ws" aria-label="Source workspace">
                  <option value="">Select source...</option>
                  ${wsOptions}
                </select>
              </div>

              <div class="settings-field">
                <label>Target Workspace</label>
                <select class="input" id="merge-target-ws" aria-label="Target workspace">
                  <option value="">Select target...</option>
                  ${wsOptions}
                </select>
              </div>
            </div>

            <div class="settings-field">
              <label>Conflict Strategy</label>
              <div class="merge-strategy-list">
                ${strategyRadios}
              </div>
            </div>

            <div class="merge-actions">
              <button class="btn btn-ghost" data-action="merge-preview" id="merge-preview-btn">Preview Merge</button>
              <button class="btn btn-primary" data-action="merge-execute" id="merge-execute-btn" disabled style="background:var(--destructive);color:#fff">Execute Merge</button>
            </div>

            <div id="merge-preview-results">
              ${previewHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  },

  renderMergePreview(result) {
    if (!result) return '';

    const strategy = this.mergeState.conflictStrategy;
    const strategyLabel = strategy === 'skip' ? 'skipped' : 'renamed with -merged suffix';
    const strategyAction = strategy === 'skip' ? 'will be skipped (not copied)' : 'will be renamed (id-merged)';
    const strategyActionSessions = strategy === 'skip' ? 'will be skipped (not copied)' : 'will be renamed (id-merged)';

    const nonConflicting = result.non_conflicting || [];
    const conflicts = result.conflicts || [];
    const conflictDetails = result.conflict_details || [];
    const sessionConflicts = result.session_conflicts || [];
    const sessionsNonConflicting = result.sessions_non_conflicting || 0;
    const sessionsConflicting = result.sessions_conflicting || 0;

    // Build conflict detail map for peer creation dates
    const detailMap = {};
    for (const d of conflictDetails) {
      detailMap[d.id] = d;
    }

    // Peer sections
    let peerCopyHtml = '';
    if (nonConflicting.length > 0) {
      const names = nonConflicting.map(id => `<code>${App.escapeHtml(id)}</code>`).join(', ');
      peerCopyHtml = `
        <div class="merge-preview-section">
          <div class="merge-preview-section-title" style="color:var(--green)">
            Would be copied (${nonConflicting.length})
          </div>
          <div class="merge-preview-id-list">${names}</div>
        </div>
      `;
    } else {
      peerCopyHtml = `
        <div class="merge-preview-section">
          <div class="merge-preview-section-title" style="color:var(--text-dim)">
            Would be copied (0)
          </div>
          <div class="text-xs text-muted">All source peers already exist in the target workspace</div>
        </div>
      `;
    }

    let peerConflictHtml = '';
    if (conflicts.length > 0) {
      const conflictEntries = conflicts.map(id => {
        const detail = detailMap[id];
        let meta = '';
        if (detail) {
          const srcDate = detail.source_created && detail.source_created !== 'unknown'
            ? `source created ${App.formatDate(detail.source_created)}` : '';
          const tgtDate = detail.target_created && detail.target_created !== 'unknown'
            ? `target created ${App.formatDate(detail.target_created)}` : '';
          const parts = [srcDate, tgtDate].filter(Boolean);
          if (parts.length > 0) meta = ` <span class="text-muted">(${parts.join(' / ')})</span>`;
        }
        return `<code>${App.escapeHtml(id)}</code>${meta}`;
      }).join('');

      peerConflictHtml = `
        <div class="merge-preview-section">
          <div class="merge-preview-section-title" style="color:var(--amber)">
            Conflicts (${conflicts.length})
          </div>
          <div class="merge-preview-id-list">${conflictEntries}</div>
          <div class="text-xs text-muted mt-1">
            These exist in both workspaces and ${strategyAction}.
          </div>
        </div>
      `;
    }

    // Session sections
    let sessionCopyHtml = `
      <div class="merge-preview-section">
        <div class="merge-preview-section-title" style="color:var(--green)">
          Would be copied (${sessionsNonConflicting})
        </div>
        ${sessionsNonConflicting === 0
          ? '<div class="text-xs text-muted">All source sessions already exist in the target workspace</div>'
          : `<div class="text-xs text-muted">${sessionsNonConflicting} session${sessionsNonConflicting !== 1 ? 's' : ''} unique to the source will be created in the target</div>`
        }
      </div>
    `;

    let sessionConflictHtml = '';
    if (sessionConflicts.length > 0) {
      const sessionNames = sessionConflicts.map(id => `<code>${App.escapeHtml(id)}</code>`).join(', ');
      sessionConflictHtml = `
        <div class="merge-preview-section">
          <div class="merge-preview-section-title" style="color:var(--amber)">
            Conflicts (${sessionConflicts.length})
          </div>
          <div class="merge-preview-id-list">${sessionNames}</div>
          <div class="text-xs text-muted mt-1">
            These exist in both workspaces and ${strategyActionSessions}.
          </div>
        </div>
      `;
    }

    // Summary stats line
    const totalWillCopy = nonConflicting.length + sessionsNonConflicting;
    const totalConflicts = conflicts.length + sessionConflicts;
    const totalWillSkipOrRename = totalConflicts;

    return `
      <div class="merge-preview-box">
        <div class="merge-preview-header">Preview Results</div>

        <div class="merge-preview-stats">
          <div class="merge-stat">
            <span class="merge-stat-label">Source:</span>
            <span>${result.source_peers || 0} peers, ${result.source_sessions || 0} sessions</span>
          </div>
          <div class="merge-stat">
            <span class="merge-stat-label">Target:</span>
            <span>${result.target_peers || 0} peers, ${result.target_sessions || 0} sessions</span>
          </div>
          <div class="merge-stat">
            <span class="merge-stat-label">Action:</span>
            <span>${totalWillCopy} item${totalWillCopy !== 1 ? 's' : ''} will be copied, ${totalWillSkipOrRename} conflict${totalWillSkipOrRename !== 1 ? 's' : ''} ${strategyLabel}</span>
          </div>
        </div>

        <div class="merge-preview-section-group">
          <div class="merge-preview-group-header">Peers</div>
          ${peerCopyHtml}
          ${peerConflictHtml}
        </div>

        <div class="merge-preview-section-group">
          <div class="merge-preview-group-header">Sessions</div>
          ${sessionCopyHtml}
          ${sessionConflictHtml}
        </div>

        <div class="merge-preview-note">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          <span>Merge only copies peers and session structure. <strong>Messages, conclusions, and peer memory are NOT transferred.</strong></span>
        </div>
      </div>
    `;
  },

  async previewMerge() {
    const sourceId = document.getElementById('merge-source-ws')?.value;
    const targetId = document.getElementById('merge-target-ws')?.value;
    const strategy = document.querySelector('input[name="merge-strategy"]:checked')?.value || 'rename';

    if (!sourceId || !targetId) {
      App.toast('Select both source and target workspaces', 'warning');
      return;
    }
    if (sourceId === targetId) {
      App.toast('Source and target must be different', 'warning');
      return;
    }

    const previewBtn = document.getElementById('merge-preview-btn');
    const executeBtn = document.getElementById('merge-execute-btn');
    const resultsDiv = document.getElementById('merge-preview-results');

    previewBtn.disabled = true;
    previewBtn.textContent = 'Previewing...';
    resultsDiv.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Loading preview...</div>';

    try {
      const result = await App.api('workspaces/merge/preview', {
        body: {
          source_workspace_id: sourceId,
          target_workspace_id: targetId,
          conflict_strategy: strategy,
        }
      });

      this.mergeState.previewResult = result;
      this.mergeState.canExecute = true;
      this.mergeState.sourceWorkspace = sourceId;
      this.mergeState.targetWorkspace = targetId;
      this.mergeState.conflictStrategy = strategy;

      resultsDiv.innerHTML = this.renderMergePreview(result);
      executeBtn.disabled = false;

      previewBtn.textContent = 'Preview Merge';
      previewBtn.disabled = false;
    } catch (e) {
      resultsDiv.innerHTML = `<div class="text-sm" style="color:var(--destructive)">Preview failed: ${App.escapeHtml(e.message)}</div>`;
      previewBtn.textContent = 'Preview Merge';
      previewBtn.disabled = false;
      executeBtn.disabled = true;
    }
  },

  async executeMerge() {
    const ms = this.mergeState;
    if (!ms.canExecute || !ms.sourceWorkspace || !ms.targetWorkspace) {
      App.toast('Run a preview first', 'warning');
      return;
    }

    const executeBtn = document.getElementById('merge-execute-btn');
    const resultsDiv = document.getElementById('merge-preview-results');

    Modal.confirm(
      'Execute Workspace Merge',
      `Merge "${ms.sourceWorkspace}" into "${ms.targetWorkspace}" using "${ms.conflictStrategy}" strategy? This cannot be undone.`,
      async () => {
        executeBtn.disabled = true;
        executeBtn.textContent = 'Merging...';
        resultsDiv.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Merging workspaces...</div>';

        try {
          const result = await App.api('workspaces/merge', {
            body: {
              source_workspace_id: ms.sourceWorkspace,
              target_workspace_id: ms.targetWorkspace,
              conflict_strategy: ms.conflictStrategy,
            }
          });

          // Reset merge state
          ms.previewResult = null;
          ms.canExecute = false;

          resultsDiv.innerHTML = '';
          executeBtn.textContent = 'Execute Merge';
          executeBtn.disabled = true;

          App.toast('Merge completed successfully', 'success');

          // Refresh workspace data
          await App.loadWorkspaces();
          App.renderTab(App.state.activeTab);
        } catch (e) {
          resultsDiv.innerHTML = `<div class="text-sm" style="color:var(--destructive)">Merge failed: ${App.escapeHtml(e.message)}</div>`;
          executeBtn.textContent = 'Execute Merge';
          executeBtn.disabled = false;
        }
      }
    );
  },

  renderField(key, value) {
    const isApiKey = key.includes('API_KEY');
    const isUrl = key.includes('BASE_URL') || key.includes('CACHE_URL') || key.includes('DB_CONNECTION');
    const isNumber = key.includes('DIMENSIONS');
    const isReadonly = key.includes('DB_CONNECTION') || key.includes('CACHE_') || key.includes('VECTOR_STORE') || key === 'LOG_LEVEL' || key === 'AUTH_USE_AUTH';
    const displayValue = this.dirty[key] !== undefined ? this.dirty[key] : value;

    const label = key.split('__').pop().replace(/_/g, ' ');
    const friendlyKey = key.split('__').slice(-2).join(' > ');

    if (isApiKey) {
      return `
        <div class="settings-field">
          <label>${App.escapeHtml(label)}</label>
          <div class="settings-masked">
            <input type="password" class="input" data-key="${App.escapeAttr(key)}" value="${App.escapeAttr(displayValue)}" ${isReadonly ? 'readonly' : ''}>
            <button class="settings-mask-toggle" data-action="toggle-mask" data-key="${App.escapeAttr(key)}">show</button>
          </div>
        </div>
      `;
    }

    if (isNumber) {
      return `
        <div class="settings-field">
          <label>${App.escapeHtml(label)}</label>
          <input type="number" class="input" data-key="${App.escapeAttr(key)}" value="${App.escapeAttr(displayValue)}" ${isReadonly ? 'readonly' : ''}>
        </div>
      `;
    }

    if (isUrl || key.includes('MODEL') || key.includes('TRANSPORT')) {
      return `
        <div class="settings-field">
          <label>${App.escapeHtml(label)}</label>
          <input type="text" class="input" data-key="${App.escapeAttr(key)}" value="${App.escapeAttr(displayValue)}" ${isReadonly ? 'readonly' : ''} placeholder="${App.escapeAttr(key)}">
        </div>
      `;
    }

    return `
      <div class="settings-field">
        <label>${App.escapeHtml(label)}</label>
        <input type="text" class="input" data-key="${App.escapeAttr(key)}" value="${App.escapeAttr(displayValue)}" ${isReadonly ? 'readonly' : ''}>
      </div>
    `;
  },

  bindEvents(el) {
    el.querySelectorAll('[data-action="toggle-accordion"]').forEach(header => {
      header.setAttribute('role', 'button');
      header.setAttribute('tabindex', '0');
      const accordion = header.closest('.accordion');
      header.setAttribute('aria-expanded', accordion.classList.contains('open') ? 'true' : 'false');
      header.addEventListener('click', () => {
        accordion.classList.toggle('open');
        header.setAttribute('aria-expanded', accordion.classList.contains('open') ? 'true' : 'false');
      });
      header.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          accordion.classList.toggle('open');
          header.setAttribute('aria-expanded', accordion.classList.contains('open') ? 'true' : 'false');
        }
      });
    });

    el.querySelectorAll('[data-action="toggle-mask"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = el.querySelector(`input[data-key="${btn.dataset.key}"]`);
        if (input.type === 'password') {
          input.type = 'text';
          btn.textContent = 'hide';
        } else {
          input.type = 'password';
          btn.textContent = 'show';
        }
      });
    });

    el.querySelectorAll('input[data-key]').forEach(input => {
      input.addEventListener('input', () => {
        this.dirty[input.dataset.key] = input.value;
        this.updateDirtyIndicators(el);
      });
    });

    el.querySelector('[data-action="settings-apply"]')?.addEventListener('click', () => this.applyAndRestart(el));
    el.querySelector('[data-action="settings-backup"]')?.addEventListener('click', () => this.backup(el));
    el.querySelector('[data-action="settings-restore"]')?.addEventListener('click', () => this.restore(el));

    // Merge event handlers
    el.querySelector('[data-action="merge-preview"]')?.addEventListener('click', () => this.previewMerge());
    el.querySelector('[data-action="merge-execute"]')?.addEventListener('click', () => this.executeMerge());

    // Credentials event handlers
    el.querySelector('[data-action="credential-add"]')?.addEventListener('click', () => this.addUser());
    el.querySelector('[data-action="credential-save"]')?.addEventListener('click', () => this.saveUsers());

    // Supabase event handlers
    el.querySelector('[data-action="supabase-save"]')?.addEventListener('click', () => this.saveSupabase());

    el.querySelectorAll('[data-action="credential-delete"]').forEach(btn => {
      btn.addEventListener('click', () => this.deleteUser(parseInt(btn.dataset.credentialIdx)));
    });
  },

  updateDirtyIndicators(el) {
    const dirtyCount = Object.keys(this.dirty).length;
    const applyBtn = el.querySelector('[data-action="settings-apply"]');
    if (applyBtn) applyBtn.disabled = dirtyCount === 0;
  },

  async applyAndRestart(el) {
    const applyBtn = el.querySelector('[data-action="settings-apply"]');
    applyBtn.disabled = true;
    applyBtn.textContent = 'Saving...';

    try {
      const writeRes = await fetch('/api/settings/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: this.dirty }),
      });
      if (!writeRes.ok) throw new Error('Write failed');

      applyBtn.textContent = 'Restarting...';
      const restartRes = await fetch('/api/settings/restart', { method: 'POST' });
      if (!restartRes.ok) throw new Error('Restart failed');

      this.original = { ...this.original, ...this.dirty };
      this.dirty = {};
      this.updateDirtyIndicators(el);

      applyBtn.textContent = 'Waiting for server...';
      await this.waitForHealth();

      applyBtn.textContent = 'Done';
      setTimeout(() => { applyBtn.textContent = 'Save & Restart'; applyBtn.disabled = false; }, 2000);
    } catch (e) {
      applyBtn.textContent = 'Failed';
      setTimeout(() => { applyBtn.textContent = 'Save & Restart'; applyBtn.disabled = false; }, 2000);
    }
  },

  async waitForHealth() {
    const MAX_RETRIES = 30;
    const RETRY_DELAY_MS = 2000;
    // Use an explicit origin so the health check always goes to the same
    // place the page was loaded from (matters when a reverse proxy is in
    // play and only certain prefixes are forwarded).
    const healthUrl = `${window.location.origin}/api/health`;
    for (let i = 0; i < MAX_RETRIES; i++) {
      try {
        const res = await fetch(healthUrl);
        const data = await res.json();
        if (data.status === 'ok') return true;
      } catch {}
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    }
    return false;
  },

  async backup(el) {
    try {
      const res = await fetch('/api/settings/backup', { method: 'POST' });
      if (!res.ok) throw new Error('Backup failed');
      const btn = el.querySelector('[data-action="settings-backup"]');
      btn.textContent = 'Backed up';
      setTimeout(() => { btn.textContent = 'Create Backup'; }, 2000);
    } catch (e) {
      App.toast(`Backup failed: ${e.message}`, 'error');
    }
  },

  async restore(el) {
    try {
      const res = await fetch('/api/settings/backups');
      if (!res.ok) throw new Error('Failed to list backups');
      const data = await res.json();
      const backups = data.backups || [];

      if (backups.length === 0) {
        App.toast('No backups found', 'warning');
        return;
      }

      // Build backup list for modal
      const listDiv = document.createElement('div');
      listDiv.className = 'backup-list';
      backups.forEach((b, idx) => {
        const item = document.createElement('label');
        item.className = 'backup-item';
        item.innerHTML = `
          <input type="radio" name="backup-pick" value="${App.escapeAttr(b.filename)}" ${idx === 0 ? 'checked' : ''}>
          <div class="backup-info">
            <div class="backup-name">${App.escapeHtml(b.filename)}</div>
            <div class="backup-meta">${App.formatDateTime(b.modified)} &middot; ${(b.size / 1024).toFixed(1)} KB</div>
          </div>
        `;
        listDiv.appendChild(item);
      });

      Modal.show('Restore Backup', [
        listDiv,
        (() => {
          const note = document.createElement('div');
          note.className = 'text-xs text-muted mt-2';
          note.textContent = 'Select a backup and confirm. The server will restart after restoring.';
          return note;
        })(),
      ], async () => {
        const selected = document.querySelector('input[name="backup-pick"]:checked');
        if (!selected) return;
        const filename = selected.value;

        Modal.close();

        // Show progress
        const progressDiv = document.createElement('div');
        progressDiv.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Restoring...</div>';
        document.getElementById('modal-root').appendChild(progressDiv);

        try {
          await fetch('/api/settings/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename }),
          });
          progressDiv.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Restarting...</div>';
          await fetch('/api/settings/restart', { method: 'POST' });
          setTimeout(() => this.render(el), 3000);
        } catch {
          progressDiv.remove();
          App.toast('Restore failed', 'error');
        }
      }, { confirmText: 'Restore' });
    } catch (e) {
      App.toast(`Failed to load backups: ${e.message}`, 'error');
    }
  },

  renderSyncSection() {
    return `
      <div class="accordion" data-section="sync">
        <div class="accordion-header" data-action="toggle-accordion">
          <div class="flex items-center gap-2">
            <span>🔄 Sync</span>
          </div>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="accordion-body">
          <div class="accordion-content">
            <div class="text-xs text-muted mb-2">Manually trigger a sync to Honcho and monitor queue status.</div>
            <div class="flex gap-2 mb-3">
              <button class="btn btn-primary" data-action="sync-trigger" id="sync-trigger-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px"><path d="M21 12a9 9 0 0 1-9 9m9-9a9 9 0 0 0-9-9m9 9H3m9 9a9 9 0 0 1-9-9m9 9c1.66 0 3-4.03 3-9s-1.34-9-3-9m0 18c-1.66 0-3-4.03-3-9s1.34-9 3-9"/></svg>
                Sync Now
              </button>
              <button class="btn btn-ghost" data-action="sync-refresh" id="sync-refresh-btn">Refresh Status</button>
            </div>
            <div id="sync-status-display">
              <div class="sync-status-empty text-sm text-muted" style="padding:12px;text-align:center;border:1px dashed var(--border);border-radius:var(--radius-sm)">
                Click "Refresh Status" to check queue status
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  renderHonchoLogsSection() {
    return `
      <div class="accordion" data-section="honcho-logs">
        <div class="accordion-header" data-action="toggle-accordion">
          <div class="flex items-center gap-2">
            <span>📋 Honcho Logs</span>
          </div>
          <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="accordion-body">
          <div class="accordion-content">
            <div class="text-xs text-muted mb-2">Live log viewer for Honcho Docker containers. Stream logs in real time via SSE.</div>
            <div class="log-controls">
              <select id="log-container" class="input" style="max-width:220px" aria-label="Select container">
                <option value="deriver">Deriver (background worker)</option>
                <option value="api">API Server</option>
              </select>
              <button class="btn btn-primary btn-sm" id="log-start" data-action="log-start">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                Start
              </button>
              <button class="btn btn-ghost btn-sm" id="log-stop" data-action="log-stop" disabled>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                Stop
              </button>
              <button class="btn btn-ghost btn-sm" id="log-clear" data-action="log-clear">Clear</button>
              <select id="log-tail" class="input" style="max-width:150px" aria-label="Tail size">
                <option value="100">Last 100 lines</option>
                <option value="200" selected>Last 200 lines</option>
                <option value="500">Last 500 lines</option>
                <option value="1000">Last 1000 lines</option>
              </select>
            </div>
            <div id="log-output" class="log-output"></div>
          </div>
        </div>
      </div>
    `;
  },

  async triggerSync() {
    const ws = App.state.workspace;
    if (!ws) {
      App.toast('No workspace selected', 'warning');
      return;
    }

    // Update all sync trigger buttons (sidebar + settings tab)
    const syncBtns = document.querySelectorAll('[data-action="sync-trigger"]');
    const originalContents = [];
    syncBtns.forEach(btn => {
      originalContents.push(btn.innerHTML);
      btn.disabled = true;
      btn.innerHTML = '<div class="spinner" style="width:14px;height:14px;border-width:1.5px"></div> Syncing...';
    });

    try {
      const observer = (App.state.peers && App.state.peers.length > 0) ? App.state.peers[0].id : undefined;
      await App.api('sync/trigger', { body: { workspace_id: ws.id, observer, dream_type: 'omni' } });
      App.toast('Sync triggered successfully', 'success');
      // Auto-refresh sidebar indicator and settings tab status
      setTimeout(() => {
        App.refreshSyncIndicator();
        if (typeof SettingsTab.refreshSyncStatus === 'function') SettingsTab.refreshSyncStatus();
      }, 2000);
    } catch (e) {
      App.toast(`Sync failed: ${e.message}`, 'error');
    } finally {
      syncBtns.forEach((btn, i) => {
        btn.disabled = false;
        btn.innerHTML = originalContents[i];
      });
    }
  },

  async refreshSyncStatus() {
    const ws = App.state.workspace;
    if (!ws) return;

    const display = document.getElementById('sync-status-display');
    if (!display) return;

    display.innerHTML = '<div class="loading-overlay" style="padding:24px 0"><div class="spinner"></div> Loading status...</div>';

    const refreshBtn = document.getElementById('sync-refresh-btn');
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.innerHTML = '<div class="spinner" style="width:12px;height:12px;border-width:1.5px"></div> Refreshing...';
    }

    try {
      const data = await App.api(`sync/status/${ws.id}`, { method: 'GET' });

      const lastSync = data.last_sync || data.last_dream || null;
      const representationPending = data.representation_tasks_pending ?? data.deriver_pending ?? '—';
      const summaryPending = data.summary_tasks_pending ?? '—';
      const dreamPending = data.dream_tasks_pending ?? '—';

      const formatPending = (val) => {
        if (val === '—' || val === null || val === undefined) return '<span class="text-muted">—</span>';
        const num = parseInt(val, 10);
        if (isNaN(num)) return `<span class="text-muted">${App.escapeHtml(String(val))}</span>`;
        if (num === 0) return '<span class="sync-pending-0">0</span>';
        if (num > 0) return `<span class="sync-pending-active">${num}</span>`;
        return `<span>${num}</span>`;
      };

      display.innerHTML = `
        <div class="sync-status-grid">
          <div class="sync-status-item sync-full-width">
            <span class="sync-label">Last Sync</span>
            <span class="sync-value">${lastSync ? App.formatDateTime(lastSync) : '<span class="text-muted">Never</span>'}</span>
          </div>
          <div class="sync-status-item">
            <span class="sync-label">Representation</span>
            <span class="sync-value">${formatPending(representationPending)}</span>
          </div>
          <div class="sync-status-item">
            <span class="sync-label">Summary</span>
            <span class="sync-value">${formatPending(summaryPending)}</span>
          </div>
          <div class="sync-status-item">
            <span class="sync-label">Dream</span>
            <span class="sync-value">${formatPending(dreamPending)}</span>
          </div>
        </div>
      `;
    } catch (e) {
      display.innerHTML = `<div class="text-sm" style="color:var(--destructive);padding:12px;text-align:center">Failed to load status: ${App.escapeHtml(e.message)}</div>`;
    } finally {
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Refresh Status';
      }
    }
  },
};
   
   
   /* ─── Logs Tab ─── */
   const LogsTab = {
     state: {
       // Minimal state for logs tab
     },
   
     async render(el) {
       el.innerHTML = `
         <div class="tab-header">
           <div class="flex items-center justify-between">
             <div>
               <h2>Honcho Logs</h2>
               <p>Live log viewer for Honcho Docker containers</p>
             </div>
           </div>
         </div>
         <div class="log-controls">
           <select id="log-container" class="input" style="max-width:220px" aria-label="Select container">
             <option value="deriver">Deriver (background worker)</option>
             <option value="api">API Server</option>
           </select>
           <button class="btn btn-primary btn-sm" id="log-start" data-action="log-start">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px"><polygon points="5 3 19 12 5 21 5 3"/></svg>
             Start
           </button>
           <button class="btn btn-ghost btn-sm" id="log-stop" data-action="log-stop" disabled>
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
             Stop
           </button>
           <button class="btn btn-ghost btn-sm" id="log-clear" data-action="log-clear">Clear</button>
           <select id="log-tail" class="input" style="max-width:150px" aria-label="Tail size">
             <option value="100">Last 100 lines</option>
             <option value="200" selected>Last 200 lines</option>
             <option value="500">Last 500 lines</option>
             <option value="1000">Last 1000 lines</option>
           </select>
         </div>
         <div id="log-output" class="log-output"></div>
       `;
     },
   
     bindEvents(el) {
       el.querySelectorAll('[data-action="log-start"]').forEach(btn => {
         btn.addEventListener('click', () => HonchoLogs.start());
       });
       el.querySelectorAll('[data-action="log-stop"]').forEach(btn => {
         btn.addEventListener('click', () => HonchoLogs.stop());
       });
       el.querySelectorAll('[data-action="log-clear"]').forEach(btn => {
         btn.addEventListener('click', () => HonchoLogs.clear());
       });
     },
   };
   
   
   document.addEventListener('DOMContentLoaded', () => App.init());
// ---------------------------------------------------------------------------
// DreamsTab — Representation History (dream runs)
// ---------------------------------------------------------------------------

const DreamsTab = {
  state: {
    runs: [],
    selectedRunId: null,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  },

  resetState() {
    this.state.runs = [];
    this.state.selectedRunId = null;
    this.state.page = 1;
    this.state.totalPages = 1;
  },

  async render(el) {
    this.resetState();
    el.innerHTML = `
      <div class="tab-header">
        <div>
          <h2>Dreams</h2>
          <p>Representation history — changes each dream made to a peer's model</p>
        </div>
      </div>
      <div id="dreams-results">
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:32px;height:32px"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
          <h3>Select a workspace</h3>
          <p>Dream runs will appear here once a workspace is selected</p>
        </div>
      </div>
    `;
    await this.loadRuns();
  },

  async loadRuns(page = 1) {
    const ws = App.state.workspace;
    const results = document.getElementById('dreams-results');
    if (!results || !ws) return;

    results.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Loading dreams...</div>';

    try {
      const data = await App.api(`workspaces/${ws.id}/dreams/list/all`, {
        body: {},
        method: 'POST'
      });
      this.state.runs = data.runs || [];
      this.state.page = 1;
      this.state.totalPages = 1;
      this.renderRuns(results);
    } catch (err) {
      results.innerHTML = `<div class="text-sm text-muted">Failed to load dreams: ${App.escapeHtml(err.message)}</div>`;
    }
  },

  renderRuns(container) {
    if (this.state.runs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No dream runs</h3>
          <p>Honcho hasn't run any dreams on this workspace yet</p>
        </div>`;
      return;
    }

    const rows = this.state.runs.map(run => `
      <div class="card" data-action="view-dream" data-id="${App.escapeAttr(run.id)}" style="cursor:pointer">
        <div class="card-header">
          <div>
            <div class="card-title">${App.escapeHtml(run.observed_id)}</div>
            <div class="card-subtitle">observer: ${App.escapeHtml(run.observer_id)}</div>
          </div>
          <span class="badge ${run.status === 'completed' ? 'badge-green' : 'badge-accent'}">${App.escapeHtml(run.status)}</span>
        </div>
        <div class="text-sm">
          <span class="text-muted">Type:</span> ${App.escapeHtml(run.dream_type || '—')}
          <span class="text-muted"> | Trigger:</span> ${App.escapeHtml(run.trigger_reason || '—')}
          <span class="text-muted"> | Started:</span> ${new Date(run.started_at).toLocaleString()}
        </div>
        <div class="text-sm mt-2">
          <span class="text-muted">+${run.created_count} created</span>
          <span class="text-muted"> −${run.removed_count} removed</span>
          ${run.peer_card_updated ? '<span class="text-muted"> | card updated</span>' : ''}
        </div>
      </div>
    `).join('');

    const pagination = this.state.totalPages > 1 ? `
      <div class="flex gap-2 mt-3" style="justify-content:center">
        <button class="btn btn-ghost btn-sm" data-action="dreams-page-goto" data-page="${this.state.page - 1}" ${this.state.page === 1 ? 'disabled' : ''}>← Prev</button>
        <span class="text-sm" style="padding:4px 8px">Page ${this.state.page} of ${this.state.totalPages}</span>
        <button class="btn btn-ghost btn-sm" data-action="dreams-page-goto" data-page="${this.state.page + 1}" ${this.state.page === this.state.totalPages ? 'disabled' : ''}>Next →</button>
      </div>
    ` : '';

    container.innerHTML = rows + pagination;
  },

  async viewDetail(runId) {
    const ws = App.state.workspace;
    if (!ws) return;

    const main = document.getElementById('main-content');
    main.innerHTML = '<div class="loading-overlay"><div class="spinner"></div> Loading dream detail...</div>';

    try {
      const detail = await App.api(`workspaces/${ws.id}/dreams/${runId}`, {
        method: 'GET'
      });
      this.renderDetail(main, detail);
    } catch (err) {
      main.innerHTML = `<div class="text-sm text-muted">Failed to load dream: ${App.escapeHtml(err.message)}</div>`;
    }
  },

  renderDetail(el, detail) {
    const created = detail.created || [];
    const removed = detail.removed || [];
    const peerCard = detail.peer_card;

    const createdHtml = created.length > 0 ? `
      <div class="mt-3">
        <h3>Created Conclusions (${created.length})</h3>
        ${created.map(c => `
          <div class="card mt-2">
            <div>${App.escapeHtml(c.conclusion.content || '(unavailable)')}</div>
            <div class="text-sm text-muted mt-2">
              Level: ${App.escapeHtml(c.conclusion.level || '—')}
              ${c.specialist ? ` | Specialist: ${App.escapeHtml(c.specialist)}` : ''}
            </div>
            ${c.sources && c.sources.length > 0 ? `
              <div class="text-sm mt-2">
                <strong>Sources:</strong>
                <ul style="margin:4px 0;padding-left:20px">
                  ${c.sources.map(s => `<li>${App.escapeHtml(s.content || '(unavailable)')}</li>`).join('')}
                </ul>
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    ` : '';

    const removedHtml = removed.length > 0 ? `
      <div class="mt-3">
        <h3>Removed Conclusions (${removed.length})</h3>
        ${removed.map(r => `
          <div class="card mt-2">
            <div class="text-muted" style="text-decoration:line-through">${App.escapeHtml(r.content)}</div>
            <div class="text-sm text-muted mt-2">
              Level: ${App.escapeHtml(r.level || '—')}
              ${r.replaced_by ? ` | Replaced by: ${App.escapeHtml(r.replaced_by)}` : ''}
              ${r.specialist ? ` | Specialist: ${App.escapeHtml(r.specialist)}` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    ` : '';

    const peerCardHtml = peerCard ? `
      <div class="mt-3">
        <h3>Peer Card Changes</h3>
        <div class="card mt-2">
          <div class="text-sm"><strong>Before:</strong></div>
          <ul style="margin:4px 0;padding-left:20px">
            ${(peerCard.before || []).map(b => `<li>${App.escapeHtml(b)}</li>`).join('')}
          </ul>
          <div class="text-sm mt-2"><strong>After:</strong></div>
          <ul style="margin:4px 0;padding-left:20px">
            ${peerCard.after.map(a => `<li>${App.escapeHtml(a)}</li>`).join('')}
          </ul>
        </div>
      </div>
    ` : '';

    el.innerHTML = `
      <div class="tab-header">
        <div class="flex items-center justify-between">
          <div>
            <h2>Dream Run: ${App.escapeHtml(detail.id)}</h2>
            <p>${App.escapeHtml(detail.observed_id)} ← ${App.escapeHtml(detail.observer_id)}</p>
          </div>
          <button class="btn btn-ghost" data-action="back-to-dreams">← Back</button>
        </div>
      </div>
      <div class="card">
        <div class="text-sm">
          <span class="text-muted">Status:</span> ${App.escapeHtml(detail.status)}
          <span class="text-muted"> | Type:</span> ${App.escapeHtml(detail.dream_type || '—')}
          <span class="text-muted"> | Trigger:</span> ${App.escapeHtml(detail.trigger_reason || '—')}
        </div>
        <div class="text-sm mt-2">
          <span class="text-muted">Started:</span> ${new Date(detail.started_at).toLocaleString()}
          ${detail.finished_at ? `<span class="text-muted"> | Finished:</span> ${new Date(detail.finished_at).toLocaleString()}` : ''}
        </div>
      </div>
      ${createdHtml}
      ${removedHtml}
      ${peerCardHtml}
    `;
  },

  goToPage(page) {
    if (page < 1 || page > this.state.totalPages) return;
    this.loadRuns(page);
  },

  backToList() {
    this.render(document.getElementById('main-content'));
  }
};
