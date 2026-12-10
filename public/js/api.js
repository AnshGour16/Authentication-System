/**
 * API Client Module
 * Handles REST communication with centralized Bearer token injection,
 * single-flight refresh-and-retry on 401, and uniform error shaping.
 */
const apiClient = {
    // Endpoints that must never trigger an automatic refresh loop.
    isAuthEndpoint(url) {
        return url.startsWith('/api/auth/login') ||
            url.startsWith('/api/auth/refresh') ||
            url.startsWith('/api/auth/logout');
    },

    async request(endpoint, options = {}) {
        const { skipAuthRefresh = false, ...requestOptions } = options;
        const url = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
        const callerProvidedToken = Boolean(requestOptions.headers && requestOptions.headers['Authorization']);

        const send = async (tokenOverride) => {
            const headers = {
                'Content-Type': 'application/json',
                ...(requestOptions.headers || {})
            };

            const token = tokenOverride || (window.authService ? window.authService.getToken() : null);
            if (token && !headers['Authorization']) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const config = {
                ...requestOptions,
                headers,
                credentials: 'same-origin',
                cache: 'no-store'
            };

            if (config.body && typeof config.body === 'object') {
                config.body = JSON.stringify(config.body);
            }

            const response = await fetch(url, config);
            let data = null;
            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                data = await response.json();
            } else {
                data = { message: await response.text() };
            }

            return { response, data };
        };

        try {
            let { response, data } = await send();

            // A freshly started serverless instance can briefly answer 503
            // while MongoDB connects. The request was not processed, so a
            // single short retry makes cold starts invisible to the user.
            if (response.status === 503) {
                await new Promise((resolve) => setTimeout(resolve, 1200));
                ({ response, data } = await send());
            }

            // Access tokens are short-lived. A 401 caused by an expired token
            // is recoverable via the httpOnly refresh cookie, so refresh once
            // and retry. Requests carrying their own token (the API console)
            // are left untouched so the result reflects the token supplied.
            const canRefresh = !skipAuthRefresh &&
                !callerProvidedToken &&
                !this.isAuthEndpoint(url);

            if (response.status === 401 && canRefresh && window.authService) {
                const freshToken = await window.authService.refreshAccessToken();
                if (freshToken) {
                    ({ response, data } = await send(freshToken));
                }
            }

            return {
                ok: response.ok,
                status: response.status,
                data
            };
        } catch (error) {
            console.error(`API Error [${requestOptions.method || 'GET'} ${url}]:`, error);
            return {
                ok: false,
                status: 0,
                data: { message: error.message || 'Network connection error' }
            };
        }
    },

    get(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'GET' });
    },

    post(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'POST', body });
    },

    put(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'PUT', body });
    },

    patch(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'PATCH', body });
    },

    delete(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'DELETE' });
    }
};

window.apiClient = apiClient;
