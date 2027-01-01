import { expect, test } from "@playwright/test";

test("run and cancel actual inference without losing execution state",async({page})=>{
  await page.goto("/");
  await page.getByLabel("ACTIVE FOREST").selectOption("customer-support");
  await page.getByText("Execution settings",{exact:true}).click();
  await page.getByLabel("Latency per mock call").fill("1500");
  await page.getByTestId("run-forest").click();
  await page.getByTestId("cancel-run").click();
  await expect(page.getByTestId("run-status")).toHaveText("cancelled");
  await expect(page.getByTestId("run-forest")).toBeEnabled();
});

test("historical runs restore actual input/settings and replay the frozen graph",async({page})=>{
  await page.goto("/");
  await page.getByLabel("ACTIVE FOREST").selectOption("customer-support");
  const original={message:"Please explain my private replay invoice."};
  await page.getByLabel("Input state").fill(JSON.stringify(original));
  await page.getByLabel("Tree scheduling").selectOption("sequential");
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await page.getByLabel("Input state").fill('{"message":"different"}');
  await page.getByLabel("Tree scheduling").selectOption("parallel");
  await page.getByRole("button",{name:"Executions",exact:true}).click();
  await page.getByRole("button",{name:"Customer Support Forest",exact:true}).first().click();
  await expect(page.getByLabel("Input state")).toHaveValue(JSON.stringify(original,null,2));
  await expect(page.getByLabel("Tree scheduling")).toHaveValue("sequential");
  const requestPromise=page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/replay"));
  await page.getByTestId("run-forest").click();
  expect((await requestPromise).postDataJSON().input).toEqual(original);
  await expect(page.getByTestId("run-status")).toHaveText("completed");
});

test("a labeled dataset produces inspectable persisted experiment results",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Experiments",exact:true}).click();
  await expect(page.getByLabel("Labeled dataset JSON")).toHaveValue(/invoice/);
  await page.getByRole("button",{name:"Start experiment",exact:true}).click();
  await expect(page.getByTestId("experiment-status")).toHaveText("completed",{timeout:30000});
  await expect(page.getByTestId("experiment-progress")).toHaveText("15 / 15 executions");
  await expect(page.getByText("100.0%",{exact:true})).toHaveCount(3);
  await page.reload();
  await page.getByRole("button",{name:"Experiments",exact:true}).click();
  await expect(page.getByTestId("experiment-status")).toHaveText("completed");
  await page.getByRole("button",{name:"Inspect run",exact:true}).first().click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("billing");
});

test("new forest can be authored and executed without writing JSON",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"New forest",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Forest configuration"})).toBeVisible();
  await page.getByRole("button",{name:"Back to studio"}).click();
  await page.getByTestId("run-forest").click();
  await expect(page.getByTestId("run-status")).toHaveText("completed");
  await expect(page.getByTestId("aggregate-label")).toHaveText("needs_review");
});
