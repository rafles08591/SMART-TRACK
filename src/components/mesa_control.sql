-- 🧭 Mesa de control automática (SMART-TRACK → ERP "Mesa de control VDZ" + retro por WhatsApp)
-- Correr UNA vez en Supabase → SQL Editor.

create table if not exists mesa_control_config (
  id int primary key default 1,
  activo boolean not null default true,
  rutas_por_dia int not null default 3,
  guardar_erp boolean not null default true,
  enviar_whatsapp boolean not null default true,
  destinatarios jsonb not null default '[]'::jsonb,   -- ids de contactos de equipo/grupo que reciben la retro
  pedido jsonb,                                        -- "bajar de PowerStreet ahora" (lo toma el robot)
  actualizado_por text,
  actualizado_en timestamptz default now()
);
insert into mesa_control_config (id) values (1) on conflict (id) do nothing;

create table if not exists mesa_control_programadas (
  id bigserial primary key,
  fecha date not null,
  ruta text not null,
  nota text,
  creado_por text,
  creado_en timestamptz default now(),
  unique (fecha, ruta)
);

-- Lo que baja el robot de PowerStreet (visitas por ruta y pedidos eOrdering del día)
create table if not exists mesa_control_datos (
  fecha date not null,
  ruta text not null,
  visitas jsonb not null default '[]'::jsonb,
  pedidos jsonb,
  actualizado_en timestamptz default now(),
  primary key (fecha, ruta)
);

-- Resultado de cada mesa
create table if not exists mesa_control (
  fecha date not null,
  ruta text not null,
  seleccion text,            -- aleatoria | programada | manual
  empleado text,
  criterios jsonb,
  cumplidos int,
  total int,
  hallazgos jsonb,
  metricas jsonb,
  desempeno text,
  comentarios text,
  erp_estado text,           -- guardada | error | no_guardada
  erp_session text,
  erp_error text,
  whatsapp jsonb,
  actualizado_en timestamptz default now(),
  actualizado_por text,
  primary key (fecha, ruta)
);

-- Solo el servidor (llave de servicio) entra a estas tablas
alter table mesa_control_config enable row level security;
alter table mesa_control_programadas enable row level security;
alter table mesa_control_datos enable row level security;
alter table mesa_control enable row level security;

-- Limpieza: los reportes crudos solo se guardan 60 días
-- (opcional, correr de vez en cuando) delete from mesa_control_datos where fecha < current_date - 60;
