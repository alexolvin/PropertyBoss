// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-16
//
// PB-58 (директива владельца 14.12): свойства объекта/зоны выводятся
// ПОЛНОСТЬЮ в боковых панелях карты (колонка/сайдбар/шторка), без
// полноэкранного закрытия карты и без «подробнее»/обрезки. Секции
// детальной карточки объекта вынесены сюда из ObjectPage (единый
// источник правды для экрана объекта и панелей карты): разметка и
// правила оформления (skipExtra/area-исключение/disposition/D9) —
// один код на два поверхных потребителя.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { getZone, type ObjectItem, type Photo } from './api'
import { formatDate, formatMoney, formatPercent, formatPricePerSqm } from './format'

// Хост ссылки на объявление (макет Этапа 2: в кнопке — домен площадки).
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null
  } catch {
    return null
  }
}

export function photoSrcOf(p: Photo): string {
  return p.card_url ?? p.list_url ?? p.original_url
}

// C51.4/PB-63: kk-нотация — коды планировки площадки (twoPlusKk,
// DISP_2_KK) переводятся в читаемый вид (2+kk); UNDEFINED — не
// показывается. Module scope: единый источник для ObjectPage/колонки/
// шторки и списка объектов зоны в панели карты (PB-63).
const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }
export function dispositionKkText(
  raw: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const v = raw.trim()
  if (!v || v === 'UNDEFINED') return ''
  // C53: каноническое значение — читаемый код проходит как есть;
  // словесные каноны переводятся; «neuvedeno» не показывается
  // (паритет C51.4: UNDEFINED — не показывается).
  if (/^[1-7]\+(kk|1)$/.test(v)) return v
  if (v === '0+kk') return t('objects.val_garsoniera')
  if (v === '6+') return t('objects.val_sixAndMore')
  if (v === 'ostatní') return t('objects.val_ostatni')
  if (v === 'atypická') return t('objects.val_atypical')
  if (v === 'neuvedeno') return ''
  const disp = /^DISP_(\d+)_([A-Z0-9]+)$/.exec(v)
  if (disp) return disp[2] === 'KK' ? `${disp[1]}+kk` : `${disp[1]}+1`
  const words = /^(\w+)Plus(Kk|One)$/.exec(v)
  if (words) {
    const n = WORD_NUM[words[1].toLowerCase()]
    if (n) return words[2] === 'Kk' ? `${n}+kk` : `${n}+1`
  }
  if (/^sixAndMore$/i.test(v)) return t('objects.val_sixAndMore')
  if (/^garsoniera$/i.test(v)) return t('objects.val_garsoniera')
  if (/^ostatni$/i.test(v)) return t('objects.val_ostatni')
  if (/^atypical$/i.test(v)) return t('objects.val_atypical')
  return v
}

// Краткая причина (в хвосте null_reason — параметры прогона).
export function reasonPrefix(r: string | null | undefined): string {
  return (r ?? '').split(':')[0].trim()
}

export interface DetailCtx {
  o: ObjectItem
  expOf: (c: string | null | undefined) => number
  displayCurrency: string
}

interface SectionProps extends DetailCtx {
  // Фото: тап открывает просмотр (ObjectPage); без колбэка —
  // статичные миниатюры (панели карты: просмотр — не обязательная
  // механика, директива требует информацию, не viewer).
  onOpenPhoto?: (i: number) => void
  // Зона в «Расположении»: ссылка на экран зоны (ObjectPage) или
  // голый текст (панели карты PB-58: полноэкранный переход закрыт).
  zoneLink?: boolean
  // Мини-карта внутри «Расположения» (ObjectPage); панели карты не
  // несут — карта уже перед глазами (PB-58).
  miniMap?: ReactNode
}

type TFunc = ReturnType<typeof useTranslation>['t']

