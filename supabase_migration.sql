-- ============================================================================
-- CLARIDAD FINANCIERA — ESQUEMA DE BASE DE DATOS MULTI-USUARIO (SUPABASE)
-- Base de datos: https://gtzupuhyuolmhkfqsmho.supabase.co
--
-- Nota importante:
-- La aplicación ya persiste y sincroniza en tiempo real TODOS los registros
-- personales del Control Mensual (`gasto_personal`, `ingreso_personal`,
-- `deuda_personal`, `config_usuario`) como filas relacionales en la tabla
-- `public.movimientos` (`grupo_id IS NULL`), vinculadas por clave foránea
-- a cada usuario (`usuario_id -> public.usuarios.id`).
--
-- Si además ejecutas este script en el SQL Editor de Supabase, se añadirán
-- las tablas y columnas adicionales de optimización y consulta directa.
-- ============================================================================

-- 1. Nuevas columnas en `usuarios` para el perfil financiero de cada usuario
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS datos_personales JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS telefono_bizum TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS avatar_color TEXT DEFAULT '#4f46e5',
  ADD COLUMN IF NOT EXISTS presupuesto_mensual NUMERIC(12,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nomina_mensual NUMERIC(12,2) DEFAULT 0;

-- 2. Tabla relacional dedicada de Gastos Mensuales por Usuario (opcional/espejo)
CREATE TABLE IF NOT EXISTS public.gastos_mensuales (
  id BIGSERIAL PRIMARY KEY,
  uid TEXT UNIQUE NOT NULL,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  monto NUMERIC(12,2) NOT NULL DEFAULT 0,
  categoria TEXT NOT NULL DEFAULT 'comida',
  metodo TEXT NOT NULL DEFAULT 'tarjeta',
  concepto TEXT DEFAULT '',
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  viaje_id TEXT DEFAULT '',
  es_devolucion BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabla relacional dedicada de Ingresos Mensuales por Usuario (opcional/espejo)
CREATE TABLE IF NOT EXISTS public.ingresos_mensuales (
  id BIGSERIAL PRIMARY KEY,
  uid TEXT UNIQUE NOT NULL,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  monto NUMERIC(12,2) NOT NULL DEFAULT 0,
  categoria TEXT NOT NULL DEFAULT 'extra',
  origen TEXT DEFAULT '',
  concepto TEXT DEFAULT '',
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabla relacional dedicada de Deudas Personales P2P por Usuario (opcional/espejo)
CREATE TABLE IF NOT EXISTS public.deudas_personales (
  id BIGSERIAL PRIMARY KEY,
  uid TEXT UNIQUE NOT NULL,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  persona TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('owed', 'owe')),
  monto NUMERIC(12,2) NOT NULL DEFAULT 0,
  monto_inicial NUMERIC(12,2) NOT NULL DEFAULT 0,
  concepto TEXT DEFAULT '',
  fecha_vencimiento DATE,
  saldada BOOLEAN NOT NULL DEFAULT FALSE,
  historial JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Índices de alto rendimiento para consultas multi-usuario en `movimientos`
CREATE INDEX IF NOT EXISTS idx_movimientos_usuario_personal
  ON public.movimientos (usuario_id, tipo)
  WHERE grupo_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_movimientos_grupo
  ON public.movimientos (grupo_id, created_at DESC)
  WHERE grupo_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_grupo_usuarios_usuario
  ON public.grupo_usuarios (usuario_id);

-- ============================================================================
-- FASE 1 — ESQUEMA NORMALIZADO EN CÉNTIMOS, CUENTAS, AUDIT LOG Y RLS
-- ============================================================================

-- 6. Columnas de moneda, céntimos enteros, soft-delete y sync en tablas personales
ALTER TABLE public.gastos_mensuales
  ADD COLUMN IF NOT EXISTS amount_cents INTEGER,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'EUR',
  ADD COLUMN IF NOT EXISTS amount_base_cents INTEGER,
  ADD COLUMN IF NOT EXISTS account_id TEXT DEFAULT 'acc_main',
  ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sync_version INTEGER DEFAULT 1,
  ADD COLUMN IF NOT EXISTS device_id TEXT;

ALTER TABLE public.ingresos_mensuales
  ADD COLUMN IF NOT EXISTS amount_cents INTEGER,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'EUR',
  ADD COLUMN IF NOT EXISTS amount_base_cents INTEGER,
  ADD COLUMN IF NOT EXISTS account_id TEXT DEFAULT 'acc_main',
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sync_version INTEGER DEFAULT 1;

-- Backfill céntimos enteros para registros existentes (sin pérdida de precisión)
UPDATE public.gastos_mensuales
  SET amount_cents = ROUND(monto * 100)::INTEGER,
      amount_base_cents = ROUND(monto * 100)::INTEGER
  WHERE amount_cents IS NULL;

UPDATE public.ingresos_mensuales
  SET amount_cents = ROUND(monto * 100)::INTEGER,
      amount_base_cents = ROUND(monto * 100)::INTEGER
  WHERE amount_cents IS NULL;

-- 7. Tabla normalizada de cuentas personales (efectivo|banco|tarjeta|ahorro|inversion)
CREATE TABLE IF NOT EXISTS public.cuentas_personales (
  id TEXT PRIMARY KEY,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('efectivo', 'banco', 'tarjeta', 'ahorro', 'inversion')),
  saldo_inicial_cents INTEGER NOT NULL DEFAULT 0,
  color TEXT DEFAULT '#4f46e5',
  icon TEXT DEFAULT 'account_balance',
  archivada BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cuentas_usuario ON public.cuentas_personales (usuario_id);

-- 8. Registro de auditoría de seguridad por usuario
CREATE TABLE IF NOT EXISTS public.audit_log (
  id TEXT PRIMARY KEY,
  usuario_id BIGINT REFERENCES public.usuarios(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  detail TEXT DEFAULT '',
  device_id TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_usuario_fecha
  ON public.audit_log (usuario_id, created_at DESC);

-- 9. Vínculo con Supabase Auth (auth.uid()) y tabla de sesiones Open Banking PSD2
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS auth_uid UUID UNIQUE,
  ADD COLUMN IF NOT EXISTS currency_default TEXT DEFAULT 'EUR',
  ADD COLUMN IF NOT EXISTS month_start_day SMALLINT DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.open_banking_sessions (
  session_id TEXT PRIMARY KEY,
  auth_uid UUID NOT NULL,
  account_uids TEXT[] NOT NULL DEFAULT '{}',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_open_banking_sessions_auth_uid
  ON public.open_banking_sessions (auth_uid);

-- ============================================================================
-- 10. ROW LEVEL SECURITY (RLS) — 100% COMPATIBLE CON SUPABASE FREE TIER
-- ============================================================================
-- IMPORTANTE PARA EL USUARIO (ejecución manual en Supabase SQL Editor):
--   1. Habilita Supabase Auth (Email/Password o Magic Link) en Authentication.
--   2. Vincula cada fila de `public.usuarios` con su `auth.users.id` en `auth_uid`.
--   3. Ejecuta este bloque en el SQL Editor para activar el aislamiento estricto.
--   4. Nunca expongas la columna `password` tras migrar a Supabase Auth.

CREATE OR REPLACE FUNCTION public.current_usuario_id()
RETURNS BIGINT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.usuarios WHERE auth_uid = auth.uid() LIMIT 1;
$$;

-- 10.1 Usuarios: cada usuario ve y actualiza solo su propio perfil (o compañeros de grupo en lectura)
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "usuarios_select_self_or_groupmate" ON public.usuarios;
CREATE POLICY "usuarios_select_self_or_groupmate" ON public.usuarios
  FOR SELECT
  USING (
    auth_uid = auth.uid()
    OR id IN (
      SELECT gu2.usuario_id
      FROM public.grupo_usuarios gu1
      JOIN public.grupo_usuarios gu2 ON gu1.grupo_id = gu2.grupo_id
      WHERE gu1.usuario_id = public.current_usuario_id()
    )
  );

DROP POLICY IF EXISTS "usuarios_update_self" ON public.usuarios;
CREATE POLICY "usuarios_update_self" ON public.usuarios
  FOR UPDATE
  USING (auth_uid = auth.uid())
  WITH CHECK (auth_uid = auth.uid());

-- 10.2 Grupos y pertenencia a grupos
ALTER TABLE public.grupos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "grupos_select_member_or_admin" ON public.grupos;
CREATE POLICY "grupos_select_member_or_admin" ON public.grupos
  FOR SELECT
  USING (
    admin_id = public.current_usuario_id()
    OR id IN (SELECT grupo_id FROM public.grupo_usuarios WHERE usuario_id = public.current_usuario_id())
  );

DROP POLICY IF EXISTS "grupos_manage_admin" ON public.grupos;
CREATE POLICY "grupos_manage_admin" ON public.grupos
  FOR ALL
  USING (admin_id = public.current_usuario_id())
  WITH CHECK (admin_id = public.current_usuario_id());

ALTER TABLE public.grupo_usuarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "grupo_usuarios_select_member" ON public.grupo_usuarios;
CREATE POLICY "grupo_usuarios_select_member" ON public.grupo_usuarios
  FOR SELECT
  USING (
    usuario_id = public.current_usuario_id()
    OR grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id())
    OR grupo_id IN (SELECT grupo_id FROM public.grupo_usuarios WHERE usuario_id = public.current_usuario_id())
  );

DROP POLICY IF EXISTS "grupo_usuarios_write_admin" ON public.grupo_usuarios;
CREATE POLICY "grupo_usuarios_write_admin" ON public.grupo_usuarios
  FOR ALL
  USING (grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id()))
  WITH CHECK (grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id()));

-- 10.3 Movimientos: personales (solo propietario) y de grupo (solo miembros / admin)
ALTER TABLE public.movimientos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "movimientos_personal_own" ON public.movimientos;
CREATE POLICY "movimientos_personal_own" ON public.movimientos
  FOR ALL
  USING (grupo_id IS NULL AND usuario_id = public.current_usuario_id())
  WITH CHECK (grupo_id IS NULL AND usuario_id = public.current_usuario_id());

DROP POLICY IF EXISTS "movimientos_grupo_select_member" ON public.movimientos;
CREATE POLICY "movimientos_grupo_select_member" ON public.movimientos
  FOR SELECT
  USING (
    grupo_id IS NOT NULL AND (
      grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id())
      OR grupo_id IN (SELECT grupo_id FROM public.grupo_usuarios WHERE usuario_id = public.current_usuario_id())
    )
  );

DROP POLICY IF EXISTS "movimientos_grupo_insert_member" ON public.movimientos;
CREATE POLICY "movimientos_grupo_insert_member" ON public.movimientos
  FOR INSERT
  WITH CHECK (
    grupo_id IS NOT NULL AND (
      grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id())
      OR (
        usuario_id = public.current_usuario_id()
        AND tipo = 'pago'
        AND estado = 'pendiente'
        AND grupo_id IN (SELECT grupo_id FROM public.grupo_usuarios WHERE usuario_id = public.current_usuario_id())
      )
    )
  );

DROP POLICY IF EXISTS "movimientos_grupo_modify_admin" ON public.movimientos;
CREATE POLICY "movimientos_grupo_modify_admin" ON public.movimientos
  FOR UPDATE
  USING (grupo_id IS NOT NULL AND grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id()))
  WITH CHECK (grupo_id IS NOT NULL AND grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id()));

