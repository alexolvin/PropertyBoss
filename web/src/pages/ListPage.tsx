// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  getZone,
  lastServerTime,
  listObjects,
  listZones,
  type Meta,
  type ObjectItem,
  type ObjectsPage,
  type ZonesPage,
} from '../api'
import { cleanAddress, formatMoney, formatPercent, formatPricePerSqm } from '../format'
import Dialog from '../blocks/Dialog'
import Pager from '../blocks/Pager'
import { cn } from '../lib/utils'

interface Props {
  meta: Meta
  displayCurrency: string
}

const PER_PAGE = 20

// C52: фильтры и сортировка живут в URL (#/list?country=CZ&sort=price_asc…):
// список делится ссылкой, кнопка «назад» браузера возвращает к прежнему
// набору фильтров. Номер страницы в URL не входит — при смене фильтров
// страница сбрасывается на 1.
interface ListQuery {
  country: string
  status: string
  deal_type: string
  property_type: string
  // Цена вводится в основных единицах валюты — buildParams переводит её
  // в минорные (API принимает минорные); площадь — в м².
  price_min: string
  price_max: string
  area_min: string
  area_max: string
  rooms: string
  zone_id: string
  seller_type: string
  dev_class: string
  has_photo: string
  sort: string
}

const DEFAULT_QUERY: ListQuery = {
  country: 'CZ',
  status: 'active',
  deal_type: '',
  property_type: '',
  price_min: '',
  price_max: '',
  area_min: '',
  area_max: '',
  rooms: '',
  zone_id: '',
  seller_type: '',
  dev_class: '',
  has_photo: '',
  sort: 'date_desc',
}

const QUERY_KEYS = Object.keys(DEFAULT_QUERY) as (keyof ListQuery)[]

const SORT_OPTIONS = [
  'date_desc',
  'date_asc',
  'price_asc',
  'price_desc',
  'ppsm_asc',
  'ppsm_desc',
  'deviation_asc',
  'deviation_desc',
] as const

// Значения — как listFilters/listOrderings internal/api/objects.go.
// PB-2: additive — cottage (полнота Valuo, фильтр-only значение).
const DEAL_TYPES = ['sale', 'rent', 'auction']
const PROPERTY_TYPES = ['flat', 'house', 'cottage']
const SELLER_TYPES = ['private', 'agency', 'developer', 'auction_organizer']
const DEV_CLASSES = ['far_below', 'below', 'near', 'above', 'far_above', 'none']
const PHOTO_VALUES = ['true', 'false']

// PB-3: additive-расширение select «Комнаты» (те же токены, что в MapPage:
// kk-нотация и «6 и более» разбираются на стороне API из disposition).
const ROOM_EXTRA = ['1kk', '1plus1', '2kk', '2plus1', '3kk', '3plus1', '4kk', '4plus1', '5kk', '5plus1', '6plus'] as const

// URL публичный: значения, которые API отклонило бы (400), заменяются
// дефолтами при чтении — битая расшаренная ссылка показывает список,
// а не ошибку сервера.
function sanitizeQuery(q: ListQuery): ListQuery {
  if (!DEAL_TYPES.includes(q.deal_type)) q.deal_type = ''
  if (!PROPERTY_TYPES.includes(q.property_type)) q.property_type = ''
  if (!SELLER_TYPES.includes(q.seller_type)) q.seller_type = ''
  if (!DEV_CLASSES.includes(q.dev_class)) q.dev_class = ''
  if (!PHOTO_VALUES.includes(q.has_photo)) q.has_photo = ''
  if (!SORT_OPTIONS.includes(q.sort as (typeof SORT_OPTIONS)[number])) q.sort = DEFAULT_QUERY.sort
  for (const k of ['price_min', 'price_max', 'area_min', 'area_max'] as const) {
    const v = parseFloat(q[k])
    if (q[k] !== '' && !(Number.isFinite(v) && v >= 0)) q[k] = ''
  }
  if (!/^\d{1,2}$/.test(q.rooms) || Number(q.rooms) < 1) {
    if (!(ROOM_EXTRA as readonly string[]).includes(q.rooms)) q.rooms = ''
  }
  if (!/^\d+$/.test(q.zone_id) || Number(q.zone_id) < 1) q.zone_id = ''
  return q
}

