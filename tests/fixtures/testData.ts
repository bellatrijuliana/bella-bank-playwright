export const BASE_URL = process.env.BASE_URL || "http://localhost:5050";

/**
 * Generate a unique test user to avoid conflicts between test runs.
 */
export function createTestUser(prefix = "test") {
  const id = Math.random().toString(36).slice(2, 10);
  return {
    full_name: `Test User ${id}`,
    email: `${prefix}.${id}@bellabank.test`,
    phone: `08${Math.floor(10000000000 + Math.random() * 90000000000)}`.slice(0, 13),
    password: "Password123!",
    kyc_id_number: `3201${Math.floor(100000000000 + Math.random() * 900000000000)}`,
    kyc_id_type: "ktp",
  };
}

export const SEED_USERS = {
  alice: {
    email: "alice@bellabank.test",
    password: "Password123!",
  },
  bob: {
    email: "bob@bellabank.test",
    password: "Password123!",
  },
};