/**
 * Authentication Service Module
 * Owns the in-memory access token, the non-sensitive user hint, and page guards.
 *
 * The access token is deliberately never persisted. The refresh token lives in
 * an httpOnly cookie scoped to /api/auth, so a page reload exchanges the cookie
 * for a fresh access token through `bootstrap()`.
 */
const authService = {
    USER_KEY: 'auth_user',
    LEGACY_TOKEN_KEY: 'auth_token',
    _token: null,
    _refreshPromise: null,
    _expiryGuardInstalled: false,

    getToken() {
        return this._token;
    },

    getUser() {
        try {
            const raw = localStorage.getItem(this.USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    },

    setSession(token, user) {
        this._token = token || null;
        if (user) {
            localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
        // Remove a token left behind by an older build. Tokens must not
        // survive in localStorage where injected script could read them.
        localStorage.removeItem(this.LEGACY_TOKEN_KEY);
    },

    updateUser(user) {
        if (user) {
            localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
    },

    clearSession() {
        this._token = null;
        localStorage.removeItem(this.USER_KEY);
        localStorage.removeItem(this.LEGACY_TOKEN_KEY);
    },

    isAuthenticated() {
        return Boolean(this.getToken() && this.getUser());
    },

    isAdmin() {
        const user = this.getUser();
        return Boolean(user && user.role === 'admin');
    },

    /**
     * Exchange the httpOnly refresh cookie for a new access token.
     * Concurrent callers share one request (single-flight), which matters when
     * several API calls fail with 401 at the same time.
     */
    refreshAccessToken() {
        if (this._refreshPromise) return this._refreshPromise;

        this._refreshPromise = (async () => {
            const attempt = () => fetch('/api/auth/refresh', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' }
            });

            try {
                let response = await attempt();

                // Another tab may have rotated the shared cookie a moment ago.
                // Give the browser a beat to apply it, then try once more
                // before declaring the session dead.
                if (response.status === 401) {
                    await new Promise((resolve) => setTimeout(resolve, 200));
                    response = await attempt();
                }

                if (!response.ok) {
                    if (response.status === 401) {
                        // The cookie is missing, expired, or was revoked.
                        this.clearSession();
                        window.dispatchEvent(new CustomEvent('auth:session-expired'));
                    }
                    return null;
                }

                const data = await response.json();
                if (!data.token || !data.user) {
                    this.clearSession();
                    return null;
                }

                this.setSession(data.token, data.user);
                window.dispatchEvent(new CustomEvent('auth:token-refreshed'));
                return data.token;
            } catch (error) {
                // Network failure: keep the local hint so a later request can
                // retry, but report that no token is available right now.
                console.warn('Session refresh failed:', error.message);
                return null;
            } finally {
                this._refreshPromise = null;
            }
        })();

        return this._refreshPromise;
    },

    /**
     * Restore the in-memory access token after navigation. Returns the token,
     * or null when there is no session hint or the refresh cookie is invalid.
     */
    async bootstrap() {
        if (this._token) return this._token;
        // Drop a token left by an older build instead of ever using it.
        localStorage.removeItem(this.LEGACY_TOKEN_KEY);
        if (!this.getUser()) return null;
        return this.refreshAccessToken();
    },

    async requireAuth(allowedRoles = null) {
        await this.bootstrap();

        const token = this.getToken();
        const user = this.getUser();

        if (!token || !user) {
            window.location.href = 'login.html';
            return null;
        }

        if (allowedRoles && Array.isArray(allowedRoles) && !allowedRoles.includes(user.role)) {
            if (window.ui && window.ui.showToast) {
                window.ui.showToast('Access denied: insufficient permissions', 'error');
            }
            setTimeout(() => {
                window.location.href = 'dashboard.html';
            }, 1000);
            return null;
        }

        // A page that has passed the guard should react to a later refresh
        // failure instead of silently rendering empty data.
        if (!this._expiryGuardInstalled) {
            this._expiryGuardInstalled = true;
            window.addEventListener('auth:session-expired', () => {
                if (window.ui && window.ui.showToast) {
                    window.ui.showToast('Session expired. Please sign in again.', 'warning');
                }
                setTimeout(() => {
                    window.location.href = 'login.html';
                }, 800);
            });
        }

        return { token, user };
    },

    async logout(redirectUrl = 'login.html') {
        try {
            await fetch('/api/auth/logout', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                // Send the request even if the user navigates away immediately.
                keepalive: true
            });
        } catch (error) {
            // Local sign-out still proceeds if the network call fails.
            console.warn('Logout request failed:', error.message);
        }

        this.clearSession();

        if (window.ui && window.ui.showToast) {
            window.ui.showToast('Session terminated successfully', 'info');
        }
        setTimeout(() => {
            window.location.href = redirectUrl;
        }, 500);
    }
};

window.authService = authService;