// --- Блок «Фото» ---------------------------------------------------------
// Фид — горизонтальный, листается по одному фото (scroll-snap),
// счётчик «текущее / всего» (TZ_UI v5 U17).
export function PhotosSection({ o, onOpenPhoto }: SectionProps) {
  const { t } = useTranslation()
  const photos = o.photos ?? []
  const [feedIdx, setFeedIdx] = useState(0)
  const feedRef = useRef<HTMLDivElement>(null)
  const onFeedScroll = () => {
    const el = feedRef.current
    if (el) setFeedIdx(Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))))
  }
  if (photos.length === 0) return null
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_photos')}</h2>
      <div
        className="photo-feed flex gap-2 overflow-x-auto snap-x snap-mandatory [-webkit-overflow-scrolling:touch] pb-0.5"
        ref={feedRef}
        onScroll={onFeedScroll}
      >
        {photos.map((p, i) =>
          onOpenPhoto ? (
            <button
              type="button"
              className="photo flex-none basis-[78%] max-w-[340px] snap-start p-0 border-0 bg-border rounded-md overflow-hidden cursor-pointer"
              key={p.ord}
              onClick={() => onOpenPhoto(i)}
              aria-label={t('objects.photo_alt', { n: i + 1 })}
            >
              <img
                src={photoSrcOf(p)}
                alt=""
                loading={i < 2 ? 'eager' : 'lazy'}
                className="w-full aspect-[4/3] object-cover block"
              />
            </button>
          ) : (
            <span
              className="photo flex-none basis-[78%] max-w-[340px] snap-start bg-border rounded-md overflow-hidden"
              key={p.ord}
            >
              <img
                src={photoSrcOf(p)}
                alt={t('objects.photo_alt', { n: i + 1 })}
                loading={i < 2 ? 'eager' : 'lazy'}
                className="w-full aspect-[4/3] object-cover block"
              />
            </span>
          ),
        )}
      </div>
      <p className="photo-count mt-2 text-right text-[13px] text-muted-foreground tabular-nums">
        {t('objects.photo_count', { cur: feedIdx + 1, total: photos.length })}
      </p>
    </section>
  )
}

