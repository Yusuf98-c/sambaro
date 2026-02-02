from __future__ import annotations

import os
import sqlite3
from datetime import datetime
from typing import Optional, Any, Dict, List, Tuple

from flask import Flask, request, jsonify, session, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(APP_DIR, "sambalaro.db")

app = Flask(__name__, static_folder="static")
app.secret_key = os.environ.get("SAMBALARO_SECRET", "dev-secret-change-me")


# -----------------------------
# DB helpers
# -----------------------------
def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def now_iso() -> str:
    return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")


def init_db() -> None:
    with db() as conn:
        cur = conn.cursor()

        cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            is_admin INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS listings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('sender','carrier')),
            route TEXT NOT NULL CHECK(route IN ('us-to-gm','gm-to-us')),
            title TEXT NOT NULL,
            item_type TEXT NOT NULL,
            from_city TEXT NOT NULL,
            to_city TEXT NOT NULL,
            weight TEXT,
            size TEXT,
            deadline TEXT,     -- YYYY-MM-DD or NULL
            travel_date TEXT,  -- YYYY-MM-DD or NULL
            price INTEGER,
            pickup TEXT,
            dropoff TEXT,
            notes TEXT,
            status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
            created_at TEXT NOT NULL
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            listing_id INTEGER NOT NULL,
            url TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(listing_id) REFERENCES listings(id) ON DELETE CASCADE
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS threads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            listing_id INTEGER NOT NULL,
            user_a INTEGER NOT NULL,
            user_b INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(listing_id, user_a, user_b),
            FOREIGN KEY(listing_id) REFERENCES listings(id) ON DELETE CASCADE
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            thread_id INTEGER NOT NULL,
            sender_id INTEGER NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            read_by_a INTEGER NOT NULL DEFAULT 0,
            read_by_b INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reporter_id INTEGER NOT NULL,
            target_type TEXT NOT NULL CHECK(target_type IN ('listing','user')),
            target_id INTEGER NOT NULL,
            reason TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """)

        cur.execute("""
        CREATE TABLE IF NOT EXISTS blocks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            blocker_id INTEGER NOT NULL,
            blocked_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(blocker_id, blocked_id)
        )
        """)

        conn.commit()


def current_user_id() -> Optional[int]:
    return session.get("user_id")


def require_login() -> Tuple[bool, Optional[Any]]:
    uid = current_user_id()
    if not uid:
        return False, (jsonify({"error": "Not logged in"}), 401)
    return True, None


def is_blocked(conn: sqlite3.Connection, a: int, b: int) -> bool:
    # blocked if either side blocked the other
    row = conn.execute("""
        SELECT 1 FROM blocks
        WHERE (blocker_id=? AND blocked_id=?)
           OR (blocker_id=? AND blocked_id=?)
        LIMIT 1
    """, (a, b, b, a)).fetchone()
    return row is not None


# -----------------------------
# Static front-end
# -----------------------------
@app.get("/")
def serve_index():
    return send_from_directory(APP_DIR + "/static", "index.html")


@app.get("/<path:path>")
def serve_static(path: str):
    # serve static assets: css, js, images
    return send_from_directory(APP_DIR + "/static", path)


# -----------------------------
# Auth
# -----------------------------
@app.post("/api/auth/signup")
def signup():
    data = request.get_json(force=True)
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if len(name) < 2:
        return jsonify({"error": "Name is too short"}), 400
    if "@" not in email:
        return jsonify({"error": "Invalid email"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400

    pw_hash = generate_password_hash(password)

    with db() as conn:
        try:
            conn.execute(
                "INSERT INTO users (name,email,password_hash,created_at) VALUES (?,?,?,?)",
                (name, email, pw_hash, now_iso())
            )
            conn.commit()
        except sqlite3.IntegrityError:
            return jsonify({"error": "Email already exists"}), 409

        user = conn.execute("SELECT id,name,email,is_admin FROM users WHERE email=?", (email,)).fetchone()

    session["user_id"] = user["id"]
    return jsonify({"user": dict(user)})


@app.post("/api/auth/login")
def login():
    data = request.get_json(force=True)
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if not user or not check_password_hash(user["password_hash"], password):
            return jsonify({"error": "Invalid email or password"}), 401

    session["user_id"] = user["id"]
    return jsonify({"user": {"id": user["id"], "name": user["name"], "email": user["email"], "is_admin": user["is_admin"]}})


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/auth/me")
def me():
    uid = current_user_id()
    if not uid:
        return jsonify({"user": None})
    with db() as conn:
        user = conn.execute("SELECT id,name,email,is_admin FROM users WHERE id=?", (uid,)).fetchone()
    return jsonify({"user": dict(user) if user else None})


# -----------------------------
# Listings (CRUD-lite)
# -----------------------------
def listing_row_to_dict(conn: sqlite3.Connection, row: sqlite3.Row) -> Dict[str, Any]:
    photos = conn.execute("SELECT url FROM photos WHERE listing_id=? ORDER BY id DESC", (row["id"],)).fetchall()
    photo_urls = [p["url"] for p in photos]

    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "role": row["role"],
        "route": row["route"],
        "title": row["title"],
        "item_type": row["item_type"],
        "from_city": row["from_city"],
        "to_city": row["to_city"],
        "weight": row["weight"],
        "size": row["size"],
        "deadline": row["deadline"],
        "travel_date": row["travel_date"],
        "price": row["price"],
        "pickup": row["pickup"],
        "dropoff": row["dropoff"],
        "notes": row["notes"],
        "status": row["status"],
        "created_at": row["created_at"],
        "photos": photo_urls,
    }


@app.get("/api/listings")
def get_listings():
    """
    Query params:
      q, route, role, sort, limit, offset
    sort: newest|deadline|city|route
    """
    q = (request.args.get("q") or "").strip().lower()
    route = request.args.get("route") or "all"
    role = request.args.get("role") or "all"
    sort = request.args.get("sort") or "newest"
    limit = int(request.args.get("limit") or 6)
    offset = int(request.args.get("offset") or 0)

    where = ["status='active'"]
    params: List[Any] = []

    if route != "all":
        where.append("route=?")
        params.append(route)
    if role != "all":
        where.append("role=?")
        params.append(role)

    if q:
        where.append("""
        (
            LOWER(title) LIKE ?
            OR LOWER(item_type) LIKE ?
            OR LOWER(from_city) LIKE ?
            OR LOWER(to_city) LIKE ?
            OR LOWER(COALESCE(pickup,'')) LIKE ?
            OR LOWER(COALESCE(dropoff,'')) LIKE ?
            OR LOWER(COALESCE(notes,'')) LIKE ?
            OR COALESCE(deadline,'') LIKE ?
            OR COALESCE(travel_date,'') LIKE ?
        )
        """)
        like = f"%{q}%"
        params.extend([like, like, like, like, like, like, like, like, like])

    order_by = "created_at DESC"
    if sort == "deadline":
        # closest deadline first, NULLs last
        order_by = "CASE WHEN deadline IS NULL OR deadline='' THEN 1 ELSE 0 END, deadline ASC"
    elif sort == "city":
        order_by = "LOWER(to_city) ASC"
    elif sort == "route":
        order_by = "CASE WHEN route='us-to-gm' THEN 0 ELSE 1 END, created_at DESC"

    where_sql = " AND ".join(where)

    with db() as conn:
        total = conn.execute(f"SELECT COUNT(*) AS c FROM listings WHERE {where_sql}", params).fetchone()["c"]

        rows = conn.execute(
            f"SELECT * FROM listings WHERE {where_sql} ORDER BY {order_by} LIMIT ? OFFSET ?",
            params + [limit, offset]
        ).fetchall()

        listings = [listing_row_to_dict(conn, r) for r in rows]

    return jsonify({"total": total, "limit": limit, "offset": offset, "listings": listings})


@app.get("/api/listings/<int:listing_id>")
def get_listing(listing_id: int):
    with db() as conn:
        row = conn.execute("SELECT * FROM listings WHERE id=?", (listing_id,)).fetchone()
        if not row:
            return jsonify({"error": "Not found"}), 404
        return jsonify({"listing": listing_row_to_dict(conn, row)})


@app.post("/api/listings")
def create_listing():
    ok, resp = require_login()
    if not ok:
        return resp

    uid = current_user_id()
    data = request.get_json(force=True)

    # common fields
    role = data.get("role")
    route = data.get("route")
    title = (data.get("title") or "").strip()
    item_type = (data.get("item_type") or "").strip()
    from_city = (data.get("from_city") or "").strip()
    to_city = (data.get("to_city") or "").strip()

    weight = (data.get("weight") or "").strip()
    size = (data.get("size") or "").strip()
    deadline = (data.get("deadline") or "").strip()
    travel_date = (data.get("travel_date") or "").strip()
    price = data.get("price")
    pickup = (data.get("pickup") or "").strip()
    dropoff = (data.get("dropoff") or "").strip()
    notes = (data.get("notes") or "").strip()
    photos = data.get("photos") or []

    # validation
    if role not in ("sender", "carrier"):
        return jsonify({"error": "role must be sender or carrier"}), 400
    if route not in ("us-to-gm", "gm-to-us"):
        return jsonify({"error": "route invalid"}), 400
    if len(title) < 4:
        return jsonify({"error": "title too short"}), 400
    if len(item_type) < 2:
        return jsonify({"error": "item_type too short"}), 400
    if len(from_city) < 2 or len(to_city) < 2:
        return jsonify({"error": "from/to city required"}), 400

    # role-specific fields:
    # sender -> deadline (optional but recommended)
    # carrier -> travel_date (optional but recommended)

    # normalize blank to NULL
    deadline = deadline if deadline else None
    travel_date = travel_date if travel_date else None
    price_val = None
    if price not in (None, ""):
        try:
            price_val = int(price)
        except ValueError:
            return jsonify({"error": "price must be a number"}), 400

    with db() as conn:
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO listings
            (user_id, role, route, title, item_type, from_city, to_city, weight, size, deadline, travel_date, price, pickup, dropoff, notes, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """, (
            uid, role, route, title, item_type, from_city, to_city,
            weight or None, size or None, deadline, travel_date, price_val,
            pickup or None, dropoff or None, notes or None,
            now_iso()
        ))
        listing_id = cur.lastrowid

        # photos are URLs for now (you can upgrade to upload later)
        if isinstance(photos, list):
            for url in photos[:6]:
                u = (str(url) or "").strip()
                if u:
                    conn.execute("INSERT INTO photos (listing_id, url, created_at) VALUES (?,?,?)", (listing_id, u, now_iso()))

        conn.commit()

        row = conn.execute("SELECT * FROM listings WHERE id=?", (listing_id,)).fetchone()
        return jsonify({"listing": listing_row_to_dict(conn, row)}), 201


