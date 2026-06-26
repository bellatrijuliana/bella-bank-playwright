"""
app.py — Bella Bank Mock App
Flask REST API simulating a fintech/digital banking backend.
"""

from flask import Flask, request, jsonify
from flask_cors import CORS
import hashlib
import hmac
import uuid
import random
from datetime import datetime, timedelta
from functools import wraps

from database import (
    get_connection, init_db,
    generate_account_no, generate_reference_no
)

app = Flask(__name__)
CORS(app)

# ── Helpers ───────────────────────────────────────────────────

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


def verify_password(password: str, hashed: str) -> bool:
    return hmac.compare_digest(hash_password(password), hashed)


def generate_token() -> str:
    return uuid.uuid4().hex + uuid.uuid4().hex


def generate_otp() -> str:
    return str(random.randint(100000, 999999))


def success(data=None, message="Success", status=200):
    res = {"success": True, "message": message}
    if data is not None:
        res["data"] = data
    return jsonify(res), status


def error(message="Error", status=400, errors=None):
    res = {"success": False, "message": message}
    if errors:
        res["errors"] = errors
    return jsonify(res), status


# ── Auth middleware ───────────────────────────────────────────

def require_auth(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return error("Unauthorized. Token required.", 401)

        token = auth_header.split(" ")[1]
        conn = get_connection()
        session = conn.execute(
            """SELECT s.*, u.id AS uid, u.full_name, u.email, u.is_active
               FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.token = ? AND s.expires_at > CURRENT_TIMESTAMP""",
            (token,)
        ).fetchone()
        conn.close()

        if not session:
            return error("Unauthorized. Invalid or expired token.", 401)
        if not session["is_active"]:
            return error("Account is deactivated.", 403)

        request.user_id = session["uid"]
        request.user_name = session["full_name"]
        request.user_email = session["email"]
        return f(*args, **kwargs)
    return decorated


# ── ROUTES: Auth ──────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health():
    return success({"status": "ok", "service": "Bella Bank API", "version": "1.0.0"})


@app.route("/auth/register", methods=["POST"])
def register():
    """
    Register new user + KYC submission.
    Body: full_name, email, phone, password, kyc_id_number, kyc_id_type
    """
    body = request.get_json() or {}
    required = ["full_name", "email", "phone", "password"]
    missing = [f for f in required if not body.get(f)]
    if missing:
        return error(f"Missing required fields: {', '.join(missing)}", 422)

    email    = body["email"].strip().lower()
    phone    = body["phone"].strip()
    password = body["password"]

    # Validation
    if len(password) < 8:
        return error("Password must be at least 8 characters.", 422)
    if not phone.startswith(("08", "+62")):
        return error("Phone number must start with 08 or +62.", 422)
    if "@" not in email:
        return error("Invalid email format.", 422)

    conn = get_connection()

    # Check duplicates
    if conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone():
        conn.close()
        return error("Email already registered.", 409)
    if conn.execute("SELECT id FROM users WHERE phone = ?", (phone,)).fetchone():
        conn.close()
        return error("Phone number already registered.", 409)

    # Create user
    user_id = uuid.uuid4().hex
    kyc_status = "verified" if body.get("kyc_id_number") else "pending"

    conn.execute("""
        INSERT INTO users (id, full_name, email, phone, password_hash, kyc_status, kyc_id_number, kyc_id_type, is_verified)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        body["full_name"].strip(),
        email, phone,
        hash_password(password),
        kyc_status,
        body.get("kyc_id_number", ""),
        body.get("kyc_id_type", "ktp"),
        1 if kyc_status == "verified" else 0
    ))

    # Create wallet automatically
    account_no = generate_account_no()
    conn.execute("""
        INSERT INTO wallets (user_id, balance, account_no)
        VALUES (?, ?, ?)
    """, (user_id, 0.0, account_no))

    conn.commit()
    conn.close()

    return success({
        "user_id": user_id,
        "email": email,
        "kyc_status": kyc_status,
        "account_no": account_no,
    }, "Registration successful.", 201)


@app.route("/auth/login", methods=["POST"])
def login():
    """
    Login with email + password. Returns token + requires OTP if 2FA enabled.
    Body: email, password
    """
    body = request.get_json() or {}
    email    = (body.get("email") or "").strip().lower()
    password = body.get("password") or ""

    if not email or not password:
        return error("Email and password are required.", 422)

    conn = get_connection()
    user = conn.execute(
        "SELECT * FROM users WHERE email = ?", (email,)
    ).fetchone()

    if not user:
        conn.close()
        return error("Invalid email or password.", 401)

    # Check account lock
    if user["locked_until"]:
        locked_until = datetime.fromisoformat(user["locked_until"])
        if datetime.now() < locked_until:
            remaining = int((locked_until - datetime.now()).seconds / 60)
            conn.close()
            return error(f"Account locked. Try again in {remaining} minutes.", 423)
        else:
            # Unlock
            conn.execute(
                "UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE id = ?",
                (user["id"],)
            )
            conn.commit()

    if not verify_password(password, user["password_hash"]):
        attempts = user["failed_attempts"] + 1
        lock_query = "UPDATE users SET failed_attempts = ? WHERE id = ?"
        lock_params = (attempts, user["id"])

        if attempts >= 5:
            locked_until = (datetime.now() + timedelta(minutes=30)).isoformat()
            lock_query = "UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?"
            lock_params = (attempts, locked_until, user["id"])

        conn.execute(lock_query, lock_params)
        conn.commit()
        conn.close()

        remaining = 5 - attempts
        if remaining > 0:
            return error(f"Invalid email or password. {remaining} attempts remaining.", 401)
        return error("Account locked for 30 minutes due to too many failed attempts.", 423)

    if not user["is_active"]:
        conn.close()
        return error("Account is deactivated. Contact support.", 403)

    # Reset failed attempts on successful login
    conn.execute(
        "UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?",
        (user["id"],)
    )

    # Generate OTP for 2FA
    otp_code = generate_otp()
    expires_at = (datetime.now() + timedelta(minutes=5)).isoformat()

    # Invalidate old OTPs
    conn.execute(
        "UPDATE otp_codes SET is_used = 1 WHERE user_id = ? AND purpose = 'login'",
        (user["id"],)
    )

    conn.execute("""
        INSERT INTO otp_codes (user_id, code, purpose, expires_at)
        VALUES (?, ?, 'login', ?)
    """, (user["id"], otp_code, expires_at))

    conn.commit()
    conn.close()

    return success({
        "user_id": user["id"],
        "requires_otp": True,
        "otp_hint": f"OTP sent to {email[:3]}***@{email.split('@')[1]}",
        "otp_code": otp_code,  # exposed for testing only — never do this in prod!
    }, "OTP sent. Please verify to complete login.")


@app.route("/auth/verify-otp", methods=["POST"])
def verify_otp():
    """
    Verify OTP to complete 2FA login. Returns session token.
    Body: user_id, otp_code
    """
    body = request.get_json() or {}
    user_id  = body.get("user_id")
    otp_code = body.get("otp_code")

    if not user_id or not otp_code:
        return error("user_id and otp_code are required.", 422)

    conn = get_connection()
    otp = conn.execute("""
        SELECT * FROM otp_codes
        WHERE user_id = ? AND code = ? AND purpose = 'login'
          AND is_used = 0 AND expires_at > CURRENT_TIMESTAMP
        ORDER BY created_at DESC LIMIT 1
    """, (user_id, otp_code)).fetchone()

    if not otp:
        conn.close()
        return error("Invalid or expired OTP.", 401)

    # Mark OTP as used
    conn.execute("UPDATE otp_codes SET is_used = 1 WHERE id = ?", (otp["id"],))

    # Create session token (24h)
    token      = generate_token()
    expires_at = (datetime.now() + timedelta(hours=24)).isoformat()
    conn.execute("""
        INSERT INTO sessions (user_id, token, expires_at)
        VALUES (?, ?, ?)
    """, (user_id, token, expires_at))

    user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

    conn.commit()
    conn.close()

    return success({
        "token": token,
        "expires_at": expires_at,
        "user": {
            "id": user["id"],
            "full_name": user["full_name"],
            "email": user["email"],
            "kyc_status": user["kyc_status"],
        }
    }, "Login successful.")


@app.route("/auth/logout", methods=["POST"])
@require_auth
def logout():
    token = request.headers.get("Authorization", "").split(" ")[1]
    conn = get_connection()
    conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
    conn.commit()
    conn.close()
    return success(message="Logged out successfully.")


# ── ROUTES: Wallet ────────────────────────────────────────────

@app.route("/wallet/balance", methods=["GET"])
@require_auth
def get_balance():
    conn = get_connection()
    wallet = conn.execute(
        "SELECT * FROM wallets WHERE user_id = ?", (request.user_id,)
    ).fetchone()
    conn.close()

    if not wallet:
        return error("Wallet not found.", 404)

    return success({
        "account_no": wallet["account_no"],
        "balance": wallet["balance"],
        "currency": wallet["currency"],
        "is_frozen": bool(wallet["is_frozen"]),
    })


@app.route("/wallet/topup", methods=["POST"])
@require_auth
def topup():
    """Simulate top-up from payment gateway. Body: amount"""
    body   = request.get_json() or {}
    amount = body.get("amount")

    if amount is None:
        return error("amount is required.", 422)
    if not isinstance(amount, (int, float)) or amount <= 0:
        return error("Amount must be a positive number.", 422)
    if amount < 10000:
        return error("Minimum top-up is Rp 10.000.", 422)
    if amount > 50000000:
        return error("Maximum top-up is Rp 50.000.000.", 422)

    conn = get_connection()
    wallet = conn.execute(
        "SELECT * FROM wallets WHERE user_id = ?", (request.user_id,)
    ).fetchone()

    if not wallet:
        conn.close()
        return error("Wallet not found.", 404)

    if wallet["is_frozen"]:
        conn.close()
        return error("Wallet is frozen. Contact support.", 403)

    balance_before = wallet["balance"]
    balance_after  = balance_before + amount
    reference_no   = generate_reference_no()

    conn.execute(
        "UPDATE wallets SET balance = ? WHERE user_id = ?",
        (balance_after, request.user_id)
    )
    conn.execute("""
        INSERT INTO transactions (sender_id, receiver_id, amount, type, status, description, reference_no, balance_before, balance_after)
        VALUES (?, ?, ?, 'topup', 'success', 'Top-up via payment gateway', ?, ?, ?)
    """, (request.user_id, request.user_id, amount, reference_no, balance_before, balance_after))

    conn.commit()
    conn.close()

    return success({
        "reference_no": reference_no,
        "amount": amount,
        "balance_before": balance_before,
        "balance_after": balance_after,
    }, "Top-up successful.")


# ── ROUTES: Transfer ──────────────────────────────────────────

@app.route("/transfer", methods=["POST"])
@require_auth
def transfer():
    """
    Transfer funds to another account.
    Body: to_account_no, amount, description, pin
    """
    body = request.get_json() or {}
    required = ["to_account_no", "amount"]
    missing = [f for f in required if body.get(f) is None]
    if missing:
        return error(f"Missing required fields: {', '.join(missing)}", 422)

    to_account_no = body["to_account_no"]
    amount        = body["amount"]
    description   = body.get("description", "Transfer")

    if not isinstance(amount, (int, float)) or amount <= 0:
        return error("Amount must be a positive number.", 422)
    if amount < 1000:
        return error("Minimum transfer is Rp 1.000.", 422)
    if amount > 25000000:
        return error("Maximum transfer per transaction is Rp 25.000.000.", 422)

    conn = get_connection()

    # Sender wallet
    sender_wallet = conn.execute(
        "SELECT * FROM wallets WHERE user_id = ?", (request.user_id,)
    ).fetchone()

    if not sender_wallet:
        conn.close()
        return error("Sender wallet not found.", 404)
    if sender_wallet["is_frozen"]:
        conn.close()
        return error("Your wallet is frozen. Contact support.", 403)
    if sender_wallet["account_no"] == to_account_no:
        conn.close()
        return error("Cannot transfer to your own account.", 422)
    if sender_wallet["balance"] < amount:
        conn.close()
        return error("Insufficient balance.", 422)

    # Receiver wallet
    receiver_wallet = conn.execute(
        "SELECT w.*, u.full_name FROM wallets w JOIN users u ON u.id = w.user_id WHERE w.account_no = ?",
        (to_account_no,)
    ).fetchone()

    if not receiver_wallet:
        conn.close()
        return error("Destination account not found.", 404)
    if receiver_wallet["is_frozen"]:
        conn.close()
        return error("Destination account is frozen.", 422)

    # Process transfer
    sender_before   = sender_wallet["balance"]
    sender_after    = sender_before - amount
    receiver_before = receiver_wallet["balance"]
    receiver_after  = receiver_before + amount
    reference_no    = generate_reference_no()

    conn.execute(
        "UPDATE wallets SET balance = ? WHERE user_id = ?",
        (sender_after, request.user_id)
    )
    conn.execute(
        "UPDATE wallets SET balance = ? WHERE account_no = ?",
        (receiver_after, to_account_no)
    )

    conn.execute("""
        INSERT INTO transactions (sender_id, receiver_id, amount, type, status, description, reference_no, balance_before, balance_after)
        VALUES (?, ?, ?, 'transfer', 'success', ?, ?, ?, ?)
    """, (
        request.user_id, receiver_wallet["user_id"],
        amount, description, reference_no,
        sender_before, sender_after
    ))

    conn.commit()
    conn.close()

    return success({
        "reference_no": reference_no,
        "amount": amount,
        "to": {
            "account_no": to_account_no,
            "name": receiver_wallet["full_name"],
        },
        "balance_before": sender_before,
        "balance_after": sender_after,
    }, "Transfer successful.")


# ── ROUTES: Transactions ──────────────────────────────────────

@app.route("/transactions", methods=["GET"])
@require_auth
def get_transactions():
    """
    Get transaction history with optional filters.
    Query params: type, limit, offset
    """
    tx_type = request.args.get("type")
    limit   = min(int(request.args.get("limit", 20)), 100)
    offset  = int(request.args.get("offset", 0))

    conn = get_connection()

    query = """
        SELECT t.*,
               s.full_name AS sender_name,
               r.full_name AS receiver_name
        FROM transactions t
        LEFT JOIN users s ON s.id = t.sender_id
        LEFT JOIN users r ON r.id = t.receiver_id
        WHERE (t.sender_id = ? OR t.receiver_id = ?)
    """
    params = [request.user_id, request.user_id]

    if tx_type:
        query += " AND t.type = ?"
        params.append(tx_type)

    query += " ORDER BY t.created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    rows = conn.execute(query, params).fetchall()
    total = conn.execute(
        "SELECT COUNT(*) FROM transactions WHERE sender_id = ? OR receiver_id = ?",
        (request.user_id, request.user_id)
    ).fetchone()[0]

    conn.close()

    transactions = []
    for row in rows:
        tx = dict(row)
        # Direction from current user's perspective
        tx["direction"] = "debit" if tx["sender_id"] == request.user_id else "credit"
        transactions.append(tx)

    return success({
        "transactions": transactions,
        "total": total,
        "limit": limit,
        "offset": offset,
    })


@app.route("/transactions/<tx_id>", methods=["GET"])
@require_auth
def get_transaction_detail(tx_id):
    conn = get_connection()
    tx = conn.execute("""
        SELECT t.*,
               s.full_name AS sender_name,
               r.full_name AS receiver_name
        FROM transactions t
        LEFT JOIN users s ON s.id = t.sender_id
        LEFT JOIN users r ON r.id = t.receiver_id
        WHERE t.id = ? AND (t.sender_id = ? OR t.receiver_id = ?)
    """, (tx_id, request.user_id, request.user_id)).fetchone()
    conn.close()

    if not tx:
        return error("Transaction not found.", 404)

    return success(dict(tx))


# ── ROUTES: Settings ──────────────────────────────────────────

@app.route("/settings/profile", methods=["GET"])
@require_auth
def get_profile():
    conn = get_connection()
    user = conn.execute(
        "SELECT id, full_name, email, phone, kyc_status, is_verified, created_at FROM users WHERE id = ?",
        (request.user_id,)
    ).fetchone()
    conn.close()

    if not user:
        return error("User not found.", 404)

    return success(dict(user))


@app.route("/settings/change-password", methods=["PUT"])
@require_auth
def change_password():
    """
    Change account password.
    Body: current_password, new_password, confirm_password
    """
    body = request.get_json() or {}
    current_password  = body.get("current_password")
    new_password      = body.get("new_password")
    confirm_password  = body.get("confirm_password")

    if not all([current_password, new_password, confirm_password]):
        return error("current_password, new_password, and confirm_password are required.", 422)

    if new_password != confirm_password:
        return error("New password and confirmation do not match.", 422)

    if len(new_password) < 8:
        return error("New password must be at least 8 characters.", 422)

    if current_password == new_password:
        return error("New password must be different from current password.", 422)

    conn = get_connection()
    user = conn.execute(
        "SELECT * FROM users WHERE id = ?", (request.user_id,)
    ).fetchone()

    if not verify_password(current_password, user["password_hash"]):
        conn.close()
        return error("Current password is incorrect.", 401)

    conn.execute(
        "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (hash_password(new_password), request.user_id)
    )

    # Invalidate all sessions after password change (security)
    token = request.headers.get("Authorization", "").split(" ")[1]
    conn.execute(
        "DELETE FROM sessions WHERE user_id = ? AND token != ?",
        (request.user_id, token)
    )

    conn.commit()
    conn.close()

    return success(message="Password changed successfully.")


@app.route("/settings/deactivate", methods=["POST"])
@require_auth
def deactivate_account():
    """
    Deactivate (soft-delete) account.
    Body: password, reason
    """
    body     = request.get_json() or {}
    password = body.get("password")

    if not password:
        return error("Password is required to deactivate account.", 422)

    conn = get_connection()
    user = conn.execute(
        "SELECT * FROM users WHERE id = ?", (request.user_id,)
    ).fetchone()

    if not verify_password(password, user["password_hash"]):
        conn.close()
        return error("Incorrect password.", 401)

    conn.execute(
        "UPDATE users SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (request.user_id,)
    )
    conn.execute(
        "DELETE FROM sessions WHERE user_id = ?", (request.user_id,)
    )
    conn.commit()
    conn.close()

    return success(message="Account deactivated successfully.")


# ── Error handlers ────────────────────────────────────────────

@app.errorhandler(404)
def not_found(e):
    return error("Endpoint not found.", 404)


@app.errorhandler(405)
def method_not_allowed(e):
    return error("Method not allowed.", 405)


@app.errorhandler(500)
def internal_error(e):
    return error("Internal server error.", 500)


# ── Start ─────────────────────────────────────────────────────

if __name__ == "__main__":
    init_db()
    print("\n🏦 Bella Bank Mock API")
    print("=" * 40)
    print("Running on: http://localhost:5050")
    print("Endpoints:")
    for rule in app.url_map.iter_rules():
        methods = ", ".join(sorted(rule.methods - {"HEAD", "OPTIONS"}))
        print(f"  {methods:<8} {rule.rule}")
    print("=" * 40 + "\n")
    app.run(debug=True, port=5050)