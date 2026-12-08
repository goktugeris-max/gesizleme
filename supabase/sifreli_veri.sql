-- Şifreli veri deposu: elektrik.enc.json gibi PAROLAYLA ŞİFRELENMİŞ dosyalar GitHub'a gitmeden buraya yüklenir (araclar/elektrik-yukle.html).
-- Önce kurulum.sql çalışmış olmalı (profiller, yazabilir()). Supabase → SQL Editor → New query → bu dosyanın tamamını yapıştırıp RUN (tekrar çalıştırmak zararsız).
-- Güvenlik:
--   * Yalnız AES-GCM zarfı ({v, iter, salt, iv, data}) kabul edilir; düz metin veri (aylik/db... alanları) reddedilir.
--   * Okuma herkese açıktır: dosya zaten parolasız açılamaz ve GitHub'daki data/elektrik.enc.json de herkese açıktır (aynı durum).
--   * Yazma yalnız giriş yapmış girisci/yonetici (yazabilir()). Silme yalnız yonetici.
--   * Her değişiklikte ÖNCEKİ sürüm sifreli_veri_gecmis'e arşivlenir (ad başına son 30), yanlış yüklemede geri dönülebilir.

create table if not exists public.sifreli_veri (
  ad          text primary key check (ad ~ '^[a-z0-9_]{2,40}$'),
  icerik      text not null check (char_length(icerik) between 100 and 3000000),
  guncelleyen uuid default auth.uid(),
  guncelleme  timestamptz default now(),
  -- yalnız şifreli zarf: salt/iv/data var, düz metin alanları yok
  constraint sifreli_zarf check (
    (icerik::jsonb ?& array['salt', 'iv', 'data', 'iter']) and not (icerik::jsonb ?| array['aylik', 'db', 'tarife', 'tedarikci', 'seriler', 'aboneler'])
  )
);

create table if not exists public.sifreli_veri_gecmis (
  id          bigserial primary key,
  ad          text not null,
  icerik      text not null,
  guncelleyen uuid,
  guncelleme  timestamptz,
  arsiv_zaman timestamptz not null default now()
);
create index if not exists sifreli_veri_gecmis_ad on public.sifreli_veri_gecmis (ad, arsiv_zaman desc);

-- Kim/ne zaman damgası sunucuda yazılır (istemci değeri yok sayılır); eski sürüm arşivlenir
create or replace function public.sifreli_veri_damga() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.guncelleyen := auth.uid();
  new.guncelleme  := now();
  return new;
end $$;

create or replace function public.sifreli_veri_arsivle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.sifreli_veri_gecmis (ad, icerik, guncelleyen, guncelleme) values (old.ad, old.icerik, old.guncelleyen, old.guncelleme);
  delete from public.sifreli_veri_gecmis where ad = old.ad and id not in (
    select id from public.sifreli_veri_gecmis where ad = old.ad order by arsiv_zaman desc, id desc limit 30);
  return coalesce(new, old);
end $$;

drop trigger if exists sifreli_veri_damga on public.sifreli_veri;
drop trigger if exists sifreli_veri_arsiv on public.sifreli_veri;
create trigger sifreli_veri_damga before insert or update on public.sifreli_veri for each row execute function public.sifreli_veri_damga();
create trigger sifreli_veri_arsiv after update or delete on public.sifreli_veri for each row execute function public.sifreli_veri_arsivle();

alter table public.sifreli_veri enable row level security;
alter table public.sifreli_veri_gecmis enable row level security;

drop policy if exists "sifreli veri okuma" on public.sifreli_veri;
drop policy if exists "sifreli veri ekleme" on public.sifreli_veri;
drop policy if exists "sifreli veri guncelleme" on public.sifreli_veri;
drop policy if exists "sifreli veri silme" on public.sifreli_veri;
create policy "sifreli veri okuma" on public.sifreli_veri for select to anon, authenticated using (true);
create policy "sifreli veri ekleme" on public.sifreli_veri for insert to authenticated with check (public.yazabilir());
create policy "sifreli veri guncelleme" on public.sifreli_veri for update to authenticated using (public.yazabilir()) with check (public.yazabilir());
create policy "sifreli veri silme" on public.sifreli_veri for delete to authenticated
  using (exists (select 1 from public.profiller where user_id = auth.uid() and rol = 'yonetici'));

drop policy if exists "sifreli gecmis okuma" on public.sifreli_veri_gecmis;
create policy "sifreli gecmis okuma" on public.sifreli_veri_gecmis for select to authenticated using (public.yazabilir());
-- sifreli_veri_gecmis'e istemciden yazma/silme politikası YOK (yalnız tetikleyici yazar)
