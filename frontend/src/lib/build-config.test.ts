import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("exports desktop assets without Node-only features or a fixed API origin", async () => {
  vi.stubEnv("JEV_DESKTOP_BUILD", "1");
  vi.stubEnv("JEV_E2E", "1");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://127.0.0.1:9876/api");
  vi.resetModules();
  const {default: config} = await import("../../next.config");
  expect(config.output).toBe("export");
  expect(config.distDir).toBe(".next");
  expect(config.images?.unoptimized).toBe(true);
  expect(config.env?.NEXT_PUBLIC_API_URL).toBe("/api");
  expect(config.env?.NEXT_PUBLIC_JEV_DESKTOP_BUILD).toBe("1");
  expect(config.headers).toBeUndefined();
});

it("keeps the E2E cache and development security headers outside desktop mode", async () => {
  vi.stubEnv("JEV_DESKTOP_BUILD", "0");
  vi.stubEnv("JEV_E2E", "1");
  vi.resetModules();
  const {default: config} = await import("../../next.config");
  expect(config.output).toBeUndefined();
  expect(config.distDir).toBe(".next-e2e");
  expect(config.env?.NEXT_PUBLIC_API_URL).toBeUndefined();
  expect(config.env?.NEXT_PUBLIC_JEV_DESKTOP_BUILD).toBe("0");
  const routes = await config.headers?.();
  expect(routes?.[0].headers).toContainEqual({key: "X-Frame-Options", value: "DENY"});
});
