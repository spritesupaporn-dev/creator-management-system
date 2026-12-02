import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  UPLOAD_DIR, MIME_TYPES, nowIso, dateOnly, addDays, httpError,
  requireFields, isEmail, cleanText, toInt, hashPassword, verifyPassword, validateNewPassword, parseCookies,
} from "./lib.js";
import { BACKUP_DIR, backupDbFile } from "./db.js";

const STAFF = ["admin", "finance", "viewer"];

export function buildApi(db) {
  const q = {
    userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    userByLogin: db.prepare("SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    creatorByUser: db.prepare("SELECT * FROM creators WHERE user_id = ?"),
    creatorById: db.prepare("SELECT * FROM creators WHERE id = ?"),
    channels: db.prepare(
      `SELECT c.*, p.name AS platform_name, p.url_pattern FROM creator_channels c
       JOIN platforms p ON p.id = c.platform_id WHERE c.creator_id = ? ORDER BY c.is_primary DESC, c.id`
    ),
    uploadsByOwner: db.prepare("SELECT * FROM uploads WHERE owner_user_id = ? AND kind = ? ORDER BY id DESC"),
    uploadById: db.prepare("SELECT * FROM uploads WHERE id = ?"),
    brandList: db.prepare("SELECT * FROM brands ORDER BY is_active DESC, name"),
    platformList: db.prepare("SELECT * FROM platforms ORDER BY sort_order, id"),
    activity: db.prepare(
      `SELECT a.*, u.name AS user_name, u.role AS user_role FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.id DESC LIMIT 100`
    ),
  };

  const log = (userId, action, entity, entityId, detail) => {
    db.prepare(
      "INSERT INTO activity_log (user_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(userId || null, action, entity || null, entityId || null,
      typeof detail === "string" ? detail : JSON.stringify(detail || {}), nowIso());
  };

  const notify = (userId, title, message, link, type = "info") => {
    if (!userId) return;
    db.prepare(
      "INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)"
    ).run(userId, type, title, message || "", link || null, nowIso());
  };

  const publicUser = (u) => ({ id: u.id, name: u.name, username: u.username || "", email: u.email, role: u.role, status: u.status });

  const assertRole = (user, roles) => {
    if (!roles.includes(user.role)) throw httpError(403, "คุณไม่มีสิทธิ์ทำรายการนี้");
  };

  const creatorOf = (user) => {
    const creator = q.creatorByUser.get(user.id);
    if (!creator) throw httpError(404, "ไม่พบโปรไฟล์ครีเอเตอร์");
    return creator;
  };

  const requireCreatorProfile = (user) => {
    if (user.role !== "creator") throw httpError(403, "เฉพาะครีเอเตอร์เท่านั้น");
    return creatorOf(user);
  };

  const nextCode = (prefix, table) => {
    const year = new Date().getFullYear();
    const rows = db.prepare(`SELECT code FROM ${table} WHERE code LIKE ?`).all(`${prefix}-${year}-%`);
    let max = 0;
    for (const r of rows) {
      const n = toInt(r.code.split("-").pop(), 0);
      if (n > max) max = n;
    }
    return `${prefix}-${year}-${String(max + 1).padStart(4, "0")}`;
  };

  const requestRow = (id) =>
    db.prepare(
      `SELECT r.*, c.display_name AS creator_name, c.phone AS creator_phone, c.line_id AS creator_line,
              c.user_id AS creator_user_id, b.name AS brand_name, b.contact_person AS brand_contact,
              cp.name AS campaign_name, cp.commission_type, cp.commission_value, cp.commission_rate,
              pr.name AS product_name, pr.sku AS product_sku, pr.price AS product_price, pr.stock AS product_stock, pr.sample_url AS product_sample_url,
              ch.channel_name, ch.channel_url, pl.name AS channel_platform, pl.url_pattern AS platform_url_pattern,
              usp.file_name AS sample_proof_name
       FROM requests r
       JOIN creators c ON c.id = r.creator_id
       JOIN brands b ON b.id = r.brand_id
       JOIN campaigns cp ON cp.id = r.campaign_id
       JOIN products pr ON pr.id = r.product_id
       LEFT JOIN creator_channels ch ON ch.id = r.channel_id
       LEFT JOIN platforms pl ON pl.id = ch.platform_id
       LEFT JOIN uploads usp ON usp.id = r.sample_proof_id
       WHERE r.id = ?`
    ).get(id);

  const clipsOf = (requestId) =>
    db.prepare(
      `SELECT cl.*, p.name AS platform_name,
              uf.file_name AS video_file_name, us.file_name AS screenshot_name
       FROM clips cl
       LEFT JOIN platforms p ON p.id = cl.platform_id
       LEFT JOIN uploads uf ON uf.id = cl.video_file_id
       LEFT JOIN uploads us ON us.id = cl.screenshot_id
       WHERE cl.request_id = ? ORDER BY cl.version DESC, cl.id DESC`
    ).all(requestId);

  const payoutOfRequest = (requestId) =>
    db.prepare("SELECT * FROM payouts WHERE request_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1").get(requestId);

  const computeAmount = (request) => {
    const count = request.clip_count || 1;
    const value = Number(request.commission_value || 0);
    const rate = Number(request.commission_rate || (request.commission_type === "commission" ? value : 0));
    const sales = Number(request.sales_amount || 0);
    if (request.commission_type === "commission") {
      return Math.round((rate / 100) * sales * 100) / 100;
    }
    if (request.commission_type === "mixed") {
      return Math.round((value * count + (rate / 100) * sales) * 100) / 100;
    }
    return Math.round(value * count * 100) / 100;
  };

  const decorateRequest = (r, user) => {
    const clips = clipsOf(r.id);
    const payout = payoutOfRequest(r.id);
    const isOwner = user.role === "creator" && r.creator_user_id === user.id;
    const isAdmin = user.role === "admin";
    const todayStr = dateOnly();
    const dueStr = r.clip_due_at ? String(r.clip_due_at).slice(0, 10) : null;
    return {
      ...r,
      clips,
      payout,
      estimated_payout: computeAmount(r),
      overdue: !!dueStr && dueStr < todayStr &&
        ["approved", "shipped", "received", "revision"].includes(r.status),
      can: {
        approve: isAdmin && r.status === "pending",
        reject: isAdmin && r.status === "pending",
        ship: isAdmin && r.status === "approved",
        receive: (isOwner || isAdmin) && ["approved", "shipped"].includes(r.status),
        submitClip: isOwner && ["approved", "shipped", "received", "revision"].includes(r.status),
        submitPosted: isOwner && clips.some((c) => c.status === "approved") &&
          ["approved", "shipped", "received", "clip_submitted", "revision"].includes(r.status),
        review: isAdmin && clips.some((c) => c.status === "submitted"),
        verify: isAdmin && r.status === "posted",
        rejectPost: isAdmin && r.status === "posted",
        extend: isAdmin && ["approved", "shipped", "received", "clip_submitted", "revision", "posted"].includes(r.status),
        cancel: isAdmin && !["paid", "cancelled", "verified", "rejected"].includes(r.status),
      },
    };
  };

  const uploadsFor = (userId, kind) =>
    q.uploadsByOwner.all(userId, kind).map((u) => ({ id: u.id, name: u.file_name, size: u.size, url: `/api/files/${u.id}` }));

  const meData = (user) => {
    const creator = user.role === "creator" ? q.creatorByUser.get(user.id) : null;
    return {
      user: publicUser(user),
      creator,
      channels: creator ? q.channels.all(creator.id) : [],
      docs: creator
        ? { book_bank: uploadsFor(user.id, "book_bank"), id_card: uploadsFor(user.id, "id_card") }
        : {},
      unread: db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0").get(user.id).c,
    };
  };

  return {
    publicUser,
    authenticate(identifier, password) {
      const login = String(identifier || "").trim().toLowerCase();
      if (!login) return null;
      const user = q.userByLogin.get(login, login);
      return user || null;
    },
    me(ctx) {
      return meData(ctx.user);
    },

    changeOwnPassword(ctx) {
      const b = ctx.body || {};
      if (!verifyPassword(b.current_password, ctx.user.password_hash)) {
        throw httpError(400, "รหัสผ่านปัจจุบันไม่ถูกต้อง");
      }
      const next = validateNewPassword(b.new_password);
      if (next === String(b.current_password)) throw httpError(400, "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม");
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(next), ctx.user.id);
      // Sign out every other device; keep the session that made this change.
      const sid = parseCookies(ctx.req).cms_sid || "";
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND sid <> ?").run(ctx.user.id, sid);
      log(ctx.user.id, "change_password", "user", ctx.user.id, "เปลี่ยนรหัสผ่านของตัวเอง");
      return { ok: true };
    },

    updateProfile(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const b = ctx.body;
      const email = cleanText(b.email || ctx.user.email, 120).toLowerCase();
      if (!isEmail(email)) throw httpError(400, "รูปแบบอีเมลไม่ถูกต้อง");
      const dup = db.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?").get(email, ctx.user.id);
      if (dup) throw httpError(409, "อีเมลนี้ถูกใช้งานแล้ว");

      const username = cleanText(b.username || ctx.user.username || "", 50).toLowerCase();
      if (username) {
        if (!/^[a-z0-9._-]{3,50}$/.test(username)) {
          throw httpError(400, "Username ID ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - (3–50 ตัวอักษร)");
        }
        const dupUser = db.prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ?").get(username, ctx.user.id);
        if (dupUser) throw httpError(409, "Username ID นี้ถูกใช้งานแล้ว");
      }

      const oldBank = creator.bank_account_no || "";
      const newBank = cleanText(b.bank_account_no, 40);

      db.prepare("UPDATE users SET name = ?, username = COALESCE(?, username), email = ? WHERE id = ?").run(
        cleanText(b.display_name || ctx.user.name, 120), username || null, email, ctx.user.id
      );
      db.prepare(
        `UPDATE creators SET display_name = ?, full_name = ?, phone = ?, line_id = ?, email = ?, address = ?,
         bank_name = ?, bank_account_no = ?, bank_account_name = ?, id_card_no = ? WHERE user_id = ?`
      ).run(
        cleanText(b.display_name, 80), cleanText(b.full_name, 120), cleanText(b.phone, 30),
        cleanText(b.line_id, 80), email, cleanText(b.address, 400), cleanText(b.bank_name, 80),
        newBank, cleanText(b.bank_account_name, 120), cleanText(b.id_card_no, 30),
        ctx.user.id
      );
      if (oldBank && newBank && oldBank !== newBank) {
        const admins = db.prepare("SELECT id FROM users WHERE role IN ('admin','finance')").all();
        for (const a of admins) {
          notify(a.id, "ครีเอเตอร์เปลี่ยนเลขบัญชีธนาคาร", `${creator.display_name}: ${oldBank} → ${newBank}`, "#/admin/creators", "bank");
        }
        log(ctx.user.id, "change_bank_account", "creator", creator.id, { old: oldBank, new: newBank });
      } else {
        log(ctx.user.id, "update_profile", "creator", creator.id, "แก้ไขข้อมูลโปรไฟล์");
      }
      return meData(q.userById.get(ctx.user.id));
    },

    addChannel(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const b = ctx.body;
      requireFields(b, ["platform_id", "channel_name"]);
      const platform = db.prepare("SELECT * FROM platforms WHERE id = ?").get(toInt(b.platform_id));
      if (!platform) throw httpError(400, "ไม่พบแพลตฟอร์มที่เลือก");
      const channelUrl = cleanText(b.channel_url, 300);
      if (channelUrl && platform.url_pattern && !channelUrl.toLowerCase().includes(platform.url_pattern.toLowerCase())) {
        throw httpError(400, `ลิงก์ช่องของ ${platform.name} ต้องมีคำว่า "${platform.url_pattern}"`);
      }
      if (channelUrl) {
        const dup = db.prepare("SELECT id, creator_id FROM creator_channels WHERE LOWER(channel_url) = LOWER(?)").get(channelUrl);
        if (dup && dup.creator_id !== creator.id) {
          throw httpError(409, "ลิงก์ช่องนี้ถูกผูกไว้กับบัญชีครีเอเตอร์อื่นแล้ว");
        }
      }
      const isFirst = q.channels.all(creator.id).length === 0;
      db.prepare(
        `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        creator.id, platform.id, cleanText(b.channel_name, 80), channelUrl,
        toInt(b.followers), toInt(b.avg_views), cleanText(b.category, 80), isFirst ? 1 : 0, nowIso()
      );
      log(ctx.user.id, "add_channel", "creator", creator.id, `${platform.name}: ${b.channel_name}`);
      return { channels: q.channels.all(creator.id) };
    },

    setPrimaryChannel(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const chId = toInt(ctx.params.id);
      const ch = db.prepare("SELECT * FROM creator_channels WHERE id = ? AND creator_id = ?").get(chId, creator.id);
      if (!ch) throw httpError(404, "ไม่พบช่องทาง");
      db.prepare("UPDATE creator_channels SET is_primary = 0 WHERE creator_id = ?").run(creator.id);
      db.prepare("UPDATE creator_channels SET is_primary = 1 WHERE id = ?").run(chId);
      return { channels: q.channels.all(creator.id) };
    },

    deleteChannel(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      db.prepare("DELETE FROM creator_channels WHERE id = ? AND creator_id = ?").run(ctx.params.id, creator.id);
      const remaining = q.channels.all(creator.id);
      if (remaining.length > 0 && !remaining.some((c) => c.is_primary)) {
        db.prepare("UPDATE creator_channels SET is_primary = 1 WHERE id = ?").run(remaining[0].id);
      }
      return { channels: q.channels.all(creator.id) };
    },

    attachDoc(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const kind = ctx.body.kind;
      if (!["book_bank", "id_card"].includes(kind)) throw httpError(400, "ชนิดเอกสารไม่ถูกต้อง");
      const file = q.uploadById.get(toInt(ctx.body.upload_id));
      if (!file || file.owner_user_id !== ctx.user.id) throw httpError(400, "ไม่พบไฟล์ที่อัปโหลด");
      db.prepare("UPDATE uploads SET kind = ? WHERE id = ?").run(kind, file.id);
      log(ctx.user.id, "upload_doc", "creator", creator.id, kind);
      return { docs: { book_bank: uploadsFor(ctx.user.id, "book_bank"), id_card: uploadsFor(ctx.user.id, "id_card") } };
    },

    platforms(ctx) {
      const includeInactive = ctx.query && ctx.query.get("includeInactive") === "1";
      const rows = q.platformList.all();
      if (includeInactive && STAFF.includes(ctx.user.role)) return rows;
      return rows.filter((p) => p.is_active);
    },

    createPlatform(ctx) {
      assertRole(ctx.user, ["admin"]);
      const b = ctx.body;
      requireFields(b, ["name"]);
      const maxOrder = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM platforms").get().m;
      const info = db.prepare(
        "INSERT INTO platforms (name, url_pattern, is_active, sort_order) VALUES (?, ?, 1, ?)"
      ).run(cleanText(b.name, 60), cleanText(b.url_pattern, 120) || null, toInt(b.sort_order, maxOrder + 1));
      log(ctx.user.id, "create_platform", "platform", Number(info.lastInsertRowid), b.name);
      return { id: Number(info.lastInsertRowid) };
    },

    updatePlatform(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const b = ctx.body;
      db.prepare(
        `UPDATE platforms SET
           name = COALESCE(?, name),
           url_pattern = COALESCE(?, url_pattern),
           is_active = COALESCE(?, is_active),
           sort_order = COALESCE(?, sort_order)
         WHERE id = ?`
      ).run(
        b.name === undefined ? null : cleanText(b.name, 60),
        b.url_pattern === undefined ? null : cleanText(b.url_pattern, 120),
        b.is_active === undefined ? null : (b.is_active ? 1 : 0),
        b.sort_order === undefined ? null : toInt(b.sort_order),
        id
      );
      log(ctx.user.id, "update_platform", "platform", id, b);
      return { ok: true };
    },

    brands(ctx) {
      const includeInactive = ctx.query.get("includeInactive") === "1";
      let rows = q.brandList.all();
      if (!includeInactive || ctx.user.role === "creator") rows = rows.filter((b) => b.is_active);
      return rows.map((b) => ({
        ...b,
        campaigns: db.prepare("SELECT COUNT(*) AS c FROM campaigns WHERE brand_id = ?").get(b.id).c,
      }));
    },

    createBrand(ctx) {
      assertRole(ctx.user, ["admin"]);
      requireFields(ctx.body, ["name"]);
      const info = db.prepare(
        "INSERT INTO brands (name, category, contact_person, contact_info, is_active, notes, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)"
      ).run(cleanText(ctx.body.name, 120), cleanText(ctx.body.category, 80), cleanText(ctx.body.contact_person, 120),
        cleanText(ctx.body.contact_info, 200), cleanText(ctx.body.notes, 400), nowIso());
      log(ctx.user.id, "create_brand", "brand", Number(info.lastInsertRowid), ctx.body.name);
      return { id: Number(info.lastInsertRowid) };
    },

    updateBrand(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const b = ctx.body;
      db.prepare(
        "UPDATE brands SET name = COALESCE(?, name), category = COALESCE(?, category), contact_person = COALESCE(?, contact_person), contact_info = COALESCE(?, contact_info), is_active = COALESCE(?, is_active), notes = COALESCE(?, notes) WHERE id = ?"
      ).run(
        b.name === undefined ? null : cleanText(b.name, 120),
        b.category === undefined ? null : cleanText(b.category, 80),
        b.contact_person === undefined ? null : cleanText(b.contact_person, 120),
        b.contact_info === undefined ? null : cleanText(b.contact_info, 200),
        b.is_active === undefined ? null : (b.is_active ? 1 : 0),
        b.notes === undefined ? null : cleanText(b.notes, 400), id
      );
      log(ctx.user.id, "update_brand", "brand", id, b);
      return { ok: true };
    },

    campaigns(ctx) {
      const brandId = ctx.query.get("brand_id");
      const rows = brandId
        ? db.prepare(
            `SELECT cp.*, b.name AS brand_name FROM campaigns cp JOIN brands b ON b.id = cp.brand_id
             WHERE cp.brand_id = ? ORDER BY cp.id DESC`
          ).all(toInt(brandId))
        : db.prepare(
            `SELECT cp.*, b.name AS brand_name FROM campaigns cp JOIN brands b ON b.id = cp.brand_id
             ORDER BY cp.id DESC`
          ).all();
      return rows.map((c) => ({
        ...c,
        products: db.prepare("SELECT * FROM products WHERE campaign_id = ? ORDER BY id").all(c.id),
        requestCount: db.prepare("SELECT COUNT(*) AS n FROM requests WHERE campaign_id = ? AND status NOT IN ('cancelled','rejected')").get(c.id).n,
      }));
    },

    createCampaign(ctx) {
      assertRole(ctx.user, ["admin"]);
      const b = ctx.body;
      requireFields(b, ["brand_id", "name"]);
      const brand = db.prepare("SELECT * FROM brands WHERE id = ?").get(toInt(b.brand_id));
      if (!brand) throw httpError(400, "ไม่พบแบรนด์");
      const cType = ["flat", "commission", "mixed"].includes(b.commission_type) ? b.commission_type : "flat";
      const cVal = Number(b.commission_value) || 0;
      const cRate = cType === "commission"
        ? (Number(b.commission_rate) || cVal)
        : cType === "mixed"
        ? (Number(b.commission_rate) || 5)
        : 0;
      const info = db.prepare(
        `INSERT INTO campaigns (brand_id, name, description, start_date, end_date, commission_type, commission_value, commission_rate, max_creators, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
      ).run(
        brand.id, cleanText(b.name, 160), cleanText(b.description, 600),
        cleanText(b.start_date, 20) || dateOnly(), cleanText(b.end_date, 20) || dateOnly(addDays(30)),
        cType, cVal, cRate, toInt(b.max_creators), nowIso()
      );
      const campaignId = Number(info.lastInsertRowid);
      if (cleanText(b.product_name)) {
        db.prepare(
          "INSERT INTO products (campaign_id, name, sku, price, stock, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
        ).run(campaignId, cleanText(b.product_name, 160), cleanText(b.sku, 60), Number(b.price) || 0, toInt(b.stock), nowIso());
      }
      log(ctx.user.id, "create_campaign", "campaign", campaignId, b.name);
      return { id: campaignId };
    },

    updateCampaign(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const b = ctx.body;
      db.prepare(
        `UPDATE campaigns SET
           name = COALESCE(?, name),
           description = COALESCE(?, description),
           start_date = COALESCE(?, start_date),
           end_date = COALESCE(?, end_date),
           commission_type = COALESCE(?, commission_type),
           commission_value = COALESCE(?, commission_value),
           commission_rate = COALESCE(?, commission_rate),
           max_creators = COALESCE(?, max_creators),
           status = COALESCE(?, status)
         WHERE id = ?`
      ).run(
        b.name === undefined ? null : cleanText(b.name, 160),
        b.description === undefined ? null : cleanText(b.description, 600),
        b.start_date === undefined ? null : cleanText(b.start_date, 20),
        b.end_date === undefined ? null : cleanText(b.end_date, 20),
        b.commission_type === undefined ? null : b.commission_type,
        b.commission_value === undefined ? null : Number(b.commission_value),
        b.commission_rate === undefined ? null : Number(b.commission_rate),
        b.max_creators === undefined ? null : toInt(b.max_creators),
        b.status === undefined ? null : b.status,
        id
      );
      log(ctx.user.id, "update_campaign", "campaign", id, b);
      return { ok: true };
    },

    createProduct(ctx) {
      assertRole(ctx.user, ["admin"]);
      const b = ctx.body;
      requireFields(b, ["campaign_id", "name"]);
      const info = db.prepare(
        "INSERT INTO products (campaign_id, name, sku, price, stock, sample_url, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)"
      ).run(toInt(b.campaign_id), cleanText(b.name, 160), cleanText(b.sku, 60), Number(b.price) || 0, toInt(b.stock), cleanText(b.sample_url, 400), nowIso());
      log(ctx.user.id, "create_product", "product", Number(info.lastInsertRowid), b.name);
      return { id: Number(info.lastInsertRowid) };
    },

    updateProduct(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const b = ctx.body;
      db.prepare(
        "UPDATE products SET name = COALESCE(?, name), sku = COALESCE(?, sku), price = COALESCE(?, price), stock = COALESCE(?, stock), sample_url = COALESCE(?, sample_url), is_active = COALESCE(?, is_active) WHERE id = ?"
      ).run(
        b.name === undefined ? null : cleanText(b.name, 160),
        b.sku === undefined ? null : cleanText(b.sku, 60),
        b.price === undefined ? null : Number(b.price),
        b.stock === undefined ? null : toInt(b.stock),
        b.sample_url === undefined ? null : cleanText(b.sample_url, 400),
        b.is_active === undefined ? null : (b.is_active ? 1 : 0),
        id
      );
      log(ctx.user.id, "update_product", "product", id, b);
      return { ok: true };
    },

    browse(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const campaigns = db.prepare(
        `SELECT cp.*, b.name AS brand_name, b.category AS brand_category FROM campaigns cp
         JOIN brands b ON b.id = cp.brand_id
         WHERE cp.status = 'open' AND b.is_active = 1 ORDER BY cp.id DESC`
      ).all();
      const mine = db.prepare(
        "SELECT product_id, status FROM requests WHERE creator_id = ? AND status NOT IN ('cancelled','rejected')"
      ).all(creator.id);
      return campaigns.map((c) => {
        const activeCount = db.prepare(
          "SELECT COUNT(*) AS n FROM requests WHERE campaign_id = ? AND status NOT IN ('cancelled','rejected')"
        ).get(c.id).n;
        return {
          ...c,
          activeCount,
          products: db.prepare("SELECT * FROM products WHERE campaign_id = ? AND is_active = 1 ORDER BY id").all(c.id)
            .map((p) => ({
              ...p,
              myStatus: (mine.find((m) => m.product_id === p.id) || {}).status || null,
            })),
        };
      });
    },

    createRequest(ctx) {
      const b = ctx.body;
      let creator;
      if (ctx.user.role === "admin" && b.creator_id) {
        creator = q.creatorById.get(toInt(b.creator_id));
        if (!creator) throw httpError(400, "ไม่พบครีเอเตอร์ที่เลือก");
      } else {
        creator = requireCreatorProfile(ctx.user);
      }
      if (creator.status === "suspended") {
        throw httpError(403, "บัญชีครีเอเตอร์นี้ถูกระงับ ไม่สามารถส่งคำขอได้");
      }

      requireFields(b, ["product_id"]);
      const product = db.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1").get(toInt(b.product_id));
      if (!product) throw httpError(400, "ไม่พบสินค้า");
      if (product.stock <= 0) throw httpError(400, "สินค้านี้หมดสต็อก");

      const campaign = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(product.campaign_id);
      if (!campaign || campaign.status !== "open") throw httpError(400, "แคมเปญนี้ปิดรับคำขอแล้ว");
      if (campaign.end_date && campaign.end_date < dateOnly()) {
        throw httpError(400, "แคมเปญนี้สิ้นสุดระยะเวลาแล้ว");
      }
      if (campaign.max_creators > 0) {
        const activeReqs = db.prepare(
          "SELECT COUNT(*) AS n FROM requests WHERE campaign_id = ? AND status NOT IN ('cancelled','rejected')"
        ).get(campaign.id).n;
        if (activeReqs >= campaign.max_creators) {
          throw httpError(400, "แคมเปญนี้มีผู้เข้าร่วมครบจำนวนสูงสุดแล้ว");
        }
      }

      let channelId = b.channel_id && b.channel_id !== "new" ? toInt(b.channel_id) : null;
      if (b.channel_id === "new" || (!channelId && cleanText(b.new_channel_name))) {
        const platName = cleanText(b.sample_platform, 60) || "TikTok Shop";
        const platRow = b.new_platform_id
          ? db.prepare("SELECT * FROM platforms WHERE id = ?").get(toInt(b.new_platform_id))
          : db.prepare("SELECT * FROM platforms WHERE LOWER(name) = LOWER(?) ORDER BY id LIMIT 1").get(platName) ||
            db.prepare("SELECT * FROM platforms ORDER BY sort_order, id LIMIT 1").get();
        const chName = cleanText(b.new_channel_name || b.platform_order_ref || creator.display_name, 80);
        if (!chName) throw httpError(400, "กรุณาระบุชื่อช่องหรือแอคเคาท์ที่ใช้กดขอสินค้า");
        const hasAny = db.prepare("SELECT COUNT(*) as c FROM creator_channels WHERE creator_id = ?").get(creator.id).c;
        const chInfo = db.prepare(
          `INSERT INTO creator_channels (creator_id, platform_id, channel_name, channel_url, followers, avg_views, category, is_primary, created_at)
           VALUES (?, ?, ?, ?, 0, 0, '', ?, ?)`
        ).run(creator.id, platRow ? platRow.id : 1, chName, cleanText(b.new_channel_url, 300), hasAny === 0 ? 1 : 0, nowIso());
        channelId = Number(chInfo.lastInsertRowid);
      } else if (channelId) {
        const channel = db.prepare("SELECT * FROM creator_channels WHERE id = ? AND creator_id = ?")
          .get(channelId, creator.id);
        if (!channel) throw httpError(400, "กรุณาเลือกช่องทางที่ผูกกับโปรไฟล์ของครีเอเตอร์");
      } else {
        const primary = db.prepare("SELECT id FROM creator_channels WHERE creator_id = ? ORDER BY is_primary DESC, id LIMIT 1").get(creator.id);
        channelId = primary ? primary.id : null;
      }

      const dup = db.prepare(
        "SELECT id FROM requests WHERE creator_id = ? AND product_id = ? AND status NOT IN ('cancelled','rejected')"
      ).get(creator.id, product.id);
      if (dup) throw httpError(409, "มีคำขอสำหรับสินค้านี้ที่ยังดำเนินการอยู่แล้ว");

      const clipCount = Math.max(1, toInt(b.clip_count, 1));
      const requestMode = b.request_mode === "direct_ship" ? "direct_ship" : "platform_sample";
      const samplePlatform = cleanText(b.sample_platform, 60) || "TikTok Shop";
      const platformOrderRef = cleanText(b.platform_order_ref, 120);
      const sampleProofId = b.sample_proof_id ? toInt(b.sample_proof_id) : null;
      const code = nextCode("REQ", "requests");
      const info = db.prepare(
        `INSERT INTO requests (code, creator_id, channel_id, product_id, campaign_id, brand_id, clip_count, status,
           request_mode, sample_platform, platform_order_ref, sample_proof_id, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`
      ).run(code, creator.id, channelId, product.id, campaign.id, campaign.brand_id, clipCount,
        requestMode, samplePlatform, platformOrderRef, sampleProofId, cleanText(b.note, 500), nowIso(), nowIso());

      const adminIds = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
      for (const a of adminIds) {
        notify(a.id, "มีคำขอสินค้าตัวอย่างใหม่", `${code} · ${creator.display_name} (${samplePlatform})`, "#/admin/requests", "request");
      }
      if (ctx.user.role === "admin") {
        notify(creator.user_id, "แอดมินสร้างคำขอสินค้าให้คุณ", `${code} · ${product.name}`, "#/requests", "request");
      }
      log(ctx.user.id, "create_request", "request", Number(info.lastInsertRowid), code);
      return { id: Number(info.lastInsertRowid), code };
    },

    requests(ctx) {
      const status = ctx.query.get("status");
      let rows;
      if (ctx.user.role === "creator") {
        const creator = requireCreatorProfile(ctx.user);
        rows = db.prepare("SELECT id FROM requests WHERE creator_id = ? ORDER BY id DESC").all(creator.id);
      } else {
        assertRole(ctx.user, STAFF);
        rows = db.prepare("SELECT id FROM requests ORDER BY id DESC").all();
      }
      let list = rows.map((r) => decorateRequest(requestRow(r.id), ctx.user));
      if (status) list = list.filter((r) => r.status === status);
      return list;
    },

    requestDetail(ctx) {
      const r = requestRow(toInt(ctx.params.id));
      if (!r) throw httpError(404, "ไม่พบคำขอ");
      if (ctx.user.role === "creator" && r.creator_user_id !== ctx.user.id) throw httpError(403, "ไม่มีสิทธิ์เข้าถึง");
      return decorateRequest(r, ctx.user);
    },

    requestAction(ctx) {
      const id = toInt(ctx.params.id);
      const r = requestRow(id);
      if (!r) throw httpError(404, "ไม่พบคำขอ");
      const b = ctx.body;
      const action = b.action;
      const admin = ctx.user.role === "admin";

      if (action === "approve") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        if (r.status !== "pending") throw httpError(400, "สถานะไม่ถูกต้อง");
        const prod = db.prepare("SELECT stock, name FROM products WHERE id = ?").get(r.product_id);
        if (prod && prod.stock <= 0) throw httpError(400, "สินค้านี้หมดสต็อก ไม่สามารถอนุมัติได้");
        const clipDue = cleanText(b.clip_due_at, 20) || dateOnly(addDays(7));
        const postDue = cleanText(b.post_due_at, 20) || dateOnly(addDays(10));
        db.prepare("UPDATE products SET stock = MAX(0, stock - 1) WHERE id = ?").run(r.product_id);
        db.prepare(
          "UPDATE requests SET status='approved', clip_due_at=?, post_due_at=?, approved_by=?, approved_at=?, stock_deducted=1, updated_at=? WHERE id=?"
        ).run(clipDue, postDue, ctx.user.id, nowIso(), nowIso(), id);

        const updatedProd = db.prepare("SELECT stock, name FROM products WHERE id = ?").get(r.product_id);
        if (updatedProd && updatedProd.stock <= 5) {
          const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
          for (const a of admins) {
            notify(a.id, "แจ้งเตือนสต็อกสินค้าใกล้หมด", `${updatedProd.name} เหลือเพียง ${updatedProd.stock} ชิ้น`, "#/admin/brands", "stock");
          }
        }
        notify(r.creator_user_id, "คำขอได้รับอนุมัติ", `${r.code} ได้รับอนุมัติแล้ว กรุณาส่งคลิปภายใน ${clipDue}`, "#/requests", "approved");
        log(ctx.user.id, "approve_request", "request", id, { clipDue, postDue });
      } else if (action === "reject") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        const reason = cleanText(b.reason, 400);
        if (!reason) throw httpError(400, "กรุณาระบุเหตุผล");
        if (r.stock_deducted) {
          db.prepare("UPDATE products SET stock = stock + 1 WHERE id = ?").run(r.product_id);
        }
        db.prepare("UPDATE requests SET status='rejected', reject_reason=?, stock_deducted=0, updated_at=? WHERE id=?").run(reason, nowIso(), id);
        notify(r.creator_user_id, "คำขอไม่ได้รับอนุมัติ", `${r.code}: ${reason}`, "#/requests", "rejected");
        log(ctx.user.id, "reject_request", "request", id, reason);
      } else if (action === "ship") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        requireFields(b, ["tracking_no"]);
        db.prepare(
          "UPDATE requests SET status='shipped', tracking_no=?, carrier=?, shipped_at=?, updated_at=? WHERE id=?"
        ).run(cleanText(b.tracking_no, 60), cleanText(b.carrier, 60), nowIso(), nowIso(), id);
        notify(r.creator_user_id, "สินค้าถูกจัดส่งแล้ว", `${r.code} · ${b.carrier || ""} ${b.tracking_no}`, "#/requests", "shipped");
        log(ctx.user.id, "ship_request", "request", id, b);
      } else if (action === "receive") {
        if (r.creator_user_id !== ctx.user.id && !admin) throw httpError(403, "ไม่มีสิทธิ์");
        if (!["approved", "shipped"].includes(r.status)) throw httpError(400, "สถานะไม่ถูกต้อง");
        db.prepare("UPDATE requests SET status='received', received_at=?, updated_at=? WHERE id=?").run(nowIso(), nowIso(), id);
        log(ctx.user.id, "receive_request", "request", id, admin && r.creator_user_id !== ctx.user.id ? "แอดมินยืนยันแทน" : null);
      } else if (action === "cancel") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        const reason = cleanText(b.reason, 400) || "ยกเลิกโดยผู้ดูแล";
        if (r.stock_deducted) {
          db.prepare("UPDATE products SET stock = stock + 1 WHERE id = ?").run(r.product_id);
        }
        db.prepare("UPDATE requests SET status='cancelled', reject_reason=?, stock_deducted=0, updated_at=? WHERE id=?").run(reason, nowIso(), id);
        notify(r.creator_user_id, "คำขอถูกยกเลิก", `${r.code}: ${reason}`, "#/requests", "cancelled");
        log(ctx.user.id, "cancel_request", "request", id, reason);
      } else if (action === "extend") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        const reason = cleanText(b.reason, 300);
        const oldDates = { clip_due_at: r.clip_due_at, post_due_at: r.post_due_at };
        const newClip = cleanText(b.clip_due_at, 20) || null;
        const newPost = cleanText(b.post_due_at, 20) || null;
        db.prepare("UPDATE requests SET clip_due_at=COALESCE(?, clip_due_at), post_due_at=COALESCE(?, post_due_at), updated_at=? WHERE id=?")
          .run(newClip, newPost, nowIso(), id);
        notify(r.creator_user_id, "กำหนดการถูกปรับ", `${r.code} มีการเลื่อนกำหนดส่ง${reason ? ` (${reason})` : ""}`, "#/requests", "extended");
        log(ctx.user.id, "extend_request", "request", id, { from: oldDates, to: { clip_due_at: newClip, post_due_at: newPost }, reason });
      } else if (action === "reject_post") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        if (r.status !== "posted") throw httpError(400, "ต้องอยู่สถานะโพสต์แล้ว");
        const reason = cleanText(b.reason, 400);
        if (!reason) throw httpError(400, "กรุณาระบุเหตุผลที่ต้องแก้ไขลิงก์โพสต์");
        db.prepare("UPDATE requests SET status='revision', reject_reason=?, updated_at=? WHERE id=?").run(reason, nowIso(), id);
        notify(r.creator_user_id, "ลิงก์โพสต์ต้องแก้ไข", `${r.code}: ${reason}`, "#/requests", "revision");
        log(ctx.user.id, "reject_posted_link", "request", id, reason);
      } else if (action === "verify") {
        if (!admin) throw httpError(403, "เฉพาะแอดมิน");
        if (r.status !== "posted") throw httpError(400, "ต้องอยู่สถานะโพสต์แล้ว");
        const lastPosted = clipsOf(id).find((c) => c.posted_url);
        if (!lastPosted) throw httpError(400, "ยังไม่มีลิงก์โพสต์");
        const existingPayout = payoutOfRequest(id);
        if (existingPayout) throw httpError(409, "มีรายการจ่ายเงินของคำขอนี้แล้ว");

        const amount = computeAmount(r);
        const code = nextCode("PAY", "payouts");
        const rate = Number(r.commission_rate || 0);
        const noteText = r.commission_type === "mixed"
          ? `จาก ${r.code} (เหมาจ่าย ฿${r.commission_value}×${r.clip_count} + คอม ${rate}% จากยอดขาย ฿${Number(r.sales_amount || 0).toLocaleString()})`
          : r.commission_type === "commission"
          ? `จาก ${r.code} (คอม ${rate || r.commission_value}% จากยอดขาย ฿${Number(r.sales_amount || 0).toLocaleString()})`
          : `จาก ${r.code} (เหมาจ่าย ฿${r.commission_value}×${r.clip_count} คลิป)`;

        db.prepare(
          `INSERT INTO payouts (code, request_id, creator_id, type, amount, due_date, status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        ).run(code, id, r.creator_id, r.commission_type, amount, dateOnly(addDays(7)), noteText, nowIso());
        db.prepare("UPDATE requests SET status='verified', reject_reason=NULL, updated_at=? WHERE id=?").run(nowIso(), id);
        const financeUsers = db.prepare("SELECT id FROM users WHERE role IN ('finance','admin')").all();
        for (const f of financeUsers) notify(f.id, "มีรายการจ่ายใหม่", `${code} · ${r.creator_name} · ${amount.toLocaleString()} บาท`, "#/finance", "payout");
        notify(r.creator_user_id, "ผลงานผ่านการตรวจสอบ", `${r.code} ผ่านแล้ว รอการจ่ายเงิน ฿${amount.toLocaleString()}`, "#/payouts", "verified");
        log(ctx.user.id, "verify_request", "request", id, { amount, code });
      } else {
        throw httpError(400, "ไม่รู้จักคำสั่งนี้");
      }
      return decorateRequest(requestRow(id), ctx.user);
    },

    addClip(ctx) {
      const id = toInt(ctx.params.id);
      const r = requestRow(id);
      if (!r) throw httpError(404, "ไม่พบคำขอ");
      if (r.creator_user_id !== ctx.user.id) throw httpError(403, "ไม่มีสิทธิ์");
      if (!["approved", "shipped", "received", "revision"].includes(r.status)) {
        throw httpError(400, "ยังไม่สามารถส่งคลิปได้ในสถานะนี้");
      }
      const b = ctx.body;
      const videoFileId = b.video_file_id ? toInt(b.video_file_id) : null;
      const videoUrl = cleanText(b.video_url, 500);
      if (!videoFileId && !videoUrl) throw httpError(400, "กรุณาแนบไฟล์หรือวางลิงก์คลิป");
      if (videoFileId) {
        const file = q.uploadById.get(videoFileId);
        if (!file || file.owner_user_id !== ctx.user.id) throw httpError(400, "ไม่พบไฟล์อัปโหลด");
      }
      const last = db.prepare("SELECT MAX(version) AS v FROM clips WHERE request_id = ?").get(id).v || 0;
      const info = db.prepare(
        `INSERT INTO clips (request_id, version, video_file_id, video_url, platform_id, caption, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'submitted', ?)`
      ).run(id, last + 1, videoFileId, videoUrl || null, b.platform_id ? toInt(b.platform_id) : null,
        cleanText(b.caption, 500), nowIso());
      db.prepare("UPDATE requests SET status='clip_submitted', reject_reason=NULL, updated_at=? WHERE id=?").run(nowIso(), id);
      const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
      for (const a of admins) notify(a.id, "มีคลิปใหม่รอตรวจ", `${r.code} · ${r.creator_name} เวอร์ชัน ${last + 1}`, "#/admin/review", "clip");
      log(ctx.user.id, "submit_clip", "clip", Number(info.lastInsertRowid), { request: r.code, version: last + 1 });
      return decorateRequest(requestRow(id), ctx.user);
    },

    reviewClip(ctx) {
      assertRole(ctx.user, ["admin"]);
      const clip = db.prepare("SELECT * FROM clips WHERE id = ?").get(toInt(ctx.params.id));
      if (!clip) throw httpError(404, "ไม่พบคลิป");
      const b = ctx.body;
      if (!["approved", "revision", "rejected"].includes(b.result)) throw httpError(400, "ผลตรวจไม่ถูกต้อง");
      const feedback = cleanText(b.feedback, 500);
      if (b.result !== "approved" && !feedback) throw httpError(400, "กรุณาระบุเหตุผลเมื่อไม่ผ่าน");
      db.prepare("UPDATE clips SET status=?, reviewed_by=?, reviewed_at=?, feedback=? WHERE id=?")
        .run(b.result, ctx.user.id, nowIso(), feedback, clip.id);
      const r = requestRow(clip.request_id);
      if (b.result === "revision" || b.result === "rejected") {
        db.prepare("UPDATE requests SET status='revision', reject_reason=?, updated_at=? WHERE id=?").run(feedback, nowIso(), r.id);
        notify(r.creator_user_id, b.result === "revision" ? "คลิปต้องแก้ไข" : "คลิปไม่ผ่านการตรวจ", `${r.code}: ${feedback}`, "#/requests", "revision");
      } else if (b.result === "approved") {
        db.prepare("UPDATE requests SET reject_reason=NULL, updated_at=? WHERE id=?").run(nowIso(), r.id);
        notify(r.creator_user_id, "คลิปผ่านการตรวจ", `${r.code} กรุณาโพสต์และส่งลิงก์โพสต์จริง`, "#/requests", "clip_approved");
      }
      log(ctx.user.id, "review_clip", "clip", clip.id, { result: b.result, feedback });
      return { ok: true };
    },

    submitPosted(ctx) {
      const clip = db.prepare("SELECT * FROM clips WHERE id = ?").get(toInt(ctx.params.id));
      if (!clip) throw httpError(404, "ไม่พบคลิป");
      const r = requestRow(clip.request_id);
      if (r.creator_user_id !== ctx.user.id) throw httpError(403, "ไม่มีสิทธิ์");
      if (clip.status !== "approved") throw httpError(400, "คลิปต้องผ่านการตรวจก่อน");
      const b = ctx.body;
      requireFields(b, ["posted_url"]);
      const postedUrl = cleanText(b.posted_url, 500);
      if (r.platform_url_pattern && !postedUrl.toLowerCase().includes(r.platform_url_pattern.toLowerCase())) {
        throw httpError(400, `ลิงก์โพสต์ไม่ตรงกับแพลตฟอร์ม ${r.channel_platform} (ควรมี "${r.platform_url_pattern}")`);
      }
      db.prepare("UPDATE clips SET posted_url=?, posted_at=?, screenshot_id=? WHERE id=?")
        .run(postedUrl, cleanText(b.posted_at, 40) || nowIso(),
          b.screenshot_id ? toInt(b.screenshot_id) : clip.screenshot_id, clip.id);
      if (b.sales_amount !== undefined) {
        db.prepare("UPDATE requests SET sales_amount=?, status='posted', reject_reason=NULL, updated_at=? WHERE id=?")
          .run(Number(b.sales_amount) || 0, nowIso(), r.id);
      } else {
        db.prepare("UPDATE requests SET status='posted', reject_reason=NULL, updated_at=? WHERE id=?").run(nowIso(), r.id);
      }
      const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
      for (const a of admins) notify(a.id, "มีลิงก์โพสต์รอตรวจ", `${r.code} · ${r.creator_name}`, "#/admin/review", "posted");
      log(ctx.user.id, "submit_posted", "clip", clip.id, postedUrl);
      return decorateRequest(requestRow(r.id), ctx.user);
    },

    payouts(ctx) {
      let sql = `SELECT py.*, c.display_name AS creator_name, c.bank_name, c.bank_account_no, c.bank_account_name,
                        r.code AS request_code, b.name AS brand_name, us.file_name AS slip_name
                 FROM payouts py
                 JOIN creators c ON c.id = py.creator_id
                 LEFT JOIN requests r ON r.id = py.request_id
                 LEFT JOIN brands b ON b.id = r.brand_id
                 LEFT JOIN uploads us ON us.id = py.slip_file_id`;
      let rows;
      if (ctx.user.role === "creator") {
        const creator = requireCreatorProfile(ctx.user);
        rows = db.prepare(sql + " WHERE py.creator_id = ? ORDER BY py.id DESC").all(creator.id);
      } else {
        assertRole(ctx.user, STAFF);
        rows = db.prepare(sql + " ORDER BY py.id DESC").all();
      }
      const todayStr = dateOnly();
      return rows.map((p) => ({
        ...p,
        overdue: p.status !== "paid" && p.status !== "cancelled" && !!p.due_date && p.due_date < todayStr,
        slip_url: p.slip_file_id ? `/api/files/${p.slip_file_id}` : null,
      }));
    },

    createPayout(ctx) {
      assertRole(ctx.user, ["admin", "finance"]);
      const b = ctx.body;
      requireFields(b, ["creator_id", "amount"]);
      const creator = q.creatorById.get(toInt(b.creator_id));
      if (!creator) throw httpError(404, "ไม่พบครีเอเตอร์");
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount === 0) throw httpError(400, "จำนวนเงินไม่ถูกต้อง");
      const type = ["bonus", "adjustment", "flat", "commission"].includes(b.type) ? b.type : "bonus";
      const code = nextCode("PAY", "payouts");
      const due = cleanText(b.due_date, 20) || dateOnly(addDays(7));
      const note = cleanText(b.note, 400) || (type === "bonus" ? "โบนัสพิเศษ" : "รายการปรับปรุงยอด");
      const info = db.prepare(
        `INSERT INTO payouts (code, request_id, creator_id, type, amount, due_date, status, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      ).run(code, b.request_id ? toInt(b.request_id) : null, creator.id, type, amount, due, note, nowIso());
      notify(creator.user_id, "มีรายการจ่ายเงินใหม่", `${code} (${note}) · ฿${amount.toLocaleString()}`, "#/payouts", "payout");
      log(ctx.user.id, "create_payout", "payout", Number(info.lastInsertRowid), { code, type, amount, note });
      return { id: Number(info.lastInsertRowid), code };
    },

    payoutAction(ctx) {
      assertRole(ctx.user, ["admin", "finance"]);
      const p = db.prepare("SELECT * FROM payouts WHERE id = ?").get(toInt(ctx.params.id));
      if (!p) throw httpError(404, "ไม่พบรายการจ่าย");
      const b = ctx.body;
      const creator = q.creatorById.get(p.creator_id);

      if (b.action === "approve") {
        if (p.status !== "pending") throw httpError(400, "รายการนี้ไม่อยู่ในสถานะรออนุมัติ");
        db.prepare("UPDATE payouts SET status='approved' WHERE id=?").run(p.id);
        log(ctx.user.id, "approve_payout", "payout", p.id, p.code);
      } else if (b.action === "pay") {
        if (p.status === "paid") throw httpError(400, "รายการนี้จ่ายแล้ว");
        if (!b.ref_no) throw httpError(400, "กรุณากรอกเลขอ้างอิงการโอน");
        db.prepare(
          "UPDATE payouts SET status='paid', paid_at=?, payment_method=?, ref_no=?, slip_file_id=?, paid_by=? WHERE id=?"
        ).run(cleanText(b.paid_at, 40) || nowIso(), cleanText(b.payment_method, 40) || "โอนธนาคาร",
          cleanText(b.ref_no, 80), b.slip_file_id ? toInt(b.slip_file_id) : null, ctx.user.id, p.id);
        if (p.request_id) {
          const r = requestRow(p.request_id);
          db.prepare("UPDATE requests SET status='paid', updated_at=? WHERE id=?").run(nowIso(), p.request_id);
          notify(r.creator_user_id, "ได้รับเงินแล้ว", `${r.code} · ฿${p.amount.toLocaleString()} บาท`, "#/payouts", "paid");
        } else if (creator) {
          notify(creator.user_id, "ได้รับเงินโอนแล้ว", `${p.code} · ฿${p.amount.toLocaleString()} บาท`, "#/payouts", "paid");
        }
        log(ctx.user.id, "pay_payout", "payout", p.id, { ref: b.ref_no, amount: p.amount });
      } else if (b.action === "cancel") {
        if (p.status === "paid") throw httpError(400, "ไม่สามารถยกเลิกรายการที่จ่ายแล้วได้");
        const reason = cleanText(b.reason, 400);
        if (!reason) throw httpError(400, "กรุณาระบุเหตุผลในการยกเลิก");
        db.prepare("UPDATE payouts SET status='cancelled', note=COALESCE(?, note) WHERE id=?")
          .run(reason, p.id);
        log(ctx.user.id, "cancel_payout", "payout", p.id, reason);
      } else {
        throw httpError(400, "ไม่รู้จักคำสั่งนี้");
      }
      return { ok: true };
    },

    dashboard(ctx) {
      assertRole(ctx.user, STAFF);
      const count = (sql, ...args) => db.prepare(sql).get(...args).c;
      const sum = (sql, ...args) => db.prepare(sql).get(...args).s || 0;
      const today = dateOnly();
      const monthStart = today.slice(0, 8) + "01";
      const recent = db.prepare("SELECT id FROM requests ORDER BY id DESC LIMIT 8").all()
        .map((r) => decorateRequest(requestRow(r.id), ctx.user));
      const overdue = db.prepare(
        `SELECT id FROM requests WHERE clip_due_at IS NOT NULL AND substr(clip_due_at, 1, 10) < ?
         AND status IN ('approved','shipped','received','revision') ORDER BY clip_due_at LIMIT 8`
      ).all(today).map((r) => decorateRequest(requestRow(r.id), ctx.user));
      const byBrand = db.prepare(
        `SELECT b.name, COUNT(r.id) AS total,
                SUM(CASE WHEN r.status IN ('verified','paid') THEN 1 ELSE 0 END) AS done
         FROM brands b LEFT JOIN requests r ON r.brand_id = b.id GROUP BY b.id ORDER BY total DESC LIMIT 6`
      ).all();
      return {
        stats: {
          pendingRequests: count("SELECT COUNT(*) c FROM requests WHERE status='pending'"),
          awaitingReview: count("SELECT COUNT(DISTINCT r.id) c FROM requests r JOIN clips cl ON cl.request_id = r.id WHERE r.status='clip_submitted' AND cl.status='submitted'"),
          awaitingVerify: count("SELECT COUNT(*) c FROM requests WHERE status='posted'"),
          overdue: count(
            "SELECT COUNT(*) c FROM requests WHERE clip_due_at IS NOT NULL AND substr(clip_due_at, 1, 10) < ? AND status IN ('approved','shipped','received','revision')",
            today
          ),
          toShip: count("SELECT COUNT(*) c FROM requests WHERE status='approved'"),
          pendingPayoutCount: count("SELECT COUNT(*) c FROM payouts WHERE status IN ('pending','approved')"),
          pendingPayouts: sum("SELECT COALESCE(SUM(amount),0) s FROM payouts WHERE status IN ('pending','approved')"),
          paidThisMonth: sum("SELECT COALESCE(SUM(amount),0) s FROM payouts WHERE status='paid' AND paid_at >= ?", monthStart),
          totalCreators: count("SELECT COUNT(*) c FROM creators"),
          pendingCreators: count("SELECT COUNT(*) c FROM creators WHERE status='pending'"),
          activeCampaigns: count("SELECT COUNT(*) c FROM campaigns WHERE status='open'"),
        },
        recent,
        overdue,
        byBrand,
      };
    },

    creatorDashboard(ctx) {
      const creator = requireCreatorProfile(ctx.user);
      const rows = db.prepare("SELECT id FROM requests WHERE creator_id = ? ORDER BY id DESC").all(creator.id);
      const list = rows.map((r) => decorateRequest(requestRow(r.id), ctx.user));
      const payouts = db.prepare("SELECT * FROM payouts WHERE creator_id = ? ORDER BY id DESC").all(creator.id);
      return {
        stats: {
          total: list.length,
          active: list.filter((r) => !["paid", "cancelled", "rejected"].includes(r.status)).length,
          waiting: list.filter((r) => ["pending", "clip_submitted", "posted", "revision"].includes(r.status)).length,
          pendingPayout: payouts.filter((p) => ["pending", "approved"].includes(p.status)).reduce((s, p) => s + p.amount, 0),
          paidTotal: payouts.filter((p) => p.status === "paid").reduce((s, p) => s + p.amount, 0),
        },
        requests: list.slice(0, 6),
      };
    },

    creators(ctx) {
      assertRole(ctx.user, STAFF);
      const search = (ctx.query.get("q") || "").toLowerCase();
      const rows = db.prepare(
        `SELECT c.*, u.username AS login_username, u.email AS login_email, u.status AS user_status FROM creators c
         JOIN users u ON u.id = c.user_id ORDER BY c.id DESC`
      ).all();
      return rows
        .filter((c) => !search || `${c.display_name} ${c.full_name} ${c.login_username} ${c.login_email} ${c.phone} ${c.line_id}`.toLowerCase().includes(search))
        .map((c) => ({
          id: c.id,
          display_name: c.display_name,
          full_name: c.full_name,
          username: c.login_username,
          phone: c.phone,
          line_id: c.line_id,
          email: c.login_email,
          status: c.status,
          user_status: c.user_status,
          channels: q.channels.all(c.id).length,
          requests: db.prepare("SELECT COUNT(*) c FROM requests WHERE creator_id = ?").get(c.id).c,
        }));
    },

    creatorDetail(ctx) {
      assertRole(ctx.user, STAFF);
      const id = toInt(ctx.params.id);
      const c = q.creatorById.get(id);
      if (!c) throw httpError(404, "ไม่พบครีเอเตอร์");
      const user = q.userById.get(c.user_id);
      const reqs = db.prepare("SELECT id FROM requests WHERE creator_id = ? ORDER BY id DESC").all(id)
        .map((r) => decorateRequest(requestRow(r.id), ctx.user));
      const payouts = db.prepare("SELECT * FROM payouts WHERE creator_id = ? ORDER BY id DESC").all(id);
      const canSeeSensitive = ["admin", "finance"].includes(ctx.user.role);
      return {
        creator: {
          ...c,
          bank_account_no: canSeeSensitive ? c.bank_account_no : (c.bank_account_no ? "•••-•-••••" + String(c.bank_account_no).slice(-3) : ""),
          id_card_no: canSeeSensitive ? c.id_card_no : (c.id_card_no ? "••••••••••••" : ""),
          login_username: user.username,
          login_email: user.email,
          user_status: user.status,
        },
        channels: q.channels.all(id),
        docs: canSeeSensitive
          ? { book_bank: uploadsFor(c.user_id, "book_bank"), id_card: uploadsFor(c.user_id, "id_card") }
          : { book_bank: [], id_card: [] },
        requests: reqs,
        payouts,
      };
    },

    creatorAction(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const c = q.creatorById.get(id);
      if (!c) throw httpError(404, "ไม่พบครีเอเตอร์");
      const b = ctx.body;
      if (b.action === "activate" || b.action === "suspend") {
        const status = b.action === "activate" ? "active" : "suspended";
        db.prepare("UPDATE creators SET status=? WHERE id=?").run(status, id);
        db.prepare("UPDATE users SET status=? WHERE id=?").run(status === "active" ? "active" : "suspended", c.user_id);
        notify(c.user_id, status === "active" ? "บัญชีครีเอเตอร์ได้รับการอนุมัติแล้ว" : "บัญชีครีเอเตอร์ถูกระงับ", "", "#/profile", "account");
        log(ctx.user.id, "creator_status", "creator", id, status);
      } else if (b.action === "notes") {
        db.prepare("UPDATE creators SET notes=? WHERE id=?").run(cleanText(b.notes, 400), id);
        log(ctx.user.id, "creator_notes", "creator", id, b.notes);
      } else {
        throw httpError(400, "ไม่รู้จักคำสั่งนี้");
      }
      return { ok: true };
    },

    users(ctx) {
      assertRole(ctx.user, ["admin"]);
      return db.prepare(
        "SELECT id, name, username, email, role, status, last_login_at, created_at FROM users ORDER BY CASE role WHEN 'admin' THEN 1 WHEN 'finance' THEN 2 WHEN 'viewer' THEN 3 ELSE 4 END, id"
      ).all();
    },

    createUser(ctx) {
      assertRole(ctx.user, ["admin"]);
      const b = ctx.body;
      requireFields(b, ["name", "email", "password", "role"]);
      const email = cleanText(b.email, 120).toLowerCase();
      const username = cleanText(b.username || email.split("@")[0], 50).toLowerCase();
      if (!/^[a-z0-9._-]{3,50}$/.test(username)) {
        throw httpError(400, "Username ID ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - (3–50 ตัวอักษร)");
      }
      if (!isEmail(email)) throw httpError(400, "รูปแบบอีเมลไม่ถูกต้อง");
      validateNewPassword(b.password);
      if (!["admin", "finance", "viewer", "creator"].includes(b.role)) throw httpError(400, "บทบาทไม่ถูกต้อง");
      if (db.prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?)").get(username)) {
        throw httpError(409, "Username ID นี้ถูกใช้งานแล้ว");
      }
      if (db.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?)").get(email)) {
        throw httpError(409, "อีเมลนี้ถูกใช้งานแล้ว");
      }
      const ts = nowIso();
      const info = db.prepare(
        "INSERT INTO users (name, username, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)"
      ).run(cleanText(b.name, 120), username, email, hashPassword(b.password), b.role, ts);
      const userId = Number(info.lastInsertRowid);
      if (b.role === "creator") {
        db.prepare(
          "INSERT INTO creators (user_id, display_name, full_name, email, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)"
        ).run(userId, cleanText(b.name, 80), cleanText(b.name, 120), email, ts);
      }
      log(ctx.user.id, "create_user", "user", userId, { username, email, role: b.role });
      return { id: userId };
    },

    updateUser(ctx) {
      assertRole(ctx.user, ["admin"]);
      const id = toInt(ctx.params.id);
      const target = q.userById.get(id);
      if (!target) throw httpError(404, "ไม่พบผู้ใช้");
      const b = ctx.body;
      if (b.role && !["admin", "finance", "viewer", "creator"].includes(b.role)) {
        throw httpError(400, "บทบาทไม่ถูกต้อง");
      }
      if (b.status && !["active", "suspended"].includes(b.status)) {
        throw httpError(400, "สถานะไม่ถูกต้อง");
      }
      if (id === ctx.user.id && b.status === "suspended") {
        throw httpError(400, "ไม่สามารถระงับบัญชีของตัวเองได้");
      }
      if (id === ctx.user.id && b.role && b.role !== "admin") {
        throw httpError(400, "ไม่สามารถลดสิทธิ์บัญชี Admin ของตัวเองได้");
      }
      let username = null;
      if (b.username !== undefined && cleanText(b.username, 50)) {
        username = cleanText(b.username, 50).toLowerCase();
        if (!/^[a-z0-9._-]{3,50}$/.test(username)) {
          throw httpError(400, "Username ID ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - (3–50 ตัวอักษร)");
        }
        const dupU = db.prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ?").get(username, id);
        if (dupU) throw httpError(409, "Username ID นี้ถูกใช้งานแล้ว");
      }
      let email = null;
      if (b.email !== undefined && cleanText(b.email, 120)) {
        email = cleanText(b.email, 120).toLowerCase();
        if (!isEmail(email)) throw httpError(400, "รูปแบบอีเมลไม่ถูกต้อง");
        const dupE = db.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?").get(email, id);
        if (dupE) throw httpError(409, "อีเมลนี้ถูกใช้งานแล้ว");
      }
      const settingPassword = b.password !== undefined && String(b.password).length > 0;
      if (settingPassword) {
        validateNewPassword(b.password);
        if (id === ctx.user.id && !verifyPassword(b.current_password, ctx.user.password_hash)) {
          throw httpError(400, "กรุณากรอกรหัสผ่านปัจจุบันให้ถูกต้องก่อนตั้งรหัสใหม่");
        }
      }
      db.prepare(
        "UPDATE users SET name = COALESCE(?, name), username = COALESCE(?, username), email = COALESCE(?, email), role = COALESCE(?, role), status = COALESCE(?, status) WHERE id = ?"
      ).run(
        b.name === undefined ? null : cleanText(b.name, 120),
        username,
        email,
        b.role === undefined ? null : b.role,
        b.status === undefined ? null : b.status,
        id
      );
      if (email && target.role === "creator") {
        db.prepare("UPDATE creators SET email = ? WHERE user_id = ?").run(email, id);
      }
      if (settingPassword) {
        db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(b.password), id);
        const keepSid = id === ctx.user.id ? (parseCookies(ctx.req).cms_sid || "") : "";
        db.prepare("DELETE FROM sessions WHERE user_id = ? AND sid <> ?").run(id, keepSid);
      }
      if (b.status === "suspended") {
        db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
      }
      log(ctx.user.id, "update_user", "user", id, { username, email, role: b.role, status: b.status, resetPassword: settingPassword });
      return { ok: true };
    },

    clearDemoData(ctx) {
      assertRole(ctx.user, ["admin"]);
      const demoEmails = ["creator@demo.local", "non.eats@demo.local", "mook.daily@demo.local", "jane.fit@demo.local"];
      const demoBrands = ["ABC Coffee", "Glow Skin", "Freshy Home"];
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("BEGIN IMMEDIATE;");
      try {
        const demoUsers = db.prepare(
          `SELECT id FROM users WHERE email IN (${demoEmails.map(() => "?").join(",")})`
        ).all(...demoEmails);
        const demoUserIds = demoUsers.map((u) => u.id);

        const demoCreatorIds = demoUserIds.length
          ? db.prepare(`SELECT id FROM creators WHERE user_id IN (${demoUserIds.map(() => "?").join(",")})`).all(...demoUserIds).map((c) => c.id)
          : [];
        const demoBrandIds = db.prepare(
          `SELECT id FROM brands WHERE name IN (${demoBrands.map(() => "?").join(",")})`
        ).all(...demoBrands).map((b) => b.id);

        if (demoCreatorIds.length || demoBrandIds.length) {
          const conds = [];
          const params = [];
          if (demoCreatorIds.length) {
            conds.push(`creator_id IN (${demoCreatorIds.map(() => "?").join(",")})`);
            params.push(...demoCreatorIds);
          }
          if (demoBrandIds.length) {
            conds.push(`brand_id IN (${demoBrandIds.map(() => "?").join(",")})`);
            params.push(...demoBrandIds);
          }
          const reqIds = db.prepare(`SELECT id FROM requests WHERE ${conds.join(" OR ")}`).all(...params).map((r) => r.id);
          if (reqIds.length) {
            const ph = reqIds.map(() => "?").join(",");
            db.prepare(`DELETE FROM clips WHERE request_id IN (${ph})`).run(...reqIds);
            db.prepare(`DELETE FROM payouts WHERE request_id IN (${ph})`).run(...reqIds);
            db.prepare(`DELETE FROM requests WHERE id IN (${ph})`).run(...reqIds);
          }
        }
        if (demoCreatorIds.length) {
          const ph = demoCreatorIds.map(() => "?").join(",");
          db.prepare(`DELETE FROM payouts WHERE creator_id IN (${ph})`).run(...demoCreatorIds);
          db.prepare(`DELETE FROM creator_channels WHERE creator_id IN (${ph})`).run(...demoCreatorIds);
          db.prepare(`DELETE FROM creators WHERE id IN (${ph})`).run(...demoCreatorIds);
        }
        if (demoUserIds.length) {
          const ph = demoUserIds.map(() => "?").join(",");
          db.prepare(`DELETE FROM sessions WHERE user_id IN (${ph})`).run(...demoUserIds);
          db.prepare(`DELETE FROM notifications WHERE user_id IN (${ph})`).run(...demoUserIds);
          db.prepare(`DELETE FROM users WHERE id IN (${ph})`).run(...demoUserIds);
        }
        if (demoBrandIds.length) {
          const ph = demoBrandIds.map(() => "?").join(",");
          const campIds = db.prepare(`SELECT id FROM campaigns WHERE brand_id IN (${ph})`).all(...demoBrandIds).map((c) => c.id);
          if (campIds.length) {
            const cph = campIds.map(() => "?").join(",");
            db.prepare(`DELETE FROM products WHERE campaign_id IN (${cph})`).run(...campIds);
            db.prepare(`DELETE FROM campaigns WHERE id IN (${cph})`).run(...campIds);
          }
          db.prepare(`DELETE FROM brands WHERE id IN (${ph})`).run(...demoBrandIds);
        }
        db.exec("COMMIT;");
      } catch (err) {
        try { db.exec("ROLLBACK;"); } catch {}
        throw err;
      } finally {
        db.exec("PRAGMA foreign_keys = ON;");
      }
      log(ctx.user.id, "clear_demo_data", "system", null, "ล้างข้อมูลตัวอย่าง Demo เรียบร้อย");
      return { ok: true };
    },

    backups(ctx) {
      assertRole(ctx.user, ["admin"]);
      if (!fs.existsSync(BACKUP_DIR)) return [];
      return fs.readdirSync(BACKUP_DIR)
        .filter((f) => f.endsWith(".db"))
        .map((f) => {
          const st = fs.statSync(path.join(BACKUP_DIR, f));
          return { name: f, size: st.size, created_at: st.mtime.toISOString() };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },

    createBackup(ctx) {
      assertRole(ctx.user, ["admin"]);
      const info = backupDbFile(db);
      log(ctx.user.id, "backup_db", "system", null, info ? info.name : "");
      return info;
    },

    notifications(ctx) {
      const rows = db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30").all(ctx.user.id);
      const unread = db.prepare("SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read=0").get(ctx.user.id).c;
      return { items: rows, unread };
    },

    readNotifications(ctx) {
      db.prepare("UPDATE notifications SET is_read=1 WHERE user_id = ?").run(ctx.user.id);
      return { ok: true };
    },

    activity(ctx) {
      assertRole(ctx.user, ["admin", "finance"]);
      const rows = q.activity.all();
      if (ctx.user.role === "finance") {
        return rows.filter((a) => a.entity === "payout" || a.action.includes("payout") || a.action.includes("bank"));
      }
      return rows;
    },

    reports(ctx) {
      assertRole(ctx.user, STAFF);
      const byBrand = db.prepare(
        `SELECT b.name AS brand, COUNT(r.id) AS requests,
                SUM(CASE WHEN r.status IN ('verified','paid') THEN 1 ELSE 0 END) AS verified,
                COALESCE(SUM(py.amount), 0) AS paid
         FROM brands b
         LEFT JOIN requests r ON r.brand_id = b.id
         LEFT JOIN payouts py ON py.request_id = r.id AND py.status = 'paid'
         GROUP BY b.id ORDER BY requests DESC`
      ).all();
      const byCreator = db.prepare(
        `SELECT c.display_name AS creator, COUNT(DISTINCT r.id) AS requests,
                SUM(CASE WHEN r.status IN ('verified','paid') THEN 1 ELSE 0 END) AS verified,
                COALESCE((SELECT SUM(amount) FROM payouts WHERE creator_id = c.id AND status='paid'), 0) AS paid
         FROM creators c LEFT JOIN requests r ON r.creator_id = c.id
         GROUP BY c.id ORDER BY requests DESC`
      ).all();
      const byMonth = db.prepare(
        `SELECT substr(paid_at, 1, 7) AS month, COUNT(*) AS payments, COALESCE(SUM(amount),0) AS total
         FROM payouts WHERE status='paid' AND paid_at IS NOT NULL GROUP BY month ORDER BY month DESC`
      ).all();
      const totals = {
        requests: db.prepare("SELECT COUNT(*) c FROM requests").get().c,
        verified: db.prepare("SELECT COUNT(*) c FROM requests WHERE status IN ('verified','paid')").get().c,
        paidTotal: db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payouts WHERE status='paid'").get().s,
        pendingTotal: db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payouts WHERE status IN ('pending','approved')").get().s,
      };
      return { byBrand, byCreator, byMonth, totals };
    },

    upload(ctx) {
      const kind = ctx.query.get("kind") || "misc";
      const allowed = {
        video: [".mp4", ".mov", ".webm"],
        book_bank: [".jpg", ".jpeg", ".png", ".webp", ".pdf"],
        id_card: [".jpg", ".jpeg", ".png", ".webp", ".pdf"],
        slip: [".jpg", ".jpeg", ".png", ".webp", ".pdf"],
        screenshot: [".jpg", ".jpeg", ".png", ".webp"],
        sample_proof: [".jpg", ".jpeg", ".png", ".webp", ".pdf"],
        misc: [".jpg", ".jpeg", ".png", ".pdf"],
      };
      if (!allowed[kind]) throw httpError(400, "ชนิดไฟล์ไม่ถูกต้อง");
      const rawName = decodeURIComponent(ctx.req.headers["x-file-name"] || "file");
      const ext = path.extname(rawName).toLowerCase();
      if (!allowed[kind].includes(ext)) throw httpError(400, "ชนิดไฟล์นี้ไม่อนุญาต");
      const maxBytes = kind === "video" ? 300 * 1024 * 1024 : 10 * 1024 * 1024;
      const declared = toInt(ctx.req.headers["content-length"], 0);
      if (declared > maxBytes) throw httpError(413, "ไฟล์มีขนาดใหญ่เกินกำหนด");

      const stored = crypto.randomUUID() + ext;
      const dest = path.join(UPLOAD_DIR, stored);
      const out = fs.createWriteStream(dest);
      let size = 0;
      let aborted = false;

      const info = db.prepare(
        "INSERT INTO uploads (owner_user_id, kind, file_name, stored_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)"
      ).run(ctx.user.id, kind, rawName.slice(0, 200), stored, ctx.req.headers["content-type"] || MIME_TYPES[ext] || "", nowIso());

      return new Promise((resolve, reject) => {
        ctx.req.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes && !aborted) {
            aborted = true;
            ctx.req.destroy();
            out.destroy();
            try { fs.unlinkSync(dest); } catch {}
            db.prepare("DELETE FROM uploads WHERE id = ?").run(Number(info.lastInsertRowid));
            reject(httpError(413, "ไฟล์มีขนาดใหญ่เกินกำหนด"));
          }
        });
        ctx.req.pipe(out);
        out.on("finish", () => {
          if (aborted) return;
          const id = Number(info.lastInsertRowid);
          const mime = ctx.req.headers["content-type"] || MIME_TYPES[ext] || "";
          db.prepare("UPDATE uploads SET size = ? WHERE id = ?").run(size, id);
          resolve({ id, name: rawName, stored_name: stored, mime, url: `/api/files/${id}` });
        });
        out.on("error", reject);
      });
    },

    fileRecord(ctx) {
      const rec = q.uploadById.get(toInt(ctx.params.id));
      if (!rec) throw httpError(404, "ไม่พบไฟล์");

      if (ctx.user.role === "viewer" && ["id_card", "book_bank"].includes(rec.kind)) {
        throw httpError(403, "จำกัดสิทธิ์การดูเอกสารยืนยันตัวตนเฉพาะ Admin และ Finance");
      }

      if (STAFF.includes(ctx.user.role)) return rec;

      // Creator access check: own upload OR slip attached to own payout
      if (rec.owner_user_id === ctx.user.id) return rec;
      if (rec.kind === "slip") {
        const creator = q.creatorByUser.get(ctx.user.id);
        if (creator) {
          const ownSlip = db.prepare("SELECT id FROM payouts WHERE creator_id = ? AND slip_file_id = ?").get(creator.id, rec.id);
          if (ownSlip) return rec;
        }
      }
      throw httpError(403, "ไม่มีสิทธิ์เข้าถึงไฟล์นี้");
    },

    creatorIdOf: (user) => {
      const c = q.creatorByUser.get(user.id);
      return c ? c.id : null;
    },
  };
}
