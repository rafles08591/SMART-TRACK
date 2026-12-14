-- otc_app_clientes.sql — Tablas de la app de clientes "Marjus · Pedidos" (Play Store).
-- Correr una vez en Supabase → SQL Editor (proyecto smart-track). Solo las usa el servidor (service role):
-- RLS activado y SIN políticas = nadie más las puede leer ni escribir.

-- 🔑 Códigos de acceso que se mandan por WhatsApp (se guardan con hash, nunca el código en claro)
create table if not exists otc_app_codigos (
  id            bigint generated always as identity primary key,
  codigo_cliente text not null,
  telefono      text not null,
  hash          text not null,
  intentos      int  not null default 0,
  expira_en     timestamptz not null,
  creado_en     timestamptz not null default now()
);
create index if not exists otc_app_codigos_cliente on otc_app_codigos (codigo_cliente, creado_en desc);
alter table otc_app_codigos enable row level security;

-- 📲 Celulares con la app (token de Firebase para las notificaciones)
create table if not exists otc_app_tokens (
  token         text primary key,
  telefono      text not null,
  codigo_cliente text,
  ruta          text,
  plataforma    text default 'android',
  creado_en     timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists otc_app_tokens_tel on otc_app_tokens (telefono);
create index if not exists otc_app_tokens_ruta on otc_app_tokens (ruta);
alter table otc_app_tokens enable row level security;

-- 🗑️ Cuentas que pidieron eliminarse desde la app (requisito de Google Play).
-- Mientras esté aquí, la app no le deja entrar; el staff puede quitarlo de esta tabla si el cliente vuelve.
create table if not exists otc_app_bajas (
  telefono      text primary key,
  codigo_cliente text,
  pedida_en     timestamptz not null default now()
);
alter table otc_app_bajas enable row level security;

-- 📣 Historial de avisos mandados a la app (para no repetir y para ver cuántos llegaron)
create table if not exists otc_app_avisos (
  id            bigint generated always as identity primary key,
  titulo        text not null,
  cuerpo        text,
  ruta          text,          -- null = todas las rutas
  telefono      text,          -- aviso a un solo cliente (estado de su pedido)
  tipo          text default 'promo',
  enviados      int default 0,
  fallidos      int default 0,
  por           text,
  creado_en     timestamptz not null default now()
);
alter table otc_app_avisos enable row level security;

-- 📋 Base de clientes de JMD (se sube del Excel UX desde SMART-TRACK → Catálogo OTC → "Base de clientes para la app").
-- La app busca aquí el código que escribe el cliente ("Codigo" o "Codigo Pwst").
create table if not exists clientes_base (
  codigo        text primary key,
  codigo_pwst   text,
  nombre        text,
  ruta          text,
  clo           text,
  dia           text,
  colonia       text,
  municipio     text,
  telefono1     text,
  telefono_sms  text,
  tipo_cliente  text,
  estatus       text,
  lote          text,
  actualizado_en timestamptz not null default now()
);
create index if not exists clientes_base_pwst on clientes_base (codigo_pwst);
create index if not exists clientes_base_ruta on clientes_base (ruta);
alter table clientes_base enable row level security;
