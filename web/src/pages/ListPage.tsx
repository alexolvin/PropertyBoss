// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  lastServerTime,
  listObjects,
  type Meta,
  type ObjectItem,
  type ObjectsPage,
} from '../api'
import { formatMoney, formatPercent, formatPricePerSqm } from '../format'
import Dialog from '../blocks/Dialog'
import Pager from '../blocks/Pager'
import { cn } from '../lib/utils'

interface Props {
  meta: Meta
  displayCurrency: string
}

const PER_PAGE = 20

export default function ListPage({ meta, displayCurrency }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language

  // Применённые фильтры (список) и черновик в листе — отдельно:
  // список меняется только по «Применить» (макет Этапа 2).
  // C51.8: дефолт списка — активные объекты Чехии (без фильтра список
  // показывает всё, включая снятое с рынка; владелец хочет рабочее
  // состояние по умолчанию).
  const [country, setCountry] = useState('CZ')
  const [status, setStatus] = useState('active')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ObjectsPage | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  // TZ UI v5 U09: скелетон — только если запрос длится > 300 мс
  // (быстрый ответ не мигает скелетоном).
  const [loading, setLoading] = useState(true)
  const [slow, setSlow] = useState(false)
  // TZ UI v5 U10: метка «данные на HH:MM» — время ответа сервера;
  // меняется только после успешного ответа.
  const [dataAt, setDataAt] = useState<Date | null>(null)
  const [reload, setReload] = useState(0)
  // C51.7: битая ссылка на обложку — fallback на единственный нейтральный
  // плейсхолдер вместо «сломанного изображения» браузера.
  const [brokenCovers, setBrokenCovers] = useState<Set<number>>(new Set())

  const [sheetOpen, setSheetOpen] = useState(false)
  const [draftCountry, setDraftCountry] = useState('CZ')
  const [draftStatus, setDraftStatus] = useState('active')
  const [draftTotal, setDraftTotal] = useState<number | null>(null)

  const load = () =>
    listObjects({
      country: country || undefined,
      status: status || undefined,
      page,
      per_page: PER_PAGE,
      display_currency: displayCurrency || undefined,
    })

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setSlow(false)
    const timer = setTimeout(() => {
      if (!cancelled) setSlow(true)
    }, 300)
    load()
      .then((d) => {
        if (cancelled) return
        setData(d)
        setError(null)
        setDataAt(lastServerTime())
      })
      .catch((e) => {
        if (cancelled) return
        setError(e instanceof ApiError ? e : new ApiError('network', String(e)))
      })
      .finally(() => {
        if (cancelled) return
        setLoading(false)
        setSlow(false)
      })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, status, page, displayCurrency, reload])

  // Живой счётчик в листе фильтров: по черновику, один запрос на изменение;
  // total берётся из ответа (U29: подход per_page=1 упразднён — поле есть в
  // каждом ответе списка).
  useEffect(() => {
    if (!sheetOpen) return
    let cancelled = false
    listObjects({
      country: draftCountry || undefined,
      status: draftStatus || undefined,
      page: 1,
      per_page: 50,
      display_currency: displayCurrency || undefined,
    })
      .then((d) => {
        if (!cancelled) setDraftTotal(d.total)
      })
      .catch(() => {
        if (!cancelled) setDraftTotal(null)
      })
    return () => {
      cancelled = true
    }
  }, [sheetOpen, draftCountry, draftStatus, displayCurrency])

  const openSheet = () => {
    setDraftCountry(country)
    setDraftStatus(status)
    setSheetOpen(true)
  }
  const applyFilters = () => {
    setCountry(draftCountry)
    setStatus(draftStatus)
    setPage(1)
    setSheetOpen(false)
  }
  // C51.8: сброс возвращает к дефолту списка (активные объекты Чехии),
  // а не к «показать всё» — дефолт и сброс ведут в одно состояние.
  const resetFilters = () => {
    setDraftCountry('CZ')
    setDraftStatus('active')
    setCountry('CZ')
    setStatus('active')
    setPage(1)
  }
  const retry = () => setReload((r) => r + 1)

  // D24: рабочее состояние при повторном запросе — единственной
  // обратной связью была метка HH:MM, не меняющаяся внутри минуты
  // (клик выглядел мёртвым). Начальная загрузка не в счёт: у неё
  // свой индикатор — скелетон (U09), data ещё нет.
  const refreshing = loading && data !== null

  // TZ UI v5 U14 (E12): смена страницы НЕ меняет маршрут — scrollTo
  // на hashchange не срабатывает; скролл к началу списка явный.
  const goPage = (p: number) => {
    setPage(p)
    window.scrollTo(0, 0)
  }

  const expOf = (code: string | null | undefined) =>
    meta.currencies.find((c) => c.code === code)?.exponent ?? 2

  // C51.1: цена аренды — за месяц; суффикс периода, чтобы цена не врала
  // (21 000 Kč — это в месяц, а не разово). Продажа — без суффикса.
  const periodSuffix = (o: ObjectItem): string =>
    o.deal_type === 'rent' ? `/${t('objects.per_month')}` : ''

  // Цена в валюте отображения (макет: валюта всегда указана, §7.5).
  const priceText = (o: ObjectItem): string | null => {
    const sfx = periodSuffix(o)
    if (displayCurrency && o.price_display) {
      return (
        formatMoney(
          o.price_display.minor,
          o.price_display.currency,
          expOf(o.price_display.currency),
          locale,
        ) + sfx
      )
    }
    if (o.price_minor == null || !o.currency) return null
    return formatMoney(o.price_minor, o.currency, expOf(o.currency), locale) + sfx
  }

  // Отметка состояния — бейдж на обложке (TZ_UI v5 U16): только
  // ненормальное, одна на строку — «ушёл с рынка» имеет приоритет над трендом цены.
  const badgeText = (o: ObjectItem): string | null => {
    if (o.status === 'delisted') return t('objects.flag_delisted')
    if (o.price_trend === 'reduced') return t('objects.flag_price_reduced')
    if (o.price_trend === 'increased') return t('objects.flag_price_increased')
    return null
  }

  // Цена за квадратный метр (TZ_UI v5 U16) — производная величина:
  // валюта указана; при цене и отсутствии площади слот показывает
  // причину, а не пустоту (§8).
  const pricePerSqmText = (o: ObjectItem): string | null => {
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
    return formatPricePerSqm(
      o.price_minor,
      o.currency,
      expOf(o.currency),
      locale,
      o.area_sqm,
      sqm,
    )
  }

  // C51.5: площадь — взаимное исключение area_sqm/total_area/usable_area.
  // «площадь не указана» говорим, только когда нет НИ ОДНОЙ из трёх
  // (usable_area в данных нет, но проверка на будущее). Иначе строка
  // с total_area противоречила бы сама себе.
  const hasAnyArea = (o: ObjectItem): boolean => {
    if (o.area_sqm != null && o.area_sqm > 0) return true
    const ex = { ...(o.attributes ?? {}), ...(o.attributes_unmapped ?? {}) }
    for (const k of ['total_area', 'usable_area']) {
      const v = ex[k]
      if (v != null && v !== '' && Number(v) > 0) return true
    }
    return false
  }

  // Тип продавца в строке (TZ_UI v5 U16) — только когда известен.
  const sellerText = (o: ObjectItem): string | null =>
    o.seller_type
      ? t(`objects.seller_${o.seller_type}`, { defaultValue: o.seller_type })
      : null

  // Слот отклонения: число + компактный признак достоверности (§7.2)
  // или текст причины (§7.3) на месте числа. Компактная форма: размер
  // выборки числом + цветовая пометка при замещении зоны уровнем
  // родителя (полная форма — на экране объекта).
  const devSlot = (o: ObjectItem) => {
    const v = o.valuation
    if (v && v.price_deviation != null && v.interval_low_minor != null) {
      const sign =
        v.price_deviation < 0 ? 'text-dev-neg' : v.price_deviation > 0 ? 'text-dev-pos' : ''
      return (
        <>
          <span
            className={cn(
              'text-2xl font-bold leading-[1.1] min-h-[1.3rem] tabular-nums text-muted-foreground',
              sign,
            )}
          >
            {formatPercent(v.price_deviation, locale)}
          </span>
          {/* TZ_UI v5 U20: замещение зоны — видимым текстом, не только
              в title= (на экране объекта — полная форма). */}
          <span
            className={cn(
              'dev-meta-list text-[13px] mt-0.5 tabular-nums text-muted-foreground',
              v.zone_fallback && 'fallback text-dev-pos font-semibold',
            )}
          >
            {t('objects.dev_meta', { n: v.sample_size })}
            {v.zone_fallback && `, ${t('objects.dev_fallback_compact')}`}
          </span>
        </>
      )
    }
    // Причина: код до «:» (в хвосте — параметры прогона).
    const prefix = v?.null_reason ? v.null_reason.split(':')[0].trim() : ''
    const reason =
      v == null
        ? t('objects.detail_reason_missing')
        : t(`objects.reason_${prefix}`, { defaultValue: v?.null_reason ?? '' })
    return <span className="text-sm text-muted-foreground min-h-[1.3rem]">{reason}</span>
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.per_page)) : 1

  // Пустой результат — с указанием действующего фильтра (критика Этапа 5):
  // «По условиям «Италия» не найдено…», а не абстрактно «по заданным условиям».
  const emptyFilter = [
    country ? t(`countries.${country}`, { defaultValue: country }) : '',
    status ? t(`objects.status_${status}`) : '',
  ]
    .filter(Boolean)
    .join(', ')
  const emptyText = emptyFilter
    ? t('objects.empty_text_filter', { filter: emptyFilter })
    : t('objects.empty_text')

  // TZ UI v5 U10: время из заголовка Date серверного ответа; формат —
  // локаль зрителя (источник — часы сервера, не клиента).
  const asOfText = dataAt
    ? t('objects.data_as_of', {
        time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(dataAt),
      })
    : null

  return (
    <>
      <header className="sticky top-0 z-[5] flex items-center justify-between pt-3 pb-2.5 bg-background">
        {/* Счётчик скрыт при нуле: пустое состояние объясняет причину,
            «0 объектов» его дублирует и только размывает вину (критика Этапа 5) */}
        <span className="text-sm text-muted-foreground tabular-nums max-[350px]:whitespace-nowrap max-[350px]:overflow-hidden max-[350px]:text-ellipsis">
          {!data ? (
            null
          ) : data.total > 0 ? (
            <>
              <b className="text-foreground font-semibold">{data.total.toLocaleString(locale)}</b>{' '}
              {t('objects.count_word', { count: data.total })}
              {asOfText && (
                <span className="asof block text-[13px] text-muted-foreground max-[350px]:text-xs max-[350px]:overflow-hidden max-[350px]:text-ellipsis">
                  {asOfText}
                </span>
              )}
            </>
          ) : null}
        </span>
        <span className="flex gap-2">
          {/* TZ UI v5 U10: «Обновить» — тот же запрос; метка актуальности
              меняется только после успешного ответа */}
          <button
            className="top-btn refresh-btn rounded-full border border-border bg-card text-foreground text-sm px-[14px] min-h-touch cursor-pointer max-[350px]:px-2 max-[350px]:text-xs"
            onClick={retry}
            disabled={refreshing}
            aria-busy={refreshing || undefined}
          >
            {t('common.refresh')}
          </button>
          <button
            className="top-btn filter-btn rounded-full border border-border bg-card text-foreground text-sm px-[14px] min-h-touch cursor-pointer max-[350px]:px-2 max-[350px]:text-xs"
            onClick={openSheet}
            aria-haspopup="dialog"
          >
            {t('objects.filters')}
          </button>
        </span>
      </header>

      {/* TZ UI v5 U09: ошибка — причина человеческим языком и одна
          кнопка «Повторить», повторяющая тот же запрос; офлайн —
          сообщение, отличное от ошибки сервера */}
      {error && (
        <>
          <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
            {error.kind === 'offline'
              ? t('common.offline')
              : t('common.error', { message: error.message })}
          </div>
          <button
            className="retry-btn mt-2 rounded-[10px] border border-border bg-card text-foreground text-[15px] px-[14px] py-2 min-h-touch cursor-pointer"
            onClick={retry}
          >
            {t('common.retry')}
          </button>
        </>
      )}

      {/* TZ UI v5 U09: запрос > 300 мс — скелетон на месте будущего
          содержимого (3 строки для списка), не текст «Загрузка…» */}
      {!error && loading && slow && (
        <div className="skeleton-list" aria-hidden="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      )}

      {data && data.objects.length === 0 && (
        <div className="empty flex-1 flex flex-col items-center justify-center text-center px-8 py-6 min-h-[40vh] supports-[min-height:40dvh]:min-h-[40dvh]">
          <h2 className="text-lg font-semibold mb-1.5">{t('objects.empty_title')}</h2>
          <p className="text-[15px] text-muted-foreground mb-5 max-w-[22ch]">{emptyText}</p>
          <button
            className="reset-btn rounded-[10px] border border-foreground bg-foreground text-background text-base px-5 py-2.5 min-h-touch cursor-pointer"
            onClick={resetFilters}
          >
            {t('objects.empty_reset')}
          </button>
        </div>
      )}

      {data && data.objects.length > 0 && (
        <>
          <ul className="object-list">
            {data.objects.map((o, i) => {
              // TZ_UI v5 U15: обложка — первое фото (размер list); CLS=0
              // держит aspect-ratio в CSS. Ленивая загрузка — с 5-й строки:
              // первые четыре обложки должны быть в первом экране.
              const cover = o.cover_photo
              const coverSrc = cover
                ? (cover.list_url ?? cover.card_url ?? cover.original_url)
                : null
              const coverBroken = brokenCovers.has(o.id)
              const badge = badgeText(o)
              const perSqm = pricePerSqmText(o)
              const seller = sellerText(o)
              // Площадь и комнаты — отдельной строкой (не в адресе):
              // ключевые параметры не теряются в обрезке адреса (E9).
              // C51.1: тип сделки виден без раскрытия строки (аренда и
              // продажа иначе неотличимы, кроме порядка цены).
              const facts = [
                o.area_sqm != null ? `${o.area_sqm} ${t('search.sqm')}` : null,
                o.rooms != null ? t('objects.rooms_n', { count: o.rooms }) : null,
                o.deal_type
                  ? t(`search.deal_${o.deal_type}`, { defaultValue: o.deal_type })
                  : null,
              ].filter(Boolean)
              return (
                <li key={o.id}>
                  <a
                    className="row flex gap-3 py-[13px] border-b border-border text-inherit no-underline touch-manipulation"
                    href={`#/objects/${o.id}`}
                  >
                    <span
                      className="row-cover relative grow-0 shrink-0 basis-[33%] max-w-[132px] self-center aspect-[4/3] rounded-md bg-border overflow-hidden"
                      aria-hidden="true"
                    >
                      {/* C51.7: нейтральный плейсхолдер — единственный и
                          всегда под обложкой. При ошибке загрузки (404 /
                          битая ссылка) скрыт только img: плейсхолдер
                          остаётся, браузерная иконка «сломанного»
                          изображения не появляется. img не размонтируем —
                          U15 считает обложки в DOM. */}
                      <span className="cover-ph absolute inset-0" />
                      {coverSrc && (
                        <img
                          className="cover-img block h-full w-full object-cover"
                          src={coverSrc}
                          alt=""
                          loading={i < 4 ? 'eager' : 'lazy'}
                          onError={() =>
                            setBrokenCovers((prev) => {
                              if (prev.has(o.id)) return prev
                              const next = new Set(prev)
                              next.add(o.id)
                              return next
                            })
                          }
                          style={coverBroken ? { display: 'none' } : undefined}
                        />
                      )}
                      {badge && (
                        <span className="cover-badge absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] rounded-[4px] bg-foreground px-1.5 py-0.5 text-[11px] font-semibold leading-[1.2] text-background">
                          {badge}
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-start justify-between gap-2">
                        <span className="flex min-w-0 flex-col">{devSlot(o)}</span>
                        <span className="flex shrink-0 flex-col items-end">
                          <span
                            className={cn(
                              'price text-base font-semibold whitespace-nowrap tabular-nums',
                              !priceText(o) && 'text-muted-foreground font-normal',
                            )}
                          >
                            {priceText(o) ?? t('objects.no_price')}
                          </span>
                          {perSqm ? (
                            <span className="price-sqm mt-1 text-[15px] text-muted-foreground whitespace-nowrap tabular-nums">
                              {perSqm}
                            </span>
                          ) : priceText(o) && !hasAnyArea(o) ? (
                            <span className="price-sqm muted mt-1 text-sm text-muted-foreground whitespace-nowrap">
                              {t('objects.area_not_specified')}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {facts.length > 0 && (
                        <span className="row-facts mt-1.5 text-[13px] text-muted-foreground tabular-nums">
                          {facts.join(', ')}
                        </span>
                      )}
                      {/* C51.6: заголовок строки — адрес, а не заголовок
                          объявления с площадки (заголовки — маркетинговый
                          шум; адрес — идентифицирующая величина). */}
                      <span className="addr mt-0.5 text-base font-medium leading-[1.3] line-clamp-2">
                        {o.address || o.title || t('objects.untitled', { id: o.id })}
                      </span>
                      {seller && (
                        <span className="row-seller mt-1 text-[13px] text-muted-foreground">{seller}</span>
                      )}
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
          <Pager page={page} pages={pages} onPage={goPage} />
        </>
      )}

      {/* TZ UI v5 U07: шторка — примитив Dialog (фокус, Tab-цикл,
          Escape, возврат фокуса); закрытие тапом по фону сохранено */}
      {sheetOpen && (
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setSheetOpen(false)} />
      )}
      <Dialog
        open={sheetOpen}
        label={t('objects.filter_title')}
        onClose={() => setSheetOpen(false)}
        className="sheet fixed inset-x-0 bottom-0 z-[51] mx-auto max-w-[30rem] border-t border-border bg-card p-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
      >
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_country')}
            <select
              value={draftCountry}
              onChange={(e) => setDraftCountry(e.target.value)}
            >
              <option value="">{t('objects.all_countries')}</option>
              {meta.countries.map((c) => (
                <option key={c} value={c}>
                  {t(`countries.${c}`, { defaultValue: c })}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_status')}
            <select value={draftStatus} onChange={(e) => setDraftStatus(e.target.value)}>
              <option value="">{t('objects.all_status')}</option>
              <option value="active">{t('objects.status_active')}</option>
              <option value="delisted">{t('objects.status_delisted')}</option>
            </select>
          </label>
        </div>
        {/* Превью результата до применения (ТЗ §6.4) — с подписью: голое
            число дублировало счётчик шапки (критика Этапа 5) */}
        <p className="live-count mb-3 text-sm text-muted-foreground tabular-nums">
          {t('objects.filter_preview_label')}{' '}
          {draftTotal != null ? (
            <b className="text-foreground font-semibold">
              {draftTotal.toLocaleString(locale)}{' '}
              {t('objects.count_word', { count: draftTotal })}
            </b>
          ) : (
            t('common.loading')
          )}
        </p>
        <div className="sheet-actions mt-4 flex gap-3">
          <button
            className="flex-1 rounded-[10px] border border-transparent bg-transparent text-base text-foreground min-h-touch cursor-pointer"
            onClick={resetFilters}
          >
            {t('objects.filter_reset')}
          </button>
          <button
            className="btn-primary flex-1 rounded-[10px] border border-foreground bg-foreground text-base text-background min-h-touch cursor-pointer"
            onClick={applyFilters}
          >
            {t('objects.filter_apply')}
          </button>
        </div>
      </Dialog>
    </>
  )
}
