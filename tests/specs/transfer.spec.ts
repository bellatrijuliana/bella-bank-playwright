import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

test.describe("Transfer", () => {
  let api: ApiClient;
  let senderToken: string;
  let receiverAccountNo: string;

  test.beforeAll(async () => {
    const ctx = await playwrightRequest.newContext();
    api = new ApiClient(ctx);

    const sender = createTestUser("sender");
    await api.register(sender);
    const senderResult = await api.loginFull(sender.email, sender.password);
    senderToken = senderResult.token;
    await api.topup(senderToken, 1000000);

    const receiver = createTestUser("receiver");
    const regRes = await api.register(receiver);
    const regBody = await regRes.json();
    receiverAccountNo = regBody.data.account_no;
  });

  test("TC-015 | Transfer to valid account — should deduct sender and return reference", async () => {
    const balanceBefore = (await (await api.getBalance(senderToken)).json()).data.balance;
    const amount = 150000;

    const res = await api.transfer(senderToken, receiverAccountNo, amount);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.balance_after).toBe(balanceBefore - amount);
    expect(body.data.reference_no).toMatch(/^TRX/);
    expect(body.data.to.account_no).toBe(receiverAccountNo);
  });

  test("TC-016 | Transfer amount exceeds balance — should return 422 insufficient balance", async () => {
    const currentBalance = (await (await api.getBalance(senderToken)).json()).data.balance;

    const res = await api.transfer(senderToken, receiverAccountNo, currentBalance + 999999);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("Insufficient balance");
  });

  test("TC-017 | Transfer to invalid account number — should return 404", async () => {
    const res = await api.transfer(senderToken, "8800000000", 10000);
    const body = await res.json();

    expect(res.status()).toBe(404);
    expect(body.message).toContain("not found");
  });

  test("TC-018 | Transfer to own account — should return 422", async () => {
    const ownAccountNo = (await (await api.getBalance(senderToken)).json()).data.account_no;

    const res = await api.transfer(senderToken, ownAccountNo, 10000);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("own account");
  });

  test("TC-019 | Transfer below minimum Rp 1.000 — should return 422", async () => {
    const res = await api.transfer(senderToken, receiverAccountNo, 500);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("Minimum transfer");
  });

  test("TC-020 | Transfer above Rp 25.000.000 limit — should return 422", async () => {
    await api.topup(senderToken, 30000000);

    const res = await api.transfer(senderToken, receiverAccountNo, 26000000);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("Maximum transfer");
  });
});