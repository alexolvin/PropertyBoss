// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { listZones, type Meta, type ZonesPage } from '../api'
import { LOCALES, setLocale, type Locale } from '../i18n'
import SearchConfigs from '../blocks/SearchConfigs'
import Dialog from '../blocks/Dialog'
import { cn } from '../lib/utils'

// ISO (UTC) → "2026-09-10 01:36 UTC": время сборки — факт сборки,
// показываем без пересчёта в локаль зрителя (иначе время врёт).
function buildTime(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ') + ' UTC'
}

interface Props {
  meta: Meta
  displayCurrency: string
  onDisplayCurrency: (c: string) => void
}

// Поиск по зонам (TZ_UI v3 §6.6): ввод с паузой, выдача до 20,
// без страниц. Запрос не уходит, пока запрос короче двух символов.
const MIN_QUERY = 2
const DEBOUNCE_MS = 300

export default function SettingsPage({ meta, displayCurrency, onDisplayCurrency }: Props) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const [zones, setZones] = useState<ZonesPage | null>(null)
  const [searching, setSearching] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)

  const trimmed = query.trim()
  const active = trimmed.length >= MIN_QUERY

  useEffect(() => {
    if (!active) {
      setZones(null)
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(() => {
      listZones({ q: trimmed })
        .then((d) => {
          if (!cancelled) {
            setZones(d)
            setSearching(false)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setZones(null)
            setSearching(false)
          }
        })
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmed, active])

  // Валюты рынка по всем странам (примечание под селектом).
  const marketCurrencies = [...new Set(Object.values(meta.market_currencies))].join(', ')

  return (
    <>
      <header className="pt-4 pb-1">
        <h1 className="text-lg font-semibold">{t('settings.title')}</h1>
      </header>

      <section className="settings-block py-4 border-b border-border last:border-b-0">
        <h2 className="text-[15px] font-semibold mb-3">{t('settings.search_configs')}</h2>
        <SearchConfigs meta={meta} />
      </section>

      <section className="settings-block py-4 border-b border-border last:border-b-0">
        <h2 className="text-[15px] font-semibold mb-3">{t('settings.zone_search')}</h2>
        {/* TZ_UI v5 U23: поиск — со спиннером в поле (aria-busy),
            не строкой «Загрузка…» под полем */}
        <div
          className={cn('zone-search relative', active && searching && 'busy')}
          aria-busy={active && searching || undefined}
        >
          <input
            type="search"
            value={query}
            placeholder={t('settings.zone_search_ph')}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('settings.zone_search')}
            className="w-full pr-[2.75rem]"
          />
        </div>
        {active && !searching && zones && (
          <>
            <p className="text-sm text-muted-foreground tabular-nums">
              {t('settings.zone_search_found', { count: zones.zones.length })}
            </p>
            {zones.zones.length === 0 && <p className="text-sm text-muted-foreground">{t('settings.zone_search_none')}</p>}
            {zones.zones.map((z) => (
              <div className="zone-result py-2.5 border-b border-border last:border-b-0" key={z.id}>
                <div className="text-[15px] font-semibold [overflow-wrap:anywhere]">{z.name}</div>
                <div className="text-[13px] text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">
                  {t(`zones.level_${z.level}`, { defaultValue: z.level })}
                  {z.parent_name && (
                    <div>
                      {t('zones.parent')}: {z.parent_name}
                    </div>
                  )}
                  {z.external_code && (
                    <div>
                      {t('zones.code')}: {z.external_code}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </section>

      {/* Язык и валюта отображения — один блок «Оформление» (критика
          Этапа 5: две «главные» секции мелкой настройки не создают иерархии) */}
      <section className="settings-block py-4 border-b border-border last:border-b-0">
        <h2 className="text-[15px] font-semibold mb-3">{t('settings.appearance')}</h2>
        <div className="mb-3">
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            {t('settings.language')}
            <select
              value={i18n.language}
              onChange={(e) => setLocale(e.target.value as Locale)}
              aria-label={t('settings.language')}
            >
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mb-3">
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            {t('settings.display_currency')}
            <select
              value={displayCurrency}
              onChange={(e) => onDisplayCurrency(e.target.value)}
              aria-label={t('settings.display_currency')}
            >
              <option value="">{t('settings.market_only')}</option>
              {meta.currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </label>
        </div>
        {displayCurrency === '' && marketCurrencies && (
          <p className="text-sm text-muted-foreground">
            {t('settings.market_currency_note', { currency: marketCurrencies })}
          </p>
        )}
      </section>

      {/* Раздача (TZ UI v5 U02): «что я сейчас смотрю» — хэш коммита и
          время сборки из бандла; сверка с версией на сервере —
          рассхождение видно без обращения к файловой системе. */}
      <section className="settings-block py-4 border-b border-border last:border-b-0">
        <h2 className="text-[15px] font-semibold mb-3">{t('settings.distribution_title')}</h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t('settings.build_line', {
            commit: __PB_BUILD__.commit,
            time: buildTime(__PB_BUILD__.builtAt),
          })}
        </p>
        {meta.ui_build && meta.ui_build.commit !== __PB_BUILD__.commit && (
          <p className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
            {t('settings.build_mismatch', {
              bundle: __PB_BUILD__.commit,
              server: meta.ui_build.commit,
            })}
          </p>
        )}
        {/* D-M-12: «О программе» — версия из /api/meta.app_version
            (источник истины — internal/version.Version на сервере) */}
        <button
          className="min-h-touch mt-3 cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
          onClick={() => setAboutOpen(true)}
        >
          {t('settings.about_button')}
        </button>
      </section>

      {aboutOpen && (
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setAboutOpen(false)} />
      )}
      <Dialog
        open={aboutOpen}
        label={t('settings.about_button')}
        onClose={() => setAboutOpen(false)}
        className="fixed top-1/2 left-1/2 z-[51] w-[calc(100%-2rem)] max-w-[26rem] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-border bg-card p-4"
      >
        {/* Преамбула стандарта публикации: версия — в заголовке диалога,
            формат «<название> <версия> by Alex Olvin (alex.olvin@gmail.com)»
            в обоих локалях (email — публичный контакт проекта). */}
        <h2 className="m-0 text-[15px] font-semibold [overflow-wrap:anywhere]">
          {t('settings.about_line', { version: meta.app_version ?? '' })}
        </h2>
        <button
          className="min-h-touch mt-3 cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
          onClick={() => setAboutOpen(false)}
        >
          {t('common.close')}
        </button>
      </Dialog>
    </>
  )
}
