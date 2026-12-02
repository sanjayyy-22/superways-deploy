export function baseDomain(): string{
    const raw = (process.env.BASE_DOMAIN ?? "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    return raw || "localhost";
}

export function appUrl(name: string): string {
  const scheme = process.env.PUBLIC_SCHEME === "https" ? "https" : "http";
  const local = baseDomain() === "localhost";
  // locally the proxy listens on its own port; in production it sits behind 80/443, so no port is shown
  const port = process.env.PUBLIC_PROXY_PORT ?? (local ? (process.env.PROXY_PORT ?? "9000") : "");
  return `${scheme}://${name}.${baseDomain()}${port ? `:${port}` : ""}`;
}