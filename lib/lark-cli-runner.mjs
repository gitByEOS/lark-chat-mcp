/**
 * lark-cli 子进程封装
 */

import { spawn } from "node:child_process";

const DEFAULT_BIN = process.env.LARK_CLI_BIN || "lark-cli";

export function runLarkCli(args, options = {}) {
  const bin = options.bin || DEFAULT_BIN;
  const timeoutMs = options.timeoutMs ?? 120_000;

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          child.kill("SIGTERM");
          reject(new Error(`lark-cli timeout: ${bin} ${args.join(" ")}`));
        }, timeoutMs)
      : null;

    child.stdout.on("data", (c) => { stdout += c.toString(); });
    child.stderr.on("data", (c) => { stderr += c.toString(); });
    child.on("error", (err) => { if (timer) clearTimeout(timer); reject(err); });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || stdout.trim() || `exit ${code}`));
        return;
      }
      resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code });
    });

    if (options.stdin != null) child.stdin.write(options.stdin);
    child.stdin.end();
  });
}

export async function larkCliJson(args, options = {}) {
  const { stdout, stderr } = await runLarkCli(args, options);
  if (!stdout) return { ok: true, stderr };
  try {
    const data = JSON.parse(stdout);
    if (data?.ok === false) {
      const msg = data.error?.message || data.error?.hint || JSON.stringify(data.error);
      throw new Error(msg || "lark-cli ok:false");
    }
    return data;
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new Error(`invalid JSON: ${stdout.slice(0, 500)}`);
    }
    throw err;
  }
}

export function spawnLarkCliStream(args, handlers) {
  const bin = handlers.bin || DEFAULT_BIN;
  const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env });

  let stdoutBuffer = "";
  let stopped = false;

  child.stderr.on("data", (chunk) => {
    const text = chunk.toString();
    process.stderr.write(text);
    if (handlers.onReady && /\[event\] ready event_key=/.test(text)) {
      handlers.onReady();
    }
  });

  child.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk.toString();
    const lines = stdoutBuffer.split("\n");
    stdoutBuffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        handlers.onLine(JSON.parse(trimmed));
      } catch (err) {
        handlers.onError?.(new Error(`invalid NDJSON: ${trimmed.slice(0, 200)}`));
      }
    }
  });

  child.on("error", (err) => {
    if (!stopped) handlers.onError?.(err);
  });
  child.on("close", (code) => {
    if (!stopped) handlers.onClose?.(code);
  });

  return {
    child,
    stop() {
      if (stopped) return;
      stopped = true;
      child.stdin?.end();
      if (!child.killed) child.kill("SIGTERM");
      const killer = setTimeout(() => {
        if (!child.killed) child.kill("SIGKILL");
      }, 2000);
      killer.unref?.();
    },
  };
}
