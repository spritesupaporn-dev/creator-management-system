import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, nowIso, hashPassword } from "./lib.js";

let SqliteDatabase;
try {
  const mod = await import("node:sqlite");
  SqliteDatabase = mod.DatabaseSync;
} catch {
  const mod = await import("better-sqlite3");
  SqliteDatabase = mod.default || mod;
}

export const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "cms-data")
  : path.join(ROOT, "data");
export const BACKUP_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "cms-backups")
  : path.join(ROOT, "backups");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'creator',
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exp INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS creators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  display_name TEXT,
  full_name TEXT,
  phone TEXT,
  line_id TEXT,
  email TEXT,
  address TEXT,
  bank_name TEXT,
  bank_account_no TEXT,
  bank_account_name TEXT,
  id_card_no TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platforms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  url_pattern TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS creator_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  platform_id INTEGER NOT NULL REFERENCES platforms(id),
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  followers INTEGER DEFAULT 0,
  avg_views INTEGER DEFAULT 0,
  category TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT,
  contact_person TEXT,
  contact_info TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  name TEXT NOT NULL,
  description TEXT,
  start_date TEXT,
  end_date TEXT,
  commission_type TEXT NOT NULL DEFAULT 'flat',
  commission_value REAL NOT NULL DEFAULT 0,
  commission_rate REAL NOT NULL DEFAULT 0,
  max_creators INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  sku TEXT,
  price REAL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  sample_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL REFERENCES creators(id),
  channel_id INTEGER REFERENCES creator_channels(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  clip_count INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  request_mode TEXT NOT NULL DEFAULT 'platform_sample',
  sample_platform TEXT,
  platform_order_ref TEXT,
  sample_proof_id INTEGER REFERENCES uploads(id),
  note TEXT,
  clip_due_at TEXT,
  post_due_at TEXT,
  approved_by INTEGER,
  approved_at TEXT,
  tracking_no TEXT,
  carrier TEXT,
  shipped_at TEXT,
  received_at TEXT,
  sales_amount REAL DEFAULT 0,
  stock_deducted INTEGER NOT NULL DEFAULT 0,
  reject_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  version INTEGER NOT NULL DEFAULT 1,
  video_file_id INTEGER REFERENCES uploads(id),
  video_url TEXT,
  platform_id INTEGER REFERENCES platforms(id),
  posted_url TEXT,
  posted_at TEXT,
  caption TEXT,
  screenshot_id INTEGER REFERENCES uploads(id),
  status TEXT NOT NULL DEFAULT 'submitted',
  reviewed_by INTEGER,
  reviewed_at TEXT,
  feedback TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  request_id INTEGER REFERENCES requests(id),
  creator_id INTEGER NOT NULL REFERENCES creators(id),
  type TEXT NOT NULL DEFAULT 'flat',
  amount REAL NOT NULL DEFAULT 0,
  due_date TEXT,
  paid_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_method TEXT,
  ref_no TEXT,
  slip_file_id INTEGER REFERENCES uploads(id),
  paid_by INTEGER,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT,
  size INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT,
  title TEXT NOT NULL,
  message TEXT,
  link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requests_creator ON requests(creator_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_clips_request ON clips(request_id);
CREATE INDEX IF NOT EXISTS idx_payouts_creator ON payouts(creator_id);
`;

function ensureColumn(db, table, col, defSql) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${defSql}`);
  }
}

