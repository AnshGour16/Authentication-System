/**
 * Invitation acceptance page.
 *
 * The raw token stays in the URL fragment-free query string only long enough
 * to validate and submit; it is never written to localStorage.
 */
document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token') || '';

    const subtitle = document.getElementById('invite-subtitle');
    const statusBox = document.getElementById('invite-status');
    const statusText = document.getElementById('invite-status-text');
    const details = document.getElementById('invite-details');
    const form = document.getElementById('accept-invite-form');
    const errorActions = document.getElementById('invite-error-actions');

    const showError = (message) => {
        if (statusBox && statusText) {
            statusBox.className = 'alert-banner alert-danger';
            statusText.textContent = message;
        }
        if (errorActions) errorActions.classList.remove('d-none');
        if (form) form.classList.add('d-none');
        if (details) details.classList.add('d-none');
        if (subtitle) subtitle.textContent = 'This invitation cannot be used.';
    };

    if (!token) {
        showError('This invitation link is missing its token. Ask an administrator for a new invitation.');
        return;
    }

    const result = await window.apiClient.get(`/api/auth/invitation?token=${encodeURIComponent(token)}`);

    if (!result.ok) {
        showError(result.data.message || 'This invitation is invalid or has expired.');
        return;
    }

    const invitation = result.data.invitation || {};

    if (subtitle) subtitle.textContent = 'Set a password to finish creating your account.';
    if (statusBox && statusText) {
        statusBox.className = 'alert-banner alert-success';
        statusText.textContent = 'Invitation verified. Choose your display name and password.';
    }
    if (details) details.classList.remove('d-none');
    if (form) form.classList.remove('d-none');

    const emailEl = document.getElementById('invite-email');
    const roleEl = document.getElementById('invite-role');
    const senderEl = document.getElementById('invite-sender');

    if (emailEl) emailEl.textContent = invitation.email || '';
    if (roleEl) roleEl.textContent = (invitation.role || 'admin').toUpperCase();
    if (senderEl) senderEl.textContent = invitation.invitedByEmail || 'an administrator';

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        const nameInput = document.getElementById('invite-name');
        const passwordInput = document.getElementById('invite-password');
        const confirmInput = document.getElementById('invite-confirm');
        const submitBtn = document.getElementById('accept-invite-btn');

        const name = nameInput.value.trim();
        const password = passwordInput.value;
        const confirm = confirmInput.value;

        if (!name || !password || !confirm) {
            window.ui.showToast('All fields are required', 'error');
            return;
        }

        if (/[<>]/.test(name)) {
            window.ui.showToast('Name must not contain < or > characters', 'error');
            return;
        }

        if (password !== confirm) {
            window.ui.showToast('Passwords do not match', 'error');
            return;
        }

        const policy = window.ui.evaluatePassword(password);
        if (!Object.values(policy.rules).every(Boolean)) {
            window.ui.showToast('Password must be 8+ characters with upper, lower, number, and symbol', 'error');
            return;
        }

        window.ui.setLoading(submitBtn, true, 'Creating Account...');
        const acceptResult = await window.apiClient.post('/api/auth/accept-invite', {
            token,
            name,
            password
        });
        window.ui.setLoading(submitBtn, false, 'Create Account');

        if (!acceptResult.ok) {
            window.ui.showToast(acceptResult.data.message || 'Unable to accept invitation', 'error');
            return;
        }

        if (acceptResult.data.token && acceptResult.data.user) {
            window.authService.setSession(acceptResult.data.token, acceptResult.data.user);
        }

        window.ui.showToast('Invitation accepted. Welcome aboard!', 'success');
        setTimeout(() => {
            window.location.href = acceptResult.data.user && acceptResult.data.user.role === 'admin'
                ? 'admin.html'
                : 'dashboard.html';
        }, 700);
    });
});
