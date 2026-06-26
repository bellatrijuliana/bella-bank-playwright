import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

const BASE_URL = "http://localhost:5050";

test.describe("API Contract", () => {
  let api: ApiClient;
  let token: string;

  test.beforeAll(async () => {
    const ctx = await playwrightRequest.newContext();
    api = new ApiClient(ctx);

    const user = createTestUser("api");
    await api.register(user);
    const result = await api.loginFull(user.email, user.password);
    token = result.token;
  });

  test("TC-030 | Health endpoint — should return 200 with service info", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/health`);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.data.service).toBe("Bella Bank API");
    expect(body.data.status).toBe("ok");
  });

  test("TC-031 | All success responses — should always contain success:true and data", async () => {
    const res = await api.getBalance(token);
    const body = await res.json();

    expect(body).toHaveProperty("success", true);
    expect(body).toHaveProperty("message");
    expect(body).toHaveProperty("data");
  });

  test("TC-032 | All error responses — should always contain success:false and message", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/auth/login`, {
      data: { email: "nobody@nowhere.com", password: "wrong" },
    });
    const body = await res.json();

    expect(body).toHaveProperty("success", false);
    expect(body).toHaveProperty("message");
    expect(body.message).toBeTruthy();
  });

  test("TC-033 | Request to unknown endpoint — should return 404", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/nonexistent`);
    const body = await res.json();

    expect(res.status()).toBe(404);
    expect(body.success).toBe(false);
  });

  test("TC-034 | Request with malformed token — should return 401", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/wallet/balance`, {
      headers: { Authorization: "Bearer invalid_token_here" },
    });
    const body = await res.json();

    expect(res.status()).toBe(401);
    expect(body.success).toBe(false);
  });

  test("TC-035 | After logout, token should be rejected", async () => {
    const ctx = await playwrightRequest.newContext();
    const freshApi = new ApiClient(ctx);

    const user = createTestUser("logout");
    await freshApi.register(user);
    const result = await freshApi.loginFull(user.email, user.password);
    const freshToken = result.token;

    await freshApi.logout(freshToken);

    const res = await freshApi.getBalance(freshToken);
    expect(res.status()).toBe(401);
  });
});