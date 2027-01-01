import { expect, test } from "@playwright/test";

test("load support, run, inspect branches and compare recorded runs", async ({page}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByLabel("ACTIVE FOREST")).toHaveValue("customer-support");
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("priority");
  await expect(page.locator(".react-flow__minimap-node").last()).toBeVisible();
  await page.getByTestId("node-risk-screen").click();
  const inspector = page.getByRole("complementary",{name:"Decision inspector"});
  await expect(inspector.getByText("Yes-probability")).toBeVisible();
  await expect(inspector.getByTestId("input-state")).toContainText("charged twice");
  await page.getByRole("button",{name:"Evaluation",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Performance & evaluation"})).toBeVisible();
  await expect(page.getByText("Mock inference",{exact:true})).toBeVisible();
  expect(errors).toEqual([]);
});

test("startup demo, malformed input and simulated fallback", async ({page}) => {
  await page.goto("/");
  await page.getByLabel("ACTIVE FOREST").selectOption("startup-evaluation");
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("promising");
  await page.getByLabel("Input state").fill("not JSON");
  await page.getByRole("button", {name:"Run with input"}).click();
  await expect(page.getByRole("alert").filter({hasText:"not valid JSON"})).toBeVisible();
  await page.getByLabel("ACTIVE FOREST").selectOption("customer-support");
  await page.getByText("Execution settings",{exact:true}).click();
  await page.getByLabel("Mock scenario").selectOption("error");
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("manual_review");
});

test("visually insert a node, validate, save a copy, and execute", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button",{name:"Edit configuration"}).click();
  await page.getByLabel("Forest ID",{exact:true}).fill(`smoke-${Date.now()}`);
  await page.getByLabel("New node name").fill("Review evidence");
  await page.getByRole("button",{name:"Insert decision"}).click();
  await expect(page.getByText("Unsaved changes",{exact:true})).toBeVisible();
  await page.getByTestId(/^node-intent-node_/).filter({hasText:"Review evidence"}).click();
  await page.getByLabel("Target").selectOption("classify");
  await page.getByRole("button",{name:"Add branch"}).click();
  await expect(page.getByRole("alert").filter({hasText:"Cycles"})).toBeVisible();
  await page.getByLabel("Target").selectOption("billing");
  await page.getByRole("button",{name:"Add branch"}).click();
  await page.getByRole("button",{name:"Validate & preview"}).click();
  await expect(page.getByRole("status")).toContainText("Valid configuration");
  await page.getByRole("button",{name:"Save forest"}).click();
  // New forest IDs remount the editor; confirm the persisted ID via the selector.
  await expect(page.getByLabel("ACTIVE FOREST")).toHaveValue(/smoke-/);
  await page.getByRole("button",{name:"Back to studio"}).click();
  await page.getByLabel("Input state").fill(JSON.stringify({message:"Yes, where are the tutorials?"}));
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("billing");
  await page.getByTestId(/^node-intent-node_/).filter({hasText:"Review evidence"}).click();
  await expect(page.getByRole("complementary",{name:"Decision inspector"}).getByText("Yes-probability")).toBeVisible();
});

test("small-screen workflow remains usable", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await page.getByLabel("ACTIVE FOREST").selectOption("customer-support");
  await expect(page.getByLabel("Focus tree")).toHaveValue("intent");
  await expect(page.getByTestId("run-forest")).toBeInViewport();
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("priority");
  await page.getByLabel("Focus tree").selectOption("all");
  await expect(page.getByTestId("node-risk-screen")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