function migrate(db) {
  ensureColumn(db, "users", "username", "TEXT");
  ensureColumn(db, "platforms", "url_pattern", "TEXT");
  ensureColumn(db, "campaigns", "commission_rate", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "products", "sample_url", "TEXT");
  ensureColumn(db, "requests", "stock_deducted", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "requests", "request_mode", "TEXT NOT NULL DEFAULT 'platform_sample'");
  ensureColumn(db, "requests", "sample_platform", "TEXT");
  ensureColumn(db, "requests", "platform_order_ref", "TEXT");
  ensureColumn(db, "requests", "sample_proof_id", "INTEGER");

  // Backfill sample_platform & sample_url for demo data if empty
  db.prepare("UPDATE requests SET sample_platform = 'TikTok Shop' WHERE sample_platform IS NULL OR sample_platform = ''").run();
  db.prepare("UPDATE products SET sample_url = 'https://shop.tiktok.com/' WHERE sample_url IS NULL OR sample_url = ''").run();

  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL AND username <> '';");

  // Backfill default username for demo & existing accounts
  const defaultUsernames = {
    "admin@cms.local": "admin",
    "finance@cms.local": "finance",
    "viewer@cms.local": "viewer",
    "creator@demo.local": "beauty.pim",
    "non.eats@demo.local": "abc.eats",
    "mook.daily@demo.local": "daily.mook",
    "jane.fit@demo.local": "fit.jane",
  };
  const updUser = db.prepare("UPDATE users SET username = ? WHERE email = ? AND (username IS NULL OR username = '')");
  for (const [email, uname] of Object.entries(defaultUsernames)) {
    try { updUser.run(uname, email); } catch {}
  }
  const missingUsers = db.prepare("SELECT id, email FROM users WHERE username IS NULL OR username = ''").all();
  for (const u of missingUsers) {
    const base = String(u.email).split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "") || `user${u.id}`;
    try {
      db.prepare("UPDATE users SET username = ? WHERE id = ?").run(base, u.id);
    } catch {
      db.prepare("UPDATE users SET username = ? WHERE id = ?").run(`${base}_${u.id}`, u.id);
    }
  }

  // Fix existing mixed campaigns where commission_rate was 0
  db.prepare("UPDATE campaigns SET commission_rate = 5 WHERE commission_type = 'mixed' AND commission_rate = 0").run();

  // Ensure default platform url_patterns are populated
  const patterns = {
    "TikTok": "tiktok.com",
    "TikTok Shop": "tiktok.com",
    "Shopee": "shopee.",
    "Lazada": "lazada.",
    "Facebook": "facebook.com",
    "YouTube": "youtube.com",
    "Instagram": "instagram.com",
    "Lemon8": "lemon8-app.com",
  };
  const updPlat = db.prepare("UPDATE platforms SET url_pattern = ? WHERE name = ? AND (url_pattern IS NULL OR url_pattern = '')");
  for (const [name, pat] of Object.entries(patterns)) {
    updPlat.run(pat, name);
  }
}

export function backupDbFile(db) {
  const src = path.join(DATA_DIR, "cms.db");
  if (!fs.existsSync(src)) return null;
  if (db) {
    try { db.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch {}
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const name = `cms-backup-${stamp}.db`;
  const dest = path.join(BACKUP_DIR, name);
  fs.copyFileSync(src, dest);
  return { name, size: fs.statSync(dest).size, created_at: nowIso() };
}

export function initDb() {
  const dbPath = path.join(DATA_DIR, "cms.db");
  const db = new SqliteDatabase(dbPath);
  db.exec(SCHEMA);
  migrate(db);
  seed(db);
  migrate(db);
  return db;
}

const DEFAULT_PLATFORMS = [
  ["TikTok", "tiktok.com"],
  ["TikTok Shop", "tiktok.com"],
  ["Shopee", "shopee."],
  ["Lazada", "lazada."],
  ["Facebook", "facebook.com"],
  ["YouTube", "youtube.com"],
  ["Instagram", "instagram.com"],
  ["Lemon8", "lemon8-app.com"],
];

// First run only: create the platform list and a single admin account. No demo data.
// The admin password comes from ADMIN_PASSWORD; without it a random one is generated and printed once.
function seed(db) {
  const ts = nowIso();
  if (db.prepare("SELECT COUNT(*) AS c FROM platforms").get().c === 0) {
    const insertPlatform = db.prepare("INSERT INTO platforms (name, url_pattern, is_active, sort_order) VALUES (?, ?, 1, ?)");
    DEFAULT_PLATFORMS.forEach((p, i) => insertPlatform.run(p[0], p[1], i + 1));
  }
  if (db.prepare("SELECT COUNT(*) AS c FROM users").get().c > 0) return;

  const username = String(process.env.ADMIN_USERNAME || "admin").toLowerCase();
  const email = String(process.env.ADMIN_EMAIL || "admin@cms.local").toLowerCase();
  let password = process.env.ADMIN_PASSWORD || "";
  let generated = false;
  if (password.length < 8) {
    password = crypto.randomBytes(9).toString("base64url");
    generated = true;
  }
  db.prepare(
    "INSERT INTO users (name, username, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?)"
  ).run("ผู้ดูแลระบบ", username, email, hashPassword(password), ts);
  db.prepare(
    "INSERT INTO activity_log (user_id, action, entity, entity_id, detail, created_at) VALUES (NULL, 'seed', 'system', NULL, ?, ?)"
  ).run("สร้างบัญชีผู้ดูแลระบบเริ่มต้น", ts);
  if (generated) {
    console.log("----------------------------------------------");
    console.log(`สร้างบัญชีผู้ดูแลระบบใหม่: Username = ${username}`);
    console.log(`รหัสผ่านชั่วคราว (แสดงครั้งเดียว): ${password}`);
    console.log("กรุณาล็อกอินแล้วเปลี่ยนรหัสผ่านทันที");
    console.log("----------------------------------------------");
  }
}