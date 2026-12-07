export function env(name) {
    const value = process.env[name];
    if (!value)
        throw new Error(`${name} environment variable is required`);
    return value;
}
//# sourceMappingURL=env.js.map