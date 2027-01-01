import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const python = process.platform === "win32" ? ".venv\\Scripts\\python.exe" : ".venv/bin/python";
function port(name: string, fallback: number) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error(`${name} must be a port between 1 and 65535`);
  }
  return Number(value);
}
const frontendPort = port("JEV_E2E_FRONTEND_PORT", 3011);
const backendPort = port("JEV_E2E_BACKEND_PORT", 8011);
if (frontendPort === backendPort) throw new Error("E2E frontend and backend ports must differ");
const frontendUrl = `http://127.0.0.1:${frontendPort}`;
const backendUrl = `http://127.0.0.1:${backendPort}`;
export default defineConfig({
  testDir: "./e2e", fullyParallel: false, workers: 1, timeout: 60000,
  expect: {timeout: 15000}, reporter: "list",
  use: {baseURL:frontendUrl,trace:"retain-on-failure",screenshot:"only-on-failure"},
  projects: [{name:"chromium", use:{...devices["Desktop Chrome"],viewport:{width:1536,height:1100}}}],
  webServer: [
    {command:`${python} -m uvicorn tests.e2e_server:app --host 127.0.0.1 --port ${backendPort}`, cwd:path.resolve(__dirname,"../backend"), url:`${backendUrl}/api/health`, env:{JEV_E2E_FRONTEND_PORT:String(frontendPort)}, reuseExistingServer:false,timeout:60000},
    {command:`npm run dev -- --port ${frontendPort}`,url:frontendUrl, env:{NEXT_PUBLIC_API_URL:`${backendUrl}/api`,JEV_E2E:"1"}, reuseExistingServer:false,timeout:120000},
  ],
});
