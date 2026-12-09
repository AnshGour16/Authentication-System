/**
 * Boots the self-hosted Swagger UI against the generated OpenAPI document.
 * Assets are served from /vendor/swagger-ui so the strict `script-src 'self'`
 * CSP remains valid; no CDN script is loaded.
 */
window.addEventListener('DOMContentLoaded', () => {
    if (!window.SwaggerUIBundle || !window.SwaggerUIStandalonePreset) {
        document.getElementById('swagger-ui').textContent =
            'Swagger UI assets failed to load. Run npm install in the backend directory.';
        return;
    }

    window.ui = window.SwaggerUIBundle({
        url: '/api/docs.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        withCredentials: true,
        persistAuthorization: false,
        displayRequestDuration: true,
        filter: true,
        tryItOutEnabled: false,
        // The hosted validator badge is an external image and is blocked by
        // the strict img-src CSP. Disable it to keep the console clean.
        validatorUrl: null,
        presets: [
            window.SwaggerUIBundle.presets.apis,
            window.SwaggerUIStandalonePreset
        ],
        plugins: [
            window.SwaggerUIBundle.plugins.DownloadUrl
        ],
        layout: 'StandaloneLayout'
    });
});
