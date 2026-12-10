-- 🔔 Notificaciones al celular (Web Push). Correr UNA vez en Supabase.
create table if not exists push_suscripciones (
  endpoint text primary key,
  keys jsonb not null,
  usuario text,
  quien text,
  puesto text,
  ruta text,
  tipo_clo boolean default true,     -- recibe la alarma de tiempos en CLO
  actualizado_en timestamptz default now()
);
create table if not exists push_avisos (
  clave text primary key,            -- fecha|ruta|llegada
  ruta text,
  nivel int,
  enviado_en timestamptz default now()
);
alter table push_suscripciones enable row level security;
alter table push_avisos enable row level security;
-- (sin políticas: solo el servidor entra)
