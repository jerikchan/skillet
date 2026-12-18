import { expect, test } from "@playwright/test";

test.describe("baseline web journeys", () => {
  test("home page renders API status and connects to tRPC healthCheck", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "API Status" })
    ).toBeVisible();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  });

  test("login page renders sign-up and sign-in forms", async ({ page }) => {
    await page.goto("/login");

    await expect(
      page.getByRole("heading", { name: "Create Account" })
    ).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();

    await page
      .getByRole("button", { name: "Already have an account? Sign In" })
      .click();

    await expect(
      page.getByRole("heading", { name: "Welcome Back" })
    ).toBeVisible();
    await expect(
      page.locator("form").getByRole("button", { name: "Sign In" })
    ).toBeVisible();
  });
});
