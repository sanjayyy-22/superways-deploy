import { appendBuildLog } from "../store/store.js";
const MAX_BYTES = 512 * 1024;
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
// Returns a log(text) function that prints to the terminal and saves to the database.
export function createBuildLogger(buildId, jobId) {
    let seq = 0;
    let bytes = 0;
    let truncated = false;
    return (text) => {
        const line = text.endsWith("\n") ? text : text + "\n";
        process.stdout.write(`[${jobId}] ${line}`);
        if (truncated)
            return;
        const clean = line.replace(ANSI, ""); // strip colour codes, they're noise in the UI
        bytes += Buffer.byteLength(clean);
        if (bytes > MAX_BYTES) {
            truncated = true;
            appendBuildLog(buildId, seq++, "[log truncated: size limit reached]\n");
            return;
        }
        appendBuildLog(buildId, seq++, clean);
    };
}
//# sourceMappingURL=build-log.js.map