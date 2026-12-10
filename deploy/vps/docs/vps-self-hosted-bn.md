# Qorix — নিজের VPS-এ self-hosted Supabase সেটআপ (বাংলা গাইড)

এই গাইডটা Ubuntu 24.04 LTS VPS-এর জন্য লেখা। সবকিছু এই VPS-এই থাকবে:
PostgreSQL ডাটাবেস, Qorix website, Telegram bot আর background jobs।
Cloudflare বা Lovable Cloud-এর কোনো দরকার নেই।

---

## ১) কী কী চলবে, কোনটা কোথায়

```text
Internet ──► nginx (80/443) ──┬── qorixlab.com      ──► Qorix app (node)  :3000
                              │                          (Telegram webhook এখানেই)
                              └── api.qorixlab.com  ──► Supabase (Kong)    :8000
                                                          ├─ auth (login)
                                                          ├─ rest (PostgREST)
                                                          ├─ storage
                                                          ├─ realtime
                                                          ├─ functions
                                                          └─ db (PostgreSQL)

cron container ──► app-এর ভেতরের jobs চালায় (প্রতি ১৫ সেকেন্ড + প্রতি মিনিট)
Supabase-এর pg_cron ──► ডাটাবেসের নিজের কাজ (log cleanup, supplier sync ট্রিগার)
```

- **PostgreSQL কখনো বাইরে খোলা থাকে না** — শুধু docker network-এর ভেতর থেকে দেখা যায়।
- Website আর Supabase দুটোই আলাদা https URL, দুটোর certificate একসাথে নেওয়া হয়।

## ২) শুরুর আগে যা লাগবে

| জিনিস | কী |
|---|---|
| VPS | Ubuntu 24.04 LTS, 4 core, 16 GB RAM, 200 GB disk (আপনার KVM 4 ঠিক আছে) |
| DNS | `qorixlab.com`, `www.qorixlab.com`, `api.qorixlab.com` — তিনটি **A record** VPS-এর IPv4-তে |
| Port | 22 (SSH), 80, 443 খোলা; 5432/8000 বন্ধ (এই প্যাকেজ সেটাই করে) |
| এই ফোল্ডার | Qorix repo-র `deploy/vps/` ঠিকানায় |

> **গুরুত্বপূর্ণ:** এই প্যাকেজটা Qorix repo-র ভেতরে `deploy/vps/` নামে না বসালে Dockerfile
> আর compose ঠিকঠাক কাজ করবে না, কারণ সেগুলো repo-র `package.json`, `src/`,
> `supabase/migrations/` দেখে কাজ করে।

## ৩) ধাপে ধাপে সেটআপ

### ধাপ ০ — DNS
Hostinger-এ (বা যেখানে domain) তিনটি A record দিন:

```text
qorixlab.com        A   <VPS-এর IPv4>
www.qorixlab.com    A   <VPS-এর IPv4>
api.qorixlab.com    A   <VPS-এর IPv4>
```
দেখুন: `dig +short A qorixlab.com` — VPS-এর IP দেখালেই ঠিক।

### ধাপ ১ — ফাইল নামানো
```bash
sudo mkdir -p /opt/qorix
sudo chown $USER /opt/qorix
git clone <আপনার repo> /opt/qorix      # deploy/vps/ ফোল্ডারটা এখানেই থাকবে
cd /opt/qorix/deploy/vps
```

### ধাপ ২ — প্রয়োজনীয় সফটওয়্যার
```bash
sudo bash scripts/bootstrap.sh
```
কী করে:
- Docker + Docker Compose plugin (>= 2.24), nginx, certbot ইনস্টল
- **Supabase-এর official Docker stack** `v1.26.08` tag থেকে নামায় → `deploy/vps/supabase/`
  (নিজে অসম্পূর্ণ Supabase বানানো হয় না, official stack-ই ব্যবহার হয়)
- `.env` আর `supabase/.env` ফাইল তৈরি করে (থাকলে ছোঁয়ে না)

### ধাপ ৩ — সব secret তৈরি
```bash
bash scripts/gen-secrets.sh
```
কী করে:
- PostgreSQL password, JWT secret, encryption keys, dashboard password — সব র‍্যান্ডম
- সেই JWT secret দিয়ে **ANON_KEY** (public) আর **SERVICE_ROLE_KEY** (private) স্বাক্ষর করে
- দুটোই app-এর `.env`-এ বসিয়ে দেয়, সাথে `SITE_URL` / `SUPABASE_PUBLIC_URL`

এরপর `.env` খুলে আসল মান বসান:
```bash
nano .env
```
- `TELEGRAM_BOT_TOKEN` — BotFather-এর token
- `TELEGRAM_WEBHOOK_SECRET` — gen-secrets ই তৈরি করেছে, বদলানোর দরকার নেই
- `OXAPAY_MERCHANT_KEY`, `EPS_*`, `BINANCE_*`, `BYBIT_*`, `RESEND_API_KEY` — যেগুলো ব্যবহার করেন
- যা ব্যবহার করেন না, ফাঁকা রাখলে ওই ফিচারটা বন্ধই থাকে

### ধাপ ৪ — HTTPS certificate
```bash
sudo bash scripts/ssl.sh you@email.com
```
কী করে: প্রথমে HTTP-only অস্থায়ী config বসায় → Let's Encrypt থেকে
`qorixlab.com`, `www.qorixlab.com`, `api.qorixlab.com`-র certificate নেয় →
তারপর আসল `nginx/qorix.conf.template` বসায় → renewal timer চালু করে।

