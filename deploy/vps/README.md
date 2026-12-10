# Qorix — VPS deployment package (self-hosted Supabase)

এই ফোল্ডারটা Qorix repo-র **`deploy/vps/`** নামে বসাতে হবে।
এটা VPS-এর ভেতরে **Supabase (PотgreSQL) + Qorix website + Telegram bot + background jobs**
চালায় — Cloudflare বা Lovable Cloud-এর কোনো দরকার নেই।

বিস্তারিত বাংলা গাইড: **`docs/vps-self-hosted-bn.md`**

## কী কী আছে

```text
deploy/vps/
├── Dockerfile                 # Qorix -> Node production image (Cloudflare নয়)
├── .dockerignore
├── docker-compose.yml         # app + cron worker, Supabase নেটওয়ার্কে যুক্ত
├── .env.app.example           # app-এর environment (কপি করে .env)
├── .env.supabase.example      # Supabase stack-এর environment (কপি করে supabase/.env)
├── supabase-override.yml      # Supabase-এর সব port loopback-এ বন্ধ রাখে
├── .gitignore                 # .env, supabase/, backups/ কভিন থেকে দুরে
├── nginx/qorix.conf.template  # qorixlab.com + api.qorixlab.com
├── patches/cron-run.ts        # /api/public/cron/run (Cloudflare scheduled()-এর বদল)
├── cron/cron-loop.sh          # প্রতি ১৫ সেকেন্ড + প্রতি মিনিটের jobs
├── scripts/
│   ├── bootstrap.sh           # Docker, nginx, certbot + official Supabase stack
│   ├── gen-secrets.sh         # সব secret একসাথে তৈরি
│   ├── ssl.sh                 # Let's Encrypt certificate
│   ├── migrate.sh             # 178টি migration + db/*.sql
│   ├── deploy.sh              # backup -> migrate -> build -> restart -> check
│   ├── backup.sh / restore.sh
│   ├── healthcheck.sh
│   ├── telegram-webhook.sh
│   └── create-first-admin.md
├── .github/workflows/deploy-vps.yml
└── docs/vps-self-hosted-bn.md
```

## সংক্ষিপ্ত ক্রম (VPS-এ)

```bash
cd /opt/qorix/deploy/vps

sudo bash scripts/bootstrap.sh          # ১. Docker + nginx + Supabase stack
bash scripts/gen-secrets.sh             # ২. সব secret
nano .env                               # ৩. Telegram token, payment keys
sudo bash scripts/ssl.sh you@email.com  # ৪. HTTPS certificate
bash scripts/deploy.sh                  # ৫. build + migration + start + check
bash scripts/telegram-webhook.sh        # ৬. bot webhook
```

DNS-এ আগে তিনটি **A record** এই VPS-এর IP-তে দিতে হবে:
`qorixlab.com`, `www.qorixlab.com`, `api.qorixlab.com`।
