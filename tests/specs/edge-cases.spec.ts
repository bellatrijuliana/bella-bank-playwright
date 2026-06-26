import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

const BASE_URL = process.env.BASE_URL || "http://localhost:5050";

test.describe("Edge Cases", () => {

  // ── TC-036: Deactivate account ────────────────────────────
  test.describe("Account Deactivation", () => {
    let api: ApiClient;
    let token: string;
    let userPassword: string;
    let userEmail: string;

    test.beforeAll(async () => {
      const ctx = await playwrightRequest.newContext();
      api = new ApiClient(ctx);

      const user = createTestUser("deactivate");
      userEmail = user.email;
      userPassword = user.password;
      await api.register(user);
      const result = await api.loginFull(userEmail, userPassword);
      token = result.token;
    });

    test("TC-036 | Deactivate account with correct password — should succeed", async () => {
      const res = await api.deactivateAccount(token, userPassword);
      const body = await res.json();

      expect(res.status()).toBe(200);
      expect(body.success).toBe(true);
      expect(body.message).toContain("deactivated");
    });

    test("TC-037 | Login to deactivated account — should return 403", async ({ request }) => {
      // Login step
      const loginRes = await request.post(`${BASE_URL}/auth/login`, {
        data: { email: userEmail, password: userPassword },
      });
      const loginBody = await loginRes.json();

      // Should still get OTP (login validates before checking active status)
      // but verify-otp or subsequent requests should fail
      if (loginBody.success && loginBody.data?.user_id) {
        const verifyRes = await request.post(`${BASE_URL}/auth/verify-otp`, {
          data: {
            user_id: loginBody.data.user_id,
            otp_code: loginBody.data.otp_code,
          },
        });
        const verifyBody = await verifyRes.json();

        // After deactivation, account should be blocked
        if (verifyBody.success) {
          // If token is issued, using it should return 403
          const balRes = await request.get(`${BASE_URL}/wallet/balance`, {
            headers: { Authorization: `Bearer ${verifyBody.data.token}` },
          });
          expect(balRes.status()).toBe(403);
        } else {
          // Token was not issued — also acceptable
          expect(verifyBody.success).toBe(false);
        }
      } else {
        // Login itself rejected — also acceptable
        expect(loginBody.success).toBe(false);
      }
    });

    test("TC-038 | Deactivate with wrong password — should return 401", async () => {
      // Create fresh user for this test
      const ctx = await playwrightRequest.newContext();
      const freshApi = new ApiClient(ctx);
      const user = createTestUser("deact-wrong");
      await freshApi.register(user);
      const result = await freshApi.loginFull(user.email, user.password);

      const res = await freshApi.deactivateAccount(result.token, "WrongPassword!");
      const body = await res.json();

      expect(res.status()).toBe(401);
      expect(body.message).toContain("Incorrect");
    });
  });

  // ── TC-039: Concurrent top-up integrity ──────────────────
  test.describe("Transaction Integrity", () => {
    let api: ApiClient;
    let token: string;

    test.beforeAll(async () => {
      const ctx = await playwrightRequest.newContext();
      api = new ApiClient(ctx);

      const user = createTestUser("integrity");
      await api.register(user);
      const result = await api.loginFull(user.email, user.password);
      token = result.token;
      await api.topup(token, 1000000);
    });

    test("TC-039 | Multiple top-ups — balance should reflect all transactions accurately", async () => {
      const before = (await (await api.getBalance(token)).json()).data.balance;

      await api.topup(token, 100000);
      await api.topup(token, 200000);
      await api.topup(token, 300000);

      const after = (await (await api.getBalance(token)).json()).data.balance;

      expect(after).toBe(before + 600000);
    });

    test("TC-040 | Transfer then check transaction appears in history", async () => {
      // Create receiver
      const ctx = await playwrightRequest.newContext();
      const receiverApi = new ApiClient(ctx);
      const receiver = createTestUser("recv-history");
      const regRes = await receiverApi.register(receiver);
      const regBody = await regRes.json();
      const receiverAccount = regBody.data.account_no;

      // Transfer
      const amount = 75000;
      const transferRes = await api.transfer(token, receiverAccount, amount);
      const transferBody = await transferRes.json();
      const refNo = transferBody.data.reference_no;

      // Check history
      const txRes = await api.getTransactions(token, { type: "transfer" });
      const txBody = await txRes.json();

      const found = txBody.data.transactions.find(
        (tx: any) => tx.reference_no === refNo
      );

      expect(found).toBeDefined();
      expect(found.amount).toBe(amount);
      expect(found.direction).toBe("debit");
    });

    test("TC-041 | Transfer exact balance amount — should succeed and leave zero balance", async () => {
      // Create fresh user with exact known balance
      const ctx = await playwrightRequest.newContext();
      const freshApi = new ApiClient(ctx);
      const user = createTestUser("exact-balance");
      await freshApi.register(user);
      const result = await freshApi.loginFull(user.email, user.password);
      const freshToken = result.token;

      await freshApi.topup(freshToken, 100000);

      const receiver = createTestUser("exact-recv");
      const regRes = await freshApi.register(receiver);
      const regBody = await regRes.json();

      // Transfer exact balance
      const res = await freshApi.transfer(freshToken, regBody.data.account_no, 100000);
      const body = await res.json();

      expect(res.status()).toBe(200);
      expect(body.data.balance_after).toBe(0);
    });
  });

  // ── TC-042: Pagination ────────────────────────────────────
  test.describe("Pagination", () => {
    let api: ApiClient;
    let token: string;

    test.beforeAll(async () => {
      const ctx = await playwrightRequest.newContext();
      api = new ApiClient(ctx);

      const user = createTestUser("pagination");
      await api.register(user);
      const result = await api.loginFull(user.email, user.password);
      token = result.token;

      // Generate multiple transactions
      for (let i = 0; i < 5; i++) {
        await api.topup(token, 10000);
      }
    });

    test("TC-042 | Pagination with limit=2 — should return only 2 transactions", async () => {
      const res = await api.getTransactions(token, { limit: 2 });
      const body = await res.json();

      expect(res.status()).toBe(200);
      expect(body.data.transactions.length).toBeLessThanOrEqual(2);
      expect(body.data.limit).toBe(2);
      expect(body.data.total).toBeGreaterThan(2);
    });

    test("TC-043 | Pagination with offset — should return different page", async () => {
      const page1 = await (await api.getTransactions(token, { limit: 2, offset: 0 })).json();
      const page2 = await (await api.getTransactions(token, { limit: 2, offset: 2 })).json();

      const page1Ids = page1.data.transactions.map((t: any) => t.id);
      const page2Ids = page2.data.transactions.map((t: any) => t.id);

      // Pages should not overlap
      const overlap = page1Ids.filter((id: string) => page2Ids.includes(id));
      expect(overlap.length).toBe(0);
    });
  });
});