// --- Блок «Оценка» -------------------------------------------------------
// Число + интервал + знак достоверности (ТЗ §7.1–7.2): без интервала
// число не показываем.
export function ValuationSection({ o, expOf }: SectionProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const v = o.valuation
  const priceOf = (minor: number, currency: string | null): string =>
    formatMoney(minor, currency, expOf(currency), locale)
  const hasDeviation =
    v != null &&
    v.price_deviation != null &&
    v.interval_low_minor != null &&
    v.interval_high_minor != null
  // PB-62 (ось 1): клиентский odhad — у объекта без публикуемой оценки
  // кнопка «Spočítat odhad»: медиана цены за м² зоны (median_ppsm_minor
  // карточки зоны, robust-оценка) × площадь объекта. Результат — в этот
  // же блок «Оценка», с попометкой «odhad» (расчёт модели зоны, а не
  // published-оценка объекта). Блок бэкенд-гейта: зона без объектов с
  // площадью → median_ppsm_minor = null → результата нет.
  const [odhadMinor, setOdhadMinor] = useState<number | null>(null)
  const [odhadBusy, setOdhadBusy] = useState(false)
  // Смена объекта (React переиспользует инстанс секции) — результат
  // предыдущего расчёта не показываем.
  useEffect(() => {
    setOdhadMinor(null)
    setOdhadBusy(false)
  }, [o.id])
  const canOdhad =
    o.zone_id != null && o.area_sqm != null && o.area_sqm > 0 && o.currency != null
  const calcOdhad = () => {
    const zoneId = o.zone_id
    const area = o.area_sqm
    if (zoneId == null || area == null || area <= 0) return
    setOdhadBusy(true)
    void getZone(zoneId)
      .then((zc) => {
        const median = zc.median_ppsm_minor
        if (median != null && median > 0) setOdhadMinor(Math.round(median * area))
      })
      .finally(() => setOdhadBusy(false))
  }
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_valuation')}</h2>
      {/* C25: not_modeled — объект без уровня геокода структурно не
          моделируем; публикуемых оценок не несёт (API возвращает
          valuation=null). Честная пометка вместо «оценка недоступна». */}
      {o.not_modeled ? (
        <div className="text-lg font-bold leading-[1.15]">
          {t('objects.detail_not_modeled')}
        </div>
      ) : hasDeviation && v != null && v.price_deviation != null && v.interval_low_minor != null && v.interval_high_minor != null ? (
        <>
          <div className="text-2xl font-bold leading-[1.15] tabular-nums">
            {formatPercent(v.price_deviation, locale)}
          </div>
          <p className="dev-reason mt-1 text-[15px] text-muted-foreground">
            {t('objects.deviation_value', {
              dev: formatPercent(v.price_deviation, locale),
            })}
          </p>
          <p className="mt-2.5 text-[13px] text-muted-foreground tabular-nums">
            {t('objects.interval_line', {
              low: priceOf(v.interval_low_minor, o.currency),
              high: priceOf(v.interval_high_minor, o.currency),
            })}
            <br />
            {v.model_version && t('objects.model_version', { version: v.model_version })}
            <br />
            {t('objects.sample_line', { n: v.sample_size.toLocaleString(locale) })}
            {v.r_squared != null && (
              <>
                <br />
                {t('objects.r2_line', { r2: v.r_squared.toLocaleString(locale) })}
              </>
            )}
            <br />
            {t('objects.zone_fallback', {
              value: v.zone_fallback
                ? t('objects.zone_fallback_yes')
                : t('objects.zone_fallback_no'),
            })}
          </p>
        </>
      ) : (
        <>
          <div className="text-lg font-bold leading-[1.15]">
            {t('objects.valuation_unavailable')}
          </div>
          <p className="dev-reason mt-1 text-[15px] text-muted-foreground">
            {v == null
              ? t('objects.detail_reason_missing')
              : t(`objects.detail_reason_${reasonPrefix(v.null_reason)}`, {
                  defaultValue: v.null_reason ?? t('objects.detail_reason_unknown'),
                })}
          </p>
          {v?.model_version && (
            <p className="mt-2.5 text-[13px] text-muted-foreground">
              {t('objects.model_version', { version: v.model_version })}
              <br />
              {t('objects.zone_fallback', {
                value: v.zone_fallback
                  ? t('objects.zone_fallback_yes')
                  : t('objects.zone_fallback_no'),
              })}
            </p>
          )}
          {/* PB-62 (ось 1): «Spočítat odhad» — объект без публикуемой
              оценки; после расчёта результат в тот же блок (значение +
              попометка «odhad»), кнопка скрыта. */}
          {canOdhad &&
            (odhadMinor != null ? (
              <>
                <div className="odhad-result mt-2.5 text-2xl font-bold leading-[1.15] tabular-nums">
                  {priceOf(odhadMinor, o.currency)}
                </div>
                <p className="odhad-note mt-1 text-[15px] text-muted-foreground">
                  {t('objects.odhad_result_note')}
                </p>
              </>
            ) : (
              <button
                type="button"
                className="odhad-calc mt-2.5 min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[18px] py-2 text-sm font-medium text-foreground disabled:opacity-50"
                disabled={odhadBusy}
                onClick={calcOdhad}
              >
                {t('objects.calc_odhad')}
              </button>
            ))}
        </>
      )}
    </section>
  )
}

