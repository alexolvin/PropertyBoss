// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'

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
      <nav
        className="tabbar fixed inset-x-0 bottom-0 z-30 flex bg-background border-t border-border pb-[env(safe-area-inset-bottom)]"
        aria-label={t('app.title')}
      >
        {tabs.map((tab) => (
          <a
            key={tab.key}
            href={tab.href}
            // C52: клик по активной вкладке не переход — ссылка вела бы
            // на «чистый» маршрут и стирала фильтры/сортировку из URL.
            onClick={(e) => {
              if (section === tab.key) e.preventDefault()
            }}
            className={cn(
              'flex-1 flex items-center justify-center min-h-touch py-2 text-[13px] text-muted-foreground no-underline border-t-2 border-transparent -mt-px touch-manipulation',
              section === tab.key &&
                'active text-foreground font-semibold border-t-foreground',
            )}
            aria-current={section === tab.key ? 'page' : undefined}
          >
            {tab.label}
          </a>
        ))}
      </nav>
    </>
  )
}