@app.get("/api/my/listings")
def my_listings():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    with db() as conn:
        rows = conn.execute(
            "SELECT * FROM listings WHERE user_id=? ORDER BY created_at DESC",
            (uid,)
        ).fetchall()
        listings = [listing_row_to_dict(conn, r) for r in rows]
    return jsonify({"listings": listings})


# -----------------------------
# Threads + Messages (in-app chat)
# -----------------------------
@app.post("/api/threads/open")
def open_thread():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    data = request.get_json(force=True)
    listing_id = int(data.get("listing_id") or 0)

    with db() as conn:
        listing = conn.execute("SELECT * FROM listings WHERE id=?", (listing_id,)).fetchone()
        if not listing:
            return jsonify({"error": "Listing not found"}), 404

        other = listing["user_id"]
        if other == uid:
            return jsonify({"error": "You cannot message yourself"}), 400

        if is_blocked(conn, uid, other):
            return jsonify({"error": "Messaging blocked"}), 403

        a, b = sorted([uid, other])
        # unique by listing + a + b
        row = conn.execute(
            "SELECT * FROM threads WHERE listing_id=? AND user_a=? AND user_b=?",
            (listing_id, a, b)
        ).fetchone()

        if not row:
            conn.execute(
                "INSERT INTO threads (listing_id,user_a,user_b,created_at) VALUES (?,?,?,?)",
                (listing_id, a, b, now_iso())
            )
            conn.commit()
            row = conn.execute(
                "SELECT * FROM threads WHERE listing_id=? AND user_a=? AND user_b=?",
                (listing_id, a, b)
            ).fetchone()

        return jsonify({"thread": dict(row)})


