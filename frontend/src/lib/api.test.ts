import { afterEach, expect, it, vi } from "vitest";
import support from "../../../examples/customer-support.json";
import { api, ApiError } from "./api";
afterEach(() => {vi.unstubAllGlobals(); vi.unstubAllEnvs();});

it("loads and validates a forest response", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(support)));
  vi.stubGlobal("fetch", fetch);
  expect((await api.forest("customer-support")).id).toBe("customer-support");
  expect(fetch.mock.calls[0][0]).toContain("/api/forests/customer-support");
});
it("surfaces structured backend validation errors", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({error: {message:"Invalid request",issues:[{path:"body.trees",message:"Cycles are not allowed"}]}}),{status:422})));
  await expect(api.forests()).rejects.toThrow("body.trees: Cycles are not allowed");
});
it("reports connection failures with actionable instructions", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
  await expect(api.health()).rejects.toThrow(ApiError);
  await expect(api.health()).rejects.toThrow("Start FastAPI");
});

it("sends a zero label without replacing it with null",async()=>{
  const fetch=vi.fn().mockResolvedValue(new Response("{}"));vi.stubGlobal("fetch",fetch);
  await api.start("forest",{},{} as never,0);
  expect(JSON.parse(fetch.mock.calls[0][1].body).expected_label).toBe(0);
});
it("rejects unrelated services listening on a configured API port",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({service:"another-app",status:"ok"}))));
  await expect(api.health()).rejects.toThrow("another application");
});

it("uses the desktop origin for API and reference links despite a developer URL", async () => {
  vi.stubEnv("NEXT_PUBLIC_JEV_DESKTOP_BUILD", "1");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://127.0.0.1:9876/api");
  vi.resetModules();
  const desktop = await import("./api");
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({service: "jev-forest", status: "ok"})));
  vi.stubGlobal("fetch", fetch);
  await desktop.api.health();
  expect(fetch.mock.calls[0][0]).toBe("/api/health");
  expect(desktop.API_DOCS_URL).toBe("/docs");
});

it("preserves a configured development API and removes trailing slashes", async () => {
  vi.stubEnv("NEXT_PUBLIC_JEV_DESKTOP_BUILD", "0");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://127.0.0.1:8019/api/");
  vi.resetModules();
  const configured = await import("./api");
  const fetch = vi.fn().mockResolvedValue(new Response("[]"));
  vi.stubGlobal("fetch", fetch);
  await configured.api.forests();
  expect(fetch.mock.calls[0][0]).toBe("http://127.0.0.1:8019/api/forests");
  expect(configured.API_DOCS_URL).toBe("http://127.0.0.1:8019/docs");
});

it("retains the service identity check and gives desktop recovery instructions", async () => {
  vi.stubEnv("NEXT_PUBLIC_JEV_DESKTOP_BUILD", "1");
  vi.resetModules();
  const desktop = await import("./api");
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({service: "another-app", status: "ok"})));
  vi.stubGlobal("fetch", fetch);
  await expect(desktop.api.health()).rejects.toThrow("another application");
  fetch.mockRejectedValue(new TypeError("network"));
  await expect(desktop.api.health()).rejects.toThrow("Close and reopen Jev Forest");
});
