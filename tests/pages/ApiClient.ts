import { APIRequestContext } from "@playwright/test";

const BASE_URL = "http://localhost:5050";

export interface RegisterPayload {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  kyc_id_number?: string;
  kyc_id_type?: string;
}

export interface LoginResult {
  token: string;
  user: {
    id: string;
    full_name: string;
    email: string;
    kyc_status: string;
  };
}

/**
 * ApiClient — wraps Playwright's APIRequestContext
 * with Bella Bank–specific helpers.
 */
export class ApiClient {
  constructor(private request: APIRequestContext) {}

  // ── Auth ─────────────────────────────────────────────────

  async register(payload: RegisterPayload) {
    return this.request.post(`${BASE_URL}/auth/register`, { data: payload });
  }

  async loginFull(email: string, password: string): Promise<LoginResult> {
    const loginRes = await this.request.post(`${BASE_URL}/auth/login`, {
      data: { email, password },
    });
    const loginData = await loginRes.json();
    if (!loginData.success) throw new Error(`Login failed: ${loginData.message}`);

    const { user_id, otp_code } = loginData.data;

    const verifyRes = await this.request.post(`${BASE_URL}/auth/verify-otp`, {
      data: { user_id, otp_code },
    });
    const verifyData = await verifyRes.json();
    if (!verifyData.success) throw new Error(`OTP failed: ${verifyData.message}`);

    return verifyData.data;
  }

  async logout(token: string) {
    return this.request.post(`${BASE_URL}/auth/logout`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  // ── Wallet ───────────────────────────────────────────────

  async getBalance(token: string) {
    return this.request.get(`${BASE_URL}/wallet/balance`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async topup(token: string, amount: number) {
    return this.request.post(`${BASE_URL}/wallet/topup`, {
      data: { amount },
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  // ── Transfer ─────────────────────────────────────────────

  async transfer(token: string, to_account_no: string, amount: number, description = "Test transfer") {
    return this.request.post(`${BASE_URL}/transfer`, {
      data: { to_account_no, amount, description },
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  // ── Transactions ─────────────────────────────────────────

async getTransactions(token: string, params: Record<string, string | number> = {}) {
  const query = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params).map(([k, v]) => [k, String(v)])
    )
  ).toString();
  return this.request.get(`${BASE_URL}/transactions${query ? "?" + query : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

  async getTransaction(token: string, id: string) {
    return this.request.get(`${BASE_URL}/transactions/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  // ── Settings ─────────────────────────────────────────────

  async getProfile(token: string) {
    return this.request.get(`${BASE_URL}/settings/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async changePassword(token: string, current_password: string, new_password: string, confirm_password?: string) {
    return this.request.put(`${BASE_URL}/settings/change-password`, {
      data: {
        current_password,
        new_password,
        confirm_password: confirm_password ?? new_password,
      },
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async deactivateAccount(token: string, password: string) {
    return this.request.post(`${BASE_URL}/settings/deactivate`, {
      data: { password },
      headers: { Authorization: `Bearer ${token}` },
    });
  }
}