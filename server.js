import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  ROOT, UPLOAD_DIR, SESSION_TTL, readJson, sendJson, sendError, sendFile,
  serveStatic, parseCookies, hashPassword, verifyPassword, isEmail, cleanText, nowIso,
  isKnownDefaultPassword, hasDefaultPasswordHash, validateNewPassword,
} from "./lib.js";
import { initDb } from "./db.js";
import { buildApi } from "./api.js";
import {
  pullFromSupabase,
  pushToSupabase,
  uploadFileToSupabase,
  ensureFileFromSupabase,
  getSupabaseStatus,
  isCloudReady,
} from "./supabase-sync.js";

const PORT = Number(process.env.PORT || 3000);
const db = initDb();
const api = buildApi(db);
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function isHttps(req) {
  return String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
}

function cookieFlags(req) {
  return `Path=/; HttpOnly; SameSite=Lax${isHttps(req) ? "; Secure" : ""}`;
}

function createSession(req, res, userId) {
  const sid = crypto.randomUUID();
  const exp = Date.now() + SESSION_TTL;
  db.prepare("INSERT INTO sessions (sid, user_id, exp, created_at) VALUES (?, ?, ?, ?)").run(
    sid, userId, exp, nowIso()
  );
  res.setHeader("Set-Cookie", `cms_sid=${sid}; ${cookieFlags(req)}; Max-Age=${SESSION_TTL / 1000}`);
}

function destroySession(req, res) {
  const sid = parseCookies(req).cms_sid;
  if (sid) db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
  res.setHeader("Set-Cookie", `cms_sid=; ${cookieFlags(req)}; Max-Age=0`);
}

/* ---- Login attempt limit (per instance): 10 failures per 15 minutes per IP + login ---- */
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const FAIL_LIMIT = 10;
const loginFailures = new Map();
function failureKey(req, loginId) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
  return `${ip}|${String(loginId).toLowerCase()}`;
}
function isLockedOut(key) {
  const rec = loginFailures.get(key);
  if (!rec) return false;
  if (Date.now() - rec.first > FAIL_WINDOW_MS) { loginFailures.delete(key); return false; }
  return rec.count >= FAIL_LIMIT;
}
function recordFailure(key) {
  const rec = loginFailures.get(key);
  if (!rec || Date.now() - rec.first > FAIL_WINDOW_MS) loginFailures.set(key, { first: Date.now(), count: 1 });
  else rec.count += 1;
}

/* ---- One-time admin password reset from the ADMIN_PASSWORD environment variable ----
   Applies only to admin accounts whose password is still one of the old published defaults,
   so it cannot overwrite a password the admin has already changed. */
let bootstrapCheckedFor = undefined;
async function applyAdminBootstrap() {
  const newPassword = process.env.ADMIN_PASSWORD || "";
  const resetPassword = process.env.ADMIN_RESET_PASSWORD || "";
  if (!newPassword && !resetPassword) return;
  const marker = getSupabaseStatus().lastSyncedAt || "local";
  if (bootstrapCheckedFor === marker) return;
  bootstrapCheckedFor = marker;
  if (resetPassword) {
    await applyAdminReset(resetPassword);
    return;
  }
  if (newPassword.length < 8 || isKnownDefaultPassword(newPassword)) {
    console.error("ADMIN_PASSWORD ต้องยาวอย่างน้อย 8 ตัวอักษร และห้ามใช้รหัสตัวอย่างเดิม — ไม่ได้ตั้งรหัสใหม่");
    return;
  }
  const admins = db.prepare("SELECT id, password_hash FROM users WHERE role = 'admin'").all();
  let changed = 0;
  for (const a of admins) {
    if (hasDefaultPasswordHash(a.password_hash)) {
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPassword), a.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(a.id);
      changed++;
    }
  }
  if (changed) {
    db.prepare(
      "INSERT INTO activity_log (user_id, action, entity, entity_id, detail, created_at) VALUES (NULL, 'reset_default_admin_password', 'system', NULL, ?, ?)"
    ).run(`ตั้งรหัสผ่าน Admin ใหม่จาก ADMIN_PASSWORD (${changed} บัญชี)`, nowIso());
    if (isCloudReady()) await pushToSupabase(db);
    bootstrapCheckedFor = getSupabaseStatus().lastSyncedAt || "local";
  }
}

/* ---- Forgotten admin password: ADMIN_RESET_PASSWORD ----
   While this variable is set, the main admin account's password is forced to its value.
   Remove the variable after signing in, then change the password from the key icon. */
