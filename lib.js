import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.join(ROOT, "public");
export const UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "cms-uploads")
  : path.join(ROOT, "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".ico": "image/x-icon",
};

export const MIME_TYPES = MIME;

export function nowIso() {
  return new Date().toISOString();
}

export function dateOnly(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  return dt.toISOString().slice(0, 10);
}

export function addDays(days, from = new Date()) {
  const d = new Date(from.getTime() + days * 86400000);
  return d.toISOString();
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, "ข้อมูลมีขนาดใหญ่เกินกำหนด"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function readJson(req, limit) {
  const raw = await readBody(req, limit);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, "รูปแบบ JSON ไม่ถูกต้อง");
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

export function sendError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  sendJson(res, status, { error: err.message || "เกิดข้อผิดพลาดภายในระบบ" });
}

export function sendFile(res, filePath, downloadName) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return sendJson(res, 404, { error: "ไม่พบไฟล์" });
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
  };
  if (downloadName) {
    headers["Content-Disposition"] = `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

export function serveStatic(res, pathname) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "forbidden" });
  // Ask browsers to re-check app files each load, so a new version shows up without a hard refresh
  res.setHeader("Cache-Control", "no-cache");
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return sendFile(res, path.join(PUBLIC_DIR, "index.html"));
  }
  sendFile(res, filePath);
}

export function parseCookies(req) {
  const raw = req.headers.cookie || "";
  const out = {};
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored).split(":");
    if (scheme !== "scrypt") return false;
    const test = crypto.scryptSync(String(password), salt, 64).toString("hex");
    return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(test, "hex"));
  } catch {
    return false;
  }
}

// Passwords that were published in the old seed code / README. They can never be used to sign in.
export const KNOWN_DEFAULT_PASSWORDS = ["admin1234", "finance1234", "viewer1234", "demo1234"];

export function isKnownDefaultPassword(password) {
  return KNOWN_DEFAULT_PASSWORDS.includes(String(password || ""));
}

export function hasDefaultPasswordHash(stored) {
  return KNOWN_DEFAULT_PASSWORDS.some((p) => verifyPassword(p, stored));
}

export function validateNewPassword(password) {
  const p = String(password || "");
  if (p.length < 8) throw httpError(400, "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร");
  if (isKnownDefaultPassword(p)) throw httpError(400, "รหัสผ่านนี้เป็นรหัสตัวอย่างที่เคยเผยแพร่ กรุณาตั้งรหัสอื่น");
  return p;
}

export function requireFields(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === null || String(body[f]).trim() === "");
  if (missing.length) throw httpError(400, `กรุณากรอกข้อมูลให้ครบ: ${missing.join(", ")}`);
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

export function cleanText(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

export function toInt(value, fallback = 0) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const SESSION_TTL = 12 * 60 * 60 * 1000;