// --- Блок «Цена» ---------------------------------------------------------
// Цена + цена/м² + история (TZ_UI v5 U18). Цена/м² — производная:
// только когда и цена, и площадь есть.
export function PriceSection({ o, expOf, displayCurrency }: SectionProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const priceOf = (minor: number, currency: string | null): string =>
    formatMoney(minor, currency, expOf(currency), locale)
  const currentPrice =
    displayCurrency && o.price_display
      ? formatMoney(o.price_display.minor, o.price_display.currency, expOf(o.price_display.currency), locale)
      : o.price_minor != null && o.currency
        ? priceOf(o.price_minor, o.currency)
        : null
  // C51.1: цена аренды — за месяц; суффикс периода, чтобы цена не
  // врала (прецедент SheetCard/попапа пина; PB-58: рендерер цены
  // общий у панели карты и экрана объекта).
  const priceSuffix = o.deal_type === 'rent' ? `/${t('objects.per_month')}` : ''
  const perSqm = (() => {
    if (o.area_sqm == null || o.area_sqm <= 0) return null
    const sqm = t('search.sqm')
    if (displayCurrency && o.price_display) {
      return formatPricePerSqm(
        o.price_display.minor,
        o.price_display.currency,
        expOf(o.price_display.currency),
        locale,
        o.area_sqm,
        sqm,
      )
    }
    if (o.price_minor == null || !o.currency) return null
    return formatPricePerSqm(o.price_minor, o.currency, expOf(o.currency), locale, o.area_sqm, sqm)
  })()
  const hist = o.price_history ?? []
  const histRows = hist.map((p) => (
    <div className="hist-row flex justify-between text-sm text-muted-foreground" key={p.change_at}>
      <span>{formatDate(p.change_at, locale)}</span>
      <span className="text-foreground tabular-nums">{priceOf(p.price_minor, p.currency)}</span>
    </div>
  ))
  let histDelta: string | null = null
  if (hist.length >= 2) {
    const first = hist[0]
    const last = hist[hist.length - 1]
    const deltaMinor = last.price_minor - first.price_minor
    if (deltaMinor !== 0 && first.price_minor !== 0) {
      const pct = deltaMinor / first.price_minor
      const key = deltaMinor < 0 ? 'objects.price_change_down' : 'objects.price_change_up'
      histDelta = t(key, {
        delta: priceOf(Math.abs(deltaMinor), last.currency),
        // Процент — со знаком изменения (критика Этапа 5): «Снижение за
        // период: 30 000 CZK (−2,3 %)», а не «(−2,3 %)» с плюсом.
        // Цвет остаётся нейтральным: ТЗ §8 — цвет только для ценового
        // отклонения, изменение цены — другое понятие.
        pct: formatPercent(pct, locale),
      })
    }
  }
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_price')}</h2>
      <div className="price-now text-2xl font-bold tabular-nums">
        {currentPrice != null ? currentPrice + priceSuffix : t('objects.no_price')}
      </div>
      {perSqm && (
        <p className="price-sqm mt-1 text-[15px] text-muted-foreground whitespace-nowrap tabular-nums">
          {perSqm}
        </p>
      )}
      {/* D9 (журнал дефектов, ТЗ v4 §6.4.3): одна запись истории — это не
          «история», а повтор текущей цены. Блок показываем от двух записей. */}
      {hist.length >= 2 && (
        <>
          <div className="hist mt-2.5 flex flex-col gap-0.5">{histRows}</div>
          {histDelta && (
            <p className="hist-delta mt-1.5 text-sm text-muted-foreground">{histDelta}</p>
          )}
        </>
      )}
    </section>
  )
}

