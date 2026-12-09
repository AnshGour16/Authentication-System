/**
 * User Dashboard Controller
 */
document.addEventListener('DOMContentLoaded', async () => {
    const auth = await window.authService.requireAuth();
    if (!auth) return;

    let currentUser = auth.user;

    function renderUserContext() {
        const sideName = document.getElementById('user-side-name');
        const sideEmail = document.getElementById('user-side-email');
        const sideAvatar = document.getElementById('user-side-avatar');
        const sideRoleChip = document.getElementById('user-side-role');
        const greetingName = document.getElementById('dash-greeting-name');
        const kpiRole = document.getElementById('kpi-role-value');
        const adminLink = document.getElementById('admin-nav-item');

        const roleText = (currentUser.role || 'user').toUpperCase();

        if (sideName) sideName.textContent = currentUser.name || 'User';
        if (sideEmail) sideEmail.textContent = currentUser.email || '';
        if (sideAvatar) sideAvatar.textContent = (currentUser.name || 'U').charAt(0).toUpperCase();
        if (greetingName) greetingName.textContent = currentUser.name || 'User';
        if (kpiRole) kpiRole.textContent = roleText;

        if (sideRoleChip) {
            sideRoleChip.textContent = roleText;
            sideRoleChip.className = currentUser.role === 'admin' ? 'role-chip role-chip-admin' : 'role-chip role-chip-user';
        }

        if (adminLink) {
            if (currentUser.role === 'admin') {
                adminLink.classList.remove('d-none');
            } else {
                adminLink.classList.add('d-none');
            }
        }

        // Profile Form Inputs
        const editName = document.getElementById('profile-input-name');
        const editEmail = document.getElementById('profile-input-email');
        const editRole = document.getElementById('profile-input-role');

        if (editName) editName.value = currentUser.name || '';
        if (editEmail) editEmail.value = currentUser.email || '';
        if (editRole) editRole.value = roleText;

        // JWT Previews. Read the token at render time because a background
        // refresh can replace it after the page has loaded.
        const token = window.authService.getToken() || '';
        const jwtPreview = document.getElementById('jwt-token-preview');
        const decodedPreview = document.getElementById('jwt-claims-preview');

        if (jwtPreview) jwtPreview.textContent = token;

        if (decodedPreview) {
            try {
                const base64Url = token.split('.')[1];
                const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
                const jsonPayload = decodeURIComponent(atob(base64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
                decodedPreview.textContent = JSON.stringify(JSON.parse(jsonPayload), null, 2);
            } catch (err) {
                decodedPreview.textContent = JSON.stringify({ error: 'Unable to decode token claims' }, null, 2);
            }
        }
    }

    renderUserContext();

    // Shown after the API client silently rotates an expired access token.
    window.addEventListener('auth:token-refreshed', renderUserContext);

    // Tab Navigation
    const navButtons = document.querySelectorAll('.dash-nav-btn[data-target]');
    const tabPanels = document.querySelectorAll('.dash-tab-panel');

    navButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = btn.getAttribute('data-target');

            navButtons.forEach(b => b.classList.remove('active'));
            tabPanels.forEach(p => {
                p.classList.remove('active');
                p.classList.remove('d-none');
            });

            btn.classList.add('active');
            const panel = document.getElementById(targetId);
            if (panel) {
                panel.classList.remove('d-none');
                panel.classList.add('active');
            }

            if (targetId === 'tab-security') {
                loadSessionHistory();
            }
        });
    });

    // Copy JWT Action
    const copyBtn = document.getElementById('btn-copy-jwt');
    if (copyBtn) {
        copyBtn.addEventListener('click', () => {
            const activeToken = window.authService.getToken();
            if (!activeToken) {
                window.ui.showToast('No active access token', 'error');
                return;
            }
            navigator.clipboard.writeText(activeToken);
            window.ui.showToast('JWT token copied to clipboard', 'info');
        });
    }

    // Live API Tester
    const testApiBtn = document.getElementById('btn-test-profile-api');
    const testOutput = document.getElementById('api-test-output');
    if (testApiBtn && testOutput) {
        testApiBtn.addEventListener('click', async () => {
            testOutput.textContent = '// Dispatching HTTP GET /api/auth/profile with Bearer Token...';
            const result = await window.apiClient.get('/api/auth/profile');
            testOutput.textContent = `// Response Status: ${result.status}\n` + JSON.stringify(result.data, null, 2);
            if (result.ok) {
                window.ui.showToast('Protected endpoint call succeeded (HTTP 200)', 'success');
            } else {
                window.ui.showToast('Protected endpoint returned error', 'error');
            }
        });
    }

    // Profile Update Form
    const profileForm = document.getElementById('form-update-profile');
    if (profileForm) {
        profileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('profile-input-name').value.trim();
            const btn = document.getElementById('btn-save-profile');

            if (!name) {
                window.ui.showToast('Display name cannot be empty', 'error');
                return;
            }

            window.ui.setLoading(btn, true, 'Saving...');

            const result = await window.apiClient.put('/api/auth/profile', { name });

            window.ui.setLoading(btn, false, 'Save Profile Changes');

            if (result.ok) {
                currentUser.name = name;
                window.authService.updateUser(currentUser);
                renderUserContext();
                window.ui.showToast('Profile updated successfully', 'success');
            } else {
                window.ui.showToast(result.data.message || 'Error updating profile', 'error');
            }
        });
    }

    // Change Password Form
    const pwdForm = document.getElementById('form-change-password');
    if (pwdForm) {
        pwdForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const currentPassword = document.getElementById('pwd-current').value;
            const newPassword = document.getElementById('pwd-new').value;
            const confirmPassword = document.getElementById('pwd-confirm').value;
            const btn = document.getElementById('btn-change-pwd');

            if (!currentPassword || !newPassword || !confirmPassword) {
                window.ui.showToast('All password fields are required', 'error');
                return;
            }

            if (newPassword !== confirmPassword) {
                window.ui.showToast('New passwords do not match', 'error');
                return;
            }

            const policy = window.ui.evaluatePassword(newPassword);
            const allRulesPass = Object.values(policy.rules).every(Boolean);
            if (!allRulesPass) {
                window.ui.showToast('Password must be 8+ characters with upper, lower, number, and symbol', 'error');
                return;
            }

            window.ui.setLoading(btn, true, 'Updating...');

            const result = await window.apiClient.post('/api/auth/change-password', {
                currentPassword,
                newPassword
            });

            window.ui.setLoading(btn, false, 'Update Password');

            if (result.ok) {
                // The server rotated tokenVersion and returned a fresh token.
                if (result.data.token && result.data.user) {
                    currentUser = result.data.user;
                    window.authService.setSession(result.data.token, currentUser);
                }
                window.ui.showToast('Password changed successfully. Other sessions were signed out.', 'success');
                pwdForm.reset();
                loadSessionHistory();
            } else {
                window.ui.showToast(result.data.message || 'Error changing password', 'error');
            }
        });
    }

    // Active Devices & Session History Loader
    async function loadSessionHistory() {
        const historyBody = document.getElementById('sessions-table-body');
        const devicesBody = document.getElementById('devices-table-body');
        const activeIp = document.getElementById('active-session-ip');
        const activeDevice = document.getElementById('active-session-device');
        const esc = (value) => window.ui.escapeHtml(value);

        if (!historyBody && !devicesBody) return;

        const result = await window.apiClient.get('/api/auth/sessions');

        if (!result.ok || !result.data.currentSession) {
            if (historyBody) {
                historyBody.innerHTML = `<tr><td colspan="4" class="text-center text-danger py-3">Failed to load session history.</td></tr>`;
            }
            if (devicesBody) {
                devicesBody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-3">Failed to load active devices.</td></tr>`;
            }
            return;
        }

        const current = result.data.currentSession;
        if (activeIp) activeIp.textContent = current.ip || 'unknown';
        if (activeDevice) activeDevice.textContent = current.device || 'Browser';

        const sessions = result.data.sessions || [];
        if (devicesBody) {
            if (!sessions.length) {
                devicesBody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">No active refresh sessions.</td></tr>`;
            } else {
                devicesBody.innerHTML = sessions.map(session => {
                    const started = session.createdAt ? new Date(session.createdAt).toLocaleString() : 'Unknown';
                    const lastUsed = session.lastUsedAt ? new Date(session.lastUsedAt).toLocaleString() : 'Unknown';

                    return `
                        <tr>
                            <td>
                                <div class="d-flex align-items-center gap-2" style="gap: 8px;">
                                    <i class="bi bi-laptop text-muted"></i>
                                    <span class="text-muted small">${esc(session.device || 'Browser')}</span>
                                    ${session.current ? '<span class="status-chip status-chip-success">THIS DEVICE</span>' : ''}
                                </div>
                            </td>
                            <td class="font-monospace small">${esc(session.ip || 'unknown')}</td>
                            <td class="text-muted small font-monospace">${esc(started)}</td>
                            <td class="text-muted small font-monospace">${esc(lastUsed)}</td>
                            <td class="text-end">
                                ${session.current
                                    ? '<span class="text-muted small">Protected</span>'
                                    : `<button type="button" class="btn-table-action text-danger" data-session-id="${esc(session.id)}">Revoke</button>`}
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }

        const history = result.data.history || [];
        if (!historyBody) return;

        if (!history.length) {
            historyBody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-3">No recorded security events.</td></tr>`;
            return;
        }

        historyBody.innerHTML = history.map(item => `
            <tr>
                <td class="text-muted font-monospace">${esc(new Date(item.timestamp).toLocaleString())}</td>
                <td class="font-monospace">${esc(item.ip || 'unknown')}</td>
                <td class="text-muted">${esc(item.device || 'Browser')}</td>
                <td>
                    <span class="status-chip ${item.status === 'failed' ? 'status-chip-danger' : 'status-chip-success'}">
                        ${esc((item.status || 'unknown').toUpperCase())}
                    </span>
                </td>
            </tr>
        `).join('');
    }

    const refreshSessionsBtn = document.getElementById('btn-refresh-sessions');
    if (refreshSessionsBtn) {
        refreshSessionsBtn.addEventListener('click', loadSessionHistory);
    }

    const devicesTableBody = document.getElementById('devices-table-body');
    if (devicesTableBody) {
        devicesTableBody.addEventListener('click', async (event) => {
            const button = event.target.closest('button[data-session-id]');
            if (!button) return;

            if (!confirm('Sign out this device? Its refresh token will be revoked immediately.')) {
                return;
            }

            button.disabled = true;
            const sessionId = button.getAttribute('data-session-id');
            const result = await window.apiClient.delete(`/api/auth/sessions/${encodeURIComponent(sessionId)}`);

            if (!result.ok) {
                button.disabled = false;
                window.ui.showToast(result.data.message || 'Unable to revoke session', 'error');
                return;
            }

            if (result.data.current) {
                window.authService.clearSession();
                window.location.href = 'login.html';
                return;
            }

            window.ui.showToast(result.data.message || 'Device signed out', 'success');
            loadSessionHistory();
        });
    }

    const revokeOthersBtn = document.getElementById('btn-revoke-others');
    if (revokeOthersBtn) {
        revokeOthersBtn.addEventListener('click', async () => {
            if (!confirm('Sign out every other browser session for this account?')) return;

            window.ui.setLoading(revokeOthersBtn, true, 'Signing out...');
            const result = await window.apiClient.post('/api/auth/sessions/revoke-others', {});
            window.ui.setLoading(revokeOthersBtn, false, 'Sign Out Others');

            if (result.ok) {
                window.ui.showToast(result.data.message || 'Other sessions signed out', 'success');
                loadSessionHistory();
            } else {
                window.ui.showToast(result.data.message || 'Unable to sign out other sessions', 'error');
            }
        });
    }

    // Logout Handlers
    const logoutBtn = document.getElementById('btn-dashboard-logout');
    const topLogoutBtn = document.getElementById('btn-top-logout');

    if (logoutBtn) logoutBtn.addEventListener('click', () => window.authService.logout());
    if (topLogoutBtn) topLogoutBtn.addEventListener('click', () => window.authService.logout());
});
