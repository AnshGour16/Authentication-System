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
    const invitationsTableBody = document.getElementById('invitations-table-body');
    const invitationForm = document.getElementById('invitation-form');
    const invitationFormWrapper = document.getElementById('invitation-form-wrapper');
    const searchInput = document.getElementById('search-users-input');

    if (demoAdmin) {
        const notice = document.getElementById('demo-mode-notice');
        if (notice) notice.classList.remove('d-none');
        if (invitationFormWrapper) invitationFormWrapper.classList.add('d-none');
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
            setCount('stat-pending-invitations', s.pendingInvitations);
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
            const unverifiedBadge = u.emailVerified === false
                ? '<span class="status-chip status-chip-danger ms-1">UNVERIFIED</span>'
                : '';

            return `
                <tr>
                    <td>
                        <div class="d-flex align-items-center gap-3">
                            <div class="table-avatar">${esc(initial)}</div>
                            <div>
                                <div class="fw-semibold text-primary-content">${esc(u.name || 'Unnamed user')} ${isSelf ? '<span class="badge-self">You</span>' : ''}${demoBadge}${unverifiedBadge}</div>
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
            auditTableBody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">No audit events logged yet.</td></tr>`;
            return;
        }

        auditTableBody.innerHTML = result.data.events.map(ev => {
            const failed = ev.status === 'failed' || ev.status === 'failure' || ev.status === 'denied';
            const roleClass = ev.role === 'admin'
                ? 'role-chip-admin'
                : (ev.role === 'system' ? 'role-chip-user' : 'role-chip-user');

            return `
                <tr>
                    <td class="text-muted small font-monospace">${esc(new Date(ev.timestamp).toLocaleString())}</td>
                    <td class="font-monospace small" title="${esc(ev.event || '')}">${esc(ev.event || 'unknown')}</td>
                    <td class="fw-semibold">${esc(ev.userName || 'System')}</td>
                    <td class="text-muted small">${esc(ev.userEmail || ev.targetEmail || '')}</td>
                    <td><span class="role-chip ${roleClass}">${esc((ev.role || 'system').toUpperCase())}</span></td>
                    <td class="font-monospace small">${esc(ev.ip || 'unknown')}</td>
                    <td class="text-muted small" title="${esc(ev.device || '')}">${esc((ev.device || 'Unknown').slice(0, 42))}</td>
                    <td>
                        <span class="status-chip ${failed ? 'status-chip-danger' : 'status-chip-success'}">
                            ${esc((ev.status || 'unknown').toUpperCase())}
                        </span>
                    </td>
                </tr>
            `;
        }).join('');
    }

    async function loadInvitations() {
        if (!invitationsTableBody) return;

        const result = await window.apiClient.get('/api/admin/invitations');

        if (!result.ok) {
            invitationsTableBody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">${esc(result.data.message || 'Error fetching invitations.')}</td></tr>`;
            return;
        }

        const invitations = result.data.invitations || [];
        if (!invitations.length) {
            invitationsTableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No invitations have been issued yet.</td></tr>`;
            return;
        }

        invitationsTableBody.innerHTML = invitations.map(invite => {
            const pending = invite.status === 'pending';
            const statusClass = pending || invite.status === 'accepted'
                ? 'status-chip-success'
                : 'status-chip-danger';

            return `
                <tr>
                    <td class="fw-semibold">${esc(invite.email)}</td>
                    <td><span class="role-chip ${invite.role === 'admin' ? 'role-chip-admin' : 'role-chip-user'}">${esc((invite.role || 'user').toUpperCase())}</span></td>
                    <td><span class="status-chip ${statusClass}">${esc((invite.status || 'unknown').toUpperCase())}</span></td>
                    <td class="text-muted small">${esc(invite.invitedByEmail || '—')}</td>
                    <td class="text-muted small font-monospace">${esc(new Date(invite.expiresAt).toLocaleDateString())}</td>
                    <td class="text-muted small font-monospace">${esc(new Date(invite.createdAt).toLocaleDateString())}</td>
                    <td class="text-end">
                        ${pending && !demoAdmin
                            ? `<button type="button" class="btn-table-action text-danger" data-invitation-id="${esc(invite.id)}">Revoke</button>`
                            : '<span class="text-muted small">—</span>'}
                    </td>
                </tr>
            `;
        }).join('');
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
        },

        async revokeInvitation(invitationId, email) {
            if (!confirm(`Revoke the pending invitation for '${email}'?`)) return;
            const res = await window.apiClient.delete(`/api/admin/invitations/${invitationId}`);
            if (res.ok) {
                window.ui.showToast(res.data.message, 'success');
                loadInvitations();
                loadStats();
                loadAuditLogs();
            } else {
                window.ui.showToast(res.data.message || 'Error revoking invitation', 'error');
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

    // Invitation table actions
    if (invitationsTableBody) {
        invitationsTableBody.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-invitation-id]');
            if (!button) return;
            const row = button.closest('tr');
            const email = row ? row.querySelector('td')?.textContent.trim() : '';
            window.adminActions.revokeInvitation(
                button.getAttribute('data-invitation-id'),
                email
            );
        });
    }

    // Invitation creation
    if (invitationForm && !demoAdmin) {
        invitationForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const emailInput = document.getElementById('invite-email-input');
            const roleInput = document.getElementById('invite-role-input');
            const submitBtn = document.getElementById('btn-send-invitation');

            const email = emailInput ? emailInput.value.trim() : '';
            const role = roleInput ? roleInput.value : 'admin';

            if (!email) {
                window.ui.showToast('Recipient email is required', 'error');
                return;
            }

            window.ui.setLoading(submitBtn, true, 'Sending...');
            const result = await window.apiClient.post('/api/admin/invitations', { email, role });
            window.ui.setLoading(submitBtn, false, 'Send Invitation');

            if (!result.ok) {
                window.ui.showToast(result.data.message || 'Unable to send invitation', 'error');
                return;
            }

            window.ui.showToast(result.data.message || 'Invitation sent', 'success');

            if (result.data.devInviteUrl) {
                console.info('Development invitation URL:', result.data.devInviteUrl);
                window.ui.showToast('Development mode: invite link written to the browser console.', 'info');
            }

            invitationForm.reset();
            loadInvitations();
            loadStats();
            loadAuditLogs();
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
            loadInvitations();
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
    loadInvitations();
    loadAuditLogs();
});
