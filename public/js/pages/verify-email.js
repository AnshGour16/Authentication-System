/**
 * Email verification page.
 *
 * With ?token=... the link is consumed automatically. Without a token (or
 * after an expired link) the user can request a fresh one using the same
 * generic endpoint, which never reveals whether an account exists.
 */
document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    const emailFromQuery = params.get('email') || '';

    const subtitle = document.getElementById('verify-subtitle');
    const statusBox = document.getElementById('verify-status');
    const statusText = document.getElementById('verify-status-text');
    const resultBox = document.getElementById('verify-result');
    const resendPanel = document.getElementById('resend-panel');
    const resendForm = document.getElementById('resend-form');
    const emailInput = document.getElementById('verify-email');
    const resendBtn = document.getElementById('resend-submit-btn');

    const showStatus = (message, type) => {
        if (!statusBox || !statusText) return;
        statusBox.className = `alert-banner ${type === 'error' ? 'alert-danger' : 'alert-success'}`;
        statusText.textContent = message;
    };

    const showResend = () => {
        if (resendPanel) resendPanel.classList.remove('d-none');
        if (emailInput && emailFromQuery) emailInput.value = emailFromQuery;
    };

    if (!token) {
        if (emailFromQuery) {
            if (subtitle) subtitle.textContent = 'Check your inbox to activate your account.';
            showStatus(
                `We sent a verification link to ${emailFromQuery}. If it is not there within a minute, check Spam or request a new link below.`,
                'success'
            );
        } else if (subtitle) {
            subtitle.textContent = 'Enter your email address to request a new verification link.';
        }
        showResend();
        return;
    }

    const result = await window.apiClient.post('/api/auth/verify-email', { token });

    if (result.ok) {
        if (subtitle) subtitle.textContent = 'Your address is confirmed.';
        showStatus(result.data.message || 'Email verified successfully.', 'success');
        if (resultBox) resultBox.classList.remove('d-none');
        if (resendPanel) resendPanel.classList.add('d-none');
        return;
    }

    if (subtitle) subtitle.textContent = 'This verification link could not be used.';
    showStatus(
        result.data.message || 'This verification link is invalid or has expired.',
        'error'
    );
    showResend();
});

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('resend-form');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        const emailInput = document.getElementById('verify-email');
        const submitBtn = document.getElementById('resend-submit-btn');
        const email = emailInput ? emailInput.value.trim() : '';

        if (!email) {
            window.ui.showToast('Enter the email address you registered with', 'error');
            return;
        }

        window.ui.setLoading(submitBtn, true, 'Sending...');
        const result = await window.apiClient.post('/api/auth/resend-verification', { email });
        window.ui.setLoading(submitBtn, false, 'Resend Verification Link');

        if (result.ok) {
            window.ui.showToast(
                result.data.message || 'If an unverified account exists, a new link has been sent.',
                'success'
            );

            // Development-only convenience when SMTP is not configured.
            if (result.data.devVerificationUrl) {
                const statusText = document.getElementById('verify-status-text');
                const statusBox = document.getElementById('verify-status');
                if (statusBox && statusText) {
                    statusBox.className = 'alert-banner alert-success';
                    statusText.textContent = `Development link: ${result.data.devVerificationUrl}`;
                }
            }
        } else {
            window.ui.showToast(result.data.message || 'Unable to resend the verification link', 'error');
        }
    });
});
