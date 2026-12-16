INSERT INTO public.suppliers (key, name, base_url, is_enabled, last_status)
VALUES ('premiumbhai', 'PremiumBhai', 'https://premiumbhai.store', false, 'Not connected — add the API key and test before enabling')
ON CONFLICT (key) DO NOTHING;