@app.get("/api/threads")
def list_threads():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()

    with db() as conn:
        rows = conn.execute("""
            SELECT t.*,
                   l.title AS listing_title,
                   l.route AS listing_route,
                   l.role AS listing_role
            FROM threads t
            JOIN listings l ON l.id = t.listing_id
            WHERE t.user_a=? OR t.user_b=?
            ORDER BY t.id DESC
        """, (uid, uid)).fetchall()

        threads = []
        for r in rows:
            other_id = r["user_b"] if r["user_a"] == uid else r["user_a"]
            other_user = conn.execute("SELECT id,name,email FROM users WHERE id=?", (other_id,)).fetchone()

            last_msg = conn.execute("""
                SELECT * FROM messages
                WHERE thread_id=?
                ORDER BY id DESC
                LIMIT 1
            """, (r["id"],)).fetchone()

            # unread count logic
            unread = 0
            if last_msg:
                if r["user_a"] == uid:
                    unread = conn.execute(
                        "SELECT COUNT(*) AS c FROM messages WHERE thread_id=? AND read_by_a=0 AND sender_id!=?",
                        (r["id"], uid)
                    ).fetchone()["c"]
                else:
                    unread = conn.execute(
                        "SELECT COUNT(*) AS c FROM messages WHERE thread_id=? AND read_by_b=0 AND sender_id!=?",
                        (r["id"], uid)
                    ).fetchone()["c"]

            threads.append({
                "id": r["id"],
                "listing_id": r["listing_id"],
                "listing_title": r["listing_title"],
                "listing_route": r["listing_route"],
                "listing_role": r["listing_role"],
                "other_user": dict(other_user) if other_user else None,
                "last_message": dict(last_msg) if last_msg else None,
                "unread": unread
            })

    return jsonify({"threads": threads})


