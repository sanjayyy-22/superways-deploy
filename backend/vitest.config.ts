import { defineConfig } from "vitest/config";

export default defineConfig({
    test:{
        include: ["**/*.test.ts"],
        env:{
            TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
             KRANE_DB_PATH: ":memory:",
        }
    }
})