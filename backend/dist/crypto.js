import crypto from "crypto";
import { env } from "./env.js";
function key() {
    const buf = Buffer.from(env("TOKEN_ENCRYPTION_KEY"), "base64");
    if (buf.length !== 32)
        throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return buf;
}
export function encrypt(plaintext) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
    const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
export function decrypt(payload) {
    const [iv, tag, enc] = payload.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}
//# sourceMappingURL=crypto.js.map