// --- Блок «Статус» (PB-58) ------------------------------------------------
// Статус объекта из модели (status/delisted_reason/delisted_at) и
// признак изменения цены (price_trend) — в ObjectPage не показывались
// (экран живёт по ТЗ v4 §6.4), директива PB-58 требует ВСЕХ полей
// модели в панелях карты. Блок рендерится ТОЛЬКО в панелях карты,
// поэтому лексика — чешский фикс без i18n-ключа (прецедент chrome
// карты PB-8/10: «Aktuální odhad», «Cena za m²»).
export function StatusSection({ o }: SectionProps) {
  const { i18n } = useTranslation()
  const locale = i18n.language
  const rows: Array<[string, string]> = [
    [
      'Inzerce',
      o.status === 'active'
        ? 'Aktivní'
        : `Staženo z inzerce${o.delisted_reason ? `: ${o.delisted_reason}` : ''}${
            o.delisted_at ? `, ${formatDate(o.delisted_at, locale)}` : ''
          }`,
    ],
  ]
  if (o.price_trend) {
    rows.push([
      'Trend ceny',
      o.price_trend === 'reduced' ? 'Cena snížena' : 'Cena zvýšena',
    ])
  }
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">Stav</h2>
      <dl className="grid grid-cols-[minmax(0,max-content)_1fr] gap-x-4 gap-y-1 text-[15px]">
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="m-0 text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  )
}

// --- Блок «Уход с рынка» -------------------------------------------------
export function HazardSection({ o }: SectionProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const h = o.hazard
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_hazard')}</h2>
      {h?.probability != null && h.horizon_days != null ? (
        <>
          <div className="text-lg font-bold leading-[1.15] tabular-nums">
            {formatPercent(h.probability, locale)}
          </div>
          <p className="dev-reason mt-1 text-[15px] text-muted-foreground">
            {t('objects.hazard_leave', { horizon: h.horizon_days })}
          </p>
          <p className="mt-2.5 text-[13px] text-muted-foreground">
            {h.model_version && (
              <>
                {t('objects.model_version', { version: h.model_version })}
                <br />
              </>
            )}
            {t('objects.hazard_events', { n: h.events_in_training.toLocaleString(locale) })}
          </p>
        </>
      ) : (
        <>
          <div className="text-lg font-bold leading-[1.15]">
            {t('objects.hazard_unavailable')}
          </div>
          <p className="dev-reason mt-1 text-[15px] text-muted-foreground">
            {h?.null_reason
              ? t(`objects.hazard_reason_${reasonPrefix(h.null_reason)}_full`, {
                  n: h.events_in_training,
                  min: 100,
                  horizon: h.horizon_days ?? '',
                  reason: h.model_version ?? '',
                  defaultValue: h.null_reason,
                })
              : t('objects.hazard_reason_missing')}
          </p>
          {/* Признак достоверности — и в недоступном состоянии (критика
              Этапа 5): пользователь должен понимать, от какой модели это
              «недоступно» */}
          {h?.model_version && (
            <p className="mt-2.5 text-[13px] text-muted-foreground tabular-nums">
              {t('objects.model_version', { version: h.model_version })}
              {h.horizon_days != null && (
                <>
                  <br />
                  {t('objects.hazard_horizon', { horizon: h.horizon_days })}
                </>
              )}
            </p>
          )}
        </>
      )}
    </section>
  )
}

