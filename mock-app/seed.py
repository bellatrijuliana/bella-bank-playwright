"""
seed.py — Bella Bank Mock App
Seed test data for development and testing.
Run: python seed.py
"""

import requests
import json

BASE = "http://localhost:5050"

def post(endpoint, body):
    res = requests.post(f"{BASE}{endpoint}", json=body)
    return res.json()

def get(endpoint, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    res = requests.get(f"{BASE}{endpoint}", headers=headers)
    return res.json()

def login_flow(email, password):
    """Full login: password → OTP → token"""
    login_res = post("/auth/login", {"email": email, "password": password})
    if not login_res.get("success"):
        print(f"Login failed: {login_res}")
        return None
    otp = login_res["data"]["otp_code"]
    user_id = login_res["data"]["user_id"]
    verify_res = post("/auth/verify-otp", {"user_id": user_id, "otp_code": otp})
    if not verify_res.get("success"):
        print(f"OTP failed: {verify_res}")
        return None
    return verify_res["data"]["token"]


print("🌱 Seeding Bella Bank test data...")
print("=" * 50)

# User 1: Alice (fully verified)
print("\n[1/3] Creating Alice...")
r = post("/auth/register", {
    "full_name": "Alice Santoso",
    "email": "alice@bellabank.test",
    "phone": "081234567890",
    "password": "Password123!",
    "kyc_id_number": "3201234567890001",
    "kyc_id_type": "ktp"
})
print(f"  → Account no: {r.get('data', {}).get('account_no')}")
alice_token = login_flow("alice@bellabank.test", "Password123!")

# Top-up Alice
if alice_token:
    topup = requests.post(f"{BASE}/wallet/topup",
        json={"amount": 5000000},
        headers={"Authorization": f"Bearer {alice_token}"}
    ).json()
    print(f"  → Balance: Rp {topup.get('data', {}).get('balance_after', 0):,.0f}")

# User 2: Bob (fully verified)
print("\n[2/3] Creating Bob...")
r = post("/auth/register", {
    "full_name": "Bob Wijaya",
    "email": "bob@bellabank.test",
    "phone": "082345678901",
    "password": "Password123!",
    "kyc_id_number": "3201234567890002",
    "kyc_id_type": "ktp"
})
bob_account = r.get('data', {}).get('account_no')
print(f"  → Account no: {bob_account}")
bob_token = login_flow("bob@bellabank.test", "Password123!")

if bob_token:
    topup = requests.post(f"{BASE}/wallet/topup",
        json={"amount": 2000000},
        headers={"Authorization": f"Bearer {bob_token}"}
    ).json()
    print(f"  → Balance: Rp {topup.get('data', {}).get('balance_after', 0):,.0f}")

# Transfer from Alice to Bob
if alice_token and bob_account:
    print("\n[3/3] Alice transfers Rp 150.000 to Bob...")
    t = requests.post(f"{BASE}/transfer",
        json={"to_account_no": bob_account, "amount": 150000, "description": "Bayar makan siang"},
        headers={"Authorization": f"Bearer {alice_token}"}
    ).json()
    if t.get("success"):
        print(f"  → Reference: {t['data']['reference_no']}")
        print(f"  → Alice balance: Rp {t['data']['balance_after']:,.0f}")

print("\n✅ Seed complete!")
print("\nTest accounts:")
print("  alice@bellabank.test / Password123!")
print("  bob@bellabank.test   / Password123!")
print("\nRun server: python app.py")