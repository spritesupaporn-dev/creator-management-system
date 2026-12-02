-- Creator Management System (CMS) - Supabase PostgreSQL Schema
-- Run in Supabase SQL Editor for project: iftiyqhdczusjcsazinp

CREATE TABLE IF NOT EXISTS public.cms_cloud_store (
  key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.users (
  id BIGINT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'creator',
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sessions (
  sid TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  exp BIGINT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.creators (
  id BIGINT PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE,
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

CREATE TABLE IF NOT EXISTS public.platforms (
  id BIGINT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  url_pattern TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.creator_channels (
  id BIGINT PRIMARY KEY,
  creator_id BIGINT NOT NULL,
  platform_id BIGINT NOT NULL,
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  followers BIGINT DEFAULT 0,
  avg_views BIGINT DEFAULT 0,
  category TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.brands (
  id BIGINT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  category TEXT,
  contact_person TEXT,
  contact_info TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.campaigns (
  id BIGINT PRIMARY KEY,
  brand_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  start_date TEXT,
  end_date TEXT,
  commission_type TEXT NOT NULL DEFAULT 'flat',
  commission_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  commission_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  max_creators INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.products (
  id BIGINT PRIMARY KEY,
  campaign_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT,
  description TEXT,
  price DOUBLE PRECISION DEFAULT 0,
  stock INTEGER DEFAULT 0,
  sample_url TEXT,
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.requests (
  id BIGINT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  creator_id BIGINT NOT NULL,
  channel_id BIGINT,
  product_id BIGINT NOT NULL,
  campaign_id BIGINT NOT NULL,
  brand_id BIGINT NOT NULL,
  clip_count INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  request_mode TEXT NOT NULL DEFAULT 'platform_sample',
  sample_platform TEXT,
  platform_order_ref TEXT,
  sample_proof_id BIGINT,
  note TEXT,
  reject_reason TEXT,
  clip_due_at TEXT,
  post_due_at TEXT,
  approved_by BIGINT,
  approved_at TEXT,
  tracking_no TEXT,
  carrier TEXT,
  shipped_at TEXT,
  received_at TEXT,
  verified_by BIGINT,
  verified_at TEXT,
  sales_amount DOUBLE PRECISION DEFAULT 0,
  stock_deducted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.clips (
  id BIGINT PRIMARY KEY,
  request_id BIGINT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  video_file_id BIGINT,
  video_url TEXT,
  platform_id BIGINT,
  posted_url TEXT,
  posted_at TEXT,
  screenshot_id BIGINT,
  caption TEXT,
  status TEXT NOT NULL DEFAULT 'submitted',
  reviewed_by BIGINT,
  reviewed_at TEXT,
  feedback TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payouts (
  id BIGINT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  request_id BIGINT,
  creator_id BIGINT NOT NULL,
  type TEXT NOT NULL DEFAULT 'flat',
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  due_date TEXT,
  paid_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_method TEXT,
  ref_no TEXT,
  slip_file_id BIGINT,
  paid_by BIGINT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.uploads (
  id BIGINT PRIMARY KEY,
  owner_user_id BIGINT NOT NULL,
  kind TEXT NOT NULL,
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT,
  size BIGINT DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.activity_log (
  id BIGINT PRIMARY KEY,
  user_id BIGINT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id BIGINT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id BIGINT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  type TEXT,
  title TEXT NOT NULL,
  message TEXT,
  link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- Enable RLS on all exposed public tables (accessed exclusively by backend service_role)
ALTER TABLE public.cms_cloud_store ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Create Storage Bucket for CMS Uploads
INSERT INTO storage.buckets (id, name, public)
VALUES ('cms-uploads', 'cms-uploads', false)
ON CONFLICT (id) DO NOTHING;

