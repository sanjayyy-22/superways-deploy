import "dotenv/config";
import { encrypt, decrypt } from "../crypto.js";
const enc = encrypt("hello");
console.log(decrypt(enc) === "hello" ? "crypto ok" : "crypto BROKEN");
//# sourceMappingURL=check-crypto.js.map