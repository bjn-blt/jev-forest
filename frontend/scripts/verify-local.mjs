// Explicit smoke verification against the user's running local services.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const artifacts = fileURLToPath(new URL("../../artifacts/", import.meta.url));
const frontendUrl = process.env.JEV_VERIFY_FRONTEND_URL || "http://127.0.0.1:3000";
const backendUrl = process.env.JEV_VERIFY_BACKEND_URL || "http://127.0.0.1:8000";
await mkdir(artifacts, {recursive:true});
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1640,height:1250},deviceScaleFactor:1});
const errors = [];
page.on("pageerror", error => errors.push(error.message));
try {
  const health = await (await page.request.get(`${backendUrl}/api/health`)).json();
  if(health.service!=="jev-forest")throw new Error("Configured verification backend is not Jev Forest; check the ports.");
  await page.goto(frontendUrl);
  for (const [id, expected] of [["customer-support","priority"],["startup-evaluation","promising"]]) {
    await page.getByLabel("ACTIVE FOREST").selectOption(id);
    await page.getByTestId("run-forest").click();
    await page.getByTestId("run-status").filter({hasText:"completed"}).waitFor({timeout:20000});
    const actual = await page.getByTestId("aggregate-label").textContent();
    if(actual !== expected) throw new Error(`${id}: expected ${expected}, got ${actual}`);
    if (id === "customer-support") await page.getByTestId("node-risk-screen").click();
    await page.evaluate(() => window.scrollTo(0,0));
    await page.screenshot({path:`${artifacts}/${id}-studio.png`,fullPage:true});
  }
  await page.getByRole("button",{name:"Evaluation",exact:true}).click();
  await page.screenshot({path:`${artifacts}/evaluation.png`,fullPage:true});
  if(errors.length) throw new Error(errors.join("\n"));
  const metrics = await (await page.request.get(`${backendUrl}/api/metrics`)).json();
  await writeFile(`${artifacts}/local-verification.json`, JSON.stringify({verified_at:new Date().toISOString(),errors,metrics},null,2));
  console.log("Both demos completed through the production browser UI. No page errors.");
} finally { await browser.close(); }
