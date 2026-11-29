INSERT INTO public.suppliers (key, name, base_url, is_enabled, last_status)
VALUES ('techsellpro', 'TechSell Pro', 'https://bot.techsellpro.com/api_v1.php', false, 'Not connected — add the full API key and test before enabling')
ON CONFLICT (key) DO NOTHING;