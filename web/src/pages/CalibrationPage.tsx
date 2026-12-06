// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { listModels, type ModelsInfo } from '../api'

interface Props {
  country: string
  dealType: string
}

// Отдельный экран числовых значений децилей калибровочной кривой
// (TZ_UI v3 §6.5: «давать числовые значения на отдельном экране, а не в
// раскрывающемся элементе под ней»). Кривая как изображение — в разделе
// «Модели»; здесь — таблица десяти децилей.
export default function CalibrationPage({ country, dealType }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<ModelsInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listModels()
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
  }, [])

  if (error)
    return (
      <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
        {t('common.error', { message: error })}
      </div>
    )
  if (!data) return <div>{t('common.loading')}</div>

  const pair = data.pairs.find((p) => p.country === country && p.deal_type === dealType)
  const liq = pair?.liquidity
  const calib = liq?.calibration

  return (
    <>
      <header className="pt-4 pb-1">
        {/* Явный выход на раздел: drill-down, а не самостоятельный экран
            (критика Этапа 5: «не было как вернуться») */}
        <a
          className="back-link inline-flex items-center min-h-touch text-[15px] font-semibold text-foreground underline underline-offset-3 mb-1 touch-manipulation"
          href="#/models"
        >
          {t('models.back_to_models')}
        </a>
        <h1 className="text-lg font-semibold">
          {t(`countries.${country}`, { defaultValue: country })} —{' '}
          {t(`search.deal_${dealType}`, { defaultValue: dealType })}
        </h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-[34ch]">{t('models.calib_values_title')}</p>
      </header>

      <section className="py-4 border-b border-border last:border-b-0">
        <div className="calib-card bg-card border border-border rounded-[10px] p-4">
        {liq && (
          <p className="text-[15px] text-muted-foreground">
            {t('objects.model_version', { version: liq.model_version })} —{' '}
            {t('models.calib_values_horizon', { horizon: liq.horizon_days })}
          </p>
        )}
        {calib && calib.length > 0 ? (
          <dl className="block mt-2 text-[15px]">
            {calib.map((p) => (
              <div className="flex justify-between gap-4 py-2 border-b border-border last:border-b-0 text-sm" key={p.decile}>
                <dt className="text-muted-foreground">{t('models.decile', { decile: p.decile })}</dt>
                <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{t('models.decile_row', {
                  p: p.predicted.toFixed(3),
                  a: p.actual.toFixed(3),
                  n: p.n,
                })}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-[15px] text-muted-foreground">{t('models.calib_values_absent')}</p>
        )}
        </div>
      </section>
    </>
  )
}