// --- Блок «Характеристики» -----------------------------------------------
// D1 (журнал дефектов, ТЗ v4 §6.4.5, §8.3): отсутствующие атрибуты —
// ОДНОЙ строкой «Не указано: …», а не «нет данных» на каждой строке.
// C51.4: показываются только пользовательские атрибуты — метки из
// label_ru (attr_* в i18n) и человекочитаемые значения; технические
// ключи (ID, внутренние коды площадки, служебные пометки) и
// «протёкшие» i18n-ключи отфильтрованы.
function buildAttrRows(
  o: ObjectItem,
  locale: string,
  t: TFunc,
): Array<[string, string]> {
  const extraAttrs = { ...(o.attributes ?? {}), ...(o.attributes_unmapped ?? {}) }

  // C51.5: площадь — ОДНА на объект (взаимное исключение
  // area_sqm/total_area/usable_area). Приоритет: area_sqm → total_area →
  // usable_area; источник показан первой строкой — остальные не
  // дублируются и не противоречат друг другу.
  const areaNum = (v: unknown): number | null => {
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const areaVal =
    areaNum(o.area_sqm) ??
    areaNum(extraAttrs.area_sqm) ??
    areaNum(extraAttrs.total_area) ??
    areaNum(extraAttrs.usable_area)
  // Остальные площади не показываются при любой показанной площади;
  // если площади нет ни одной — и скрывать нечего.
  const areaSource = new Set(['total_area', 'usable_area'])

  const attrPresent: Array<[string, string]> = []
  if (areaVal != null)
    attrPresent.push([t('objects.attr_area'), `${areaVal.toLocaleString(locale)} ${t('search.sqm')}`])
  if (o.rooms != null) attrPresent.push([t('objects.attr_rooms'), t('objects.rooms_n', { count: o.rooms })])
  if (o.property_type)
    attrPresent.push([
      t('objects.attr_type'),
      t(`objects.type_${o.property_type}`, { defaultValue: o.property_type }),
    ])
  const skipExtra = new Set([
    'area_sqm',
    'rooms',
    'seller_type',
    'offer_type',
    // Технические ключи (C51.4): идентификаторы, внутренние коды
    // площадки и служебные пометки — не характеристики объекта.
    'realingo_category',
    'subcategory_id',
    'ruian_id',
    'deal_type',
    'charges',
    'geo_confidence',
    'source_platform_url',
    'price_placeholder',
    'unsupported_currency',
    'plot_area_sqm',
  ])
  // У protection в _label «протёк» i18n-ключ площадки — значение берём
  // из сырого кода и переводим через val_* (C51.4).
  const noLabel = new Set(['protection'])
  const pushExtra = (k: string, asSqm = false) => {
    const v = extraAttrs[k]
    if (v == null || v === '' || skipExtra.has(k) || areaSource.has(k)) return
    if (k === 'floor' && Number(v) === 0) return
    const lbl = extraAttrs[k + '_label']
    const shown = !noLabel.has(k) && lbl != null && lbl !== '' ? lbl : v
    const snake = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)
    const label = t(`objects.attr_${k}`, {
      defaultValue: t(`objects.attr_${snake}`, { defaultValue: k }),
    })
    let text: string
    if (asSqm && typeof v === 'number') {
      text = `${v.toLocaleString(locale)} ${t('search.sqm')}`
    } else {
      text = fmtExtra(shown)
    }
    if (!text) return
    attrPresent.push([label, text])
    skipExtra.add(k)
  }
  const fmtExtra = (v: unknown): string => {
    if (typeof v === 'boolean') return v ? t('objects.yes') : t('objects.no')
    if (Array.isArray(v)) return v.map((x) => fmtExtra(x)).join(', ')
    if (typeof v === 'string') {
      const low = v.trim().toLowerCase()
      // «Протёкший» i18n-ключ площадки («offer.parameter.…») — не значение.
      if (/^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9_]+)+$/.test(v)) return ''
      if (low === 'ne' || low === 'no' || low === 'false') return t('objects.no')
      if (low === 'ano' || low === 'yes' || low === 'true') return t('objects.yes')
      const mapped = t(`objects.val_${v}`, { defaultValue: '' })
      if (mapped) return mapped
    }
    return String(v)
  }
  // Участок, вода, отопление — сразу после площади/комнат: иначе тонут
  // в хвосте unmapped и визуально «не указаны».
  pushExtra('plot_area', true)
  pushExtra('water')
  pushExtra('heating')
  pushExtra('gully')
  pushExtra('energy_class')
  pushExtra('condition')
  pushExtra('building_material')
  pushExtra('floors')
  for (const [k, v] of Object.entries(extraAttrs)) {
    if (skipExtra.has(k) || v == null || v === '' || k.endsWith('_label') || areaSource.has(k)) continue
    if (k === 'floor' && Number(v) === 0) continue
    const lbl = extraAttrs[k + '_label']
    const shown = !noLabel.has(k) && lbl != null && lbl !== '' ? lbl : v
    const snake = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)
    const label = t(`objects.attr_${k}`, {
      defaultValue: t(`objects.attr_${snake}`, { defaultValue: k }),
    })
    const text = k === 'disposition' ? dispositionKkText(String(shown), t) : fmtExtra(shown)
    if (!text) continue
    attrPresent.push([label, text])
  }
  return attrPresent
}

