import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const MODULES = ["dashboard", "orders", "returns", "customers", "coupons", "categories", "products", "blog", "banners", "reviews", "support", "settings", "users", "audit-logs", "account"];
const errors: string[] = [];
let page: Page;

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
});

const saved = () => expect(page.getByText(/saved|Saved/).first()).toBeVisible();
const dialog = () => page.getByRole("dialog");

test("redirects anonymous visitors and signs in", async () => {
  await page.goto("/admin/orders");
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("Email").fill("owner@e2e.test");
  await page.getByLabel("Password").fill("E2e-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Welcome, E2E Owner" })).toBeVisible({ timeout: 30_000 }); // first request is slow
  await expect(page.getByText("No payments in this period.")).toBeVisible();
});

test("shows exactly the 15 modules, each loading without errors", async () => {
  await expect(page.locator("aside nav a")).toHaveCount(15);
  for (const name of MODULES) {
    await page.goto(`/admin/${name}`);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main [role=alert]")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("saves store settings that survive a reload", async () => {
  await page.goto("/admin/settings");
  await page.getByLabel("Business name").fill("E2E Store");
  await page.getByRole("button", { name: "Save changes" }).click();
  await saved();
  await page.reload();
  await expect(page.getByLabel("Business name")).toHaveValue("E2E Store");
  await page.getByRole("tab", { name: "Payments" }).click();
  await page.getByLabel("Enable Cash on Delivery").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await saved();
  await page.reload();
  await expect(page.getByLabel("Enable Cash on Delivery")).toBeChecked();
});

test("creates a category tree and toggles sub-categories", async () => {
  await page.goto("/admin/categories");
  const save = async (name: string) => {
    // A required name blocks the first step, which therefore offers no Skip.
    await expect(dialog().getByRole("button", { name: "Skip", exact: true })).toHaveCount(0);
    await dialog().getByRole("button", { name: "Next" }).click();
    await expect(dialog().getByText("Step 1 of 3")).toBeVisible();
    await dialog().getByLabel("Category Name").fill(name);
    await expect(dialog().getByLabel("URL Slug")).toHaveValue(name.toLowerCase().replace(" ", "-"));
    await dialog().getByRole("button", { name: "Next" }).click();
    await dialog().getByRole("button", { name: "Skip", exact: true }).click();
    await dialog().getByRole("button", { name: "Back" }).click();
    await dialog().getByRole("button", { name: "Step 1: Basic details" }).click();
    await expect(dialog().getByLabel("Category Name")).toHaveValue(name);
    await dialog().getByRole("button", { name: "Step 3: SEO settings" }).click();
    await dialog().getByRole("button", { name: "Skip & Create" }).click();
    await expect(dialog()).toHaveCount(0);
    await expect(page.locator("main").getByText(name, { exact: true })).toBeVisible();
  };
  await page.getByRole("button", { name: "New root category" }).click();
  await expect(dialog().getByLabel("Parent Category")).toHaveCount(0);
  await save("Main group");
  await page.getByRole("button", { name: "Add child to Main group" }).click();
  await expect(dialog().getByLabel("Parent Category")).toBeDisabled();
  await expect(dialog().getByLabel("Parent Category")).toHaveValue("Main group");
  await save("Sub group");
  // Any depth: the whole path is shown for a third level.
  await page.getByRole("button", { name: "Add child to Sub group" }).click();
  await expect(dialog().getByText("Parent Category Path: Main group → Sub group")).toBeVisible();
  await save("Third level");
  await page.getByRole("button", { name: "More actions for Third level" }).click();
  await page.locator("main").getByRole("button", { name: "Delete", exact: true }).click();
  await dialog().getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("main").getByText("Third level", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Hide sub-categories of Main group" }).click();
  await expect(page.locator("main").getByText("Sub group", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Show sub-categories of Main group" }).click();
  await expect(page.locator("main").getByText("Sub group", { exact: true })).toBeVisible();

  const menu = async (action: string) => {
    await page.getByRole("button", { name: "More actions for Sub group" }).click();
    await page.locator("main").getByRole("button", { name: action, exact: true }).click();
  };
  await menu("Hide");
  await expect(page.locator("main").getByText("Hidden from menu")).toBeVisible();
  await menu("Unhide");
  await expect(page.locator("main").getByText("Hidden from menu")).toHaveCount(0);
  await menu("Deactivate");
  await expect(page.locator("main").getByText("Inactive", { exact: true })).toBeVisible();
  await menu("Activate");
  await menu("Move");
  await dialog().getByLabel("New parent category").selectOption("");
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Show sub-categories of Main group" })).toHaveCount(0);
  await menu("Move");
  await dialog().getByLabel("New parent category").selectOption({ label: "Main group" });
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Hide sub-categories of Main group" })).toBeVisible();
  await menu("Archive");
  await dialog().getByRole("button", { name: "Archive" }).click();
  await expect(page.locator("main").getByText("Sub group", { exact: true })).toHaveCount(0);
  await page.getByLabel("Show archived").check();
  await menu("Restore");
  await menu("Activate");
});

test("creates a product with a crop preview, COD and stock", async () => {
  await page.goto("/admin/products/new");
  await page.getByLabel("Product name *").fill("E2E Item");
  await expect(page.getByLabel("Child category")).toHaveCount(0);
  await page.getByLabel("Parent category *").selectOption({ label: "Main group" });
  await page.getByLabel("Child category").selectOption({ label: "Sub group" });
  await expect(page.getByText("Selected category: Main group → Sub group")).toBeVisible();
  await page.getByRole("button", { name: "Step 2: Media" }).click();
  const image = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#268" } }).png().toBuffer();
  await page.locator('input[type=file][accept^="image"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: image });
  await expect(dialog().getByText("Product image: 1200 × 1200")).toBeVisible();
  await expect(dialog().getByAltText("Crop preview")).toBeVisible();
  await dialog().getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Step 4: Price and stock" }).click();
  await page.getByLabel("MRP *").fill("500");
  await page.getByLabel("Selling price *").fill("400");
  await page.getByLabel("Initial stock quantity").fill("5");
  await page.getByRole("button", { name: "Step 5: Delivery" }).click();
  await expect(page.getByLabel("Cash on Delivery")).not.toBeChecked();
  await page.getByLabel("Cash on Delivery").check();
  await page.getByRole("button", { name: "Step 6: Publish" }).click();
  await page.getByRole("button", { name: "Publish product" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole("button", { name: "Step 4: Price and stock" }).click();
  await expect(page.getByRole("button", { name: "View stock history" })).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Update stock" }).click();
  await expect(page.getByText("Stock updated")).toBeVisible();
  await page.getByRole("button", { name: "Step 1: Basics" }).click();
  await expect(page.getByLabel("Child category")).toHaveValue(/.+/);
  await page.reload();
  await expect(page.getByLabel("Selling price *")).toHaveValue("400");
});

test("searches categories and edits a product from the category popup", async () => {
  await page.goto("/admin/categories");
  const main = page.locator("main");
  await page.getByLabel("Search categories").fill("sub gr");
  await expect(main.getByText("Sub group", { exact: true })).toBeVisible();
  await page.getByLabel("Search categories").fill("");
  await expect(main.getByText("Sub group", { exact: true })).toHaveCount(0);
  await main.getByRole("button", { name: "1 Product" }).click();
  await expect(dialog().getByText("Products in Main group (1)")).toBeVisible();
  await dialog().getByRole("button", { name: "Edit E2E Item" }).click();
  const editor = page.getByRole("dialog", { name: "Edit product" });
  await editor.getByRole("button", { name: "Step 6: Publish" }).click();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);
  await expect(dialog().getByText("Products in Main group (1)")).toBeVisible();
});

test("searches while typing and resets when the box is emptied", async () => {
  await page.goto("/admin/products");
  const box = page.getByLabel("Search", { exact: true });
  await box.pressSequentially("zzz-no-match");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
  await box.fill("");
  await expect(page.getByText("E2E Item")).toBeVisible();
  await expect(page).not.toHaveURL(/q=/);
});

test("processes a customer order placed through the APIs", async ({ playwright }) => {
  const customer = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  const post = async (path: string, data: object) => {
    const response = await customer.post(`/api/v1${path}`, { data });
    const json = await response.json();
    expect(response.ok(), JSON.stringify(json)).toBe(true);
    return json.data;
  };
  await post("/auth/register", { name: "Buyer", email: "buyer@e2e.test", password: "Buyer-password-1" });
  const product = (await (await customer.get("/api/v1/products")).json()).data.items[0];
  const address = await post("/account/addresses", { name: "B", phone: "9000000000", line1: "1 Road", city: "City", state: "State", pincode: "600001", country: "IN" });
  await post("/cart/items", { product: product._id, quantity: 2 });
  const order = await post("/checkout/create-order", { addressId: address._id, paymentMethod: "cod", idempotencyKey: "e2e-order-0001" });

  await page.goto("/admin/dashboard");
  await page.getByRole("link", { name: /Orders to accept/ }).click();
  await page.getByRole("link", { name: order.number }).click();
  const press = async (name: string, next: string) => {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("button", { name: next, exact: true })).toBeVisible();
  };
  await press("Accept order", "Mark confirmed");
  await press("Mark confirmed", "Mark processing");
  await press("Mark processing", "Mark packed");
  await press("Mark packed", "Mark shipped");
  await page.getByRole("button", { name: "Add tracking" }).click();
  await dialog().getByLabel("Courier *").fill("Courier");
  await dialog().getByLabel("Tracking number *").fill("E2E-TRACK");
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("E2E-TRACK")).toBeVisible();
  await press("Mark shipped", "Mark delivered");
  await page.getByRole("button", { name: "Mark delivered" }).click();
  await page.getByRole("button", { name: "Record cash collected" }).click();
  await expect(page.getByText("Cod collected").first()).toBeVisible();
  await page.goto("/admin/dashboard");
  await expect(page.getByText("₹800.00").first()).toBeVisible();
  if (process.env.E2E_SHOTS) {
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/dashboard.png`, fullPage: true });
    await page.goto("/admin/products/new");
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/product.png` });
  }
  await customer.dispose();
});

test("fits a phone screen and logs out", async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const name of MODULES) {
    await page.goto(`/admin/${name}`);
    await expect(page.locator("main h1")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, name).toBeLessThanOrEqual(1);
  }
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  expect(errors).toEqual([]);
});

