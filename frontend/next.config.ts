import type { NextConfig } from "next";

const desktopBuild = process.env.JEV_DESKTOP_BUILD === "1";
const config: NextConfig = {
  // In export mode Next treats a custom distDir as the export destination.
  // Keeping .next here produces the distributable at frontend/out.
  distDir: !desktopBuild && process.env.JEV_E2E ? ".next-e2e" : ".next",
  ...(desktopBuild ? {output: "export", images: {unoptimized: true}} : {}),
  env: {
    NEXT_PUBLIC_JEV_DESKTOP_BUILD: desktopBuild ? "1" : "0",
    // A desktop bundle must follow its dynamically allocated local origin.
    ...(desktopBuild ? {NEXT_PUBLIC_API_URL: "/api"} : {}),
  },
  poweredByHeader: false,
  // Static exports rely on the desktop host to set response headers.
  headers: desktopBuild ? undefined : async () => {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
};
export default config;
