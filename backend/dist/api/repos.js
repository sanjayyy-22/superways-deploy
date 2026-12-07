import { Router } from "express";
import { requireAuth } from "./auth.js";
import { decrypt } from "../crypto.js";
import { getUserTokenEnc } from "../store/store.js";
import { listRepos } from "../github.js";
export const reposRouter = Router();
reposRouter.get("/api/repos", requireAuth, async (req, res) => {
    const enc = getUserTokenEnc(req.user.id);
    if (!enc) {
        res.status(401).json({ error: "Please log in again to grant repository access", reauth: true });
        return;
    }
    try {
        res.json(await listRepos(decrypt(enc)));
    }
    catch (err) {
        console.error("[repos] list failed:", err.message);
        res.status(502).json({ error: err.message });
    }
});
//# sourceMappingURL=repos.js.map