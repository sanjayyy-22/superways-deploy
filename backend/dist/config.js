import path from "path";
export function baseDomain() {
    const raw = (process.env.BASE_DOMAIN ?? "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    return raw || "localhost";
}
export function appUrl(name) {
    const scheme = process.env.PUBLIC_SCHEME === "https" ? "https" : "http";
    const local = baseDomain() === "localhost";
    // locally the proxy listens on its own port; in production it sits behind 80/443, so no port is shown
    const port = process.env.PUBLIC_PROXY_PORT ?? (local ? (process.env.PROXY_PORT ?? "9000") : "");
    return `${scheme}://${name}.${baseDomain()}${port ? `:${port}` : ""}`;
}
// Where this platform keeps its own files (the database and build clones).
export function dataDir() {
    const raw = (process.env.DATA_DIR ?? "").trim();
    return path.resolve(raw || process.cwd());
}
export function workspaceRoot() {
    return path.join(dataDir(), "workspace");
}
export function databasePath() {
    return process.env.KRANE_DB_PATH ?? path.join(dataDir(), "krane.db"); // KRANE_DB_PATH stays as the tests' override
}
//# sourceMappingURL=config.js.map