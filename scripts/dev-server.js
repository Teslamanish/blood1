import { spawn } from "node:child_process";
import net from "node:net";
import { classifyExistingApi } from "../server/lib/devApiCompatibility.js";

const port = Number(process.env.PORT || 5000);

function isPortInUse() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (inUse) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1000, () => finish(true));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

async function reuseExistingApi() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return "other";
    return classifyExistingApi(await response.json());
  } catch {
    return "other";
  }
}

async function main() {
  if (await isPortInUse()) {
    const apiStatus = await reuseExistingApi();
    if (apiStatus === "compatible") {
      console.log(`Reusing the LifeLine API already running on port ${port}.`);
      return;
    }

    if (apiStatus === "outdated") {
      console.error(`Cannot start the current LifeLine backend: port ${port} is occupied by an older LifeLine API.`);
      console.error("The existing server is missing the current API revision and will not be reused.");
      console.error(`Identify its process with: netstat -ano | findstr :${port}`);
      console.error("Stop only the confirmed older LifeLine server, then run npm run dev again.");
      process.exitCode = 1;
      return;
    }

    console.error(`Cannot start the LifeLine API: port ${port} is occupied by another service.`);
    console.error(`Identify the listener with: netstat -ano | findstr :${port}`);
    console.error("No existing process was stopped. Free the port or configure PORT before retrying.");
    process.exitCode = 1;
    return;
  }

  const server = spawn(process.execPath, ["--watch", "server/index.js"], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => server.kill(signal));
  }

  server.once("error", (error) => {
    console.error("Could not start the LifeLine API:", error.message);
    process.exitCode = 1;
  });

  server.once("exit", (code, signal) => {
    process.exitCode = signal ? 1 : code ?? 1;
  });
}

await main();