DROP POLICY IF EXISTS "movimientos_grupo_delete_admin" ON public.movimientos;
CREATE POLICY "movimientos_grupo_delete_admin" ON public.movimientos
  FOR DELETE
  USING (grupo_id IS NOT NULL AND grupo_id IN (SELECT id FROM public.grupos WHERE admin_id = public.current_usuario_id()));

-- 10.4 Tablas personales dedicadas (gastos, ingresos, deudas, cuentas, auditoría, Open Banking)
ALTER TABLE public.gastos_mensuales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gastos_propios" ON public.gastos_mensuales;
CREATE POLICY "gastos_propios" ON public.gastos_mensuales
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.ingresos_mensuales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ingresos_propios" ON public.ingresos_mensuales;
CREATE POLICY "ingresos_propios" ON public.ingresos_mensuales
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.deudas_personales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deudas_propias" ON public.deudas_personales;
CREATE POLICY "deudas_propias" ON public.deudas_personales
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.cuentas_personales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cuentas_propias" ON public.cuentas_personales;
CREATE POLICY "cuentas_propias" ON public.cuentas_personales
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "audit_log_propio" ON public.audit_log;
CREATE POLICY "audit_log_propio" ON public.audit_log
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.open_banking_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "open_banking_sessions_own" ON public.open_banking_sessions;
CREATE POLICY "open_banking_sessions_own" ON public.open_banking_sessions
  FOR ALL
  USING (auth_uid = auth.uid())
  WITH CHECK (auth_uid = auth.uid());

