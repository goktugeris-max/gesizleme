-- Ortak takip: panelde YALNIZ tarayıcıda (localStorage) tutulan üç takibi ekip arasında paylaşır.
--   istirak_onlem  : İştirak incelemeleri → önlem durumu, sorumlu, termin (anahtar = önlem kimliği)
--   etut_onlem     : ISO → Enerji etüdü → önlem uygulama durumu (anahtar = önlem kimliği)
--   canli_santral  : GES → Canlı Durum → saha notu, OSOS/tesisat no, kurulu güç, elle durum (anahtar = portal|kaynak kimliği)
-- Önce kurulum.sql çalışmış olmalı (profiller, yazabilir(), gecmis_damga(), degisiklik_gecmisi).
-- Supabase → SQL Editor → New query → bu dosyanın tamamını yapıştırıp RUN (tekrar çalıştırmak zararsız).
-- Güvenlik: HERKESE AÇIK DEĞİLDİR (anon okuyamaz). Okuma: giriş yapmış ve profili olan herkes; yazma ve silme: girisci/yonetici.
-- Her değişiklik degisiklik_gecmisi'ne yazılır (kim, ne zaman, eski/yeni).

create or replace function public.okuyabilir() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiller where user_id = auth.uid())
$$;

create table if not exists public.ortak_takip (
  modul       text not null check (modul in ('istirak_onlem', 'etut_onlem', 'canli_santral')),
  anahtar     text not null check (char_length(anahtar) between 1 and 160),
  veri        jsonb not null check (jsonb_typeof(veri) = 'object' and pg_column_size(veri) < 8000),
  guncelleyen uuid default auth.uid(),
  guncelleme  timestamptz default now(),
  primary key (modul, anahtar)
);

-- Kim/ne zaman damgası BEFORE'da (istemci değeri yok sayılır), geçmiş kaydı AFTER'da
create or replace function public.ortak_takip_gecmis() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.degisiklik_gecmisi (kullanici, tablo, islem, anahtar, eski)
      values (auth.uid(), tg_table_name, tg_op, old.modul || '/' || old.anahtar, to_jsonb(old));
    return old;
  end if;
  insert into public.degisiklik_gecmisi (kullanici, tablo, islem, anahtar, eski, yeni)
    values (auth.uid(), tg_table_name, tg_op, new.modul || '/' || new.anahtar, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return new;
end $$;

drop trigger if exists ortak_takip_damga on public.ortak_takip;
drop trigger if exists ortak_takip_gecmis on public.ortak_takip;
create trigger ortak_takip_damga before insert or update on public.ortak_takip for each row execute function public.gecmis_damga();
create trigger ortak_takip_gecmis after insert or update or delete on public.ortak_takip for each row execute function public.ortak_takip_gecmis();

alter table public.ortak_takip enable row level security;
drop policy if exists "ortak takip okuma" on public.ortak_takip;
drop policy if exists "ortak takip yazma" on public.ortak_takip;
create policy "ortak takip okuma" on public.ortak_takip for select to authenticated using (public.okuyabilir());
create policy "ortak takip yazma" on public.ortak_takip for all to authenticated using (public.yazabilir()) with check (public.yazabilir());
