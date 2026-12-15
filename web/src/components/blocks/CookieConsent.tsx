// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-61 ось 2: cookie-consent — дискретный баннер первого визита
// (флаг в localStorage, 'pb.cookieConsent'; dismiss — любая из кнопок —
// пишет флаг, баннер больше не показывается, включая reload).
// Тексты cs/en/ru: язык — из pb.locale; при его отсутствии (первый
// визит) — cs (основной язык сайта, map-chrome тоже cs). Позиция —
// fixed снизу: над tabbar, когда он виден (не-карта), и у нижней
// кромки на карте; хром-кластер и KPI-pill (верх экрана) не перекрывает.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'

interface Props {
  // Панель разделов видна (не-map экраны) — баннер поднимается над ней
  // (tabbar ~45px + зазор); на карте tabbar — плавающий оверлей opt-in,
  // баннер стоит у нижней кромки.
  aboveTabbar?: boolean
}

const FLAG = 'pb.cookieConsent'

export default function CookieConsent({ aboveTabbar = false }: Props) {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(() => localStorage.getItem(FLAG) === null)
  if (!visible) return null
  const saved = localStorage.getItem('pb.locale')
  const lang = saved === 'ru' || saved === 'en' ? saved : 'cs'
  const dismiss = (value: string) => {
    localStorage.setItem(FLAG, value)
    setVisible(false)
  }
  return (
    <div
      lang={lang}
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3',
        aboveTabbar
          ? 'pb-[calc(62px+env(safe-area-inset-bottom))]'
          : 'pb-[calc(8px+env(safe-area-inset-bottom))]',
      )}
    >
      <div
        role="region"
        aria-label={t('consent.label', { lng: lang })}
        className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-xl border border-border bg-card px-4 py-2 shadow-[0_4px_14px_rgba(0,0,0,0.12)]"
      >
        <p className="min-w-0 flex-1 text-sm leading-snug text-muted-foreground">
          {t('consent.text', { lng: lang })}
        </p>
        <Button size="sm" className="shrink-0 max-sm:h-11" onClick={() => dismiss('accepted')}>
          {t('consent.accept', { lng: lang })}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 max-sm:h-11"
          onClick={() => dismiss('necessary')}
        >
          {t('consent.decline', { lng: lang })}
        </Button>
      </div>
    </div>
  )
}