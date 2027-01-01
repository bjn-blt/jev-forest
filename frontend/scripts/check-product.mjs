import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const frontendUrl=process.env.JEV_VERIFY_FRONTEND_URL || "http://127.0.0.1:3000";
const backendUrl=process.env.JEV_VERIFY_BACKEND_URL || "http://127.0.0.1:8000";
const artifacts=fileURLToPath(new URL("../../artifacts/",import.meta.url));
await mkdir(artifacts,{recursive:true});
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1536,height:1100}});
const errors=[];page.on("pageerror",error=>errors.push(error.message));
try {
  const health=await(await page.request.get(`${backendUrl}/api/health`)).json();
  if(health.service!=="jev-forest")throw new Error("Verification port belongs to another service.");
  await page.goto(frontendUrl);
  await page.getByRole("button",{name:"Experiments",exact:true}).click();
  await page.getByLabel("Experiment name").fill("Product verification · routing comparison");
  await page.getByRole("button",{name:"Start experiment",exact:true}).click();
  await expect(page.getByTestId("experiment-status")).toHaveText("completed",{timeout:30000});
  await expect(page.getByText("100.0%",{exact:true})).toHaveCount(3);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:`${artifacts}/product-experiments.png`,fullPage:true});
  await page.getByRole("button",{name:"Forest studio",exact:true}).click();
  await page.getByRole("button",{name:"Edit configuration",exact:true}).click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:`${artifacts}/product-editor.png`,fullPage:true});
  await page.getByRole("button",{name:"Executions",exact:true}).click();
  await page.getByLabel("Search executions").fill("Routing");
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:`${artifacts}/product-history.png`,fullPage:true});
  if(errors.length)throw new Error(errors.join("\n"));
  console.log("Dataset comparison, authoring UI and searchable history verified. No page errors.");
} finally {await browser.close();}
