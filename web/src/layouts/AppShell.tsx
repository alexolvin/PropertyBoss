// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'
import CookieConsent from '../components/blocks/CookieConsent'

interface Props {
  // Раздел для подсветки вкладки: экран объекта относится к «Объектам»,
  // экран децилей — к «Моделям», экран зоны — к «Карте» (App решает).
  section: 'map' | 'list' | 'models' | 'settings'
  // Карта на всю ширину (main без ограничения колонки) — класс map-main.
  mapMode?: boolean
  // PB-46 (решение владельца 13.12): экран объекта на desktop — широкая
  // колонка (main.object-main: 60rem; две колонки блоков — на xl).
  // PB-47 (решение владельца 13.12): широкий режим также у слоёв
  // список/модели/настройки (только колонка, без .object-cols).
  wideMode?: boolean
  // PB-9 (пункт 2): панель разделов скрыта ( Valuo вкладок не имеет).
  // App включает её обратно чекбоксом в поповере «Слои» на карте; в
  // остальных разделах панель рендерится всегда — навигация сохранена.
  hideTabbar?: boolean
  children: ReactNode
}

// Каркас экранов (DESIGN.md §5): main + нижняя панель разделов.
// Панель — текст без иконок (макет Этапа 2, §8); классы .tabbar/.active
// — инвариант тестов §10, менять имена нельзя.
export default function AppShell({ section, mapMode, wideMode, hideTabbar, children }: Props) {
  const { t } = useTranslation()
  const tabs = [
    { key: 'map', href: '#/', label: t('map.tab') },
    { key: 'list', href: '#/list', label: t('app.tab_objects') },
    { key: 'models', href: '#/models', label: t('app.tab_models') },
    { key: 'settings', href: '#/settings', label: t('app.tab_settings') },
  ] as const

  return (
    <>
      <main
        id="main"
        className={cn(mapMode && 'map-main', wideMode && 'object-main')}
      >
        {children}
      </main>
      {/* PB-6 (пункт 2): в mapMode панель — плавающий полупрозрачный
          оверлей (карта видна сквозь неё), не непрозрачная полоса: навигация
          сохранена полностью, классы .tabbar/.active — инвариант тестов.
          В остальных разделах — прежняя фиксированная полоса.
          PB-9 (пункт 2): на карте панель opt-in (hideTabbar — App включает
          её чекбоксом «Панель разделов» в поповере «Слои»); вне карты
          панель видна всегда, классы и разметка не менялись. */}
      {!hideTabbar && (
        <nav
          className={cn(
            'tabbar fixed inset-x-0 bottom-0 z-30 flex bg-background border-t border-border pb-[env(safe-area-inset-bottom)]',
            mapMode &&
              'inset-x-2 bottom-[calc(8px+env(safe-area-inset-bottom))] rounded-2xl border border-border border-t-0 bg-card/85 backdrop-blur-md shadow-[0_4px_18px_rgba(0,0,0,0.14)] pb-0',
          )}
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
                // В плавающей панели верхняя черта активной вкладки заменена
                // фоновой «пилюлей» (border-t-0 гасит черту прежнего стиля).
                mapMode && 'border-t-0 mt-0 rounded-xl',
                section === tab.key &&
                  'active text-foreground font-semibold border-t-foreground',
                mapMode && section === tab.key && 'bg-foreground/10',
              )}
              aria-current={section === tab.key ? 'page' : undefined}
            >
              {tab.label}
            </a>
          ))}
        </nav>
      )}
      {/* PB-61 ось 2: cookie-consent — дискретный баннер первого визита
          (флаг в localStorage). Поднимается над tabbar на не-map экранах;
          на карте (tabbar opt-in/скрыт) — у нижней кромки. */}
      <CookieConsent aboveTabbar={!hideTabbar} />
    </>
  )
}