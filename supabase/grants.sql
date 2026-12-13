-- Memory Palace — grant fix (run once)
-- Your tables and RLS policies already exist. Postgres also needs these
-- GRANTs before the signed-in (authenticated) role can read or write
-- them; without them, sync fails with 42501 "permission denied for
-- table ...". RLS still restricts every user to their own rows, and
-- nothing is granted to anon — signed-out visitors get no access.
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.progress to authenticated;
grant select, insert, update, delete on public.attempts to authenticated;
grant select, insert, update, delete on public.card_images to authenticated;
grant select, insert, update, delete on public.palace_loci to authenticated;
