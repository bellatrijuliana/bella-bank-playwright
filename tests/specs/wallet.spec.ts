import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

const BASE_URL = "http://localhost:5050";

test.describe("Wallet", () => {
  let api: ApiClient;
  let token: string;

  test.beforeAll(async () => {
    const ctx = await playwrightRequest.newContext();
    api = new ApiClient(ctx);
    const user = createTestUser("wallet");
    await api.register(user);
    const result = await api.loginFull(user.email, user.password);
    token = result.token;
  });

  test("TC-010 | Get wallet balance — should return balance and account number", async () => {
    const res = await api.getBalance(token);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toHaveProperty("balance");
    expect(body.data).toHaveProperty("account_no");
    expect(body.data.currency).toBe("IDR");
    expect(typeof body.data.balance).toBe("number");
  });

  test("TC-011 | Top-up wallet with valid amount — balance should increase correctly", async () => {
    const balanceBefore = (await (await api.getBalance(token)).json()).data.balance;
    const topupAmount = 500000;

    const res = await api.topup(token, topupAmount);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.data.balance_after).toBe(balanceBefore + topupAmount);
    expect(body.data.reference_no).toMatch(/^TRX/);
  });

  test("TC-012 | Top-up below minimum Rp 10.000 — should return 422", async () => {
    const res = await api.topup(token, 5000);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("Minimum top-up");
  });

  test("TC-013 | Top-up above maximum Rp 50.000.000 — should return 422", async () => {
    const res = await api.topup(token, 60000000);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("Maximum top-up");
  });

  test("TC-014 | Top-up with negative amount — should return 422", async () => {
    const res = await api.topup(token, -100000);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.success).toBe(false);
  });
});