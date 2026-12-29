create table public.web_staff (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check(role in ('admin','editor'))
);
alter table public.web_staff enable row level security;
revoke all on public.web_staff from anon,authenticated;
grant select on public.web_staff to authenticated;
create policy own_role on public.web_staff for select to authenticated using (user_id = (select auth.uid()));

create table public.web_sections (
 section text primary key,
 content jsonb check(jsonb_typeof(content)='array' and jsonb_array_length(content) between 1 and 60 and octet_length(content::text)<200000),
 revision integer not null default 0
);
insert into public.web_sections(section) select unnest(array['Portada','Beneficios','Programas','Modalidades','Nosotros','Comunidad','Recursos','Preguntas','Pagos','Contacto']);
alter table public.web_sections enable row level security;
revoke all on public.web_sections from anon,authenticated;
grant select on public.web_sections to anon,authenticated;
grant update(content,revision) on public.web_sections to authenticated;
create policy published on public.web_sections for select to anon,authenticated using(true);
create policy staff_changes on public.web_sections for update to authenticated using(
 exists(select 1 from public.web_staff where role='admin' or section not in ('Pagos','Contacto'))
);
create function public.web_revision() returns trigger language plpgsql set search_path='' as $$
begin
 if new.revision <> old.revision+1 or new.content is null then raise exception 'Versión incorrecta'; end if;
 return new;
end $$;
create trigger web_revision before update on public.web_sections for each row execute function public.web_revision();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('web-media','web-media',true,5242880,array['image/jpeg','image/png','image/webp','application/pdf']);
create policy upload_media on storage.objects for insert to authenticated with check(
 bucket_id='web-media' and exists(select 1 from public.web_staff where role='admin' or split_part(name,'/',1) in ('Portada','Recursos'))
);