function parseQueryFromHash(): ListQuery {
  const q: ListQuery = { ...DEFAULT_QUERY }
  const raw = window.location.hash.replace(/^#/, '')
  const qi = raw.indexOf('?')
  if (qi >= 0) {
    const sp = new URLSearchParams(raw.slice(qi + 1))
    for (const k of QUERY_KEYS) {
      const v = sp.get(k)
      // Пустое значение в URL — явная запись queryToHash (фильтр
      // «все», отличный от дефолта): сохранять. Иначе hashchange
      // «корректирует» состояние обратно к дефолту (C51.8).
      if (v !== null) q[k] = v
    }
  }
  return sanitizeQuery(q)
}

// В URL попадают только ненулевые значения — чистая ссылка остаётся чистой.
function queryToHash(q: ListQuery): string {
  const sp = new URLSearchParams()
  for (const k of QUERY_KEYS) {
    if (q[k] !== DEFAULT_QUERY[k]) sp.set(k, q[k])
  }
  const s = sp.toString()
  return `#/list${s ? `?${s}` : ''}`
}

// Границы диапазона: обе пустые — ок; отрицательные/не числа/мин > макс —
// ошибка (API вернул бы 400; показываем причину до отправки).
function rangeBad(min: string, max: string): boolean {
  const a = min === '' ? null : parseFloat(min)
  const b = max === '' ? null : parseFloat(max)
  if (a !== null && (!Number.isFinite(a) || a < 0)) return true
  if (b !== null && (!Number.isFinite(b) || b < 0)) return true
  return a !== null && b !== null && a > b
}

const rangesInvalid = (q: ListQuery): boolean =>
  rangeBad(q.price_min, q.price_max) || rangeBad(q.area_min, q.area_max)

// Поиск по зонам в листе фильтров — тот же паттерн, что в «Настройках»
// (TZ_UI v3 §6.6): пауза ввода, без страниц.
const MIN_ZONE_QUERY = 2
const ZONE_DEBOUNCE_MS = 300

export default function ListPage({ meta, displayCurrency }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language

  // C52: источник истины — URL; state зеркалит его. Применённый query
  // меняется только через navigate() (кнопка «Применить»/«Сбросить»)
  // или hashchange (кнопки браузера, внешняя ссылка).
  const [query, setQuery] = useState<ListQuery>(parseQueryFromHash)
  const queryRef = useRef(queryToHash(query))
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
  // PB-3: метка дополнительной опции select «Комнаты» (kk-нотация и «6+»).
  const roomOptionLabel = (v: string): string => {
    if (v === '6plus') return t('objects.val_sixAndMore')
    if (v.endsWith('kk')) return t('objects.rooms_kk', { count: Number(v.slice(0, -2)) })
    return t('objects.rooms_plus1', { count: Number(v.slice(0, -5)) })
  }
  // Черновик листа — отдельно от применённого query: список меняется
  // только по «Применить» (макет Этапа 2).
  const [draft, setDraft] = useState<ListQuery>(query)
  const [draftTotal, setDraftTotal] = useState<number | null>(null)
  const [rangeInvalid, setRangeInvalid] = useState(false)
  // Зона (город) — выбранная запись и поиск по названию.
  const [zone, setZone] = useState<{ id: number; name: string } | null>(null)
  const [zoneQuery, setZoneQuery] = useState('')
  const [zoneResults, setZoneResults] = useState<ZonesPage | null>(null)
  const [zoneSearching, setZoneSearching] = useState(false)

  // Цена в основных единицах → минорные (валюта — рыночная валюта выбранной
  // страны; без фильтра страны — экспонента 2, самый частый рынок).
  const buildParams = (q: ListQuery, p: number, perPage = PER_PAGE) => {
    const code = q.country ? meta.market_currencies[q.country] : undefined
    const exponent = meta.currencies.find((c) => c.code === code)?.exponent ?? 2
    const factor = 10 ** exponent
    const num = (s: string): number | undefined => {
      if (s === '') return undefined
      const v = parseFloat(s)
      return Number.isFinite(v) ? v : undefined
    }
    const toMinor = (s: string): number | undefined => {
      const v = num(s)
      return v === undefined ? undefined : Math.round(v * factor)
    }
    return {
      country: q.country || undefined,
      status: q.status || undefined,
      page: p,
      per_page: perPage,
      display_currency: displayCurrency || undefined,
      deal_type: q.deal_type || undefined,
      property_type: q.property_type || undefined,
      price_min: toMinor(q.price_min),
      price_max: toMinor(q.price_max),
      area_min: num(q.area_min),
      area_max: num(q.area_max),
      rooms: q.rooms === '' ? undefined : q.rooms,
      zone_id: q.zone_id === '' ? undefined : Number(q.zone_id),
      seller_type: q.seller_type || undefined,
      dev_class: q.dev_class || undefined,
      has_photo: q.has_photo === '' ? undefined : q.has_photo === 'true',
      sort: q.sort,
    }
  }

  // C52: запись нового query в URL + состояние; история навигации —
  // push (кнопка «назад» возвращает к прежнему набору фильтров).
  const navigate = (next: ListQuery) => {
    const h = queryToHash(next)
    queryRef.current = h
    setQuery(next)
    setPage(1)
    // Смена фильтров — чтение сверху списка (та же семантика, что смена
    // экрана, TZ_UI v3 §6).
    window.scrollTo(0, 0)
    if (window.location.hash !== h) window.location.hash = h
  }

  const queryHash = queryToHash(query)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setSlow(false)
    const timer = setTimeout(() => {
      if (!cancelled) setSlow(true)
    }, 300)
    listObjects(buildParams(query, page))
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
  }, [queryHash, page, displayCurrency, reload])

  // C52: hashchange — кнопки браузера и внешние ссылки на #/list?….
  // Свой navigate() тоже порождает hashchange, но queryToHash совпадает —
  // повторный парс ничего не меняет.
  useEffect(() => {
    const onHash = () => {
      const raw = window.location.hash.replace(/^#/, '')
      const path = raw.split('?')[0]
      if (path !== '/list' && path !== '/objects') return
      const next = parseQueryFromHash()
      const h = queryToHash(next)
      if (h === queryRef.current) return
      queryRef.current = h
      setQuery(next)
      setPage(1)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Живой счётчик в листе фильтров: по черновику, один запрос на изменение;
  // total берётся из ответа (U29: подход per_page=1 упразднён — поле есть в
  // каждом ответе списка).
  useEffect(() => {
    if (!sheetOpen) return
    let cancelled = false
    listObjects(buildParams(draft, 1, 50))
      .then((d) => {
        if (!cancelled) setDraftTotal(d.total)
      })
      .catch(() => {
        if (!cancelled) setDraftTotal(null)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetOpen, draft, displayCurrency])

  // Поиск зон по названию (в открытой шторке).
  const zoneTrimmed = zoneQuery.trim()
  const zoneSearchActive = sheetOpen && zoneTrimmed.length >= MIN_ZONE_QUERY
  useEffect(() => {
    if (!zoneSearchActive) {
      setZoneResults(null)
      return
    }
    let cancelled = false
    setZoneSearching(true)
    const timer = setTimeout(() => {
      listZones({ q: zoneTrimmed })
        .then((d) => {
          if (!cancelled) {
            setZoneResults(d)
            setZoneSearching(false)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setZoneResults(null)
            setZoneSearching(false)
          }
        })
    }, ZONE_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [zoneSearchActive, zoneTrimmed])

  // Название зоны для применённого query (расшаренная ссылка с zone_id):
  // имя подтягивается один раз; при сбое — «Зона №id».
  useEffect(() => {
    const id = Number(query.zone_id)
    if (!id) {
      setZone(null)
      return
    }
    if (zone && zone.id === id) return
    let cancelled = false
    getZone(id)
      .then((card) => {
        if (!cancelled) setZone({ id, name: card.zone.name })
      })
      .catch(() => {
        if (!cancelled) setZone({ id, name: '' })
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.zone_id])

  const openSheet = () => {
    setDraft(query)
    setRangeInvalid(false)
    setZoneQuery('')
    setZoneResults(null)
    if (!query.zone_id) setZone(null)
    setSheetOpen(true)
  }

  const applyFilters = () => {
    if (rangesInvalid(draft)) {
      setRangeInvalid(true)
      return
    }
    setRangeInvalid(false)
    setSheetOpen(false)
    navigate(draft)
  }

  // C51.8: сброс возвращает к дефолту списка (активные объекты Чехии),
  // а не к «показать всё» — дефолт и сброс ведут в одно состояние.
  // C52: сброс снимает и новые фильтры с сортировкой, обновляя URL.
  const resetFilters = () => {
    const next = { ...DEFAULT_QUERY }
    setDraft(next)
    setZone(null)
    setZoneQuery('')
    setRangeInvalid(false)
    navigate(next)
  }
  const retry = () => setReload((r) => r + 1)

  const setDraftField = (k: keyof ListQuery, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }))
    if (k === 'price_min' || k === 'price_max' || k === 'area_min' || k === 'area_max') {
      setRangeInvalid(false)
    }
  }

  const pickZone = (id: number, name: string) => {
    setDraft((d) => ({ ...d, zone_id: String(id) }))
    setZone({ id, name })
    setZoneQuery('')
    setZoneResults(null)
  }
  const clearZone = () => {
    setDraft((d) => ({ ...d, zone_id: '' }))
    setZone(null)
  }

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
            {t('objects.dev_meta', { n: v.sample_size.toLocaleString(locale) })}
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
    query.country ? t(`countries.${query.country}`, { defaultValue: query.country }) : '',
    query.status ? t(`objects.status_${query.status}`) : '',
    query.deal_type ? t(`search.deal_${query.deal_type}`, { defaultValue: query.deal_type }) : '',
    query.property_type
      ? t(`objects.type_${query.property_type}`, { defaultValue: query.property_type })
      : '',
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

  // Подписи цен в листе: валюта — рыночная валюта страны черновика.
  const draftCurrency = draft.country ? meta.market_currencies[draft.country] : undefined
  const priceMinLabel = draftCurrency
    ? t('search.price_min', { currency: draftCurrency })
    : t('objects.price_min_plain')
  const priceMaxLabel = draftCurrency
    ? t('search.price_max', { currency: draftCurrency })
    : t('objects.price_max_plain')

  // Выбранная зона в черновике: имя — из поиска или подтянуто по id.
  const draftZoneId = Number(draft.zone_id)
  const zoneLabel =
    zone && zone.id === draftZoneId
      ? zone.name || t('objects.zone_id_label', { id: draftZoneId })
      : draftZoneId > 0
        ? t('common.loading')
        : ''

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
                o.area_sqm != null ? `${o.area_sqm.toLocaleString(locale)} ${t('search.sqm')}` : null,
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
                        {cleanAddress(o.address) || o.title || t('objects.untitled', { id: o.id })}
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
        className="sheet fixed inset-x-0 bottom-0 z-[51] mx-auto max-w-[30rem] max-h-[85vh] overflow-y-auto border-t border-border bg-card p-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
      >
        {/* Порядок полей закреплён инвариантами тестов (U07/C51.8/U29):
            nth(0) — страна, nth(1) — статус; новые поля — после них. */}
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_country')}
            <select
              value={draft.country}
              onChange={(e) => setDraftField('country', e.target.value)}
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
            <select value={draft.status} onChange={(e) => setDraftField('status', e.target.value)}>
              <option value="">{t('objects.all_status')}</option>
              <option value="active">{t('objects.status_active')}</option>
              <option value="delisted">{t('objects.status_delisted')}</option>
            </select>
          </label>
        </div>
        {/* C52: сортировка (объекты без оценки API ставит в хвост при
            сортировке по отклонению — NULLS LAST). */}
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_sort')}
            <select value={draft.sort} onChange={(e) => setDraftField('sort', e.target.value)}>
              {SORT_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {t(`objects.sort_${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('search.deal_type')}
            <select
              value={draft.deal_type}
              onChange={(e) => setDraftField('deal_type', e.target.value)}
            >
              <option value="">{t('objects.all_deal_types')}</option>
              {DEAL_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`search.deal_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('search.property_type')}
            <select
              value={draft.property_type}
              onChange={(e) => setDraftField('property_type', e.target.value)}
            >
              <option value="">{t('objects.all_property_types')}</option>
              {PROPERTY_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`objects.type_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {/* C52: ценовой диапазон — в основных единицах валюты страны
            (перевод в минорные — при построении запроса). */}
        <div className="field mb-3">
          <div className="flex gap-2">
            <label className="block flex-1 text-sm text-muted-foreground">
              {priceMinLabel}
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                className="w-full"
                value={draft.price_min}
                onChange={(e) => setDraftField('price_min', e.target.value)}
              />
            </label>
            <label className="block flex-1 text-sm text-muted-foreground">
              {priceMaxLabel}
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                className="w-full"
                value={draft.price_max}
                onChange={(e) => setDraftField('price_max', e.target.value)}
              />
            </label>
          </div>
        </div>
        <div className="field mb-3">
          <div className="flex gap-2">
            <label className="block flex-1 text-sm text-muted-foreground">
              {t('search.area_min')}
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                className="w-full"
                value={draft.area_min}
                onChange={(e) => setDraftField('area_min', e.target.value)}
              />
            </label>
            <label className="block flex-1 text-sm text-muted-foreground">
              {t('search.area_max')}
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                className="w-full"
                value={draft.area_max}
                onChange={(e) => setDraftField('area_max', e.target.value)}
              />
            </label>
          </div>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_rooms')}
            <select value={draft.rooms} onChange={(e) => setDraftField('rooms', e.target.value)}>
              <option value="">{t('objects.all_rooms')}</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={String(n)}>
                  {t('objects.rooms_n', { count: n })}
                </option>
              ))}
              {ROOM_EXTRA.map((v) => (
                <option key={v} value={v}>
                  {roomOptionLabel(v)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {/* C52: город/зона — поиск по названию (паттерн «Настроек»),
            выбранная зона видна с возможностью убрать. */}
        <div className="field mb-3">
          <span className="block text-sm text-muted-foreground mb-1">{t('objects.filter_zone')}</span>
          {draftZoneId > 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-background px-3 py-2">
              <span className="text-[15px] min-w-0 truncate">{zoneLabel}</span>
              <button
                type="button"
                className="text-sm text-muted-foreground cursor-pointer shrink-0"
                onClick={clearZone}
              >
                {t('objects.filter_zone_clear')}
              </button>
            </div>
          ) : (
            <>
              <input
                type="search"
                className="w-full"
                value={zoneQuery}
                placeholder={t('settings.zone_search_ph')}
                aria-label={t('objects.filter_zone')}
                aria-busy={zoneSearchActive && zoneSearching || undefined}
                onChange={(e) => setZoneQuery(e.target.value)}
              />
              {zoneSearchActive && zoneSearching && (
                <p className="text-sm text-muted-foreground mt-1">{t('common.loading')}</p>
              )}
              {zoneSearchActive && !zoneSearching && zoneResults && (
                <div className="mt-1 rounded-[10px] border border-border">
                  {zoneResults.zones.length === 0 && (
                    <p className="text-sm text-muted-foreground px-3 py-2">
                      {t('settings.zone_search_none')}
                    </p>
                  )}
                  {zoneResults.zones.slice(0, 5).map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      className="block w-full text-left px-3 py-2 text-[15px] cursor-pointer border-b border-border last:border-b-0"
                      onClick={() => pickZone(z.id, z.name)}
                    >
                      {z.name}
                      {z.parent_name && (
                        <span className="text-sm text-muted-foreground"> · {z.parent_name}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_seller')}
            <select
              value={draft.seller_type}
              onChange={(e) => setDraftField('seller_type', e.target.value)}
            >
              <option value="">{t('objects.all_sellers')}</option>
              {SELLER_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`objects.seller_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_dev_class')}
            <select
              value={draft.dev_class}
              onChange={(e) => setDraftField('dev_class', e.target.value)}
            >
              <option value="">{t('objects.all_dev_classes')}</option>
              {DEV_CLASSES.map((v) => (
                <option key={v} value={v}>
                  {t(`objects.dev_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_has_photo')}
            <select value={draft.has_photo} onChange={(e) => setDraftField('has_photo', e.target.value)}>
              <option value="">{t('objects.all_photos')}</option>
              <option value="true">{t('objects.photo_with')}</option>
              <option value="false">{t('objects.photo_without')}</option>
            </select>
          </label>
        </div>
        {rangeInvalid && (
          <p className="error text-destructive text-sm mb-3">{t('objects.filter_range_invalid')}</p>
        )}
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