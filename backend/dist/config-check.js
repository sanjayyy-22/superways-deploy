function checkUrl(env, name, errors) {
    const value = env[name]?.trim();
    if (!value) {
        errors.push(`${name} is required`);
        return;
    }
    let url;
    try {
        url = new URL(value);
    }
    catch {
        errors.push(`${name} must be a full URL like https://deploy.example.com`);
        return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        errors.push(`${name} must start with http:// or https://`);
    }
    else if (url.pathname !== "/" || url.search || url.hash) {
        errors.push(`${name} must not include a path`);
    }
    else if (value.endsWith("/")) {
        errors.push(`${name} must not end with a slash`); // it is joined with paths like /auth/github/callback
    }
}
export function findConfigProblems(env, role) {
    const errors = [];
    const warnings = [];
    if (role === "server" || role === "worker") {
        const key = env.TOKEN_ENCRYPTION_KEY?.trim();
        if (!key) {
            errors.push("TOKEN_ENCRYPTION_KEY is required (generate one with: openssl rand -base64 32)");
        }
        else if (Buffer.from(key, "base64").length !== 32) {
            errors.push("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
        }
    }
    if (role === "server") {
        for (const name of ["GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET", "ALLOWED_GITHUB_LOGINS"]) {
            if (!env[name]?.trim())
                errors.push(`${name} is required`);
        }
        checkUrl(env, "APP_URL", errors);
        checkUrl(env, "WEBHOOK_BASE_URL", errors);
        const secret = env.WEBHOOK_SECRET?.trim();
        if (!secret)
            errors.push("WEBHOOK_SECRET is required (generate one with: openssl rand -hex 32)");
        else if (secret.length < 16)
            warnings.push("WEBHOOK_SECRET is short; use at least 16 characters (openssl rand -hex 32)");
        const https = env.APP_URL?.trim().startsWith("https://");
        if (https && env.COOKIE_SECURE !== "true") {
            warnings.push("APP_URL is https but COOKIE_SECURE is not true, so session cookies will not be marked Secure");
        }
    }
    const domain = env.BASE_DOMAIN?.trim();
    if (domain && (domain.includes("://") || domain.includes("/"))) {
        errors.push("BASE_DOMAIN must be a bare domain like example.com, without http:// or a path");
    }
    if (env.PUBLIC_SCHEME && !["http", "https"].includes(env.PUBLIC_SCHEME)) {
        warnings.push("PUBLIC_SCHEME should be http or https; http is used instead");
    }
    for (const name of ["CONTAINER_MEMORY_MB", "CONTAINER_CPUS", "CONTAINER_PIDS"]) {
        const value = env[name];
        if (value !== undefined && value !== "" && !(Number(value) > 0)) {
            warnings.push(`${name} should be a positive number; the default is used instead`);
        }
    }
    return { errors, warnings };
}
export function assertConfig(role) {
    const { errors, warnings } = findConfigProblems(process.env, role);
    for (const w of warnings)
        console.warn(`[config] warning: ${w}`);
    if (errors.length === 0)
        return;
    console.error(`[config] the ${role} cannot start. Fix these in backend/.env:`);
    for (const e of errors)
        console.error(`  - ${e}`);
    process.exit(1);
}
//# sourceMappingURL=config-check.js.map