// C51.5: «площадь не указана» — только если нет НИ ОДНОЙ из трёх.
function buildAttrMissing(o: ObjectItem, t: TFunc): string[] {
  const extraAttrs = { ...(o.attributes ?? {}), ...(o.attributes_unmapped ?? {}) }
  const areaNum = (v: unknown): number | null => {
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const areaVal =
    areaNum(o.area_sqm) ??
    areaNum(extraAttrs.area_sqm) ??
    areaNum(extraAttrs.total_area) ??
    areaNum(extraAttrs.usable_area)
  return [
    areaVal == null && t('objects.attr_area'),
    o.rooms == null && t('objects.attr_rooms'),
    !o.property_type && t('objects.attr_type'),
  ].filter((x): x is string => typeof x === 'string')
}

export function AttrsSection({ o }: SectionProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const attrPresent = buildAttrRows(o, locale, t)
  const attrMissing = buildAttrMissing(o, t)
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_attrs')}</h2>
      {attrPresent.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,max-content)_1fr] gap-x-4 gap-y-1 text-[15px]">
          {attrPresent.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {attrMissing.length > 0 && (
        <p className="not-specified m-0 text-[15px] text-muted-foreground">
          {t('objects.not_specified', { attrs: attrMissing.join(', ') })}
        </p>
      )}
    </section>
  )
}

// --- Блок «Описание» -----------------------------------------------------
export function DescriptionSection({ o }: SectionProps) {
  const { t } = useTranslation()
  if (!o.description_original) return null
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_description')}</h2>
      <p className="desc" style={{ whiteSpace: 'pre-wrap' }}>
        {o.description_original}
      </p>
    </section>
  )
}

// --- Блок «Расположение» -------------------------------------------------
export function LocationSection({ o, zoneLink, miniMap }: SectionProps) {
  const { t } = useTranslation()
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_location')}</h2>
      <dl className="grid grid-cols-[minmax(0,max-content)_1fr] gap-x-4 gap-y-1 text-[15px]">
        <dt className="text-muted-foreground">{t('objects.zone')}</dt>
        <dd className="m-0 text-right font-medium [overflow-wrap:anywhere]">
          {o.zone_id && zoneLink ? (
            <a className="inline-flex items-center min-h-touch" href={`#/zones/${o.zone_id}`}>
              {o.zone_name ?? t('objects.zone_unknown')}
            </a>
          ) : (
            (o.zone_name ?? t('objects.zone_unknown'))
          )}
        </dd>
      </dl>
      {miniMap}
    </section>
  )
}

// --- Блок «Продавец» (TZ_UI v5 U18, ТЗ v4 §6.4.7) ------------------------
export function SellerSection({ o }: SectionProps) {
  const { t } = useTranslation()
  const sellerTypeText = o.seller_type
    ? t(`objects.seller_${o.seller_type}`, { defaultValue: o.seller_type })
    : null
  const sellerNameText =
    o.seller_name && (o.seller_type === 'agency' || o.seller_type == null) ? o.seller_name : null
  const sellerTextFull =
    sellerTypeText && sellerNameText
      ? `${sellerTypeText}, ${sellerNameText}`
      : (sellerTypeText ?? sellerNameText ?? null)
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_seller')}</h2>
      {sellerTextFull ? (
        <p className="m-0 text-base [overflow-wrap:anywhere]">{sellerTextFull}</p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('objects.seller_unknown')}</p>
      )}
    </section>
  )
}

