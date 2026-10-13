import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import {
  upsertUser, createSession, getUserBySession, deleteSession, type User,
} from "../store/store.js";
import { encrypt } from "../crypto.js";

declare module "express-serve-static-core" {
  interface Request { user?: User }
}

const SESSION_COOKIE = "sd_session";
const STATE_COOKIE = "sd_oauth_state";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Read env lazily: dotenv's config() runs in index.ts after imports are
// evaluated, so top-level reads in this file would see undefined.
function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} environment variable is required`);
  return value;
}

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true",
    maxAge: maxAgeMs,
    path: "/",
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const sessionId = req.cookies?.[SESSION_COOKIE];
  const user = sessionId ? getUserBySession(sessionId) : undefined;
  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  req.user = user;
  next();
}

export const authRouter = Router();

authRouter.get("/auth/github", (_req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, cookieOptions(10 * 60 * 1000));

  const params = new URLSearchParams({
    client_id: env("GITHUB_OAUTH_CLIENT_ID"),
    redirect_uri: `${env("APP_URL")}/auth/github/callback`,
    scope: "read:user user:email repo admin:repo_hook",
    state,
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
});

authRouter.get("/auth/github/callback", async (req, res) => {
  const { code, state } = req.query as { code?: string; state?: string };
  const expectedState = req.cookies?.[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: "/" });

  if (!code || !state || !expectedState || state !== expectedState) {
    res.status(400).send("Invalid OAuth state");
    return;
  }

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: env("GITHUB_OAUTH_CLIENT_ID"),
        client_secret: env("GITHUB_OAUTH_CLIENT_SECRET"),
        code,
        redirect_uri: `${env("APP_URL")}/auth/github/callback`,
      }),
    });
    const tokenData = (await tokenRes.json()) as { access_token?: string; error?: string };
    if (!tokenData.access_token) {
      res.status(400).send(`GitHub token exchange failed: ${tokenData.error ?? "unknown"}`);
      return;
    }

    const headers = {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "superways-deploy",
    };
    const ghUser = (await (await fetch("https://api.github.com/user", { headers })).json()) as {
      id: number; login: string; name: string | null; email: string | null; avatar_url: string;
    };

    // Fail closed: only listed GitHub accounts may log in
    const allowed = env("ALLOWED_GITHUB_LOGINS").split(",").map((s) => s.trim().toLowerCase());
    if (!allowed.includes(ghUser.login.toLowerCase())) {
      res.status(403).send("This GitHub account is not allowed");
      return;
    }

    let email = ghUser.email;
    if (!email) {
      const emailsRes = await fetch("https://api.github.com/user/emails", { headers });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as { email: string; primary: boolean; verified: boolean }[];
        email = emails.find((e) => e.primary && e.verified)?.email ?? null;
      }
    }

const user = upsertUser({
  githubId: ghUser.id,
  login: ghUser.login,
  name: ghUser.name,
  email,
  avatarUrl: ghUser.avatar_url,
  tokenEnc: encrypt(tokenData.access_token),
});
    const sessionId = createSession(user.id, SESSION_TTL_MS);
    res.cookie(SESSION_COOKIE, sessionId, cookieOptions(SESSION_TTL_MS));
    res.redirect(env("APP_URL"));
  } catch (err: any) {
    console.error("[auth] OAuth callback failed:", err.message);
    res.status(500).send("Login failed");
  }
});

authRouter.get("/api/me", requireAuth, (req, res) => {
  res.json(req.user);
});

authRouter.post("/auth/logout", (req, res) => {
  const sessionId = req.cookies?.[SESSION_COOKIE];
  if (sessionId) deleteSession(sessionId);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.status(204).end();
});