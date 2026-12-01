create table public.sales_presentation_assets (
 client_id uuid not null references public.clients(id), path text not null, title text, mime text not null, content_b64 text not null,
 primary key(client_id,path), check(title is null or path='index.html')
);
alter table public.sales_presentation_assets enable row level security;
revoke all on public.sales_presentation_assets from public, anon, authenticated;
grant select on public.sales_presentation_assets to authenticated;
create policy staff_can_present on public.sales_presentation_assets for select to authenticated using ((select private.is_detailengine_admin()));
