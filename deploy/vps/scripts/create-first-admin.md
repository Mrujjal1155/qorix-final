# প্রথম অ্যাডমিন তৈরি (fresh, খালি ডাটাবেস)

নতুন ডাটাবেসে কোনো user নেই, তাই প্রথম অ্যাডমিনটা হাতে বানাতে হয়।

## ১) নিজের account খুলুন
`https://qorixlab.com` খুলে সাইন আপ করুন (ইমেইল + পাসওয়ার্ড)।
ইমেইল কনফার্মেশন লাগলে SMTP/Resend সেটআপ করা থাকতে হবে; না থাকলে
`supabase/.env`-এ `ENABLE_EMAIL_AUTOCONFIRM=true` দিয়ে `auth` সার্ভিসটা
`docker compose ... restart auth` করে আবার সাইন আপ করুন।

## ২) সেই account-কে admin বানান
```bash
cd /opt/qorix/deploy/vps
docker compose -f supabase/docker-compose.yml --env-file supabase/.env \
  exec -T db psql -U postgres -d postgres
```
PSQL-এ ঢুকে:
```sql
insert into public.user_roles (user_id, role)
select u.id, 'admin'
from auth.users u
where u.email = 'আপনার-ইমেইল@example.com'
on conflict (user_id, role) do nothing;

-- নিজেই দেখে নিন
select u.email, r.role
from public.user_roles r
join auth.users u on u.id = r.user_id;
```
`\q` লিখে বেরিয়ে আসুন।

## ৩) কাজ করছে কি না
সাইটে লগ ইন করে অ্যাডমিন প্যানেল খুলুন। না খুললে আবার লগ ইন করুন
(role লোড হয় লগ ইনের পরের token থেকে)।

## অন্য অ্যাডমিন যোগ করা
```sql
insert into public.user_roles (user_id, role)
select u.id, 'admin' from auth.users u
where u.email = 'ওই-ব্যক্তির-ইমেইল@example.com'
on conflict (user_id, role) do nothing;
```

`role`-এর মান শুধু `admin`, `moderator` বা `user` হতে পারে।
