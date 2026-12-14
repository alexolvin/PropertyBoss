// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getZone, type Meta, type ZoneCard } from '../api'
import { formatMoney, formatPercent } from '../format'

interface Props {
  id: number
  meta: Meta
}

export default function ZonePage({ id, meta }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const [data, setData] = useState<ZoneCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const exp = (c: string | null) => meta.currencies.find((x) => x.code === c)?.exponent ?? 2

  useEffect(() => {
    let cancelled = false
    getZone(id)
      .then((d) => {
        if (!cancelled) {
          setData(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(String(e))
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (error)
    return (
      <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
        {t('common.error', { message: error })}
      </div>
    )
  if (!data) return <div>{t('common.loading')}</div>

  const z = data.zone
  const cur = data.currency
  const money = (n: number | null) =>
    n != null && cur ? formatMoney(n, cur, exp(cur), locale) : t('map.no_value')
  const enough = data.n_objects >= data.zone_color_min_n

  return (
    <article className="zone-card pt-3">
      <header className="pt-4 pb-1">
        <p className="text-sm text-muted-foreground mt-1 max-w-[34ch]">
          <a href="#/">{t('map.tab')}</a>
        </p>
        <h1 className="text-lg font-semibold">
          {t('zones.district', { name: z.name })}
        </h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-[34ch]">
          {t(`zones.level_${z.level}`, { defaultValue: z.level })}
          {z.parent_name ? ` · ${z.parent_name}` : ''}
          {` · ${z.source}`}
        </p>
      </header>
      <dl className="grid grid-cols-[minmax(0,max-content)_1fr] gap-x-4 gap-y-1 text-[15px]">
        <dt className="text-muted-foreground">{t('zones.n_objects')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{data.n_objects.toLocaleString(locale)}</dd>
        <dt className="text-muted-foreground">{t('zones.median')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{money(data.median_price_minor)}</dd>
        <dt className="text-muted-foreground">{t('zones.avg')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{money(data.avg_price_minor)}</dd>
        <dt className="text-muted-foreground">{t('zones.ppsm')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">
          {data.avg_ppsm_minor != null && cur
            ? `${formatMoney(data.avg_ppsm_minor, cur, exp(cur), locale)} / ${t('search.sqm')}`
            : t('map.no_value')}
        </dd>
        <dt className="text-muted-foreground">{t('zones.trend')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere]">
          {/* PB-52: trend_n — human-форма по локали (n_objects и цены в этом
              же dl уже через toLocaleString); ключ zones.trend_down без
              плюрализации — i18n только за слово. */}
          {data.trend_down_share != null
            ? t('zones.trend_down', { pct: formatPercent(data.trend_down_share, locale), n: data.trend_n.toLocaleString(locale) })
            : t(`zones.trend_${data.trend_reason ?? 'missing'}`)}
        </dd>
      </dl>
      {!enough && (
        <p className="dev-reason text-[15px] text-muted-foreground mt-1">{t('zones.insufficient', { n: data.zone_color_min_n, have: data.n_objects })}</p>
      )}
    </article>
  )
}