// --- Блок «Объявление на площадке» ---------------------------------------
export function ListingsSection({ o }: SectionProps) {
  const { t } = useTranslation()
  const listings = o.listings ?? []
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_listing')}</h2>
      {listings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('objects.listing_none')}</p>
      ) : (
        listings.map((l) =>
          l.source_url ? (
            <a
              key={`${l.source_id}:${l.external_id}`}
              className="link-btn block w-full text-left text-base text-foreground no-underline bg-card border border-border rounded-[10px] px-4 py-3 min-h-touch touch-manipulation"
              href={l.source_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('objects.listing_open')}
              <span className="dom block text-[13px] text-muted-foreground mt-0.5">
                {hostOf(l.source_url) ?? l.source_name}
              </span>
            </a>
          ) : (
            <div
              key={`${l.source_id}:${l.external_id}`}
              className="link-btn block w-full text-left text-base text-foreground bg-card border border-border rounded-[10px] px-4 py-3 min-h-touch touch-manipulation"
              aria-disabled="true"
            >
              {l.source_name} — {l.external_id}
            </div>
          ),
        )
      )}
    </section>
  )
}

// --- Блок «Служебные сведения» -------------------------------------------
export function ServiceSection({ o }: SectionProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const firstListing = o.listings?.[0]
  return (
    <section className="block border-b border-border py-4 last:border-b-0">
      <h2 className="text-[15px] font-semibold mb-2">{t('objects.detail_service')}</h2>
      <details className="service">
        {/* Summary — действие («Показать…»), а не повтор заголовка блока
            (критика Этапа 5) */}
        <summary>{t('objects.service_show')}</summary>
        <dl className="grid grid-cols-[minmax(0,max-content)_1fr] gap-x-4 gap-y-1 text-[15px]">
          <dt className="text-muted-foreground">{t('objects.svc_id')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">{o.id}</dd>
          <dt className="text-muted-foreground">{t('objects.svc_ext_id')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">
            {firstListing?.external_id ?? '—'}
          </dd>
          <dt className="text-muted-foreground">{t('objects.svc_first_seen')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">
            {formatDate(o.first_seen_at, locale)}
          </dd>
          <dt className="text-muted-foreground">{t('objects.svc_last_seen')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">
            {formatDate(o.last_seen_at, locale)}
          </dd>
          <dt className="text-muted-foreground">{t('objects.svc_source')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere]">
            {firstListing?.source_name ?? '—'}
          </dd>
          <dt className="text-muted-foreground">{t('objects.svc_currency')}</dt>
          <dd className="m-0 text-right font-medium [overflow-wrap:anywhere]">
            {o.currency ?? '—'}
          </dd>
        </dl>
      </details>
    </section>
  )
}

// Порядок блоков — ТЗ v4 §6.4: фото, оценка, цена (+ цена/м²), уход с
// рынка, характеристики, расположение, продавец, объявление, служебные
// сведения. PB-58: с флагом withStatus — статус объекта между ценой и
// hazard (полнота модели в панелях карты); ObjectPage порядок не меняет.
export function ObjectDetailSections({
  ctx,
  withStatus = false,
  zoneLink = true,
  onOpenPhoto,
  miniMap,
}: {
  ctx: DetailCtx
  withStatus?: boolean
  zoneLink?: boolean
  onOpenPhoto?: (i: number) => void
  miniMap?: ReactNode
}): ReactNode {
  const sec = { ...ctx, onOpenPhoto, zoneLink, miniMap }
  return (
    <>
      <PhotosSection {...sec} />
      <ValuationSection {...sec} />
      <PriceSection {...sec} />
      {withStatus && <StatusSection {...sec} />}
      <HazardSection {...sec} />
      <AttrsSection {...sec} />
      <DescriptionSection {...sec} />
      <LocationSection {...sec} />
      <SellerSection {...sec} />
      <ListingsSection {...sec} />
      <ServiceSection {...sec} />
    </>
  )
}