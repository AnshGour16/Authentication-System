/**
 * Registration Page Controller
 */
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('register-form');
    const submitBtn = document.getElementById('register-submit-btn');
    const nameInput = document.getElementById('name');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const confirmPasswordInput = document.getElementById('confirm-password');

    // Password Strength Meter Elements
    const strengthFill = document.getElementById('strength-bar-fill');
    const strengthLabel = document.getElementById('strength-text-label');
    const ruleLength = document.getElementById('rule-length');
    const ruleUpper = document.getElementById('rule-uppercase');
    const ruleLower = document.getElementById('rule-lowercase');
    const ruleNumber = document.getElementById('rule-number');
    const ruleSymbol = document.getElementById('rule-symbol');

    if (passwordInput && strengthFill) {
        passwordInput.addEventListener('input', () => {
            const val = passwordInput.value;
            const res = window.ui.evaluatePassword(val);

            strengthFill.style.width = `${res.score}%`;
            strengthFill.className = `strength-bar-fill ${res.colorClass}`;
            strengthLabel.textContent = val.length ? res.label : 'Awaiting entry';
            strengthLabel.className = `strength-label ${res.colorClass}`;

            updateRule(ruleLength, res.rules.length);
            updateRule(ruleUpper, res.rules.uppercase);
            updateRule(ruleLower, res.rules.lowercase);
            updateRule(ruleNumber, res.rules.number);
            updateRule(ruleSymbol, res.rules.symbol);
        });
    }

    function updateRule(element, isValid) {
        if (!element) return;
        const icon = element.querySelector('i');
        if (isValid) {
            element.classList.add('rule-valid');
            if (icon) icon.className = 'bi bi-check-circle-fill text-success';
        } else {
            element.classList.remove('rule-valid');
            if (icon) icon.className = 'bi bi-circle text-muted';
        }
    }

    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        if (!name || !email || !password || !confirmPassword) {
            window.ui.showToast('All fields are mandatory', 'error');
            return;
        }

        if (/[<>]/.test(name)) {
            window.ui.showToast('Name must not contain < or > characters', 'error');
            return;
        }

        if (password !== confirmPassword) {
            window.ui.showToast('Password confirmation does not match', 'error');
            return;
        }

        const policy = window.ui.evaluatePassword(password);
        if (!Object.values(policy.rules).every(Boolean)) {
            window.ui.showToast('Password must be 8+ characters with upper, lower, number, and symbol', 'error');
            return;
        }

        window.ui.setLoading(submitBtn, true, 'Creating Account...');

        // Public registration always creates a standard user. The server
        // enforces this; no role field is sent from the browser.
        const result = await window.apiClient.post('/api/auth/register', {
            name,
            email,
            password
        });

        window.ui.setLoading(submitBtn, false, 'Register Account');

        if (!result.ok) {
            window.ui.showToast(result.data.message || 'Registration failed', 'error');
            return;
        }

        const verificationRequired = Boolean(result.data.verificationRequired);
        window.ui.showToast(
            result.data.message || 'Account created successfully.',
            'success'
        );

        setTimeout(() => {
            if (result.data.devVerificationUrl) {
                window.location.href = result.data.devVerificationUrl;
                return;
            }

            if (verificationRequired) {
                window.location.href = `verify-email?email=${encodeURIComponent(email)}`;
                return;
            }

            window.location.href = 'login.html';
        }, 1200);
    });
});