test("manages alert preferences and shows system health", async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill("owner@e2e.test");
  await page.getByLabel("Password").fill("E2e-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Welcome, E2E Owner" })).toBeVisible({ timeout: 30_000 }); // first request is slow
  await page.goto("/admin/settings?tab=alerts");
  await page.getByLabel("Send store alerts to").fill("alerts@e2e.test");
  await page.getByRole("button", { name: "Save changes" }).click();
  await saved();
  await page.reload();
  await expect(page.getByLabel("Send store alerts to")).toHaveValue("alerts@e2e.test");
  await page.goto("/admin/settings?tab=system");
  await expect(page.getByRole("heading", { name: "Health" })).toBeVisible();
  await expect(page.getByText("No failed tasks.")).toBeVisible();
  await expect(page.locator("aside nav a")).toHaveCount(15);
  expect(errors).toEqual([]);
});

test("shows wallet, reservation and feature controls in the existing modules", async () => {
  await page.goto("/admin/customers");
  await page.locator('main a[href^="/admin/customers/"]').first().click();
  await expect(page.getByRole("heading", { name: /^Wallet:/ })).toBeVisible();
  await page.goto("/admin/settings?tab=payments");
  await expect(page.getByLabel("Enable customer wallet")).not.toBeChecked();
  await expect(page.getByLabel("Refund automatically when a paid order is out of stock")).not.toBeChecked();
  await page.goto("/admin/settings?tab=features");
  await expect(page.getByLabel("Customers can use reviews")).toBeChecked();
  await page.goto("/admin/orders");
  await page.locator('main a[href^="/admin/orders/"]').first().click();
  await expect(page.getByText(/^Stock:/)).toBeVisible();
  await expect(page.locator("aside nav a")).toHaveCount(15);
  expect(errors).toEqual([]);
});
