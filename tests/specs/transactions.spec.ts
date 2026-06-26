import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

test.describe("Transactions", () => {
  let api: ApiClient;
  let token: string;

  test.beforeAll(async () => {
    const ctx = await playwrightRequest.newContext();
    api = new ApiClient(ctx);

    const user = createTestUser("txn");
    await api.register(user);
    const result = await api.loginFull(user.email, user.password);
    token = result.token;
    await api.topup(token, 200000);

    const receiver = createTestUser("txn-recv");
    const regRes = await api.register(receiver);
    const regBody = await regRes.json();
    await api.transfer(token, regBody.data.account_no, 50000);
  });

  test("TC-021 | Get transaction history — should return paginated list", async () => {
    const res = await api.getTransactions(token);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data.transactions)).toBe(true);
    expect(body.data.transactions.length).toBeGreaterThan(0);
    expect(body.data).toHaveProperty("total");
    expect(body.data).toHaveProperty("limit");
    expect(body.data).toHaveProperty("offset");

    const tx = body.data.transactions[0];
    expect(["credit", "debit"]).toContain(tx.direction);
  });

  test("TC-022 | Filter transactions by type=topup — should return only topup transactions", async () => {
    const res = await api.getTransactions(token, { type: "topup" });
    const body = await res.json();

    expect(res.status()).toBe(200);
    const txs = body.data.transactions;
    expect(txs.length).toBeGreaterThan(0);
    txs.forEach((tx: any) => {
      expect(tx.type).toBe("topup");
    });
  });

  test("TC-023 | Get transaction by ID — should return full transaction detail", async () => {
    const listRes = await api.getTransactions(token);
    const listBody = await listRes.json();
    const id = listBody.data.transactions[0].id;

    const res = await api.getTransaction(token, id);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.data.id).toBe(id);
    expect(body.data).toHaveProperty("amount");
    expect(body.data).toHaveProperty("type");
    expect(body.data).toHaveProperty("reference_no");
  });

  test("TC-024 | Get transaction with invalid ID — should return 404", async () => {
    const res = await api.getTransaction(token, "nonexistent-id-123");
    const body = await res.json();

    expect(res.status()).toBe(404);
    expect(body.success).toBe(false);
  });
});