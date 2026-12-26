-- Run as migrator after each successful upgrade.
\set ON_ERROR_STOP on
BEGIN;
SELECT format('GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.%I TO retail_app',tablename)
FROM pg_tables WHERE schemaname='public' AND tableowner='retail_migrator'
AND tablename <> 'alembic_version' \gexec
SELECT format('GRANT SELECT ON public.%I TO retail_app',viewname)
FROM pg_views WHERE schemaname='public' AND viewowner='retail_migrator' \gexec
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO retail_app;
COMMIT;
