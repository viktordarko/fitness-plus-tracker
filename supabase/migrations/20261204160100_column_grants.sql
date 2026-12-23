-- Column-level grants the declarative diff cannot express.
-- RLS lets users update their own profile row; this stops them from changing their own role.
revoke update on table public.profiles from authenticated, anon;
grant update (display_name) on table public.profiles to authenticated;
