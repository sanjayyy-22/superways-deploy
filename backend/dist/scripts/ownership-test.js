import Database from "better-sqlite3";
const db = new Database("krane.db");
if (process.argv[2] === "on") {
    db.prepare("INSERT OR IGNORE INTO users (github_id, login) VALUES (999999, 'test-other')").run();
    const other = db.prepare("SELECT id FROM users WHERE github_id = 999999").get();
    db.prepare("UPDATE projects SET user_id = ?").run(other.id);
    console.log("projects now owned by user", other.id);
}
else {
    const me = db.prepare("SELECT id FROM users WHERE github_id != 999999 ORDER BY id LIMIT 1").get();
    db.prepare("UPDATE projects SET user_id = ?").run(me.id);
    db.prepare("DELETE FROM users WHERE github_id = 999999").run();
    console.log("restored; projects owned by user", me.id);
}
//# sourceMappingURL=ownership-test.js.map