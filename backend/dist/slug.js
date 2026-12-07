export function slugify(fullName) {
    return fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 50)
        .replace(/-$/, ""); // cutting at 50 characters can leave a trailing hyphen, which isn't a valid DNS label
}
//# sourceMappingURL=slug.js.map