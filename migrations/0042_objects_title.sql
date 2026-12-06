-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- Название объявления (заголовок площадки), отдельно от адреса.
ALTER TABLE objects ADD COLUMN IF NOT EXISTS title TEXT;
COMMENT ON COLUMN objects.title IS 'Заголовок объявления на площадке (не адрес).';
