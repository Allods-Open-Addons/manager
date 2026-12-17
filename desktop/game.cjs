const { execFile } = require("node:child_process");
const path = require("node:path");
const run = require("node:util").promisify(execFile);
async function gameState(execute = run) {
  try {
    const { stdout } = await execute(
      path.join(process.env.SystemRoot, "System32", "tasklist.exe"),
      ["/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 5000, maxBuffer: 4194304 },
    );
    if (!/^"[^"]+","\d+",/m.test(stdout)) return "unknown";
    return /^"AOgame\.exe",/im.test(stdout) ? "running" : "closed";
  } catch {
    return "unknown";
  }
}
async function whenClosed(operation, probe = gameState) {
  const check = async () => {
    const state = await probe();
    if (state !== "closed")
      throw Object.assign(Error("Game unavailable"), {
        code: state === "running" ? "RUNNING" : "UNKNOWN",
      });
  };
  await check();
  let until = Date.now() + 1000;
  const result = await operation(async () => {
    if (Date.now() >= until) {
      await check();
      until = Date.now() + 1000;
    }
  });
  await check();
  return result;
}
module.exports = { gameState, whenClosed };
