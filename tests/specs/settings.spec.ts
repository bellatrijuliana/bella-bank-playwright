import { test, expect, request as playwrightRequest } from "@playwright/test";
import { ApiClient } from "../pages/ApiClient";
import { createTestUser } from "../fixtures/testData";

test.describe("Settings & Security", () => {
  let api: ApiClient;
  let token: string;
  let userEmail: string;
  let userPassword: string;

  test.beforeAll(async () => {
    const ctx = await playwrightRequest.newContext();
    api = new ApiClient(ctx);

    const user = createTestUser("settings");
    userEmail = user.email;
    userPassword = user.password;
    await api.register(user);
    const result = await api.loginFull(userEmail, userPassword);
    token = result.token;
  });

  test("TC-025 | Get user profile — should return user details", async () => {
    const res = await api.getProfile(token);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.email).toBe(userEmail);
    expect(body.data).toHaveProperty("full_name");
    expect(body.data).toHaveProperty("kyc_status");
    expect(body.data).not.toHaveProperty("password_hash");
  });

  test("TC-026 | Change password with correct current password — should succeed", async () => {
    const newPassword = "NewPassword456!";
    const res = await api.changePassword(token, userPassword, newPassword);
    const body = await res.json();

    expect(res.status()).toBe(200);
    expect(body.success).toBe(true);
    expect(body.message).toContain("Password changed");

    const loginResult = await api.loginFull(userEmail, newPassword);
    expect(loginResult.token).toBeTruthy();

    userPassword = newPassword;
    token = loginResult.token;
  });

  test("TC-027 | Change password with wrong current password — should return 401", async () => {
    const res = await api.changePassword(token, "WrongCurrentPw123!", "AnotherNew789!");
    const body = await res.json();

    expect(res.status()).toBe(401);
    expect(body.message).toContain("incorrect");
  });

  test("TC-028 | Change password with mismatched confirm — should return 422", async () => {
    const res = await api.changePassword(token, userPassword, "NewPass123!", "DifferentPass!");
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("do not match");
  });

  test("TC-029 | Change to same password — should return 422", async () => {
    const res = await api.changePassword(token, userPassword, userPassword);
    const body = await res.json();

    expect(res.status()).toBe(422);
    expect(body.message).toContain("different");
  });
});