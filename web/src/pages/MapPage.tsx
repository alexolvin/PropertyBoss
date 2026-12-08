// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../map-worker'
import {
  ApiError,
  getMapObjects,
  getObject,
  getZonesGeoJSON,
  listObjects,
  type DevClass,
  type MapArea,
  type MapResponse,
  type Meta,
  type ObjectItem,
} from '../api'
import { formatMoney, formatPercent, formatPricePerSqm } from '../format'
import { DEV_SIGN } from '../map-legend'
import Dialog from '../blocks/Dialog'
import { cn } from '../lib/utils'

interface Props {
  meta: Meta
  displayCurrency: string
  highlightId?: number
}

const DEV_ORDER: DevClass[] = ['far_below', 'below', 'near', 'above', 'far_above', 'none']

type SheetPos = 'collapsed' | 'mid' | 'expanded'

function bboxOf(m: maplibregl.Map): string {
  const b = m.getBounds()
  return `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`
}

export default function MapPage({ meta, displayCurrency, highlightId }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const [sheet, setSheet] = useState<SheetPos>('collapsed')
  const [data, setData] = useState<MapResponse | null>(null)
  const [moved, setMoved] = useState(false)
  const [q, setQ] = useState('')
  const [country, setCountry] = useState('CZ')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selected, setSelected] = useState<ObjectItem | null>(null)
  const [list, setList] = useState<ObjectItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [zoneError, setZoneError] = useState<string | null>(null)
  const [zonesRetry, setZonesRetry] = useState(0)
  const cfg = meta.map

  const expOf = (c: string | null) => meta.currencies.find((x) => x.code === c)?.exponent ?? 2

  const clearMarkers = () => {
    for (const m of markersRef.current) m.remove()
    markersRef.current = []
  }

  const load = useCallback(
    async (map: maplibregl.Map) => {
      if (!cfg?.style_url) return
      setError(null)
      try {
        const d = await getMapObjects({
          bbox: bboxOf(map),
          zoom: Math.round(map.getZoom()),
          country: country || undefined,
          q: q.trim().length >= 2 ? q.trim() : undefined,
        })
        setData(d)
        setMoved(false)
      } catch (e) {
        setError(String(e))
      }
    },
    [cfg?.style_url, country, q],
  )

  useEffect(() => {
    if (!wrapRef.current || !cfg?.style_url) return
    const map = new maplibregl.Map({
      container: wrapRef.current,
      style: cfg.style_url,
      center: [cfg.default_lng, cfg.default_lat],
      zoom: cfg.default_zoom,
      attributionControl: { compact: true },
    })
    mapRef.current = map
    map.on('load', () => {
      void load(map)
    })
    map.on('moveend', () => setMoved(true))
    return () => {
      clearMarkers()
      map.remove()
      mapRef.current = null
    }
  }, [cfg?.style_url, cfg?.default_lng, cfg?.default_lat, cfg?.default_zoom]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current
    if (!map || !data) return
    clearMarkers()

    const addPin = (lng: number, lat: number, cls: DevClass, onClick: () => void, extra?: string) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `map-pin map-pin-${cls}`
      el.textContent = extra ?? DEV_SIGN[cls]
      el.setAttribute('aria-label', cls)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        onClick()
      })
      const mk = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map)
      markersRef.current.push(mk)
    }

    if (data.mode === 'points') {
      for (const p of data.points) {
        addPin(p.lng, p.lat, p.dev_class, () => {
          void getObject(p.id).then((o) => {
            setSelected(o)
            setSheet('mid')
          })
        })
      }
    } else {
      for (const c of data.cells) {
        const cls = (c.mixed ? 'none' : c.dev_class) ?? 'none'
        addPin(c.lng, c.lat, cls, () => setSheet('expanded'), String(c.count))
      }
    }

    const ids = data.areas.map((a) => a.zone_id)
    const src = map.getSource('pb-areas') as maplibregl.GeoJSONSource | undefined
    setZoneError(null)
    if (ids.length === 0) {
      if (src) src.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    void getZonesGeoJSON(ids).then((fc) => {
      const byId = new Map<number, MapArea>()
      for (const a of data.areas) byId.set(a.zone_id, a)
      const features = fc.features.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          count: byId.get(f.properties.id)?.count ?? 0,
          mixed: byId.get(f.properties.id)?.mixed ?? false,
          dev_class: byId.get(f.properties.id)?.dev_class ?? 'none',
        },
      }))
      const gj = { type: 'FeatureCollection' as const, features } as unknown as GeoJSON.FeatureCollection
      if (map.getSource('pb-areas')) {
        ;(map.getSource('pb-areas') as maplibregl.GeoJSONSource).setData(gj)
      } else {
        map.addSource('pb-areas', { type: 'geojson', data: gj })
        const cs = getComputedStyle(document.documentElement)
        const accent = cs.getPropertyValue('--dev-neg').trim() || '#177245'
        const accentHi = cs.getPropertyValue('--dev-pos').trim() || '#b42318'
        const muted = cs.getPropertyValue('--muted-foreground').trim() || '#5c6470'
        map.addLayer({
          id: 'pb-areas-fill',
          type: 'fill',
          source: 'pb-areas',
          paint: {
            'fill-color': [
              'match',
              ['get', 'dev_class'],
              'far_below',
              accent,
              'below',
              accent,
              'near',
              muted,
              'above',
              accentHi,
              'far_above',
              accentHi,
              muted,
            ],
            'fill-opacity': 0.28,
          },
        })
        map.addLayer({
          id: 'pb-areas-line',
          type: 'line',
          source: 'pb-areas',
          paint: { 'line-color': '#171a20', 'line-width': 1, 'line-opacity': 0.4 },
        })
        map.on('click', 'pb-areas-fill', (e) => {
          const id = e.features?.[0]?.properties?.id
          if (id) location.hash = `#/zones/${id}`
        })
      }
    })
      .catch((e) => {
        if (e instanceof ApiError) {
          setZoneError(e.kind === 'offline' ? t('common.offline') : t('common.error', { message: e.message }))
        } else {
          setZoneError(String(e))
        }
      })
  }, [data, zonesRetry])

  useEffect(() => {
    if (highlightId && mapRef.current) {
      void getObject(highlightId).then((o) => {
        setSelected(o)
        setSheet('mid')
        if (o.lng != null && o.lat != null && o.geom_kind === 'point') {
          mapRef.current?.flyTo({ center: [o.lng, o.lat], zoom: 14 })
        }
      })
    }
  }, [highlightId])

  useEffect(() => {
    if (sheet !== 'expanded' || !mapRef.current) return
    void listObjects({
      country: country || undefined,
      bbox: bboxOf(mapRef.current),
      per_page: 50,
      q: q.trim().length >= 2 ? q.trim() : undefined,
      display_currency: displayCurrency || undefined,
    }).then((p) => setList(p.objects))
  }, [sheet, country, q, displayCurrency, data])

  const searchAddr = async () => {
    if (q.trim().length < 2) return
    const p = await listObjects({ q: q.trim(), country: country || undefined, per_page: 20 })
    setList(p.objects)
    setSheet('expanded')
    const withPt = p.objects.find((o) => o.lat != null && o.lng != null && o.geom_kind === 'point')
    if (withPt && mapRef.current) {
      mapRef.current.flyTo({ center: [withPt.lng!, withPt.lat!], zoom: 13 })
    }
  }

  const myLocation = () => {
    if (!navigator.geolocation || !mapRef.current) return
    navigator.geolocation.getCurrentPosition((pos) => {
      mapRef.current?.flyTo({
        center: [pos.coords.longitude, pos.coords.latitude],
        zoom: 13,
      })
    })
  }

  if (!cfg?.style_url) {
    return (
      <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
        {t('map.no_style')}
      </div>
    )
  }

  const total = data?.total ?? 0

  return (
    <div className="map-page relative flex h-[calc(100dvh_-_46px_-_env(safe-area-inset-bottom))] flex-col">
      <div className="z-[4] bg-background px-3 py-2">
        <label className="map-search flex items-center gap-2">
          <span className="sr-only">{t('map.search')}</span>
          <input
            className="flex-1 rounded-lg px-3 py-0"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void searchAddr()
            }}
            placeholder={t('map.search_ph')}
            aria-label={t('map.search')}
          />
          {q && (
            <button
              type="button"
              className="map-clear min-w-touch min-h-touch cursor-pointer border-0 bg-transparent text-2xl text-foreground"
              onClick={() => setQ('')}
              aria-label={t('common.clear')}
            >
              ×
            </button>
          )}
        </label>
      </div>
      {/* Ошибка зон — над картой, а не под листом: на 320×568 нижний блок
          перекрывает фиксированный tabbar и кнопка «Повторить» недостижима */}
      {zoneError && (
        <>
          <div className="error map-err mx-3 my-2 whitespace-pre-wrap text-[15px] text-destructive">
            {zoneError}
          </div>
          <button
            type="button"
            className="retry-btn map-err mx-3 my-2 min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
            onClick={() => setZonesRetry((n) => n + 1)}
          >
            {t('common.retry')}
          </button>
        </>
      )}
      <div ref={wrapRef} className="map-canvas min-h-[45%] flex-1" />
      <div
        className="map-legend flex flex-wrap gap-x-2.5 gap-y-1.5 bg-background px-3 py-1.5 text-xs"
        aria-label={t('map.legend')}
      >
        {DEV_ORDER.map((c) => (
          <span key={c} className={`map-leg-item map-pin-${c}`}>
            <b aria-hidden="true">{DEV_SIGN[c]}</b> {t(`map.class_${c}`)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 px-3 pt-2 pb-1">
        <button
          type="button"
          className="map-ctrl min-h-touch cursor-pointer rounded-lg border border-border bg-card px-3 text-sm text-foreground"
          onClick={myLocation}
        >
          {t('map.my_location')}
        </button>
        {moved && (
          <button
            type="button"
            className="map-ctrl min-h-touch cursor-pointer rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            onClick={() => mapRef.current && void load(mapRef.current)}
          >
            {t('map.search_here')}
          </button>
        )}
        <button
          type="button"
          className="map-ctrl min-h-touch cursor-pointer rounded-lg border border-border bg-card px-3 text-sm text-foreground"
          onClick={() => setFiltersOpen(true)}
        >
          {t('objects.filter_title')}
        </button>
      </div>
      {error && (
        <div className="error map-err mx-3 my-2 whitespace-pre-wrap text-[15px] text-destructive">
          {error}
        </div>
      )}
      <div
        className={`map-sheet map-sheet-${sheet} overflow-auto border-t border-border bg-background`}
        role="region"
        aria-label={t('map.sheet')}
      >
        <button
          type="button"
          className="sheet-handle flex min-h-touch w-full cursor-pointer flex-col items-center gap-1 border-0 bg-transparent text-sm text-foreground"
          onClick={() =>
            setSheet((s) => (s === 'collapsed' ? 'mid' : s === 'mid' ? 'expanded' : 'collapsed'))
          }
        >
          <span className="block h-1 w-9 rounded-[2px] bg-border" aria-hidden="true" />
          <span>{t('map.in_view', { count: total })}</span>
        </button>
        {sheet === 'mid' && selected && (
          <a
            className="sheet-card row flex gap-3 border-b border-border px-3 pt-2 pb-4 text-inherit no-underline touch-manipulation"
            href={`#/objects/${selected.id}`}
          >
            <SheetCard o={selected} locale={locale} expOf={expOf} displayCurrency={displayCurrency} />
          </a>
        )}
        {sheet === 'expanded' && (
          <ul className="object-list sheet-list px-3 pb-4">
            {list.map((o) => (
              <li key={o.id}>
                <a
                  className="row flex gap-3 border-b border-border py-[13px] text-inherit no-underline touch-manipulation"
                  href={`#/objects/${o.id}`}
                  onClick={(e) => {
                    if (o.lat != null && o.lng != null && o.geom_kind === 'point' && mapRef.current) {
                      e.preventDefault()
                      mapRef.current.flyTo({ center: [o.lng, o.lat], zoom: 14 })
                      setSelected(o)
                      setSheet('mid')
                    }
                  }}
                >
                  <SheetCard o={o} locale={locale} expOf={expOf} displayCurrency={displayCurrency} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Dialog
        open={filtersOpen}
        label={t('objects.filter_title')}
        onClose={() => setFiltersOpen(false)}
        className="sheet fixed inset-x-0 bottom-0 z-[51] mx-auto max-w-[30rem] border-t border-border bg-card p-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
      >
        <div className="mb-3">
          <label className="block text-sm text-muted-foreground mb-1">
            {t('objects.filter_country')}
            <select value={country} onChange={(e) => setCountry(e.target.value)}>
              {meta.countries.map((c) => (
                <option key={c} value={c}>
                  {t(`countries.${c}`, { defaultValue: c })}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className="min-h-touch cursor-pointer rounded-[10px] border border-foreground bg-foreground px-[18px] py-2.5 text-base font-medium text-background"
          onClick={() => {
            setFiltersOpen(false)
            if (mapRef.current) void load(mapRef.current)
          }}
        >
          {t('objects.filter_apply')}
        </button>
      </Dialog>
    </div>
  )
}

function SheetCard({
  o,
  locale,
  expOf,
  displayCurrency,
}: {
  o: ObjectItem
  locale: string
  expOf: (c: string | null) => number
  displayCurrency: string
}) {
  const { t } = useTranslation()
  // C51.1: цена аренды — за месяц; суффикс периода, чтобы цена не врала.
  const sfx = o.deal_type === 'rent' ? `/${t('objects.per_month')}` : ''
  const price =
    displayCurrency && o.price_display
      ? formatMoney(o.price_display.minor, o.price_display.currency, expOf(o.price_display.currency), locale) + sfx
      : o.price_minor != null && o.currency
        ? formatMoney(o.price_minor, o.currency, expOf(o.currency), locale) + sfx
        : t('objects.no_price')
  const v = o.valuation
  const devPrefix = v?.null_reason ? v.null_reason.split(':')[0].trim() : ''
  // Статус оценки: число отклонения или причина на месте числа
  // (код до «:» → перевод; без оценки — «нет данных»).
  const dev =
    v && v.price_deviation != null
      ? formatPercent(v.price_deviation, locale)
      : v == null
        ? t('objects.detail_reason_missing')
        : t(`objects.reason_${devPrefix}`, { defaultValue: v.null_reason })
  const sqm =
    o.price_minor != null && o.currency && o.area_sqm
      ? formatPricePerSqm(o.price_minor, o.currency, expOf(o.currency), locale, o.area_sqm, t('search.sqm'))
      : t('map.no_value')
  const sign =
    v?.price_deviation != null && v.price_deviation < 0
      ? 'text-dev-neg'
      : v?.price_deviation != null && v.price_deviation > 0
        ? 'text-dev-pos'
        : ''
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      {/* C51.3: заголовок карточки шторки — цена + адрес; статус
          оценки уходит второй строкой: первая строка идентифицирует
          объект, вторая — оценивает его. */}
      <span className="flex items-baseline gap-2">
        <span className="price text-base font-semibold whitespace-nowrap tabular-nums">{price}</span>
        <span className="addr min-w-0 flex-1 text-base font-medium leading-[1.3] line-clamp-2">
          {o.address}
        </span>
      </span>
      {/* Статус оценки — вторая строка (C51.3). */}
      <span
        className={cn('mt-1 text-[15px] leading-[1.2] tabular-nums', sign || 'text-muted-foreground')}
      >
        {dev}
      </span>
      <span className="price-sqm mt-1 text-[15px] text-muted-foreground whitespace-nowrap tabular-nums">
        {sqm}
      </span>
      <span className="row-facts mt-1.5 text-[13px] text-muted-foreground">
        {[
          o.area_sqm != null ? `${o.area_sqm} ${t('search.sqm')}` : null,
          o.rooms != null ? t('objects.rooms_n', { count: o.rooms }) : null,
          o.deal_type ? t(`search.deal_${o.deal_type}`, { defaultValue: o.deal_type }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  )
}
