import { describe, it, expect } from "vitest";
import { encrypt, decrypt } from "./crypto.js";

describe("crypto", () => {
  it("round-trips text, including empty, unicode, and long values", () => {
    for (const s of ["hello", "", "pässwörd ✓", "x".repeat(10_000)]) {
      expect(decrypt(encrypt(s))).toBe(s);
    }
  });

  it("produces different ciphertext every time (random IV)", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("does not contain the plaintext", () => {
    expect(encrypt("super-secret-value")).not.toContain("super-secret");
  });

  it("rejects tampered ciphertext", () => {
    const [iv, tag, data] = encrypt("hello").split(".");
    const bytes = Buffer.from(data, "base64");
    bytes[0] ^= 1;
    expect(() => decrypt([iv, tag, bytes.toString("base64")].join("."))).toThrow();
  });

  it("cannot be decrypted with a different key", () => {
    const encrypted = encrypt("hello");
    const original = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    try {
      expect(() => decrypt(encrypted)).toThrow();
    } finally {
      process.env.TOKEN_ENCRYPTION_KEY = original;
    }
  });

  it("refuses a key that is not 32 bytes", () => {
    const original = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(8, 1).toString("base64");
    try {
      expect(() => encrypt("hello")).toThrow(/32 bytes/);
    } finally {
      process.env.TOKEN_ENCRYPTION_KEY = original;
    }
  });
});