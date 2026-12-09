/**
 * Administrator Portal Controller
 */
document.addEventListener('DOMContentLoaded', async () => {
    const auth = await window.authService.requireAuth(['admin']);
    if (!auth) return;

    const currentAdmin = auth.user;
    const demoAdmin = Boolean(currentAdmin.isDemo);
    const esc = (value) => window.ui.escapeHtml(value);
    const usersTableBody = document.getElementById('users-table-body');
    const auditTableBody = document.getElementById('audit-table-body');
    const searchInput = document.getElementById('search-users-input');

    if (demoAdmin) {
        const notice = document.getElementById('demo-mode-notice');
        if (notice) notice.classList.remove('d-none');
    }

    async function loadStats() {
        const result = await window.apiClient.get('/api/admin/stats');
        if (result.ok && result.data.stats) {
            const s = result.data.stats;
            setCount('stat-total-users', s.totalUsers);
            setCount('stat-active-users', s.activeUsers);
            setCount('stat-admin-users', s.adminCount);
            setCount('stat-new-users', s.newUsers24h);
            setCount('stat-locked-users', s.lockedUsers);
        }
    }

    function setCount(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val !== undefined ? val : 0;
    }

    async function loadUsers(search = '') {
        if (!usersTableBody) return;

        const endpoint = search ? `/api/admin/users?search=${encodeURIComponent(search)}` : '/api/admin/users';
        const result = await window.apiClient.get(endpoint);

        if (!result.ok) {
            usersTableBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">${esc(result.data.message || 'Error fetching user directory.')}</td></tr>`;
            return;
        }

        const users = result.data.users || [];
        if (!users.length) {
            usersTableBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No records found matching query.</td></tr>`;
            return;
        }

        usersTableBody.innerHTML = users.map(u => {
            const isSelf = u.id === currentAdmin.id;
            const roleClass = u.role === 'admin' ? 'role-chip-admin' : 'role-chip-user';
            const statusClass = u.isLocked ? 'status-chip-danger' : (u.isActive ? 'status-chip-success' : 'status-chip-danger');
            const statusLabel = u.isLocked ? 'LOCKED' : (u.isActive ? 'ACTIVE' : 'SUSPENDED');
            const initial = (u.name || 'U').charAt(0).toUpperCase();
            const demoBadge = u.isDemo ? '<span class="badge-self ms-1">Demo</span>' : '';

            return `
                <tr>
                    <td>
                        <div class="d-flex align-items-center gap-3">
                            <div class="table-avatar">${esc(initial)}</div>
                            <div>
                                <div class="fw-semibold text-primary-content">${esc(u.name || 'Unnamed user')} ${isSelf ? '<span class="badge-self">You</span>' : ''}${demoBadge}</div>
                                <div class="text-muted small">${esc(u.email)}</div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <span class="role-chip ${roleClass}">${esc((u.role || 'user').toUpperCase())}</span>
                    </td>
                    <td>
                        <span class="status-chip ${statusClass}">${statusLabel}</span>
                    </td>
                    <td class="text-muted small font-monospace">
                        ${u.lastLogin ? esc(new Date(u.lastLogin).toLocaleDateString()) : 'None'}
                    </td>
                    <td class="text-muted small font-monospace">
                        ${esc(new Date(u.createdAt).toLocaleDateString())}
                    </td>
                    <td class="text-end">
                        ${demoAdmin ? '<span class="text-muted small">Read-only demo</span>' : (isSelf ? '<span class="text-muted small">Protected</span>' : `
                            <div class="btn-group-actions">
                                <button type="button" class="btn-table-action" data-action="toggle-role" data-user-id="${esc(u.id)}" data-role="${u.role === 'admin' ? 'user' : 'admin'}">
                                    ${u.role === 'admin' ? 'Demote' : 'Promote'}
                                </button>
                                <button type="button" class="btn-table-action" data-action="toggle-status" data-user-id="${esc(u.id)}" data-active="${!u.isActive}">
                                    ${u.isActive ? 'Suspend' : 'Activate'}
                                </button>
                                <button type="button" class="btn-table-action text-danger" data-action="delete-user" data-user-id="${esc(u.id)}" data-user-name="${esc(u.name || u.email)}">
                                    Delete
                                </button>
                            </div>
                        `)}
                    </td>
                </tr>
            `;
        }).join('');
    }

    async function loadAuditLogs() {
        if (!auditTableBody) return;

        const result = await window.apiClient.get('/api/admin/audit-logs');

        if (!result.ok || !result.data.events || !result.data.events.length) {
            auditTableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No audit events logged yet.</td></tr>`;
            return;
        }

        auditTableBody.innerHTML = result.data.events.map(ev => `
            <tr>
                <td class="text-muted small font-monospace">${esc(new Date(ev.timestamp).toLocaleString())}</td>
                <td class="fw-semibold">${esc(ev.userName || 'Unknown')}</td>
                <td class="text-muted small">${esc(ev.userEmail || '')}</td>
                <td><span class="role-chip ${ev.role === 'admin' ? 'role-chip-admin' : 'role-chip-user'}">${esc((ev.role || 'user').toUpperCase())}</span></td>
                <td class="font-monospace small">${esc(ev.ip || 'unknown')}</td>
                <td class="text-muted small">${esc(ev.device || 'Unknown')}</td>
                <td>
                    <span class="status-chip ${ev.status === 'failed' ? 'status-chip-danger' : 'status-chip-success'}">
                        ${esc((ev.status || 'unknown').toUpperCase())}
                    </span>
                </td>
            </tr>
        `).join('');
    }

    // Exposed Administrative Actions
    window.adminActions = {
        async toggleRole(userId, newRole) {
            if (!confirm(`Confirm role update to: ${newRole.toUpperCase()}?`)) return;
            const res = await window.apiClient.patch(`/api/admin/users/${userId}/role`, { role: newRole });
            if (res.ok) {
                window.ui.showToast(res.data.message, 'success');
                loadUsers(searchInput ? searchInput.value.trim() : '');
                loadStats();
            } else {
                window.ui.showToast(res.data.message || 'Error updating role', 'error');
            }
        },

        async toggleStatus(userId, newStatus) {
            const action = newStatus ? 'Activate' : 'Suspend';
            if (!confirm(`Confirm ${action} account?`)) return;
            const res = await window.apiClient.patch(`/api/admin/users/${userId}/status`, { isActive: newStatus });
            if (res.ok) {
                window.ui.showToast(res.data.message, 'success');
                loadUsers(searchInput ? searchInput.value.trim() : '');
                loadStats();
            } else {
                window.ui.showToast(res.data.message || 'Error updating account status', 'error');
            }
        },

        async deleteUser(userId, userName) {
            if (!confirm(`Confirm permanent deletion of account: '${userName}'? This action is irreversible.`)) return;
            const res = await window.apiClient.delete(`/api/admin/users/${userId}`);
            if (res.ok) {
                window.ui.showToast(res.data.message, 'success');
                loadUsers(searchInput ? searchInput.value.trim() : '');
                loadStats();
                loadAuditLogs();
            } else {
                window.ui.showToast(res.data.message || 'Error deleting account', 'error');
            }
        }
    };

    // Delegated handlers keep inline JavaScript out of the markup (CSP-safe).
    if (usersTableBody) {
        usersTableBody.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;

            const userId = button.getAttribute('data-user-id');
            switch (button.getAttribute('data-action')) {
                case 'toggle-role':
                    window.adminActions.toggleRole(userId, button.getAttribute('data-role'));
                    break;
                case 'toggle-status':
                    window.adminActions.toggleStatus(userId, button.getAttribute('data-active') === 'true');
                    break;
                case 'delete-user':
                    window.adminActions.deleteUser(userId, button.getAttribute('data-user-name'));
                    break;
                default:
                    break;
            }
        });
    }

    // Search Input with Debounce
    if (searchInput) {
        let debounceTimer;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                loadUsers(e.target.value.trim());
            }, 300);
        });
    }

    // Refresh Action
    const refreshBtn = document.getElementById('btn-refresh-admin');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
            loadStats();
            loadUsers(searchInput ? searchInput.value.trim() : '');
            loadAuditLogs();
            window.ui.showToast('Administrative data refreshed', 'info');
        });
    }

    // Logout Action
    const logoutBtn = document.getElementById('btn-admin-logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => window.authService.logout());
    }

    // Initial Load
    loadStats();
    loadUsers();
    loadAuditLogs();
});
