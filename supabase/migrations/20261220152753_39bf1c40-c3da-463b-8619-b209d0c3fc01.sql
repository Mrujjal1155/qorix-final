INSERT INTO public.suppliers (key, name, base_url, is_enabled, last_status)
VALUES ('resellcore', 'ResellCore', 'https://resellcore.io/api/public/reseller/v1', false, 'Not connected — add the API key and test before enabling')
ON CONFLICT (key) DO NOTHING;