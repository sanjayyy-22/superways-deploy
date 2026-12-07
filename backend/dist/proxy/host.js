export function appNameFromHost(host, base) {
    if (!host)
        return null;
    const hostname = host.toLowerCase().replace(/:\d+$/, ""); // drop the port
    const suffix = `.${base}`;
    if (!hostname.endsWith(suffix))
        return null;
    const name = hostname.slice(0, -suffix.length);
    // exactly one valid label: no nested subdomains, nothing odd that could reach a database lookup
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(name) ? name : null;
}
//# sourceMappingURL=host.js.map