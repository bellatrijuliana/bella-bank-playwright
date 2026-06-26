import { test, expect } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

const BASE_URL = "http://localhost:5050";

test.describe("Authentication", () => {
  let api: ApiClient;

  test.beforeEach(({ request }) => {
    api = new ApiClient(request);
  });

  // ── TC-001: Happy path — register ────────────────────────
  test("TC-001 | Register new user with KYC — should return 201 and account number", async () => {
    const user = createTestUser("register");

    const res = await api.register(user);
    const body = await res.json();

    expect(res.status()).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.account_no).toMatch(/^88\d{8}$/);
    expect(body.data.kyc_status).toBe("verified");
    expect(body.data.email).toBe(user.email);
  });

  // ── TC-002: Happy path — full login flow with 2FA ────────
  test("TC-002 | Login with valid credentials + OTP — should return session token", async ({ request }) => {
    const user = createTestUser("login");
    await api.register(user);

    // Step 1: login
    const loginRes = await request.post(`${BASE_URL}/auth/login`, {
      data: { email: user.email, password: user.password },
    });
    const loginBody = await loginRes.json();

    expect(loginRes.status()).toBe(200);
    expect(loginBody.data.requires_otp).toBe(true);
    expect(loginBody.data.otp_code).toMatch(/^\d{6}$/);

    // Step 2: verify OTP
    const verifyRes = await request.post(`${BASE_URL}/auth/verify-otp`, {
      data: {
        user_id: loginBody.data.user_id,
        otp_code: loginBody.data.otp_code,
      },
    });
    const verifyBody = await verifyRes.json();

    expect(verifyRes.status()).toBe(200);
    expect(verifyBody.data.token).toBeTruthy();
    expect(verifyBody.data.user.email).toBe(user.email);
  });

  // ── TC-003: Negative — duplicate email registration ──────
  test("TC-003 | Register with existing email — should return 409 conflict", async () => {
    const user = createTestUser("dup");
    await api.register(user);

    const res = await api.register({ ...user, phone: "08999999999" });
    const body = await res.json();

    expect(res.status()).toBe(409);
    expect(body.success).toBe(false);
    expect(body.message).toContain("Email already registered");
  });

  // ── TC-004: Negative — wrong password ────────────────────
  test("TC-004 | Login with wrong password — should return 401 and decrement attempts", async ({ request }) => {
    const user = createTestUser("wrongpw");
    await api.register(user);

    const res = await request.post(`${BASE_URL}/auth/login`, {
      data: { email: user.email, password: "WrongPassword!" },
    });
    const body = await res.json();

    expect(res.status()).toBe(401);
    expect(body.success).toBe(false);
    expect(body.message).toContain("attempts remaining");
  });

  // ── TC-005: Negative — account lockout after 5 failures ──
  test("TC-005 | Login fails 5 times — should lock account for 30 minutes", async ({ request }) => {
    const user = createTestUser("lockout");
    await api.register(user);

    for (let i = 0; i < 5; i++) {
      await request.post(`${BASE_URL}/auth/login`, {
        data: { email: user.email, password: "Wrong!" },
      });
    }

    const res = await request.post(`${BASE_URL}/auth/login`, {
      data: { email: user.email, password: user.password },
    });
    const body = await res.json();

    expect(res.status()).toBe(423);
    expect(body.message).toContain("locked");
  });

  // ── TC-006: Negative — invalid OTP ───────────────────────
  test("TC-006 | Verify with wrong OTP — should return 401", async ({ request }) => {
    const user = createTestUser("badotp");
    await api.register(user);

    const loginRes = await request.post(`${BASE_URL}/auth/login`, {
      data: { email: user.email, password: user.password },
    });
    const loginBody = await loginRes.json();

    const verifyRes = await request.post(`${BASE_URL}/auth/verify-otp`, {
      data: {
        user_id: loginBody.data.user_id,
        otp_code: "000000",
      },
    });
    const body = await verifyRes.json();

    expect(verifyRes.status()).toBe(401);
    expect(body.message).toContain("Invalid or expired OTP");
  });

  // ── TC-007: Edge — access protected route without token ──
  test("TC-007 | Access protected route without token — should return 401", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/wallet/balance`);
    const body = await res.json();

    expect(res.status()).toBe(401);
    expect(body.success).toBe(false);
  });

  // ── TC-008: Edge — register with missing required fields ──
  test("TC-008 | Register with missing fields — should return 422", async () => {
    const res = await api.register({
      full_name: "",
      email: "",
      phone: "",
      password: "",
    });
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.success).toBe(false);
    expect(body.message).toContain("Missing required fields");
  });

  // ── TC-009: Edge — password too short ────────────────────
  test("TC-009 | Register with password under 8 chars — should return 422", async () => {
    const user = createTestUser("shortpw");
    const res = await api.register({ ...user, password: "123" });
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("8 characters");
  });
});