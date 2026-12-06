// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import type { DevClass } from './api'

export const DEV_SIGN: Record<DevClass, string> = {
  far_below: '▼▼',
  below: '▼',
  near: '●',
  above: '▲',
  far_above: '▲▲',
  none: '○',
}
