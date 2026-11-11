import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, nowIso, addDays, dateOnly, hashPassword } from "./lib.js";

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
  const bundledDbPath = path.join(ROOT, "data", "cms.db");
  if (process.env.VERCEL && !fs.existsSync(dbPath) && fs.existsSync(bundledDbPath)) {
    try { fs.copyFileSync(bundledDbPath, dbPath); } catch {}
  }
  const db = new SqliteDatabase(dbPath);
  db.exec(SCHEMA);
  migrate(db);
  seed(db);
  migrate(db);
  return db;
}

function seed(db) {
  const ts = nowIso();
  const count = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;

  if (count === 0) {
    const insertUser = db.prepare(
      "INSERT INTO users (name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    );

    insertUser.run("ผู้ดูแลระบบ", "admin@cms.local", hashPassword("admin1234"), "admin", "active", ts);
    insertUser.run("ฝ่ายการเงิน", "finance@cms.local", hashPassword("finance1234"), "finance", "active", ts);
    insertUser.run("ผู้บริหาร (Viewer)", "viewer@cms.local", hashPassword("viewer1234"), "viewer", "active", ts);
    insertUser.run("พิม (ดีโม)", "creator@demo.local", hashPassword("demo1234"), "creator", "active", ts);

    const platforms = [
      ["TikTok", "tiktok.com"],
      ["TikTok Shop", "tiktok.com"],
      ["Shopee", "shopee."],
      ["Lazada", "lazada."],
      ["Facebook", "facebook.com"],
      ["YouTube", "youtube.com"],
      ["Instagram", "instagram.com"],
      ["Lemon8", "lemon8-app.com"],
    ];
    const insertPlatform = db.prepare("INSERT INTO platforms (name, url_pattern, is_active, sort_order) VALUES (?, ?, 1, ?)");
    platforms.forEach((p, i) => insertPlatform.run(p[0], p[1], i + 1));

    const creatorId = db.prepare("SELECT id FROM users WHERE email = ?").get("creator@demo.local").id;

    db.prepare(
      `INSERT INTO creators (user_id, display_name, full_name, phone, line_id, email, address, bank_name,
         bank_account_no, bank_account_name, id_card_no, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(
      creatorId,
      "beauty.pim",
      "พิมพ์ชนก ใจดี",
      "0812345678",
      "pimbeauty",
      "creator@demo.local",
      "123/45 ถ.สุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพฯ 10110",
      "ธนาคารกสิกรไทย",
      "123-4-56789-0",
      "พิมพ์ชนก ใจดี",
      "1-2345-67890-12-3",
      ts
    );
    const creatorProfileId = db.prepare("SELECT id FROM creators WHERE user_id = ?").get(creatorId).id;

    const tiktok = db.prepare("SELECT id FROM platforms WHERE name = 'TikTok'").get().id;
    const shopee = db.prepare("SELECT id FROM platforms WHERE name = 'Shopee'").get().id;
    db.prepare(
      `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(creatorProfileId, tiktok, "@beauty.pim", "https://www.tiktok.com/@beauty.pim", 128000, 35000, "ความงาม", ts);
    db.prepare(
      `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(creatorProfileId, shopee, "beauty.pim shop", "https://shopee.co.th/beauty.pim", 8000, 0, "ความงาม", ts);

    const brands = [
      ["ABC Coffee", "อาหารและเครื่องดื่ม", "คุณนัท", "Line: @abccoffee"],
      ["Glow Skin", "ความงาม", "คุณฝน", "โทร 02-123-4567"],
      ["Freshy Home", "ไลฟ์สไตล์", "คุณตาล", "Line: @freshyhome"],
    ];
    const insertBrand = db.prepare(
      "INSERT INTO brands (name, category, contact_person, contact_info, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)"
    );
    brands.forEach((b) => insertBrand.run(b[0], b[1], b[2], b[3], ts));

    const abc = db.prepare("SELECT id FROM brands WHERE name = 'ABC Coffee'").get().id;
    const glow = db.prepare("SELECT id FROM brands WHERE name = 'Glow Skin'").get().id;

    const insertCampaign = db.prepare(
      `INSERT INTO campaigns (brand_id, name, description, start_date, end_date, commission_type, commission_value, commission_rate, max_creators, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    );
    insertCampaign.run(
      abc, "เปิดตัวกาแฟพร้อมดื่ม", "รีวิวคลิปสั้น 15-60 วินาที ลง TikTok หรือ Shopee Video",
      dateOnly(), dateOnly(addDays(45)), "flat", 500, 0, 30, ts
    );
    insertCampaign.run(
      glow, "แคมเปญรายเดือน พฤศจิกายน", "รีวิวเซรั่ม Vitamin C แนวใช้จริง 1 สัปดาห์",
      dateOnly(), dateOnly(addDays(30)), "mixed", 800, 5, 20, ts
    );

    const camp1 = db.prepare("SELECT id FROM campaigns WHERE name = 'เปิดตัวกาแฟพร้อมดื่ม'").get().id;
    const camp2 = db.prepare("SELECT id FROM campaigns WHERE name = 'แคมเปญรายเดือน พฤศจิกายน'").get().id;

    const insertProduct = db.prepare(
      "INSERT INTO products (campaign_id, name, sku, price, stock, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
    );
    insertProduct.run(camp1, "กาแฟพร้อมดื่ม 180 ml", "ABC-CF-180", 35, 120, ts);
    insertProduct.run(camp1, "กาแฟกระป๋อง 240 ml", "ABC-CF-240", 45, 80, ts);
    insertProduct.run(camp2, "เซรั่ม Vitamin C 30 ml", "GLW-SR-01", 590, 40, ts);

    const product1 = db.prepare("SELECT id FROM products WHERE sku = 'ABC-CF-180'").get().id;
    const product2 = db.prepare("SELECT id FROM products WHERE sku = 'GLW-SR-01'").get().id;
    const channel1 = db.prepare("SELECT id FROM creator_channels WHERE channel_name = '@beauty.pim'").get().id;

    const insertRequest = db.prepare(
      `INSERT INTO requests (code, creator_id, channel_id, product_id, campaign_id, brand_id, clip_count, status,
         note, clip_due_at, post_due_at, approved_by, approved_at, tracking_no, carrier, shipped_at, received_at, stock_deducted, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const adminId = db.prepare("SELECT id FROM users WHERE role = 'admin'").get().id;

    insertRequest.run(
      "REQ-" + new Date().getFullYear() + "-0001", creatorProfileId, channel1, product2, camp2, glow, 1,
      "paid", "อยากรีวิวเซรั่มแบบใช้จริง", addDays(-12), addDays(-8),
      adminId, addDays(-14), "TH1234567890", "Kerry", addDays(-13), addDays(-11), 1, addDays(-15), addDays(-6)
    );
    const req1 = db.prepare("SELECT id FROM requests WHERE code LIKE '%-0001'").get().id;
    db.prepare(
      `INSERT INTO clips (request_id, version, video_url, platform_id, posted_url, posted_at, caption,
         status, reviewed_by, reviewed_at, feedback, created_at)
       VALUES (?, 1, 'https://drive.google.com/demo-serum', ?, 'https://www.tiktok.com/@beauty.pim/video/7300000000000000001',
         ?, 'รีวิวเซรั่ม Vitamin C ใช้จริง 7 วัน ผิวดีขึ้นชัดเจน', 'approved', ?, ?, 'ผ่าน', ?)`
    ).run(req1, tiktok, addDays(-10), adminId, addDays(-9), addDays(-11));

    insertRequest.run(
      "REQ-" + new Date().getFullYear() + "-0002", creatorProfileId, channel1, product1, camp1, abc, 1,
      "clip_submitted", null, addDays(2), addDays(5),
      adminId, addDays(-3), "TH9988776655", "Flash", addDays(-2), addDays(-1), 1, addDays(-5), addDays(-1)
    );
    const req2 = db.prepare("SELECT id FROM requests WHERE code LIKE '%-0002'").get().id;
    db.prepare(
      `INSERT INTO clips (request_id, version, video_url, platform_id, caption, status, created_at)
       VALUES (?, 1, 'https://drive.google.com/demo-coffee', ?, 'รีวิวกาแฟพร้อมดื่ม รสใหม่', 'submitted', ?)`
    ).run(req2, tiktok, addDays(-1));

    insertRequest.run(
      "REQ-" + new Date().getFullYear() + "-0003", creatorProfileId, channel1, product1, camp1, abc, 2,
      "pending", "ขอ 2 คลิป สำหรับ TikTok และ Shopee Video", null, null,
      null, null, null, null, null, null, 0, addDays(-1), addDays(-1)
    );

    const insertPayout = db.prepare(
      `INSERT INTO payouts (code, request_id, creator_id, type, amount, due_date, paid_at, status,
         payment_method, ref_no, paid_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const financeId = db.prepare("SELECT id FROM users WHERE role = 'finance'").get().id;
    insertPayout.run(
      "PAY-" + new Date().getFullYear() + "-0001", req1, creatorProfileId, "flat", 800,
      dateOnly(addDays(-6)), addDays(-6), "paid", "โอนธนาคาร", "KBNK-20261104-001",
      financeId, "งวดที่ 1", addDays(-7)
    );

    db.prepare(
      "INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)"
    ).run(creatorId, "info", "ยินดีต้อนรับเข้าสู่ระบบ", "บัญชีของคุณพร้อมใช้งานแล้ว", "#/profile", ts);

    db.prepare(
      "INSERT INTO activity_log (user_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(adminId, "seed", "system", null, "สร้างข้อมูลตัวอย่างเริ่มต้น", ts);
  }

  // Enrich Demo Data if viewer or additional demo creators are not yet seeded
  seedExtendedDemo(db, ts);
}

function seedExtendedDemo(db, ts) {
  // 1. Ensure viewer@cms.local exists
  const viewerExists = db.prepare("SELECT id FROM users WHERE email = 'viewer@cms.local'").get();
  if (!viewerExists) {
    db.prepare(
      "INSERT INTO users (name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, 'viewer', 'active', ?)"
    ).run("ผู้บริหาร (Viewer)", "viewer@cms.local", hashPassword("viewer1234"), ts);
  }

  // 2. Ensure REQ-2026-0001 (which has a paid payout) reflects 'paid' or 'verified' accurately
  // 3. Add extra realistic demo creators, campaigns, products, and requests if only 1 creator exists
  const creatorCount = db.prepare("SELECT COUNT(*) c FROM creators").get().c;
  if (creatorCount > 1) return;

  const adminId = db.prepare("SELECT id FROM users WHERE role = 'admin'").get().id;
  const tiktok = db.prepare("SELECT id FROM platforms WHERE name = 'TikTok'").get().id;
  const tiktokShop = db.prepare("SELECT id FROM platforms WHERE name = 'TikTok Shop'").get().id;
  const youtube = db.prepare("SELECT id FROM platforms WHERE name = 'YouTube'").get().id;
  const ig = db.prepare("SELECT id FROM platforms WHERE name = 'Instagram'").get().id;

  // Add Creator 2: @abc.eats (นนท์ สายกิน)
  const u2 = db.prepare(
    "INSERT INTO users (name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, 'creator', 'active', ?)"
  ).run("นนท์ สายกิน", "non.eats@demo.local", hashPassword("demo1234"), ts);
  const c2Info = db.prepare(
    `INSERT INTO creators (user_id, display_name, full_name, phone, line_id, email, address, bank_name,
       bank_account_no, bank_account_name, id_card_no, status, notes, created_at)
     VALUES (?, 'abc.eats', 'นนทกร อร่อยเลิศ', '0891112233', 'noneats', 'non.eats@demo.local',
       '88/9 ถ.พระราม 9 ห้วยขวาง กรุงเทพฯ 10310', 'ธนาคารไทยพาณิชย์', '405-9-87654-3', 'นนทกร อร่อยเลิศ', '1-1002-00345-67-8', 'active', 'ครีเอเตอร์สายอาหาร ยอดวิวสูง', ?)`
  ).run(Number(u2.lastInsertRowid), ts);
  const c2Id = Number(c2Info.lastInsertRowid);
  const ch2Info = db.prepare(
    `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
     VALUES (?, ?, '@abc.eats', 'https://www.tiktok.com/@abc.eats', 245000, 62000, 'อาหารและเครื่องดื่ม', 1, ?)`
  ).run(c2Id, tiktok, ts);
  const ch2Id = Number(ch2Info.lastInsertRowid);
  db.prepare(
    `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
     VALUES (?, ?, 'ABC Eats Channel', 'https://www.youtube.com/@abceats', 54000, 18000, 'อาหารและเครื่องดื่ม', 0, ?)`
  ).run(c2Id, youtube, ts);

  // Add Creator 3: @daily.mook (มุก ไลฟ์สไตล์)
  const u3 = db.prepare(
    "INSERT INTO users (name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, 'creator', 'active', ?)"
  ).run("มุก ไลฟ์สไตล์", "mook.daily@demo.local", hashPassword("demo1234"), ts);
  const c3Info = db.prepare(
    `INSERT INTO creators (user_id, display_name, full_name, phone, line_id, email, address, bank_name,
       bank_account_no, bank_account_name, id_card_no, status, notes, created_at)
     VALUES (?, 'daily.mook', 'มุกดา พาสวย', '0865554433', 'mookdaily', 'mook.daily@demo.local',
       '55/12 ซ.อารีย์ พญาไท กรุงเทพฯ 10400', 'ธนาคารกรุงเทพ', '101-2-34567-8', 'มุกดา พาสวย', '1-1005-99887-22-1', 'active', 'ส่งงานตรงเวลา ภาพสวย', ?)`
  ).run(Number(u3.lastInsertRowid), ts);
  const c3Id = Number(c3Info.lastInsertRowid);
  const ch3Info = db.prepare(
    `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
     VALUES (?, ?, '@daily.mook', 'https://www.tiktok.com/@daily.mook', 89000, 24000, 'ไลฟ์สไตล์', 1, ?)`
  ).run(c3Id, tiktokShop, ts);
  const ch3Id = Number(ch3Info.lastInsertRowid);
  db.prepare(
    `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
     VALUES (?, ?, 'daily.mook.ig', 'https://www.instagram.com/daily.mook', 42000, 9500, 'ไลฟ์สไตล์', 0, ?)`
  ).run(c3Id, ig, ts);

  // Add Creator 4: @fit.jane (เจน เฮลท์ตี้ - สถานะ pending รอแอดมินตรวจสอบ)
  const u4 = db.prepare(
    "INSERT INTO users (name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, 'creator', 'active', ?)"
  ).run("เจน เฮลท์ตี้", "jane.fit@demo.local", hashPassword("demo1234"), ts);
  const c4Info = db.prepare(
    `INSERT INTO creators (user_id, display_name, full_name, phone, line_id, email, address, bank_name,
       bank_account_no, bank_account_name, id_card_no, status, notes, created_at)
     VALUES (?, 'fit.jane', 'เจนจิรา สายสุขภาพ', '0829998877', 'janefit', 'jane.fit@demo.local',
       '99/1 ถ.ลาดพร้าว จตุจักร กรุงเทพฯ 10900', 'ธนาคารกรุงไทย', '987-6-54321-0', 'เจนจิรา สายสุขภาพ', '1-1009-11223-44-5', 'pending', 'เพิ่งสมัครใหม่ รอตรวจสอบโปรไฟล์', ?)`
  ).run(Number(u4.lastInsertRowid), ts);
  const c4Id = Number(c4Info.lastInsertRowid);
  db.prepare(
    `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
     VALUES (?, ?, '@fit.jane', 'https://www.tiktok.com/@fit.jane', 64000, 15000, 'สุขภาพและออกกำลังกาย', 1, ?)`
  ).run(c4Id, tiktok, ts);

  // Add a campaign for Freshy Home
  const freshy = db.prepare("SELECT id FROM brands WHERE name = 'Freshy Home'").get().id;
  const camp3Info = db.prepare(
    `INSERT INTO campaigns (brand_id, name, description, start_date, end_date, commission_type, commission_value, commission_rate, max_creators, status, created_at)
     VALUES (?, 'บ้านหอมสะอาดรับหน้าหนาว', 'รีวิวน้ำยาปรับผ้านุ่มและสเปรย์ปรับอากาศในบ้าน พร้อมปักตะกร้า TikTok Shop', ?, ?, 'commission', 10, 10, 25, 'open', ?)`
  ).run(freshy, dateOnly(addDays(-5)), dateOnly(addDays(35)), ts);
  const camp3 = Number(camp3Info.lastInsertRowid);

  const p4Info = db.prepare(
    "INSERT INTO products (campaign_id, name, sku, price, stock, is_active, created_at) VALUES (?, 'สเปรย์ปรับอากาศ กลิ่นลาเวนเดอร์ 300 ml', 'FRS-SP-300', 189, 65, 1, ?)"
  ).run(camp3, ts);
  const prod4 = Number(p4Info.lastInsertRowid);

  const abc = db.prepare("SELECT id FROM brands WHERE name = 'ABC Coffee'").get().id;
  const glow = db.prepare("SELECT id FROM brands WHERE name = 'Glow Skin'").get().id;
  const camp1 = db.prepare("SELECT id FROM campaigns WHERE name = 'เปิดตัวกาแฟพร้อมดื่ม'").get().id;
  const camp2 = db.prepare("SELECT id FROM campaigns WHERE name = 'แคมเปญรายเดือน พฤศจิกายน'").get().id;
  const prod1 = db.prepare("SELECT id FROM products WHERE sku = 'ABC-CF-240'").get().id;
  const prod2 = db.prepare("SELECT id FROM products WHERE sku = 'GLW-SR-01'").get().id;

  const year = new Date().getFullYear();
  const insertReq = db.prepare(
    `INSERT INTO requests (code, creator_id, channel_id, product_id, campaign_id, brand_id, clip_count, status,
       note, clip_due_at, post_due_at, approved_by, approved_at, tracking_no, carrier, shipped_at, received_at, sales_amount, stock_deducted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // REQ-0004: @daily.mook - status 'posted' (รอแอดมินตรวจลิงก์โพสต์)
  const r4Info = insertReq.run(
    `REQ-${year}-0004`, c3Id, ch3Id, prod1, camp1, abc, 1,
    "posted", "รีวิวคู่กับมื้อเช้าก่อนไปทำงาน", dateOnly(addDays(-2)), dateOnly(addDays(2)),
    adminId, addDays(-6), "TH5544332211", "J&T Express", addDays(-5), addDays(-4), 0, 1, addDays(-7), addDays(-1)
  );
  const req4 = Number(r4Info.lastInsertRowid);
  db.prepare(
    `INSERT INTO clips (request_id, version, video_url, platform_id, posted_url, posted_at, caption,
       status, reviewed_by, reviewed_at, feedback, created_at)
     VALUES (?, 1, 'https://drive.google.com/demo-mook-coffee', ?, 'https://www.tiktok.com/@daily.mook/video/7300000000000000099',
       ?, 'มื้อเช้าเร่งด่วนแค่มีกาแฟกระป๋อง ABC Coffee ก็พร้อมลุยงาน #ABCCoffee', 'approved', ?, ?, 'ภาพสวย แสงดี ผ่านครับ', ?)`
  ).run(req4, tiktokShop, addDays(-1), adminId, addDays(-2), addDays(-3));

  // REQ-0005: @abc.eats - status 'verified' with pending payout (รอฝ่ายการเงินโอนเงิน)
  const r5Info = insertReq.run(
    `REQ-${year}-0005`, c2Id, ch2Id, prod2, camp2, glow, 1,
    "verified", "รีวิวเซรั่มหลังออกกำลังกาย", dateOnly(addDays(-5)), dateOnly(addDays(-2)),
    adminId, addDays(-9), "KERRY8899001", "Kerry", addDays(-8), addDays(-7), 12000, 1, addDays(-10), addDays(-1)
  );
  const req5 = Number(r5Info.lastInsertRowid);
  db.prepare(
    `INSERT INTO clips (request_id, version, video_url, platform_id, posted_url, posted_at, caption,
       status, reviewed_by, reviewed_at, feedback, created_at)
     VALUES (?, 1, 'https://drive.google.com/demo-non-glow', ?, 'https://www.tiktok.com/@abc.eats/video/7300000000000000055',
       ?, 'ผู้ชายก็ดูแลผิวได้! เซรั่ม Glow Skin ซึมไวไม่เหนียว #GlowSkin', 'approved', ?, ?, 'เนื้อหาครบถ้วนตามบรีฟ', ?)`
  ).run(req5, tiktok, addDays(-3), adminId, addDays(-4), addDays(-5));

  // Create pending payout for REQ-0005 (800 flat + 5% of 12,000 = 800 + 600 = 1,400 Baht)
  db.prepare(
    `INSERT INTO payouts (code, request_id, creator_id, type, amount, due_date, status, note, created_at)
     VALUES (?, ?, ?, 'mixed', 1400, ?, 'pending', ?, ?)`
  ).run(`PAY-${year}-0002`, req5, c2Id, dateOnly(addDays(3)), `จาก REQ-${year}-0005 (เหมาจ่าย ฿800 + คอม 5% จากยอดขาย ฿12,000)`, addDays(-1));

  // REQ-0006: @abc.eats - status 'approved' & overdue (เลยกำหนดส่งคลิป เพื่อแสดงในกล่องเตือนงานเลยกำหนด)
  insertReq.run(
    `REQ-${year}-0006`, c2Id, ch2Id, prod4, camp3, freshy, 1,
    "received", "รีวิวสเปรย์ปรับอากาศในห้องครัวหลังทำอาหาร", dateOnly(addDays(-2)), dateOnly(addDays(3)),
    adminId, addDays(-6), "FLASH77665544", "Flash", addDays(-5), addDays(-4), 0, 1, addDays(-6), addDays(-4)
  );
}