-- 11. Módulo de Inversiones (opcional/espejo en céntimos enteros, 100% Free Tier)
CREATE TABLE IF NOT EXISTS public.inversiones_activos (
  id TEXT PRIMARY KEY,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('etf', 'remunerada', 'acciones', 'cripto', 'otro')),
  account_id TEXT DEFAULT '',
  currency TEXT DEFAULT 'EUR',
  dca_monthly_cents INTEGER NOT NULL DEFAULT 0,
  dca_day SMALLINT DEFAULT 5,
  dca_auto BOOLEAN NOT NULL DEFAULT FALSE,
  current_value_cents INTEGER,
  last_valued_at DATE,
  color TEXT DEFAULT '#1F5EFF',
  archivada BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.inversiones_aportaciones (
  id BIGSERIAL PRIMARY KEY,
  uid TEXT UNIQUE NOT NULL,
  usuario_id BIGINT NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  investment_id TEXT NOT NULL,
  from_account_id TEXT DEFAULT 'acc_main',
  kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw')),
  amount_cents INTEGER NOT NULL DEFAULT 0,
  amount_base_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'EUR',
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  nota TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inversiones_activos_usuario ON public.inversiones_activos (usuario_id);
CREATE INDEX IF NOT EXISTS idx_inversiones_aportaciones_usuario_fecha ON public.inversiones_aportaciones (usuario_id, fecha DESC);

ALTER TABLE public.inversiones_activos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "inversiones_activos_propios" ON public.inversiones_activos;
CREATE POLICY "inversiones_activos_propios" ON public.inversiones_activos
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());

ALTER TABLE public.inversiones_aportaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "inversiones_aportaciones_propias" ON public.inversiones_aportaciones;
CREATE POLICY "inversiones_aportaciones_propias" ON public.inversiones_aportaciones
  FOR ALL
  USING (usuario_id = public.current_usuario_id())
  WITH CHECK (usuario_id = public.current_usuario_id());
