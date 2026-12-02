import fs from "node:fs";

const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://iftiyqhdczusjcsazinp.supabase.co"
).replace(/\/$/, "");

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "";

export const TABLES = [
  "users",
  "sessions",
  "creators",
  "platforms",
  "creator_channels",
  "brands",
  "campaigns",
  "products",
  "requests",
  "clips",
  "payouts",
  "uploads",
  "activity_log",
  "notifications",
];

let lastSyncedAt = null;
let initialSeedChecked = false;
let lastSyncError = null;
let supabaseHealthy = null;

export function getSupabaseStatus() {
  return {
    enabled: isSupabaseEnabled(),
    url: SUPABASE_URL,
    healthy: supabaseHealthy,
    lastSyncedAt,
    lastError: lastSyncError,
  };
}

function headers(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export function isSupabaseEnabled() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

// Writes are only safe once this instance has loaded the cloud copy and Supabase is reachable.
// Otherwise a fresh (empty) instance could push its blank database over the real data.
export function isCloudReady() {
  if (!isSupabaseEnabled()) return true;
  return initialSeedChecked && supabaseHealthy === true;
}

export function exportDbSnapshot(db) {
  const data = {};
  for (const t of TABLES) {
    try {
      data[t] = db.prepare(`SELECT * FROM ${t}`).all();
    } catch {
      data[t] = [];
    }
  }
  return data;
}

export function importDbSnapshot(db, data) {
  if (!data || typeof data !== "object") return;
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN IMMEDIATE;");
  try {
    for (const t of TABLES) {
      const rows = data[t];
      if (!Array.isArray(rows)) continue;
      db.prepare(`DELETE FROM ${t}`).run();
      if (rows.length === 0) continue;
      const cols = Object.keys(rows[0]);
      const placeholders = cols.map(() => "?").join(", ");
      const stmt = db.prepare(
        `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${placeholders})`
      );
      for (const r of rows) {
        stmt.run(...cols.map((c) => (r[c] === undefined ? null : r[c])));
      }
    }
    db.exec("COMMIT;");
  } catch (err) {
    try { db.exec("ROLLBACK;"); } catch {}
    console.error("Failed to import snapshot:", err);
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

export async function pullFromSupabase(db) {
  if (!isSupabaseEnabled()) return;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/cms_cloud_store?key=eq.snapshot&select=updated_at`,
      { headers: headers(), signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) {
      supabaseHealthy = false;
      lastSyncError = `HTTP ${res.status} จาก Supabase`;
      return;
    }
    supabaseHealthy = true;
    lastSyncError = null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      if (!initialSeedChecked) {
        initialSeedChecked = true;
        await pushToSupabase(db);
      }
      return;
    }
    const remoteUpdatedAt = rows[0].updated_at;
    if (lastSyncedAt && lastSyncedAt === remoteUpdatedAt) return;

    const fullRes = await fetch(
      `${SUPABASE_URL}/rest/v1/cms_cloud_store?key=eq.snapshot&select=payload,updated_at`,
      { headers: headers(), signal: AbortSignal.timeout(8000) }
    );
    if (!fullRes.ok) return;
    const fullRows = await fullRes.json();
    if (fullRows.length > 0 && fullRows[0].payload) {
      importDbSnapshot(db, fullRows[0].payload);
      lastSyncedAt = fullRows[0].updated_at;
      initialSeedChecked = true;
      // Ensure any legacy rows without username or sample_platform are backfilled and synced once
      const missing = db.prepare("SELECT COUNT(*) as c FROM users WHERE username IS NULL OR username = ''").get().c;
      const missingSample = db.prepare("SELECT COUNT(*) as c FROM requests WHERE sample_platform IS NULL OR sample_platform = ''").get().c;
      if (missing > 0 || missingSample > 0) {
        const defaults = {
          "admin@cms.local": "admin",
          "finance@cms.local": "finance",
          "viewer@cms.local": "viewer",
          "creator@demo.local": "beauty.pim",
          "non.eats@demo.local": "abc.eats",
          "mook.daily@demo.local": "daily.mook",
          "jane.fit@demo.local": "fit.jane",
        };
        for (const [email, uname] of Object.entries(defaults)) {
          try { db.prepare("UPDATE users SET username = ? WHERE email = ? AND (username IS NULL OR username = '')").run(uname, email); } catch {}
        }
        try {
          db.prepare("UPDATE requests SET sample_platform = 'TikTok Shop', request_mode = COALESCE(request_mode, 'platform_sample') WHERE sample_platform IS NULL OR sample_platform = ''").run();
          db.prepare("UPDATE products SET sample_url = 'https://shop.tiktok.com/' WHERE sample_url IS NULL OR sample_url = ''").run();
        } catch {}
        await pushToSupabase(db);
      }
    }
  } catch (err) {
    supabaseHealthy = false;
    lastSyncError = err?.cause?.code || err.message || "เชื่อมต่อ Supabase ไม่ได้";
    console.error("Supabase pull warning:", err.message);
  }
}

export async function pushToSupabase(db) {
  if (!isSupabaseEnabled() || !initialSeedChecked) return;
  try {
    const payload = exportDbSnapshot(db);
    const updated_at = new Date().toISOString();
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/cms_cloud_store?on_conflict=key`,
      {
        method: "POST",
        headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify([{ key: "snapshot", payload, updated_at }]),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (res.ok) {
      lastSyncedAt = updated_at;
      supabaseHealthy = true;
      lastSyncError = null;
    } else {
      supabaseHealthy = false;
      lastSyncError = `HTTP ${res.status} ระหว่างบันทึกข้อมูลลง Supabase`;
    }
    // Mirror tables to relational PostgreSQL tables in Supabase Table Editor
    await mirrorTablesToPostgres(payload);
  } catch (err) {
    supabaseHealthy = false;
    lastSyncError = err?.cause?.code || err.message || "บันทึกข้อมูลลง Supabase ไม่สำเร็จ";
    console.error("Supabase push warning:", err.message);
  }
}

async function mirrorTablesToPostgres(payload) {
  const extraCols = {
    products: ["sample_url"],
    requests: ["request_mode", "sample_platform", "platform_order_ref", "sample_proof_id"],
  };
  const tasks = [];
  for (const t of TABLES) {
    const rows = payload[t];
    if (!Array.isArray(rows)) continue;
    const pk = t === "sessions" ? "sid" : "id";
    tasks.push(
      (async () => {
        try {
          if (rows.length === 0) {
            await fetch(`${SUPABASE_URL}/rest/v1/${t}?${pk}=not.is.null`, {
              method: "DELETE",
              headers: headers({ Prefer: "return=minimal" }),
              signal: AbortSignal.timeout(6000),
            });
            return;
          }
          const r = await fetch(`${SUPABASE_URL}/rest/v1/${t}?on_conflict=${pk}`, {
            method: "POST",
            headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
            body: JSON.stringify(rows),
            signal: AbortSignal.timeout(6000),
          });
          if (!r.ok && extraCols[t]) {
            const stripped = rows.map((row) => {
              const copy = { ...row };
              for (const c of extraCols[t]) delete copy[c];
              return copy;
            });
            await fetch(`${SUPABASE_URL}/rest/v1/${t}?on_conflict=${pk}`, {
              method: "POST",
              headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
              body: JSON.stringify(stripped),
              signal: AbortSignal.timeout(6000),
            });
          }
          const ids = rows.map((row) => pk === "sid" ? `"${String(row[pk]).replace(/"/g, "")}"` : row[pk]).join(",");
          if (ids) {
            await fetch(`${SUPABASE_URL}/rest/v1/${t}?${pk}=not.in.(${encodeURIComponent(ids)})`, {
              method: "DELETE",
              headers: headers({ Prefer: "return=minimal" }),
              signal: AbortSignal.timeout(6000),
            });
          }
        } catch {}
      })()
    );
  }
  await Promise.allSettled(tasks);
}

export async function uploadFileToSupabase(storedName, filePath, mime) {
  if (!isSupabaseEnabled() || !fs.existsSync(filePath)) return;
  try {
    const buf = fs.readFileSync(filePath);
    await fetch(`${SUPABASE_URL}/storage/v1/object/cms-uploads/${encodeURIComponent(storedName)}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": mime || "application/octet-stream",
        "x-upsert": "true",
      },
      body: buf,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error("Supabase storage upload warning:", err.message);
  }
}

export async function ensureFileFromSupabase(storedName, filePath) {
  if (fs.existsSync(filePath) || !isSupabaseEnabled()) return;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/cms-uploads/${encodeURIComponent(storedName)}`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!res.ok) return;
    const arr = await res.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(arr));
  } catch (err) {
    console.error("Supabase storage download warning:", err.message);
  }
}