@app.get("/api/threads/<int:thread_id>/messages")
def get_messages(thread_id: int):
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()

    with db() as conn:
        thread = conn.execute("SELECT * FROM threads WHERE id=?", (thread_id,)).fetchone()
        if not thread or (thread["user_a"] != uid and thread["user_b"] != uid):
            return jsonify({"error": "Thread not found"}), 404

        msgs = conn.execute("""
            SELECT m.*, u.name AS sender_name
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            WHERE m.thread_id=?
            ORDER BY m.id ASC
        """, (thread_id,)).fetchall()

        # mark read for viewer
        if thread["user_a"] == uid:
            conn.execute("UPDATE messages SET read_by_a=1 WHERE thread_id=?", (thread_id,))
        else:
            conn.execute("UPDATE messages SET read_by_b=1 WHERE thread_id=?", (thread_id,))
        conn.commit()

        return jsonify({"messages": [dict(m) for m in msgs]})


@app.post("/api/threads/<int:thread_id>/messages")
def send_message(thread_id: int):
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    data = request.get_json(force=True)
    body = (data.get("body") or "").strip()

    if len(body) < 1:
        return jsonify({"error": "Message is empty"}), 400

    with db() as conn:
        thread = conn.execute("SELECT * FROM threads WHERE id=?", (thread_id,)).fetchone()
        if not thread or (thread["user_a"] != uid and thread["user_b"] != uid):
            return jsonify({"error": "Thread not found"}), 404

        other = thread["user_b"] if thread["user_a"] == uid else thread["user_a"]
        if is_blocked(conn, uid, other):
            return jsonify({"error": "Messaging blocked"}), 403

        # read flags: sender has read, other hasn't
        read_by_a = 1 if thread["user_a"] == uid else 0
        read_by_b = 1 if thread["user_b"] == uid else 0

        conn.execute("""
            INSERT INTO messages (thread_id, sender_id, body, created_at, read_by_a, read_by_b)
            VALUES (?,?,?,?,?,?)
        """, (thread_id, uid, body, now_iso(), read_by_a, read_by_b))
        conn.commit()

        msg = conn.execute("""
            SELECT m.*, u.name AS sender_name
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            WHERE m.thread_id=?
            ORDER BY m.id DESC
            LIMIT 1
        """, (thread_id,)).fetchone()

    return jsonify({"message": dict(msg)}), 201


