// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

// Package version — единая версия приложения (D-M-12): схема
// <год>.<мажор>.<минор>, обновляется перед каждым релизом.
package version

// Version — версия PropertyBoss. Схема: <год>.<мажор>.<минор>
// (мажор — крупная переработка/несовместимости, минор — функции
// и исправления). Источник истины для /api/meta.app_version и
// диалога «О программе» в UI.
const Version = "2026.1.0"