async function applyAdminReset(resetPassword) {
  if (resetPassword.length < 8 || isKnownDefaultPassword(resetPassword)) {
    console.error("ADMIN_RESET_PASSWORD ต้องยาวอย่างน้อย 8 ตัวอักษร และห้ามใช้รหัสตัวอย่างเดิม — ไม่ได้รีเซ็ต");
    return;
  }
  const username = String(process.env.ADMIN_USERNAME || "admin").toLowerCase();
  const admin =
    db.prepare("SELECT id, password_hash FROM users WHERE role = 'admin' AND LOWER(username) = ?").get(username) ||
    db.prepare("SELECT id, password_hash FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
  if (!admin || verifyPassword(resetPassword, admin.password_hash)) return;
  db.prepare("UPDATE users SET password_hash = ?, status = 'active' WHERE id = ?").run(hashPassword(resetPassword), admin.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(admin.id);
  db.prepare(
    "INSERT INTO activity_log (user_id, action, entity, entity_id, detail, created_at) VALUES (NULL, 'reset_admin_password', 'user', ?, ?, ?)"
  ).run(admin.id, "รีเซ็ตรหัสผ่าน Admin จาก ADMIN_RESET_PASSWORD", nowIso());
  if (isCloudReady()) await pushToSupabase(db);
  bootstrapCheckedFor = getSupabaseStatus().lastSyncedAt || "local";
}

// Trial mode: no login screen, everyone is the first admin. Only on this computer, never on Vercel.
const TRIAL_NO_LOGIN = process.env.TRIAL_NO_LOGIN === "1" && !process.env.VERCEL;

function currentUser(req) {
  if (TRIAL_NO_LOGIN) {
    const as = String(process.env.TRIAL_AS || "").toLowerCase();
    if (as) return db.prepare("SELECT * FROM users WHERE LOWER(username) = ?").get(as) || null;
    return db.prepare("SELECT * FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id LIMIT 1").get() || null;
  }
  const sid = parseCookies(req).cms_sid;
  if (!sid) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE sid = ?").get(sid);
  if (!s) return null;
  if (Date.now() > s.exp) {
    db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
    return null;
  }
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(s.user_id);
  if (!user || user.status === "suspended") return null;
  return user;
}

const routes = [
  { m: "GET", p: "/api/me", h: api.me },
  { m: "PUT", p: "/api/me", h: api.updateProfile },
  { m: "PUT", p: "/api/me/password", h: api.changeOwnPassword },
  { m: "POST", p: "/api/me/channels", h: api.addChannel },
  { m: "PUT", p: "/api/me/channels/:id/primary", h: api.setPrimaryChannel },
  { m: "DELETE", p: "/api/me/channels/:id", h: api.deleteChannel },
  { m: "POST", p: "/api/me/docs", h: api.attachDoc },
  { m: "GET", p: "/api/platforms", h: api.platforms },
  { m: "POST", p: "/api/platforms", h: api.createPlatform },
  { m: "PUT", p: "/api/platforms/:id", h: api.updatePlatform },
  { m: "GET", p: "/api/brands", h: api.brands },
  { m: "POST", p: "/api/brands", h: api.createBrand },
  { m: "PUT", p: "/api/brands/:id", h: api.updateBrand },
  { m: "GET", p: "/api/campaigns", h: api.campaigns },
  { m: "POST", p: "/api/campaigns", h: api.createCampaign },
  { m: "PUT", p: "/api/campaigns/:id", h: api.updateCampaign },
  { m: "POST", p: "/api/products", h: api.createProduct },
  { m: "PUT", p: "/api/products/:id", h: api.updateProduct },
  { m: "GET", p: "/api/browse", h: api.browse },
  { m: "POST", p: "/api/requests", h: api.createRequest },
  { m: "GET", p: "/api/requests", h: api.requests },
  { m: "GET", p: "/api/requests/:id", h: api.requestDetail },
  { m: "POST", p: "/api/requests/:id/actions", h: api.requestAction },
  { m: "POST", p: "/api/requests/:id/clips", h: api.addClip },
  { m: "POST", p: "/api/clips/:id/review", h: api.reviewClip },
  { m: "POST", p: "/api/clips/:id/posted", h: api.submitPosted },
  { m: "GET", p: "/api/payouts", h: api.payouts },
  { m: "POST", p: "/api/payouts", h: api.createPayout },
  { m: "POST", p: "/api/payouts/:id/actions", h: api.payoutAction },
  { m: "GET", p: "/api/dashboard", h: api.dashboard },
  { m: "GET", p: "/api/creator/dashboard", h: api.creatorDashboard },
  { m: "GET", p: "/api/creators", h: api.creators },
  { m: "GET", p: "/api/creators/:id", h: api.creatorDetail },
  { m: "POST", p: "/api/creators/:id/actions", h: api.creatorAction },
  { m: "GET", p: "/api/users", h: api.users },
  { m: "POST", p: "/api/users", h: api.createUser },
  { m: "PUT", p: "/api/users/:id", h: api.updateUser },
  { m: "POST", p: "/api/admin/clear-demo", h: api.clearDemoData },
  { m: "GET", p: "/api/backups", h: api.backups },
  { m: "POST", p: "/api/backups", h: api.createBackup },
  { m: "GET", p: "/api/notifications", h: api.notifications },
  { m: "POST", p: "/api/notifications/read", h: api.readNotifications },
  { m: "GET", p: "/api/activity", h: api.activity },
  { m: "GET", p: "/api/reports", h: api.reports },
  { m: "POST", p: "/api/upload", h: api.upload, raw: true },
];

function matchRoute(method, pathname) {
  for (const r of routes) {
    if (r.m !== method) continue;
    const rp = r.p.split("/");
    const pp = pathname.split("/");
    if (rp.length !== pp.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < rp.length; i++) {
      if (rp[i].startsWith(":")) params[rp[i].slice(1)] = pp[i];
      else if (rp[i] !== pp[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

export async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURI(url.pathname);

  try {
    if (req.method === "GET" && !pathname.startsWith("/api/")) {
      return serveStatic(res, pathname);
    }

    if (req.method === "GET" && pathname === "/api/health") {
      await pullFromSupabase(db);
      return sendJson(res, 200, { ok: true, supabase: getSupabaseStatus() });
    }

    await pullFromSupabase(db);
    await applyAdminBootstrap();

    if (req.method !== "GET" && !isCloudReady()) {
      return sendJson(res, 503, { error: "ระบบเชื่อมต่อฐานข้อมูลไม่ได้ชั่วคราว ข้อมูลยังไม่ถูกบันทึก กรุณาลองใหม่อีกครั้งใน 1 นาที" });
    }

    if (req.method === "GET" && /^\/api\/files\/\d+$/.test(pathname)) {
      const user = currentUser(req);
      if (!user) return sendJson(res, 401, { error: "กรุณาเข้าสู่ระบบ" });
      const ctx = { user, params: { id: pathname.split("/").pop() }, query: url.searchParams, req, res, db };
      const rec = api.fileRecord(ctx);
      const localPath = path.join(UPLOAD_DIR, rec.stored_name);
      await ensureFileFromSupabase(rec.stored_name, localPath);
      return sendFile(res, localPath, rec.file_name);
    }

    const found = matchRoute(req.method, pathname);
    if (!found && !["/api/auth/login", "/api/auth/register", "/api/auth/logout"].includes(pathname)) {
      return sendJson(res, 404, { error: "ไม่พบเส้นทางที่ร้องขอ" });
    }

    if (pathname === "/api/auth/login" && req.method === "POST") {
      const body = await readJson(req);
      const loginId = cleanText(body.username || body.email, 120);
      const key = failureKey(req, loginId);
      if (isLockedOut(key)) {
        return sendJson(res, 429, { error: "ใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่" });
      }
      const user = api.authenticate(loginId, body.password);
      if (!user || !verifyPassword(body.password, user.password_hash)) {
        recordFailure(key);
        return sendJson(res, 401, { error: "Username ID / อีเมล หรือรหัสผ่านไม่ถูกต้อง" });
      }
      if (isKnownDefaultPassword(body.password)) {
        return sendJson(res, 403, {
          error: "รหัสผ่านเริ่มต้นนี้ถูกปิดใช้งานเพื่อความปลอดภัย กรุณาติดต่อผู้ดูแลระบบเพื่อตั้งรหัสผ่านใหม่",
        });
      }
      if (user.status === "suspended") return sendJson(res, 403, { error: "บัญชีนี้ถูกระงับการใช้งาน" });
      loginFailures.delete(key);
      createSession(req, res, user.id);
      db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(nowIso(), user.id);
      await pushToSupabase(db);
      return sendJson(res, 200, api.me({ user, db }));
    }

    if (pathname === "/api/auth/register" && req.method === "POST") {
      const body = await readJson(req);
      const name = cleanText(body.name, 120);
      const username = cleanText(body.username, 50).toLowerCase();
      const lineId = cleanText(body.line_id, 80);
      const email = cleanText(body.email, 120).toLowerCase();
      const password = String(body.password || "");
      if (!name || !username || !lineId || !email || password.length < 8) {
        return sendJson(res, 400, { error: "กรุณากรอก ชื่อ-นามสกุล, Username ID, LINE ID, อีเมล และรหัสผ่านอย่างน้อย 8 ตัวอักษร" });
      }
      if (!/^[a-z0-9._-]{3,50}$/.test(username)) {
        return sendJson(res, 400, { error: "Username ID ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - (3–50 ตัวอักษร)" });
      }
      if (!isEmail(email)) return sendJson(res, 400, { error: "รูปแบบอีเมลไม่ถูกต้อง" });
      validateNewPassword(password);
      if (db.prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?)").get(username)) {
        return sendJson(res, 409, { error: "Username ID นี้ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่น" });
      }
      if (db.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?)").get(email)) {
        return sendJson(res, 409, { error: "อีเมลนี้ถูกใช้งานแล้ว" });
      }
      const ts = nowIso();
      const info = db.prepare(
        "INSERT INTO users (name, username, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'creator', 'active', ?)"
      ).run(name, username, email, hashPassword(password), ts);
      const userId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO creators (user_id, display_name, full_name, phone, line_id, email, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(userId, cleanText(body.display_name || name, 80), name, cleanText(body.phone, 30),
        lineId, email, ts);
      db.prepare(
        "INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at) VALUES (?, 'info', ?, ?, ?, 0, ?)"
      ).run(userId, "ยินดีต้อนรับ", "กรุณากรอกช่องทางออนไลน์ ข้อมูลบัญชีธนาคาร และอัปโหลดเอกสารยืนยันตัวตนเพื่อรอแอดมินอนุมัติ", "#/profile", ts);
      const admins = db.prepare("SELECT id FROM users WHERE role='admin'").all();
      for (const a of admins) {
        db.prepare(
          "INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at) VALUES (?, 'info', ?, ?, ?, 0, ?)"
        ).run(a.id, "ครีเอเตอร์ใหม่สมัคร (รอตรวจสอบ)", `${name} (@${username} / LINE: ${lineId})`, "#/admin/creators", ts);
      }
      const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
      createSession(req, res, userId);
      await pushToSupabase(db);
      return sendJson(res, 200, api.me({ user, db }));
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      destroySession(req, res);
      await pushToSupabase(db);
      return sendJson(res, 200, { ok: true });
    }

    const { route, params } = found;
    const user = currentUser(req);
    if (!user) return sendJson(res, 401, { error: "กรุณาเข้าสู่ระบบ" });

    const ctx = { user, params, query: url.searchParams, req, res, db };
    if (!route.raw) ctx.body = req.method === "GET" ? {} : await readJson(req, 2 * 1024 * 1024);

    const result = await route.h(ctx);
    if (route.p === "/api/upload" && result && result.stored_name) {
      await uploadFileToSupabase(result.stored_name, path.join(UPLOAD_DIR, result.stored_name), result.mime);
    }
    if (req.method !== "GET") {
      await pushToSupabase(db);
    }
    if (result !== undefined) sendJson(res, 200, result);
  } catch (err) {
    sendError(res, err);
  }
}

export default handler;

if (!process.env.VERCEL) {
  const server = http.createServer(handler);
  let currentPort = PORT;
  function printBanner(port) {
    const nets = os.networkInterfaces();
    const ips = [];
    for (const list of Object.values(nets)) {
      for (const n of list || []) if (n.family === "IPv4" && !n.internal) ips.push(n.address);
    }
    console.log("----------------------------------------------");
    console.log("Creator Management System (CMS) กำลังทำงาน");
    console.log(`เครื่องนี้:  http://localhost:${port}`);
    for (const ip of ips) console.log(`ในวง LAN:  http://${ip}:${port}`);
    console.log("----------------------------------------------");
  }
  server.on("error", (err) => {
    if ((err.code === "EADDRINUSE" || err.code === "EACCES") && currentPort === PORT) {
      currentPort = 3050;
      server.listen(currentPort, () => printBanner(currentPort));
    } else {
      throw err;
    }
  });
  server.listen(currentPort, () => printBanner(currentPort));
}