# -----------------------------
# Safety: Report + Block
# -----------------------------
@app.post("/api/reports")
def create_report():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    data = request.get_json(force=True)
    target_type = data.get("target_type")
    target_id = int(data.get("target_id") or 0)
    reason = (data.get("reason") or "").strip()

    if target_type not in ("listing", "user"):
        return jsonify({"error": "target_type invalid"}), 400
    if target_id <= 0:
        return jsonify({"error": "target_id invalid"}), 400
    if len(reason) < 5:
        return jsonify({"error": "reason too short"}), 400

    with db() as conn:
        conn.execute("""
            INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at)
            VALUES (?,?,?,?,?)
        """, (uid, target_type, target_id, reason, now_iso()))
        conn.commit()

    return jsonify({"ok": True})


@app.post("/api/blocks")
def block_user():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    data = request.get_json(force=True)
    blocked_id = int(data.get("blocked_id") or 0)
    if blocked_id <= 0 or blocked_id == uid:
        return jsonify({"error": "blocked_id invalid"}), 400

    with db() as conn:
        conn.execute("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)",
                     (uid, blocked_id, now_iso()))
        conn.commit()

    return jsonify({"ok": True})


# -----------------------------
# Admin (starter)
# -----------------------------
@app.get("/api/admin/reports")
def admin_reports():
    ok, resp = require_login()
    if not ok:
        return resp
    uid = current_user_id()
    with db() as conn:
        user = conn.execute("SELECT is_admin FROM users WHERE id=?", (uid,)).fetchone()
        if not user or user["is_admin"] != 1:
            return jsonify({"error": "Admin only"}), 403

        rows = conn.execute("""
            SELECT r.*, u.name AS reporter_name
            FROM reports r
            JOIN users u ON u.id = r.reporter_id
            ORDER BY r.id DESC
            LIMIT 200
        """).fetchall()

    return jsonify({"reports": [dict(r) for r in rows]})


# -----------------------------
# Seed helper (optional)
# -----------------------------
def seed_if_empty():
    with db() as conn:
        c = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
        if c > 0:
            return
        # Create a demo user
        conn.execute(
            "INSERT INTO users (name,email,password_hash,is_admin,created_at) VALUES (?,?,?,?,?)",
            ("Demo User", "demo@sambalaro.com", generate_password_hash("demo123"), 1, now_iso())
        )
        uid = conn.execute("SELECT id FROM users WHERE email=?", ("demo@sambalaro.com",)).fetchone()["id"]

        conn.execute("""
            INSERT INTO listings
            (user_id, role, route, title, item_type, from_city, to_city, weight, size, deadline, travel_date, price, pickup, dropoff, notes, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """, (uid, "sender", "us-to-gm", "Send iPhone to Banjul", "Phone", "Chicago", "Banjul",
              "1 lb", "Small", "2026-02-20", None, 30, "Downtown Chicago", "Banjul (Kairaba Ave)",
              "Handle with care.", now_iso()))
        lid = conn.execute("SELECT last_insert_rowid() AS id").fetchone()["id"]
        conn.execute("INSERT INTO photos (listing_id,url,created_at) VALUES (?,?,?)",
                     (lid, "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=60", now_iso()))
        conn.commit()


if __name__ == "__main__":
    init_db()
    seed_if_empty()
    app.run(debug=True)