### ধাপ ৫ — প্রথমবার চালানো
```bash
bash scripts/deploy.sh
```
ক্রম: backup → Supabase চালু → **178টি migration + `db/*.sql`** → app build →
restart → healthcheck → Telegram webhook।

> migration-এর ভেতরে `https://qorixlab.com` যত জায়গায় আছে, সেগুলো `http://qorix:3000`
> হয়ে যায় — মানে pg_cron-এর কাজগুলো VPS-এর ভেতর দিয়েই চলে, ইন্টারনেটে যায় না।

### ধাপ ৬ — প্রথম অ্যাডমিন
`scripts/create-first-admin.md` দেখুন (সাইটে সাইন আপ করে SQL-এ `admin` role দিন)।

## ৪) প্রতিদিনের কাজ

```bash
# কোড আপডেট (repo-তে push করলে GitHub Actions নিজেও করে)
cd /opt/qorix && git pull && bash deploy/vps/scripts/deploy.sh

# ব্যাকআপ (ডাটাবেস + আপলোড করা ছবি), ১৪ দিন রাখেন
bash deploy/vps/scripts/backup.sh

# রিস্টোর
bash deploy/vps/scripts/restore.sh deploy/vps/backups/qorix-<তারিখ>.dump.gz \
     deploy/vps/backups/storage-<তারিখ>.tgz

# সব ঠিক আছে কি না
bash deploy/vps/scripts/healthcheck.sh

# লগ
docker compose -f deploy/vps/docker-compose.yml --env-file deploy/vps/.env logs -f qorix
docker compose -f deploy/vps/supabase/docker-compose.yml \
  -f deploy/vps/supabase-override.yml --env-file deploy/vps/supabase/.env logs -f auth rest db
```

**ব্যাকআপ অফসাইটে রাখা:** `.env`-এ `OFFSITE_REMOTE=offsite:qorix-backups` বসিয়ে
`rclone`-এ একটি remote (Google Drive / Backblaze) সেট করলে প্রতি backup সেখানেও যায়।

## ৫) সমস্যা হলে

| লক্ষণ | দেখুন |
|---|---|
| সাইট খোলে না | `curl -I https://qorixlab.com`, তারপর `docker compose logs qorix` |
| লগইন/সাইন আপ কাজ করে না | `supabase` logs-এ `auth` সার্ভিসের লগ; `API_EXTERNAL_URL` ঠিক আছে কি না |
| ছবি/ফাইল আপলোড হয় না | `storage` সার্ভিসের লগ, আর `public-images` bucket আছে কি না (`migrate.sh` বানায়) |
| Telegram bot উত্তর দেয় না | `bash scripts/telegram-webhook.sh`, তারপর `TELEGRAM_BOT_TOKEN` ঠিক কি না |
| supplier sync চলছে না | `docker compose logs cron`, আর `CRON_SECRET` `.env`-এ বসেছে কি না |
| `nginx -t` fail করে | certificate এখনো নেই — ধাপ ৪ আগে করুন |
| Supabase dashboard লাগবে | `https://api.qorixlab.com/` খুলে `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` দিন (Kong-এর basic-auth); পাসওয়ার্ড gen-secrets বদলে দিয়েছে |

## ৬) নিরাপত্তা নোট

- `.env`, `supabase/.env`, `supabase/volumes/db/data` — কোনোটাতেই `git commit` করবেন না
  (`.dockerignore` ও `.gitignore` এগুলো বাদ দেয়)।
- `SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` কখনো browser-এ বা repo-তে যাবে না।
- `supabase-override.yml` দিয়ে Kong (8000) আর pooler (5432/6543) **শুধু 127.0.0.1**-এ বন্ধ; বাইরে থেকে কেউ ডাটাবেস বা API সোজা ধরতে পারবে না, শুধু nginx দিয়ে যায়।
- `DASHBOARD_PASSWORD` dashboard-এর — gen-secrets নতুন মান বসায়, কিন্তু dashboard
  যদি কখনো পাবলিক করেন, আগে বদলান।
- ব্যাকআপ ফাইলে পুরো ডাটাবেস থাকে — অফসাইটেও এনক্রিপ্টেড জায়গায় রাখুন।

## ৭) Cloudflare/Cloud সংস্করণ থেকে কী কী বদলানো হয়েছে

| আগে (Cloudflare + Supabase Cloud) | এখন (VPS) |
|---|---|
| `wrangler deploy`, Cloudflare Worker | `docker compose up -d` (Node image) |
| `scheduled()` trigger প্রতি মিনিটে | `cron/cron-loop.sh` + `patches/cron-run.ts` |
| Supabase Cloud-এর hosted URL | VPS-এর own Supabase (`api.qorixlab.com`) |
| `qorixlab.com` হার্ডকোডেড | `qorixlab.com` (build-এ বসে যায়) |
| `dist/` Cloudflare-এ ওঠে | `.output/` Node-এ চলে (`NITRO_PRESET=node-server`) |
| ডাটাবেস Supabase-এর সার্ভারে | ডাটাবেস আপনার VPS-এ |

app-এর business logic, design, pages, reseller system, bot flow — কিছুই বদলানো হয়নি।
