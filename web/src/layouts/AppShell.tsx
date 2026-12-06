// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

interface Props {
  // Раздел для подсветки вкладки: экран объекта относится к «Объектам»,
  // экран децилей — к «Моделям», экран зоны — к «Карте» (App решает).
  section: 'map' | 'list' | 'models' | 'settings'
  // Карта на всю ширину (main без ограничения колонки) — класс map-main.
  mapMode?: boolean
  children: ReactNode
}

// Каркас экранов (DESIGN.md §5): main + нижняя панель разделов.
// Панель — текст без иконок (макет Этапа 2, §8); классы .tabbar/.active
// — инвариант тестов §10, менять имена нельзя.
export default function AppShell({ section, mapMode, children }: Props) {
  const { t } = useTranslation()
  const tabs = [
    { key: 'map', href: '#/', label: t('map.tab') },
    { key: 'list', href: '#/list', label: t('app.tab_objects') },
    { key: 'models', href: '#/models', label: t('app.tab_models') },
    { key: 'settings', href: '#/settings', label: t('app.tab_settings') },
  ] as const

  return (
    <>
      <main id="main" className={mapMode ? 'map-main' : undefined}>
        {children}
      </main>
      <nav className="tabbar" aria-label={t('app.title')}>
        {tabs.map((tab) => (
          <a
            key={tab.key}
            href={tab.href}
            className={section === tab.key ? 'active' : ''}
            aria-current={section === tab.key ? 'page' : undefined}
          >
            {tab.label}
          </a>
        ))}
      </nav>
    </>
  )
}