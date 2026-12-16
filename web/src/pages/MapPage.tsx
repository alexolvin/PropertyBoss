// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-16
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../map-worker'
import {
  ApiError,
  geocodeSearch,
  getMapObjects,
  getMapPriceStats,
  getZone,
  getObject,
  getZonesGeoJSON,
  listObjects,
  type DevClass,
  type GeocodeResult,
  type MapDistrict,
  type MapPoint,
  type MapPriceStats,
  type MapResponse,
  type Meta,
  type ObjectItem,
  type ZoneCard,
} from '../api'
import {
  cleanAddress,
  currencySymbol,
  formatMil,
  formatMoney,
  formatMoneySymbol,
  formatNumberOnly,
  formatPercent,
  formatPricePerSqm,
} from '../format'
import { DEV_SIGN } from '../map-legend'
import Dialog from '../blocks/Dialog'
import { dispositionKkText, ObjectDetailSections, photoSrcOf } from '../objectDetails'
import { cn } from '../lib/utils'
import {
  BarChart3,
  Building,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Heart,
  History,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Locate,
  Search,
  Share2,
  SlidersHorizontal,
  Tag,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

interface Props {
  meta: Meta
  displayCurrency: string
  highlightId?: number
  // PB-9 (пункт 2): нижняя панель разделов — opt-in чекбокс в поповере
  // «Слои» (Valuo вкладок не имеет); состояние живёт в App (там же AppShell).
  tabbarOn: boolean
  onTabbarChange: (value: boolean) => void
}

const DEV_ORDER: DevClass[] = ['far_below', 'below', 'near', 'above', 'far_above', 'none']

// PB-10 (пункт 1): подписи классов легенды — чешская лексика фиксирована
// вне локали (прецедент Koupě/Pronájem, PB-8 placeholder): процентная
// шкала зеркалит i18n-значения, class_none без кириллицы.
const CLASS_LABELS: Record<DevClass, string> = {
  far_below: '≤ −15%',
  below: '−15…−5%',
  near: '−5…+5%',
  above: '+5…+15%',
  far_above: '≥ +15%',
  none: 'bez publikovaného odhadu',
}

// PB-22 §3 (секция д): таблица свойств сайдбара — лейблы Valuo (чешская
// лексика фиксирована вне локали, прецедент PB-8/PB-10) против ключей
// extract-пайплайна; значения — через i18n val_* (прецедент попапа).
const SIDEBAR_ATTR_KEYS: Array<[string, string]> = [
  ['building_material', 'Typ konstrukce'],
  ['year_built', 'Rok výstavby'],
  ['floors', 'Počet podlaží'],
  ['energy_class', 'Energ. náročnost'],
  ['has_elevator', 'Výtah'],
  // PB-25: Valuo-атрибут «Sklep» — строка рендерится только при наличии
  // данных (live SQL 10.12: sklep_key=0 — скрыта; не фабрикуем).
  ['sklep', 'Sklep'],
]

type SheetPos = 'collapsed' | 'mid' | 'expanded'

// PB-46: desktop-брейкпоинт (Tailwind xl = 1280) — matchMedia-хук.
// Обработчик клика по пину читает значение через ref: effect пер-объектных
// пинов не пересоздаёт маркеры при ресайзе окна.
function useXl(): boolean {
  const [xl, setXl] = useState(() => window.matchMedia('(min-width: 1280px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)')
    const onChange = () => setXl(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return xl
}

// --- PB-1: справочники фильтров map-view (те же значения, что в
// internal/api listParams и attribute_registry).
// --- PB-2: additive-дополнение до полноты Valuo (filter-only значения,
// в данные/реестр не входят): cottage; newBuild и luxusni в condition;
// statni_obecni и jiny в ownership_type. Существующие опции и их порядок
// не тронуты — новые добавлены в конец списков.
// --- PB-3: preReconstruction в condition («před rekonstrukčí», данные есть);
// ROOM_EXTRA в комнатах (kk-нотация и «6 и более»).
const PROPERTY_TYPES = ['flat', 'house', 'cottage'] as const
const CONDITIONS = ['very_good', 'good', 'average', 'poor', 'renovated', 'newBuild', 'luxusni', 'preReconstruction'] as const
const OWNERSHIPS = ['osobni', 'druzstevni', 'statni_obecni', 'jiny'] as const
const ROOM_OPTIONS = [1, 2, 3, 4, 5, 6] as const
// PB-3: additive-расширение select «Комнаты» до полноты Valuo: kk-нотация
// (разбирается на уровне API из disposition) и «6 и более» (rooms >= 6).
// Существующие опции и порядок не тронуты — новые в конце (порядок Valuo:
// kk-опции, затем 6+).
const ROOM_EXTRA = ['1kk', '1plus1', '2kk', '2plus1', '3kk', '3plus1', '4kk', '4plus1', '5kk', '5plus1', '6plus'] as const
// PB-57 (пункт 1): districts — choropleth районов/регионов как честный
// слой меню: рендерится ТОЛЬКО при включённой галочке «Choropleth cen»
// (state.layers / URL layers=), по умолчанию ВКЛ (дефолтный вид Valuo —
// choropleth по районам).
const LAYER_IDS = ['base', 'cadastral', 'heat', 'districts'] as const
const SORT_VALUES = ['date_desc', 'date_asc', 'price_asc', 'price_desc', 'ppsm_asc', 'ppsm_desc'] as const

// PB-22 §5: флаг «onboarding «Inzerát» просмотрен» — карточка первого
// визита; пишется при закрытии, повторный визит карту не блокирует.
const ONBOARD_KEY = 'pb.onboardingInzerat'

// PB-33: локальные избранного зоны (heart «Oblíbené») — JSON-массив id
// зон; у Valuo избранное login-gated (анониму кнопка скрыта), у PB нет
// пользовательской системы — localStorage-аналог (прецедент ключей
// pb.displayCurrency / pb.locale / pb.onboardingInzerat).
const FAV_KEY = 'pb.favoriteZones'

// PB-4 (пункт 2): круглая icon-кнопка правого края (44px — зона касания).
// PB-5 (пункт 1): ИСТИННО круглые белые кнопки Valuo — без обводки,
// с мягкой тенью (border у Valuo нет; круг читается формой и тенью).
// PB task1 §3: класс-хук map-ctrl — инвариант control-кнопок (U36).
// PB-41 (аудит 13.12): геометрия и тень := live truth Valuo — probe
// .map-ico / leaflet-control-zoom-in (desktop 1440×900): 48×48 (не 44),
// radius 9999px, тень shadow-custom rgba(0,0,0,0.075) 0 0 4px 3px
// (диффузный halo, не направленный shadow-md PB-5: «мягкая тень» и
// «44×44 верны» не подтвердились probe-ом). Parity-fix — только ≥sm:
// mobile-проба 13.12 (pb41_valuo_mobile_probe.mjs) показала, что на
// 320/375 Valuo рендерит ДРУГОЙ набор контролов (дефолтный Leaflet
// 40×48 square, без тени, низ правого края) — Valuo mobile truth для
// круглых 48×48 нет; мобильная колонка остаётся собственной версткой
// PB-4 (44×44 + shadow-md), иначе гейт-проекты 320/390/430 получают
// колонку, перекрывающую пины (U35/PB1-6). Глифы zoom — PB-48 (≥sm
// текст +/− 28px/700); цвет/позиция — вне scope (наблюдения отчёта
// PB-41): ink vs --foreground, центр vs низ правого края.
// PB-60 D-07: hover/active-фидбек ≥sm — bg-accent (единственный hover-
// токен проекта: строки подсказок поиска MapPage:3136); правило — в
// index.css (.map-ctrl:hover/:active под @media min-width 40rem):
// Tailwind hover:-вариант мёртв в touch-контексте (@media
// (hover:hover) не выполняется, CDP-эмуляция не перекрывает).
const ROUND_CTRL =
  'map-ctrl flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-card text-foreground shadow-md sm:h-12 sm:w-12 sm:shadow-[0_0_4px_3px_rgba(0,0,0,0.075)]'

// Кадастр ČÚZK (RUIAN, слои участков): публичный ArcGIS REST с CORS.
const CUZK_PARCEL_URL = 'https://ags.cuzk.cz/arcgis/rest/services/RUIAN/MapServer/5/query'

// PB-22 §4: палитра hex живёт в CSS-токенах (index.css :root) — слои
// карты читают значения из переменных, fallback = значение токена
// (прецедент: getPropertyValue --dev-neg/--dev-pos в ensureAreaLayers).
const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

// Слой «без базовой карты»: когда пользователь выключает base, под
// подложкой остаётся нейтральный фон (стиль-заглушка), а не пустота.
const MINIMAL_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'pb-plain-bg',
      type: 'background',
      paint: { 'background-color': cssVar('--pb-map-plain-bg', '#e9edf1') },
    },
  ],
}

const EMPTY_FC = { type: 'FeatureCollection', features: [] } as unknown as GeoJSON.FeatureCollection

function bboxOf(m: maplibregl.Map): string {
  const b = m.getBounds()
  return `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`
}

// --- PB-1 (пункт 4): состояние карты в URL (#/map?lat&lng&zoom&фильтры
// &layers&sort&sheet). Восстановление — при загрузке и при навигации
// back/forward; запись — replaceState при pan/sheet, pushState при
// применении фильтров (кнопка «назад» откатывает фильтры, а не только
// положение карты).
interface MapState {
  lat: string
  lng: string
  zoom: string
  country: string
  deal_type: string
  property_type: string
  price_min: string
  price_max: string
  area_min: string
  area_max: string
  rooms: string
  condition: string
  ownership_type: string
  sort: string
  layers: string[]
  sheet: string
  // PB-21: выбранная зона (id) для боковой панели свойств — additive
  // URL-параметр (deep-link: #/map?...&zone=123).
  zone: string
}

type FilterDraft = Pick<
  MapState,
  | 'country'
  | 'deal_type'
  | 'property_type'
  | 'price_min'
  | 'price_max'
  | 'area_min'
  | 'area_max'
  | 'rooms'
  | 'condition'
  | 'ownership_type'
>

const DEFAULT_STATE: MapState = {
  lat: '',
  lng: '',
  zoom: '',
  country: 'CZ',
  deal_type: '',
  property_type: '',
  price_min: '',
  price_max: '',
  area_min: '',
  area_max: '',
  rooms: '',
  condition: '',
  ownership_type: '',
  sort: 'date_desc',
  // PB-57: districts в дефолте — прежний дефолтный вид (choropleth виден)
  // сохраняется; URL layers= пишется только при отличии от этого дефолта.
  layers: ['base', 'districts'],
  sheet: '',
  zone: '',
}

const FILTER_KEYS: Array<keyof MapState> = [
  'country',
  'deal_type',
  'property_type',
  'price_min',
  'price_max',
  'area_min',
  'area_max',
  'rooms',
  'condition',
  'ownership_type',
  'sort',
]

const draftOf = (s: MapState): FilterDraft => ({
  country: s.country,
  deal_type: s.deal_type,
  property_type: s.property_type,
  price_min: s.price_min,
  price_max: s.price_max,
  area_min: s.area_min,
  area_max: s.area_max,
  rooms: s.rooms,
  condition: s.condition,
  ownership_type: s.ownership_type,
})

const inList = (v: string, list: readonly string[]): boolean => (list as readonly string[]).includes(v)

// Разбор hash с санитизацией (образец C52 sanitizeQuery в ListPage):
// мусорные значения отбрасываются, дефолты подставляются.
function parseMapState(meta: Meta): MapState {
  const s: MapState = { ...DEFAULT_STATE, layers: [...DEFAULT_STATE.layers] }
  const raw = window.location.hash.replace(/^#/, '')
  const qi = raw.indexOf('?')
  if (qi < 0) return s
  const sp = new URLSearchParams(raw.slice(qi + 1))
  const num = (v: string | null, min: number, max: number): string => {
    if (v == null) return ''
    const f = parseFloat(v)
    return Number.isFinite(f) && f >= min && f <= max ? String(f) : ''
  }
  s.lat = num(sp.get('lat'), -90, 90)
  s.lng = num(sp.get('lng'), -180, 180)
  const z = sp.get('zoom')
  s.zoom = z != null && /^\d{1,2}$/.test(z) && Number(z) >= 0 && Number(z) <= 22 ? z : ''
  const c = sp.get('country')
  if (c != null && /^[A-Z]{2}$/.test(c)) s.country = c
  const d = sp.get('deal_type')
  if (d != null && meta.deal_types.includes(d)) s.deal_type = d
  const pt = sp.get('property_type')
  if (pt != null && inList(pt, PROPERTY_TYPES)) s.property_type = pt
  for (const k of ['price_min', 'price_max', 'area_min', 'area_max'] as const) {
    const v = sp.get(k)
    if (v != null) {
      const f = parseFloat(v)
      if (Number.isFinite(f) && f >= 0) s[k] = String(f)
    }
  }
  const r = sp.get('rooms')
  if (r != null && ((/^\d{1,2}$/.test(r) && Number(r) >= 1 && Number(r) <= 32) || inList(r, ROOM_EXTRA))) s.rooms = r
  const cond = sp.get('condition')
  if (cond != null && inList(cond, CONDITIONS)) s.condition = cond
  const own = sp.get('ownership_type')
  if (own != null && inList(own, OWNERSHIPS)) s.ownership_type = own
  const sort = sp.get('sort')
  if (sort != null && inList(sort, SORT_VALUES)) s.sort = sort
  if (sp.has('layers')) {
    s.layers = (sp.get('layers') ?? '')
      .split(',')
      .filter((x) => inList(x, LAYER_IDS))
      .filter((x, i, arr) => arr.indexOf(x) === i)
  }
  if (sp.get('sheet') === 'expanded') s.sheet = 'expanded'
  // PB-21: выбранная зона боковой панели — deep-link (zone=<id>).
  const zn = sp.get('zone')
  if (zn != null && /^\d{1,10}$/.test(zn)) s.zone = zn
  return s
}

function serializeMapState(
  s: MapState,
  view: { lat: string; lng: string; zoom: string },
  sheet: SheetPos,
): string {
  const sp = new URLSearchParams()
  if (view.lat) sp.set('lat', view.lat)
  if (view.lng) sp.set('lng', view.lng)
  if (view.zoom) sp.set('zoom', view.zoom)
  for (const k of FILTER_KEYS) {
    if (s[k] !== DEFAULT_STATE[k]) sp.set(k, String(s[k]))
  }
  if (s.layers.join(',') !== DEFAULT_STATE.layers.join(',')) sp.set('layers', s.layers.join(','))
  if (sheet === 'expanded') sp.set('sheet', 'expanded')
  // PB-21: выбранная зона — additive-параметр (замена sheet-параметра:
  // sheet хранит положение шторки, zone — выбранную зону панели).
  if (s.zone) sp.set('zone', s.zone)
  const q = sp.toString()
  return `#/map${q ? `?${q}` : ''}`
}

function viewOf(map: maplibregl.Map | null): { lat: string; lng: string; zoom: string } {
  if (!map) return { lat: '', lng: '', zoom: '' }
  const c = map.getCenter()
  return {
    lat: c.lat.toFixed(5),
    lng: c.lng.toFixed(5),
    zoom: String(Math.round(map.getZoom() * 100) / 100),
  }
}

// Пары «min ≤ max» для числовых диапазонов (тот же инвариант, что в
// ListPage и search-конфигурациях).
function rangeBad(min: string, max: string): boolean {
  const a = min === '' ? null : parseFloat(min)
  const b = max === '' ? null : parseFloat(max)
  if (a == null && b == null) return false
  if (a != null && (!Number.isFinite(a) || a < 0)) return true
  if (b != null && (!Number.isFinite(b) || b < 0)) return true
  return a != null && b != null && a > b
}

// --- PB-1 (пункт 5): слои поверх основной карты. cadastral и heat
// рисуются ПОД зонами (pb-areas-fill), чтобы полигоны зон оставались
// кликабельными и видимыми.

// PB-6 (пункт 1): палитра ценового choropleth — те же hue-позиции, что
// у legend-pill (.map-grad): визуализация данных, не семантический
// токен UI (прецедент: палитра heatmap-color в index.css).
// PB-17 (пункт 1): истинный облик Valuo — радужная шкала цен
// green→yellow→orange→red-розовый; ядро наивысших цен (Прага) =
// розово-красное. Hue-позиции — из собственной Valuo-рампы PB-6
// (git e239f4d: 152°/47°/21°); верхний стоп сдвинут с чистого красного
// (#b42318) на розово-красный (#d94f6e, ~346°) по заданию. Направление
// PB-15/16 («убрать радугу, охладить палитру») построено по затемнённому
// эталону (welcome-оверлей) и откатывается PB-17.
// PB-16 (пункт 2) сохранён: count=0-зоны крашены C0 рампы — светлых
// «дырок» внутри страны нет (C0 — теперь зелёный конец радуги).
// PB-19 (пункт 2): мягкая палитра Valuo — пастельная зелёно-жёлтая
// база (C0 светлый зелёно-lime, C1 светло-жёлто-зелёный) + мягкий
// песочный оранжевый (C2, насыщенность снижена против #ea580c) +
// тёплое красное ядро (C3). Направление green→yellow→orange→red
// сохранено (эталон Valuo — не холодная палитра PB-15/16). C0 —
// одновременно nodata (PB-16, пункт 2: сплошное покрытие).
// PB task1 §2: палитра Valuo — зелёный→жёлто-зелёный→жёлтый→оранжевый→
// красный (5 стопов); розово-красное ядро PB-17/19/20 заменено на
// истинный красный. Hex здесь — fallback; источник истины — токены
// --pb-choro-c0..c4 в index.css.
const choroColors = (): readonly string[] => [
  cssVar('--pb-choro-c0', '#52b374'),
  cssVar('--pb-choro-c1', '#87d92f'),
  cssVar('--pb-choro-c2', '#d1ff00'),
  cssVar('--pb-choro-c3', '#ffd500'),
  cssVar('--pb-choro-c4', '#ff3300'),
]
// PB-17/18: полупрозрачность municipal-уровня на близких зумах.
// PB-19 (пункт 4): на зуме страны municipal-слой скрыт (виден уровень
// регионов, fill-opacity 0.37 — Valuo-полупрозрачность).
// PB-57 (пункт 3): честность под оверлеями — municipal-заливка убавлена
// 0.75 → 0.5: подложка различима под слоями (эталон читаемости — Valuo:
// regional-уровень 0.373, municipal-rampe high-saturation стопов c0..c4
// остаётся идентифицируемой при 50% просвечивания фона; прежние 0.75
// скрывали basemap почти полностью).
const CHORO_FILL_OPACITY = 0.5
// PB-17 (пункт 2): лёгкое сглаживание — R=10 км, своё ×10: приоритет —
// соответствие цвета собственному значению муниципалитета (Valuo красит
// per-municipality, шаги между соседями видимы и допустимы).
const CHORO_SMOOTH_R_KM = 10
const CHORO_SMOOTH_OWN_W = 10
// PB-17 (пункт 3): видимые серые границы муниципалитетов (Valuo: чётко
// видны) — заметная серая, не чёрная.
const choroBorder = (): string => cssVar('--pb-choro-border', '#9aa2ac')
// PB-18 (пункт 1): зум страны — единый порог для подписи «Česko»
// (PB-17, пункт 5а) и переключения уровня choropleth: ≤ порога —
// уровень регионов (агрегация до краёв), > порога — municipal-уровень.
const CHORO_COUNTRY_ZOOM_MAX = 7.6
// PB-29: верхняя граница municipal-choropleth (Valuo: на городском
// зуме — набор объектов-пинов, не закрашенные области; z14 у Valuo
// ещё без пинов и без заливок, z15 — пины). > порога полигоны
// municipal-уровня скрываются; пины появляются с z ≥ 15
// (ZONE_PIN_MIN_ZOOM).
const CHORO_CITY_ZOOM_MAX = 14
// PB-18 (пункт 2): толстые серые границы уровня регионов (Valuo:
// толстые тёмно-серые контуры; при агрегации линии крупнеют сами).
// PB-19 (пункт 3): контур ещё толще и темнее — width 3; PB-20
// (пункт 2): тон границы — нейтрально-серый #757575 (без синего
// оттенка #6b7280); municipal-уровень сохраняет #9aa2ac width 1
// (PB-17: на близких зумах принят).
const choroRegionBorder = (): string => cssVar('--pb-choro-region-border', '#838383')
const CHORO_REGION_BORDER_W = 3
// PB task2 (пункт 1): hover региона — подсветка Valuo: fillOpacity ×1.8
// (0.37 → 0.67) + зелёная обводка #247e43 (feature-state 'hover');
// ширина линии hover — на 1px больше базовой.
const CHORO_REGION_FILL_OPACITY = 0.37
const REGION_HOVER_FILL_OPACITY = 0.67
const choroRegionHover = (): string => cssVar('--pb-choro-region-hover', '#247e43')
// PB-18 (пункт 3): крупные города Чехии — additive-подписи поверх
// choropleth на зуме страны (Valuo: названия городов поверх полигонов).
// Имена + координаты — стандартный географический справочник крупнейших
// городов ЧР (Wikipedia); состав — по заданию PB-18 (≥8–12).
const CITY_LABELS: Array<{ name: string; lat: number; lng: number }> = [
  { name: 'Praha', lat: 50.0875, lng: 14.4213 },
  { name: 'Brno', lat: 49.1951, lng: 16.6068 },
  { name: 'Ostrava', lat: 49.8218, lng: 18.2913 },
  { name: 'Plzeň', lat: 49.7475, lng: 13.3765 },
  { name: 'Liberec', lat: 50.7663, lng: 15.0562 },
  { name: 'Olomouc', lat: 49.5938, lng: 17.2509 },
  { name: 'Pardubice', lat: 50.0343, lng: 15.7778 },
  { name: 'Hradec Králové', lat: 50.2092, lng: 15.8333 },
  { name: 'Ústí nad Labem', lat: 50.6607, lng: 14.0399 },
  { name: 'České Budějovice', lat: 48.9745, lng: 14.474 },
  { name: 'Karlovy Vary', lat: 50.2314, lng: 12.8969 },
  { name: 'Kladno', lat: 50.1473, lng: 14.103 },
  // PB-19 (пункт 4): состав расширен до 20 — Valuo-эталон подписывает
  // крупнейшие города регионов; координаты — тот же справочник
  // (Wikipedia).
  { name: 'Děčín', lat: 50.7822, lng: 14.203 },
  { name: 'Most', lat: 50.503, lng: 13.423 },
  { name: 'Mladá Boleslav', lat: 50.413, lng: 14.903 },
  { name: 'Jihlava', lat: 49.396, lng: 15.585 },
  { name: 'Znojmo', lat: 48.856, lng: 16.047 },
  { name: 'Cheb', lat: 50.081, lng: 12.374 },
  { name: 'Opava', lat: 49.938, lng: 18.292 },
  { name: 'Karviná', lat: 49.854, lng: 18.542 },
  // PB-20 (пункт 3): состав расширен до 32 — плотность подписей на
  // зуме страны выше (Valuo: крупнейшие города всех регионов);
  // координаты — тот же справочник (Wikipedia).
  { name: 'Zlín', lat: 49.2241, lng: 17.6628 },
  { name: 'Teplice', lat: 50.6394, lng: 13.8231 },
  { name: 'Prostějov', lat: 49.4724, lng: 17.1134 },
  { name: 'Přerov', lat: 49.4544, lng: 17.4513 },
  { name: 'Kolín', lat: 50.0273, lng: 15.204 },
  { name: 'Příbram', lat: 49.6869, lng: 14.1417 },
  { name: 'Trutnov', lat: 50.5632, lng: 15.9119 },
  { name: 'Český Těšín', lat: 49.7467, lng: 18.6261 },
  { name: 'Česká Lípa', lat: 50.7024, lng: 14.5439 },
  { name: 'Břeclav', lat: 48.7574, lng: 16.8937 },
  { name: 'Kroměříž', lat: 49.3045, lng: 17.3924 },
  { name: 'Chomutov', lat: 50.4622, lng: 13.4177 },
]

// --- PB-21: пины зон на близком зуме (Valuo: object/estimate-пины на
// городском зуме) + левая боковая панель свойств зоны по клику на пин.
// Additive-only: пины не трогают choropleth/chrome/PB-20-визуал, нижняя
// шторка (sheet) остаётся независимой.
// Порог: пины видны ТОЛЬКО на городском зуме (Valuo markerBoundaryLevel
// = 15; PB task2 пункт 3: пузыри цен на глубоком зуме z≈15) — на зуме
// страны (≤ 7.6) их нет вовсе (Valuo: country-вид чистый).
const ZONE_PIN_MIN_ZOOM = 15
// PB-23/PB-26: пер-объектные пины (object_points) — PB-29: единый порог
// с зональными (Valuo: на z15 видны И зональные estimate-пины, И
// per-object pink-rect пины с ценой; бэкенд отдаёт ряд object_points
// с z15 — objectPointsMinZoom, live U30_map).
const OBJECT_PIN_MIN_ZOOM = ZONE_PIN_MIN_ZOOM
// Палитра пинов — в index.css (.map-pin-estimate/.map-pin-zone-count/
// .map-pin-zone-sale). PB-22 §2: composite Valuo — white-card + цветной
// chip 22×22 + лейбл Helvetica/Arial 12px #0F2830 (не Montserrat):
// estimate — violet-семейство, count — grey-light / yellow-light
// (данные-визуализация, не theme-токены — прецедент choropleth-палитры
// + палитра Valuo §4).

// PB-37: глифы круглых per-object пинов := Valuo circle-container
// (probe: svg w-5 h-5 stroke currentColor внутри inner-круга). Печать
// (seal) с галочкой — js-pin-sale (yellow-light inner); печать с точкой
// — js-pin-active (red-light inner). Пути — вербатим из DOM Valuo
// (.a/reports/pb37_probe_2026-12-13/).
const PIN_ICON_SEAL_CHECK =
  '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.41" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 7.2093203,9.9999473 9.0697904,11.860418 13.255848,7.6743595 m 2.233681,-4.1874437 c 0.191535,0.4632756 0.559257,0.8315278 1.022235,1.0237794 l 1.623353,0.6724763 c 0.46335,0.1919075 0.831444,0.5600108 1.023352,1.0233329 0.191907,0.4633129 0.191907,0.9838911 0,1.4472132 l -0.672002,1.6223206 c -0.192,0.4635364 -0.192279,0.9846548 6.51e-4,1.4479118 l 0.670793,1.621864 c 0.09507,0.229489 0.144093,0.475444 0.144093,0.723816 9.3e-5,0.248466 -0.04884,0.49442 -0.143907,0.723909 -0.09507,0.229582 -0.234419,0.438048 -0.410048,0.613676 -0.175721,0.175629 -0.38428,0.314978 -0.613769,0.409955 l -1.622237,0.672002 c -0.46335,0.191535 -0.831537,0.559257 -1.023816,1.022235 l -0.672467,1.623446 c -0.191908,0.46335 -0.559909,0.831444 -1.023259,1.023352 -0.463257,0.191907 -0.983817,0.191907 -1.447167,0 l -1.622237,-0.672002 c -0.46335,-0.191442 -0.9837234,-0.19107 -1.4467014,0.0011 L 7.6529401,19.158856 C 7.189897,19.350298 6.6697933,19.350112 6.2068711,19.158391 5.743949,18.966576 5.3760596,18.598947 5.1840219,18.136155 L 4.5113782,16.512151 C 4.3198242,16.048894 3.9521395,15.680614 3.4891708,15.488334 L 1.8657339,14.815868 C 1.402635,14.624053 1.0346619,14.256145 0.84268005,13.793167 0.65070558,13.330096 0.65044511,12.809723 0.84195446,12.346466 L 1.513919,10.724229 C 1.7053521,10.260879 1.7049614,9.7405048 1.51284,9.2774336 L 0.84183353,7.6527595 C 0.74669839,7.4232891 0.69771222,7.1773163 0.69767501,6.9288971 c -4e-5,-0.24841 0.0488652,-0.4944013 0.14392596,-0.7239089 C 0.93666166,5.9754899 1.0760109,5.7669591 1.2516951,5.5913307 1.42737,5.4157023 1.6359287,5.2764182 1.8654642,5.1814226 L 3.487729,4.5094394 C 3.950586,4.3180436 4.3185963,3.9508147 4.5109875,3.4883576 L 5.1834358,1.8648649 C 5.3753433,1.4015427 5.7434373,1.0334394 6.2067316,0.84153197 c 0.4633036,-0.19191307 0.9838631,-0.19191307 1.4471667,0 L 9.2761166,1.5135244 c 0.4633501,0.1914331 0.9837234,0.1910424 1.4467944,-0.00109 l 1.624098,-0.66986227 c 0.463257,-0.19180516 0.98363,-0.19176609 1.446887,1.1163e-4 0.463164,0.19187024 0.831258,0.55987124 1.023166,1.02306314 l 0.672653,1.6239765 z"/></svg>'
const PIN_ICON_SEAL_DOT =
  '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.41" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m 6.3508632,6.3508632 h 0.00941 M 3.1169354,1.5876111 1.5876111,3.1169354 C 1.262173,3.4423735 1.0994445,3.605102 0.9830808,3.7949927 0.87990773,3.9633475 0.80387807,4.1468968 0.75778609,4.3389044 0.70579501,4.5554587 0.70579501,4.7855799 0.70579501,5.2458223 v 2.6805041 c 0,0.4602424 0,0.6903636 0.0519911,0.9069178 0.046092,0.1920076 0.12212164,0.3755288 0.22529471,0.54394 C 1.0994445,9.5670465 1.2621636,9.7298127 1.5876111,10.055251 l 7.2149804,7.214962 c 1.1177422,1.117723 1.6766985,1.676679 2.3210835,1.886017 0.566953,0.184218 1.177561,0.184218 1.74442,0 0.644478,-0.209338 1.203434,-0.768294 2.321158,-1.886017 l 2.08096,-2.08096 c 1.117723,-1.117724 1.676679,-1.67668 1.886017,-2.321158 0.184218,-0.566859 0.184218,-1.177467 0,-1.74442 C 18.946892,10.47929 18.387936,9.9203337 17.270213,8.8025915 L 10.055251,1.5876111 C 9.7298127,1.262173 9.5670465,1.0994445 9.3771842,0.9830808 9.208773,0.87990773 9.0252424,0.80387807 8.8332442,0.75778609 8.61669,0.70579501 8.3865688,0.70579501 7.9263264,0.70579501 H 5.2458223 c -0.4602424,0 -0.6903636,0 -0.9069179,0.0519911 C 4.1468968,0.80387807 3.9633475,0.87990773 3.7949927,0.9830808 3.605102,1.0994445 3.4423829,1.2621636 3.1169354,1.5876111 Z m 3.7043501,4.7632521 c 0,0.2598048 -0.2106175,0.4704223 -0.4704223,0.4704223 -0.2598049,0 -0.4704224,-0.2106175 -0.4704224,-0.4704223 0,-0.2598049 0.2106175,-0.4704224 0.4704224,-0.4704224 0.2598048,0 0.4704223,0.2106175 0.4704223,0.4704224 z"/></svg>'
// PB-36: building-глиф count-чипа := Valuo js-pin-flat — рамка с
// оконной сеткой (пиксельный разбор probe6); stroke currentColor.
const PIN_ICON_BUILDING =
  '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3.5" y="2.5" width="13" height="15" rx="1.5"/><path d="M8.2 2.5v15M11.8 2.5v15M3.5 10h13"/></svg>'

// PB-62 (ось 2): тултип grey-пина := Valuo legend «Neodpovídá filtru»
// (pb39-отчёт §1: grey = «Neodpovídá filtru»). Лексика пинов карты
// фиксирована вне локали — прецедент PB-8/PB-36 (count-пины «N prodejů»).
const PIN_NO_MATCH_TIP = 'Neodpovídá filtru'
// PB-39: estimate-чип glyph := Valuo js-pin-estimate — house svg363,
// тот же глиф, что у sale/active-чипов (probe 13.12: одинаковый
// svg-путь у всех трёх палитр) → PIN_ICON_BUILDING. Star-иконка PB-25
// удалена: probe 13.12 не подтвердил star/olive в эталоне.

// Центроид полигона зоны (позиция пинов зоны): внешнее кольцо первого
// полигона — средняя вершина (bounding-box центроид Municipal-границ).
function ringCentroid(ring: number[][]): [number, number] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of ring) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

function polygonCentroid(geom: GeoJSON.Geometry | null | undefined): [number, number] | null {
  if (!geom) return null
  if (geom.type === 'Point') return [geom.coordinates[0], geom.coordinates[1]]
  if (geom.type === 'Polygon') {
    const ring = geom.coordinates[0]
    return ring && ring.length > 0 ? ringCentroid(ring) : null
  }
  if (geom.type === 'MultiPolygon') {
    const poly = geom.coordinates[0]
    const ring = poly && poly[0]
    return ring && ring.length > 0 ? ringCentroid(ring) : null
  }
  return null
}

// PB-21: чешское склонение числительных (пины/панель: «1 objekt»,
// «3 objekty», «120 objektů») — чешская лексика фиксирована вне локали
// (прецедент chrome PB-8: Koupě/Pronájem/Filtrovat).
function czPlural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one
  if (n >= 2 && n <= 4) return few
  return many
}

// PB-26 (bag B1): тип жилья в map-сайдбаре — лексика Valuo фиксирована
// вне локали (прецедент chrome PB-4/5/6/7): ru-перевод «квартира» —
// русизм; Valuo пишет «Byt»/«Dům»/«Chata».
const PROPERTY_TYPE_LABELS: Record<string, string> = {
  flat: 'Byt',
  house: 'Dům',
  cottage: 'Chata',
}

// Цена за м² зоны (сглаженная ppsm_smooth) → цвет квантильной шкалы:
// квартили p25/p50/p75 по текущей зоне выборке. PB-15 (пункт 3): цвет —
// от СГЛАЖЕННОГО значения (kernel по соседям против зернистости);
// PB-15 (пункт 2): count=0-зоны — самый светлый tint CHORO_NODATA
// (case-враппер), data-зоны (count ≥ 1) — в градиенте; зона без цены
// (null/0) — нижний tint шкалы (C0); если цен нет вовсе (старый сервер,
// мок-фикстуры тестов) — fallback на выражение dev_class (прежнее
// поведение).
// Тип возврата — unknown (прецедент heatWeightExpr): литералы step/match с
// динамическими границами не подстраиваются под tuple-союз style-spec; на
// месте использования значение приводится к допустимому значению свойства
// ('fill-color' — ColorSpecification = string | выражение).
// PB-18: dev_class-fallback (старый сервер / мок-фикстуры) и nodata-
// враппер — общие для обоих уровней choropleth (municipal и region):
// single source of truth рампы (RULES §2).
function devClassMatch(accent: string, accentHi: string, muted: string): unknown {
  return [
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
  ]
}

// PB-15 (пункт 2): count=0 — светлый tint; иначе inner-выражение.
function nodataCase(inner: unknown): unknown {
  return ['case', ['==', ['get', 'count'], 0], choroColors()[0], inner]
}

// Квантили p20/p40/p60/p80 выборки значений (PB-18: обобщение расчёта
// areaFillColor; single source of truth). PB task1 §2: палитра на
// 5 стопов — 4 корзины квантилей. null — выборка мала или границы
// вырождены.
function quantileBins(
  vals: number[],
): { b20: number; b40: number; b60: number; b80: number } | null {
  if (vals.length < 4) return null
  vals.sort((a, b) => a - b)
  const at = (p: number): number => {
    const i = (vals.length - 1) * p
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    return vals[lo] + (vals[hi] - vals[lo]) * (i - lo)
  }
  const b20 = at(0.2)
  const b40 = at(0.4)
  const b60 = at(0.6)
  const b80 = at(0.8)
  if (!(b20 < b40 && b40 < b60 && b60 < b80)) return null
  return { b20, b40, b60, b80 }
}

function areaFillColor(
  gj: GeoJSON.FeatureCollection | null,
  accent: string,
  accentHi: string,
  muted: string,
): unknown {
  const vals: number[] = []
  for (const f of gj?.features ?? []) {
    const p = f.properties as
      | { ppsm_smooth?: number | null; count?: number }
      | null
    const v = p?.ppsm_smooth
    if ((p?.count ?? 0) > 0 && v != null && v > 0) vals.push(v)
  }
  const bins = quantileBins(vals)
  if (!bins) return nodataCase(devClassMatch(accent, accentHi, muted))
  // PB-14 (пункт 1): default шкалы — C0 (нижний стоп), а не muted:
  // зона без цены (coalesce → -1) всё равно в шкале (полное
  // покрытие data-зон). PB-15 (пункт 3): шкала — по ppsm_smooth.
  // PB-17 (пункт 2): step по квантильным корзинам — Valuo красит
  // per-municipality (шаги между соседями видимы и допустимы);
  // непрерывный interpolate PB-16 построен по затемнённому эталону.
  const ppsm = ['coalesce', ['get', 'ppsm_smooth'], -1]
  const c = choroColors()
  return nodataCase([
    'case',
    ['<', ppsm, bins.b20],
    c[0],
    ['<', ppsm, bins.b40],
    c[1],
    ['<', ppsm, bins.b60],
    c[2],
    ['<', ppsm, bins.b80],
    c[3],
    c[4],
  ])
}

// PB-18 (пункт 1): цвет уровня регионов — корзины цены региона;
// count=0 / нет цены — CHORO_NODATA (C0): сплошное покрытие на зуме
// страны (инвариант PB-16/17). PB-19 (пункт 1): значение —
// устойчивая медиана ppsm_med_minor (бэкенд: winsorized-медиана
// муниципалитетных ppsm; fallback ppsm_minor — старое поведение для
// серверов/моков до PB-19), а корзины СЖАТЫ: C3 — только топ-регион,
// C2 — только near-top (≥75% top-1), C1 — верхний квартиль и выше,
// C0 — низкие. PB-24 (пункт 1): orange/red зарезервированы за пиковым
// ядром — ранжированный second, далёкий от top (центральный край,
// Středočeský ~63% top), понижен в C1 (лайм); правило относительное
// (квантилизация ранга), не абсолютные пороги.
// Компактное красное ядро (Прага) вместо розовой полосы по связкам
// блоков (Valuo: красный только в Праге).
function regionFillColor(
  gj: GeoJSON.FeatureCollection | null,
  accent: string,
  accentHi: string,
  muted: string,
): unknown {
  const vals: number[] = []
  for (const f of gj?.features ?? []) {
    const p = f.properties as
      | { ppsm_minor?: number | null; ppsm_med_minor?: number | null; count?: number }
      | null
    const v = p?.ppsm_med_minor ?? p?.ppsm_minor
    if ((p?.count ?? 0) > 0 && v != null && v > 0) vals.push(v)
  }
  if (vals.length < 2) return nodataCase(devClassMatch(accent, accentHi, muted))
  vals.sort((a, b) => a - b)
  const at = (q: number): number => {
    const i = (vals.length - 1) * q
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    return vals[lo] + (vals[hi] - vals[lo]) * (i - lo)
  }
  const top = at(1)
  // PB-24 (пункт 1): оранжевый/красный — только near-top и топ-регион
  // (компактное ядро Праги). PB task1 §2: палитра Valuo на 5 стопов —
  // жёлтая полоса (≥60% выборки) между лаймом и оранжевым.
  const nearTop = top * 0.75
  const p60 = at(0.6)
  const p25 = at(0.25)
  const ppsm = ['coalesce', ['get', 'ppsm_med_minor'], ['get', 'ppsm_minor'], -1]
  const c = choroColors()
  return nodataCase([
    'case',
    ['>=', ppsm, top],
    c[4],
    ['>=', ppsm, nearTop],
    c[3],
    ['>=', ppsm, p60],
    c[2],
    ['>=', ppsm, p25],
    c[1],
    c[0],
  ])
}

// --- PB-15 (пункт 3): kernel-сглаживание ценового поля против
// муниципалитетной зернистости (Valuo: крупный сплошной плавный узор,
// не рваные пятна). После загрузки ВСЕХ geojson-чанков для каждой фичи
// ppsm_smooth = взвешенное среднее собственной цены и цен соседних
// муниципалитетов. PB-17 (пункт 2): ядро гауссово w = exp(−2·(d/R)²)
// (R = CHORO_SMOOTH_R_KM = 10 км), вес участника — 1, собственное
// значение ×10 (CHORO_SMOOTH_OWN_W): приоритет — соответствие цвета
// собственному значению (Valuo красит per-municipality; лёгкое
// сглаживание гасит зернистость, но не стирает шаги). Цвет —
// от ppsm_smooth; raw count/ppsm_minor — в properties (попап/список,
// additive). Соседи — grid-индекс (ячейки R×R): 7254..13090 фич
// клиентски приемлемо.
const KM_LAT = 111.32
// cos(50°) — средняя широта ЧР; фиксирован для ячеек и расстояний
// (сходимость grid-индекса и ядра).
const COS_LAT50 = Math.cos((50 * Math.PI) / 180)

function featureCentroid(geom: GeoJSON.Geometry | undefined): [number, number] | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      minX = Math.min(minX, node[0] as number)
      maxX = Math.max(maxX, node[0] as number)
      minY = Math.min(minY, node[1] as number)
      maxY = Math.max(maxY, node[1] as number)
      return
    }
    for (const n of node) walk(n)
  }
  // GeoJSON.Geometry — объект {type, coordinates}; walk спускается
  // только по массивам, поэтому вход — coordinates (иначе центроид
  // всегда null и сглаживание молча отключается).
  walk(geom && 'coordinates' in geom ? geom.coordinates : undefined)
  if (!Number.isFinite(minX)) return null
  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

// Bounding-box полигона ([minX, minY, maxX, maxY]) — PB task2:
// drill-down региона (fitBounds по bbox полигона, пункт 2) и кластер
// цен на глубоком зуме (fitBounds по extent продаж, пункт 3). Обход —
// тот же, что у featureCentroid.
function featureExtent(
  geom: GeoJSON.Geometry | null | undefined,
): [number, number, number, number] | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      minX = Math.min(minX, node[0] as number)
      maxX = Math.max(maxX, node[0] as number)
      minY = Math.min(minY, node[1] as number)
      maxY = Math.max(maxY, node[1] as number)
      return
    }
    for (const n of node) walk(n)
  }
  walk(geom && 'coordinates' in geom ? geom.coordinates : undefined)
  if (!Number.isFinite(minX)) return null
  return [minX, minY, maxX, maxY]
}

interface SmoothFeature {
  geometry: GeoJSON.Geometry | undefined
  properties: {
    count?: number
    ppsm_minor?: number | null
    ppsm_smooth?: number | null
  }
}

function smoothPpsm(features: SmoothFeature[]): void {
  const R = CHORO_SMOOTH_R_KM
  const dLat = R / KM_LAT
  const dLng = R / (KM_LAT * COS_LAT50)
  const grid = new Map<string, number[]>()
  const cx: Array<number | undefined> = []
  const cy: Array<number | undefined> = []
  const val: Array<number | null> = []
  features.forEach((f, i) => {
    const c = featureCentroid(f.geometry)
    if (!c) return
    const v = f.properties.ppsm_minor != null && f.properties.ppsm_minor > 0 ? f.properties.ppsm_minor : null
    cx[i] = c[0]
    cy[i] = c[1]
    val[i] = v
    const key = `${Math.floor(c[0] / dLng)}:${Math.floor(c[1] / dLat)}`
    const arr = grid.get(key)
    if (arr) arr.push(i)
    else grid.set(key, [i])
  })
  features.forEach((f, i) => {
    const xi = cx[i]
    const yi = cy[i]
    if (xi == null || yi == null) return
    const gx = Math.floor(xi / dLng)
    const gy = Math.floor(yi / dLat)
    let sw = 0
    let swv = 0
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const arr = grid.get(`${gx + dx}:${gy + dy}`)
        if (!arr) continue
        for (const j of arr) {
          const v = val[j]
          if (v == null) continue
          const xj = cx[j] as number
          const yj = cy[j] as number
          const d = Math.hypot((yj - yi) * KM_LAT, (xj - xi) * KM_LAT * COS_LAT50)
          if (d > R) continue
          const w = Math.exp(-2 * (d / R) * (d / R))
          const nw = w * (j === i ? CHORO_SMOOTH_OWN_W : 1)
          sw += nw
          swv += nw * v
        }
      }
    }
    if (sw > 0) f.properties.ppsm_smooth = Math.round(swv / sw)
  })
}

// PB-57 (пункт 2): bidirectional-toggle требует честного снятия слоёв —
// click-хендлер municipal-уровня хранится в ref (прецедент
// regionLayerHandlersRef): после removeLayer прежний хендлер снимается,
// иначе повторное создание слоя навешивало бы дубли (location.hash —
// идемпотентен, но дубли обработчиков — дефект честности).
const areaLayerHandlersRef = new WeakMap<
  maplibregl.Map,
  { click: (e: maplibregl.MapLayerMouseEvent) => void }
>()

function ensureAreaLayers(
  map: maplibregl.Map,
  gj: GeoJSON.FeatureCollection | null,
  onAreaClick: (id: number) => void,
) {
  const cs = getComputedStyle(document.documentElement)
  const accent = cs.getPropertyValue('--dev-neg').trim() || '#177245'
  const accentHi = cs.getPropertyValue('--dev-pos').trim() || '#b42318'
  const muted = cs.getPropertyValue('--muted-foreground').trim() || '#5c6470'
  const fillColor = areaFillColor(gj, accent, accentHi, muted)
  const src = map.getSource('pb-areas') as maplibregl.GeoJSONSource | undefined
  if (!src) {
    if (!gj) return
    map.addSource('pb-areas', { type: 'geojson', data: gj })
    map.addLayer({
      id: 'pb-areas-fill',
      type: 'fill',
      source: 'pb-areas',
      paint: {
        'fill-color': fillColor as string,
        // PB-6 (пункт 1): choropleth — главный холст карты, заливка
        // читаемая (прежние 0.28 — под номерные маркеры количества).
        // PB-15 (пункт 1): 0.75 — радужная рампа при высоком opacity
        // даёт Valuo-присутствие, пастельный wash (0.4) — нет.
        'fill-opacity': CHORO_FILL_OPACITY,
      },
    })
    // PB-17 (пункт 3): видимые серые границы муниципалитетов (Valuo:
    // чётко видны) — слой НАД fill: границы читаются; ширина 1
    // закрывает топологические hairline-щели между соседними
    // муниципалитетами (белых нитей нет).
    map.addLayer({
      id: 'pb-areas-line',
      type: 'line',
      source: 'pb-areas',
      paint: { 'line-color': choroBorder(), 'line-width': 1, 'line-opacity': 1 },
    })
    const prevClick = areaLayerHandlersRef.get(map)
    if (prevClick) map.off('click', 'pb-areas-fill', prevClick.click)
    const click = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id
      if (id) onAreaClick(Number(id))
    }
    map.on('click', 'pb-areas-fill', click)
    areaLayerHandlersRef.set(map, { click })
  } else {
    src.setData(gj ?? EMPTY_FC)
    // Квантильные границы пересчитываются под новую выборку.
    map.setPaintProperty('pb-areas-fill', 'fill-color', fillColor as string)
  }
  applyChoroplethZoom(map)
}

// PB-18 (пункт 1): zoom-dependent переключение уровня choropleth —
// зум страны (≤ CHORO_COUNTRY_ZOOM_MAX): слой регионов виден,
// municipal скрыт; близкий зум: обратно. Императивно (moveend + после
// создания слоёв) — visibility не принимает zoom-выражения в style-
// спецификации MapLibre; порог единый с подписью «Česko».
function applyChoroplethZoom(map: maplibregl.Map) {
  const z = map.getZoom()
  const country = z <= CHORO_COUNTRY_ZOOM_MAX
  const city = z > CHORO_CITY_ZOOM_MAX
  const set = (id: string, vis: 'visible' | 'none'): void => {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis)
  }
  set('pb-regions-fill', country ? 'visible' : 'none')
  set('pb-regions-line', country ? 'visible' : 'none')
  set('pb-areas-fill', !country && !city ? 'visible' : 'none')
  set('pb-areas-line', !country && !city ? 'visible' : 'none')
}

// PB-18 (пункт 1): слой регионов на зуме страны — additive к
// municipal-слоям (два уровня вместо замены). Геометрия — тот же
// /api/zones/geojson по ids регионов; значения — ряд regions API
// (ppsm_minor = средневзвешенная sum price / sum area). Обводки
// толще municipal-уровня (Valuo: толстые тёмно-серые контуры).
// PB task2 (пункт 1): hover региона — подсветка Valuo (fillOpacity ×1.8
// + зелёная обводка #247e43 через feature-state 'hover') + тултип
// «название + Průměrná cena: X Kč/m²» (DOM-элемент в контейнере карты).
// PB task2 (пункт 2): клик по региону — drill-down: fitBounds по bbox
// полигона (плавный зум) + onDrill → перезагрузка выборки на moveend
// (легенда ppsm_stats пересчитывается под новый вид — bbox-scoped;
// вложенный уровень — municipal-choropleth при z > CHORO_COUNTRY_ZOOM_MAX).
// Listeners с layerId живут на карте и после removeLayer (style-смена
// base/plain пересоздаёт слои) — прежние хендлеры снимаются явно
// (regionLayerHandlersRef), иначе дубли тултипа после смены стиля.
const regionLayerHandlersRef = new WeakMap<
  maplibregl.Map,
  {
    move: (e: maplibregl.MapLayerMouseEvent) => void
    out: () => void
    click: (e: maplibregl.MapLayerMouseEvent) => void
  }
>()

function ensureRegionLayers(
  map: maplibregl.Map,
  gj: GeoJSON.FeatureCollection | null,
  ctrl?: { onDrill?: () => void },
) {
  const cs = getComputedStyle(document.documentElement)
  const accent = cs.getPropertyValue('--dev-neg').trim() || '#177245'
  const accentHi = cs.getPropertyValue('--dev-pos').trim() || '#b42318'
  const muted = cs.getPropertyValue('--muted-foreground').trim() || '#5c6470'
  const fillColor = regionFillColor(gj, accent, accentHi, muted)
  const src = map.getSource('pb-regions') as maplibregl.GeoJSONSource | undefined
  if (!src) {
    if (!gj) return
    map.addSource('pb-regions', { type: 'geojson', data: gj })
    map.addLayer({
      id: 'pb-regions-fill',
      type: 'fill',
      source: 'pb-regions',
      paint: {
        'fill-color': fillColor as string,
        // Valuo: региональный choropleth ПОЛУПРОЗРАЧЕН (fill-opacity
        // ≈0.373 на всех зумах) — подписи базовой карты просвечивают,
        // полигоны выглядят пастельными. PB task2 (пункт 1): hover —
        // ×1.8 (0.37 → 0.67) через feature-state 'hover'.
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          REGION_HOVER_FILL_OPACITY,
          CHORO_REGION_FILL_OPACITY,
        ],
      },
    })
    // PB-18 (пункт 2): толстые серые границы регионов (Valuo: толстые
    // тёмно-серые контуры) — слой НАД fill, как у municipal-уровня.
    // PB-19 (пункт 3): шире и темнее (CHORO_REGION_BORDER/_W).
    // PB task2 (пункт 1): hover-обводка — зелёная #247e43, +1px.
    map.addLayer({
      id: 'pb-regions-line',
      type: 'line',
      source: 'pb-regions',
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          choroRegionHover(),
          choroRegionBorder(),
        ],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          CHORO_REGION_BORDER_W + 1,
          CHORO_REGION_BORDER_W,
        ],
        'line-opacity': 1,
      },
    })
    // --- PB task2 (пункт 1): hover региона — подсветка + тултип.
    // Тултип — DOM-элемент в контейнере карты (pointer-events: none —
    // карту не перехватывает; позиция следует за курсором). Подсветка —
    // feature-state 'hover' (paint-выражения выше); id фичи — верхний
    // GeoJSON-id (/api/zones/geojson отдаёт id и в properties).
    const prev = regionLayerHandlersRef.get(map)
    if (prev) {
      map.off('mousemove', 'pb-regions-fill', prev.move)
      map.off('mouseout', 'pb-regions-fill', prev.out)
      map.off('click', 'pb-regions-fill', prev.click)
    }
    map.getContainer().querySelectorAll('.map-region-tip').forEach((el) => el.remove())
    const tip = document.createElement('div')
    tip.className = 'map-region-tip'
    tip.setAttribute('role', 'tooltip')
    const tipName = document.createElement('div')
    tipName.className = 'map-region-tip-name'
    const tipPrice = document.createElement('div')
    tipPrice.className = 'map-region-tip-price'
    tip.append(tipName, tipPrice)
    let hoverId: number | string | null = null
    const move = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0]
      if (!f) return
      if (f.id != null && f.id !== hoverId) {
        if (hoverId != null) {
          map.setFeatureState({ source: 'pb-regions', id: hoverId }, { hover: false })
        }
        map.setFeatureState({ source: 'pb-regions', id: f.id }, { hover: true })
        hoverId = f.id
      }
      map.getCanvas().style.cursor = 'pointer'
      const p = f.properties as { name?: string; price_txt?: string | null } | undefined
      tipName.textContent = p?.name ?? ''
      if (p?.price_txt) {
        tipPrice.textContent = `Průměrná cena: ${p.price_txt}`
        tipPrice.style.display = ''
      } else {
        tipPrice.style.display = 'none'
      }
      if (!tip.parentElement) map.getContainer().append(tip)
      const cw = map.getContainer().clientWidth
      const tw = tip.offsetWidth
      const x = e.point.x + 14 + tw > cw ? e.point.x - tw - 14 : e.point.x + 14
      const y = Math.max(4, e.point.y - tip.offsetHeight - 10)
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    const out = () => {
      if (hoverId != null) {
        map.setFeatureState({ source: 'pb-regions', id: hoverId }, { hover: false })
        hoverId = null
      }
      map.getCanvas().style.cursor = ''
      tip.remove()
    }
    map.on('mousemove', 'pb-regions-fill', move)
    map.on('mouseout', 'pb-regions-fill', out)
    // --- PB task2 (пункт 2): клик по региону — drill-down: fitBounds
    // по bbox полигона (плавная анимация) + перезагрузка выборки на
    // moveend (onDrill → reloadAfterMoveRef; легенда пересчитается).
    const click = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0]
      if (!f) return
      const ext = featureExtent(f.geometry)
      if (!ext) return
      map.fitBounds(
        [
          [ext[0], ext[1]],
          [ext[2], ext[3]],
        ],
        { padding: 48, maxZoom: 10, duration: 600 },
      )
      ctrl?.onDrill?.()
    }
    map.on('click', 'pb-regions-fill', click)
    regionLayerHandlersRef.set(map, { move, out, click })
  } else {
    src.setData(gj ?? EMPTY_FC)
    map.setPaintProperty('pb-regions-fill', 'fill-color', fillColor as string)
  }
  applyChoroplethZoom(map)
}

// PB-57 (пункт 2): выключение галочки «Choropleth cen» снимает слои и
// источники с карты (а не скрывает видимость): подложка полностью
// видимa и интерактивна; включение обратно рисует из кэша refs
// (areaGjRef/regionGjRef) без повторного запроса. Хендлеры снимаются
// явно (WeakMap-реестры), tooltip региона — DOM-элемент удаляется.
function removeAreaLayers(map: maplibregl.Map) {
  if (map.getLayer('pb-areas-fill')) map.removeLayer('pb-areas-fill')
  if (map.getLayer('pb-areas-line')) map.removeLayer('pb-areas-line')
  if (map.getSource('pb-areas')) map.removeSource('pb-areas')
  const prev = areaLayerHandlersRef.get(map)
  if (prev) {
    map.off('click', 'pb-areas-fill', prev.click)
    areaLayerHandlersRef.delete(map)
  }
}

function removeRegionLayers(map: maplibregl.Map) {
  if (map.getLayer('pb-regions-fill')) map.removeLayer('pb-regions-fill')
  if (map.getLayer('pb-regions-line')) map.removeLayer('pb-regions-line')
  if (map.getSource('pb-regions')) map.removeSource('pb-regions')
  const prev = regionLayerHandlersRef.get(map)
  if (prev) {
    map.off('mousemove', 'pb-regions-fill', prev.move)
    map.off('mouseout', 'pb-regions-fill', prev.out)
    map.off('click', 'pb-regions-fill', prev.click)
    regionLayerHandlersRef.delete(map)
  }
  map.getContainer().querySelectorAll('.map-region-tip').forEach((el) => el.remove())
}

function ensureCadastralLayer(map: maplibregl.Map, gj: GeoJSON.FeatureCollection | null) {
  const src = map.getSource('pb-cadastr') as maplibregl.GeoJSONSource | undefined
  if (!src) {
    if (!gj) return
    // PB-31 (пункт 1): credit ČÚZK в атрибуции — Valuo указывает «© ČÚZK»
    // (базовый слой включает кадастр RUIAN); PB берёт те же участки с
    // ags.cuzk.cz. Attribution уровня source: MapLibre собирает её в
    // контрол из используемых источников, поэтому credit живёт ровно
    // столько, сколько слой с данными.
    map.addSource('pb-cadastr', { type: 'geojson', data: gj, attribution: '© ČÚZK' })
    map.addLayer(
      {
        id: 'pb-cadastr-line',
        type: 'line',
        source: 'pb-cadastr',
        paint: { 'line-color': cssVar('--pb-cadastral-line', '#c2410c'), 'line-width': 1, 'line-opacity': 0.7 },
      },
      map.getLayer('pb-areas-fill') ? 'pb-areas-fill' : undefined,
    )
  } else {
    src.setData(gj ?? EMPTY_FC)
  }
}

function removeCadastralLayer(map: maplibregl.Map) {
  if (map.getLayer('pb-cadastr-line')) map.removeLayer('pb-cadastr-line')
  if (map.getSource('pb-cadastr')) map.removeSource('pb-cadastr')
}

// Тепловая карта цены за м² (PB-1, пункт 5): вес точки — ppsm_minor,
// нормировка по максимуму текущей выборки. Пустые данные — прозрачный
// слой (источник остаётся, data пустая).
// Тип возврата — unknown: литерал выражения с динамическим максимумом
// не подстраивается под tuple-спецификацию типов maplibre; на месте
// использования приводится к допустимому значению свойства.
function heatWeightExpr(maxW: number): unknown {
  return ['interpolate', ['linear'], ['get', 'w'], 0, 0.1, maxW, 1]
}

function ensureHeatLayer(map: maplibregl.Map, data: MapResponse | null, enabled: boolean) {
  const want =
    enabled && data && data.mode === 'points'
      ? ({
          type: 'FeatureCollection',
          features: data.points
            .filter((p) => p.ppsm_minor != null)
            .map((p) => ({
              type: 'Feature',
              properties: { w: p.ppsm_minor ?? 0 },
              geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
            })),
        } as unknown as GeoJSON.FeatureCollection)
      : null
  const src = map.getSource('pb-heat') as maplibregl.GeoJSONSource | undefined
  if (!want || want.features.length === 0) {
    if (src) src.setData(EMPTY_FC)
    return
  }
  const maxW = Math.max(...want.features.map((f) => (f.properties as { w: number }).w))
  if (!src) {
    map.addSource('pb-heat', { type: 'geojson', data: want })
    map.addLayer(
      {
        id: 'pb-heat-layer',
        type: 'heatmap',
        source: 'pb-heat',
        paint: {
          'heatmap-weight': heatWeightExpr(maxW) as number,
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 8, 16, 24],
          'heatmap-opacity': 0.7,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(33,102,172,0)',
            0.25,
            'rgb(70,130,180)',
            0.5,
            'rgb(222,200,90)',
            0.75,
            'rgb(230,126,34)',
            1,
            'rgb(178,24,43)',
          ],
        },
      },
      map.getLayer('pb-areas-fill') ? 'pb-areas-fill' : undefined,
    )
  } else {
    src.setData(want)
    map.setPaintProperty('pb-heat-layer', 'heatmap-weight', heatWeightExpr(maxW) as number)
  }
}

export default function MapPage({
  meta,
  displayCurrency,
  highlightId,
  tabbarOn,
  onTabbarChange,
}: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  // PB-1: стартовое состояние — из URL (deep-link), один раз при монтировании.
  const [initial] = useState(() => parseMapState(meta))
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const popupRef = useRef<maplibregl.Popup | null>(null)
  const [sheet, setSheet] = useState<SheetPos>(initial.sheet === 'expanded' ? 'expanded' : 'collapsed')
  // PB-21: выбранная зона левой боковой панели свойств (null — панель
  // закрыта); zoneCard/zoneObj — данные панели (статистика зоны + первый
  // объект зоны для блока «Vlastnosti»). Deep-link: initial.zone.
  const [zoneSel, setZoneSel] = useState<number | null>(
    initial.zone ? Number(initial.zone) : null,
  )
  const [zoneCard, setZoneCard] = useState<ZoneCard | null>(null)
  const [zoneObj, setZoneObj] = useState<ObjectItem | null>(null)
  // PB-22 §3: список объектов зоны — «Počet aktivních nabídek» (счёт
  // active) и таблица свойств (первый объект); сброс при смене зоны.
  const [zoneObjList, setZoneObjList] = useState<ObjectItem[] | null>(null)
  // PB-63: полный ряд объектов зоны для списка в панели (сортировка
  // server-side ppsm_asc; null — загрузка или ошибка выборки).
  const [zoneObjects, setZoneObjects] = useState<ObjectItem[] | null>(null)
  // PB-21: версия areaGjRef — пины зон перерисовываются после загрузки
  // municipal-геометрии (центриды); ref маркеров пинов зон (отдельно от
  // markersRef — PB-11-маркеры не трогаем).
  const [areaGjV, setAreaGjV] = useState(0)
  const zonePinMarkersRef = useRef<maplibregl.Marker[]>([])
  // PB-23 (пункт 3): ref маркеров per-object round-пинов (отдельно от
  // zonePinMarkersRef — пины зон не трогаем).
  const objectPointMarkersRef = useRef<maplibregl.Marker[]>([])
  // PB task2 (пункт 3): ref центрального bubble цен (отдельно от
  // пинов зон и per-object-пинов).
  const areaBubbleMarkersRef = useRef<maplibregl.Marker[]>([])
  const [data, setData] = useState<MapResponse | null>(null)
  const [moved, setMoved] = useState(false)
  const [q, setQ] = useState('')
  const [state, setState] = useState<MapState>(initial)
  const [draft, setDraft] = useState<FilterDraft>(() => draftOf(initial))
  const [rangeInvalid, setRangeInvalid] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  // PB-22 §5: onboarding-карточка «Inzerát» — первый визит (флака нет в
  // localStorage); закрытие пишет флаг, карта остаётся свободной.
  const [onboardOpen, setOnboardOpen] = useState(() => !localStorage.getItem(ONBOARD_KEY))
  const [layersOpen, setLayersOpen] = useState(false)
  // PB-8 (пункт 2): легенда отклонений — опциональный слой (чекбокс в
  // поповере «Слои»), по умолчанию ВЫКЛ (как у Valuo: главный легенда-
  // элемент — градиентная pill). Состояние — компонентное: легенда есть
  // UI chrome, а не слой карты; URL-параметр layers=… не меняется.
  const [legendOn, setLegendOn] = useState(false)
  // PB-9 (пункт 2): KPI-полоса агрегатов — opt-in как легенда (Valuo
  // статистический блок не имеет): по умолчанию ВЫКЛ, чекбокс в поповере
  // «Слои»; данные ppsm_stats сохранены полностью.
  const [kpiOn, setKpiOn] = useState(false)
  // PB-10 (пункт 2): нижняя панель (шторка) со счётчиком «N v oblasti» —
  // opt-in как KPI/легенда (у Valuo нижней панели нет): по умолчанию ВЫКЛ,
  // чекбокс в поповере «Vrstvy»; состояние шторки/сортировка/список
  // сохранены полностью — чекбокс включает обратно.
  const [sheetOn, setSheetOn] = useState(false)
  // PB-59 D-01: при включенной шторке в mid/expanded правый кластер
  // прижимается над её верхом — иначе кнопки перекрывают строки списка.
  const sheetRaised = sheetOn && sheet !== 'collapsed'
  const sheetElRef = useRef<HTMLDivElement | null>(null)
  const [raisedBottom, setRaisedBottom] = useState<number | null>(null)
  // Высота шторки контентная (пустой mid — handle+sort ~90px; cap
  // работает только на expanded), а низ шторки выше низа вьюпорта —
  // смещение кластера меряется по фактическому верху шторки.
  useEffect(() => {
    if (!sheetRaised) return
    const measure = () => {
      const el = sheetElRef.current
      if (!el) return
      setRaisedBottom(window.innerHeight - el.getBoundingClientRect().top + 6)
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (sheetElRef.current) ro.observe(sheetElRef.current)
    return () => ro.disconnect()
  }, [sheetRaised])
  // PB-11 (пункт 1): маркеры объектов/количества — opt-in (дефолтный
  // вид Valuo — district-choropleth без маркеров): по умолчанию ВЫКЛ,
  // чекбокс «Markery objektů» в поповере «Vrstvy»; пины/ячейки, их
  // aria и клики сохранены полностью — чекбокс включает обратно.
  const [markersOn, setMarkersOn] = useState(false)
  // PB-4 (пункт 2): поповер «О карте» у круглого info-контрола.
  const [aboutOpen, setAboutOpen] = useState(false)
  // PB-22 §5: закрытие onboarding-карточки — флаг «просмотрено» + снятие.
  const closeOnboard = () => {
    localStorage.setItem(ONBOARD_KEY, '1')
    setOnboardOpen(false)
  }
  // PB-3: метка дополнительной опции select «Комнаты» (kk-нотация и «6+»).
  const roomOptionLabel = (v: string): string => {
    if (v === '6plus') return t('objects.val_sixAndMore')
    if (v.endsWith('kk')) return t('objects.rooms_kk', { count: Number(v.slice(0, -2)) })
    return t('objects.rooms_plus1', { count: Number(v.slice(0, -5)) })
  }
  const [selected, setSelected] = useState<ObjectItem | null>(null)
  // PB-46 (решение владельца 13.12): на desktop клик по per-object-пину
  // открывает левую колонку 464px; ниже xl модель прежняя: пин → шторка
  // (PB-23 §3). PB-58 (директива 14.12): модал поверх scrim закрыт —
  // полные свойства объекта живут в колонке (xl) и в mid-панели шторки
  // (<xl); карта остаётся видимой и интерактивной.
  const [objColOpen, setObjColOpen] = useState(false)
  // PB-46: ref слоя — Escape-обработчик читает его синхронно: два
  // быстрых Escape (до ре-рендера) не закрывают слой дважды.
  const objColRef = useRef(false)
  const openObjLayers = useCallback(() => {
    objColRef.current = true
    setObjColOpen(true)
  }, [])
  const closeObjColumn = useCallback(() => {
    objColRef.current = false
    setObjColOpen(false)
  }, [])
  // PB-63: общий обработчик клика по объекту — пер-объектные круги
  // (эффект ниже) и строки списка объектов зоны в панели района
  // (прецедент PB-62: клик — та же карточка). Desktop ≥xl — колонка
  // Valuo (PB-46); ниже xl — opt-in шторка (PB-23: дефолт ВЫКЛ, клик
  // по пину — явное действие пользователя).
  const openObject = useCallback(
    (id: number) => {
      void getObject(id).then((o) => {
        setSelected(o)
        if (xlRef.current) {
          openObjLayers()
        } else {
          setSheet('mid')
          setSheetOn(true)
        }
      })
    },
    [openObjLayers],
  )
  const xl = useXl()
  const [list, setList] = useState<ObjectItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [zoneError, setZoneError] = useState<string | null>(null)
  const [zonesRetry, setZonesRetry] = useState(0)
  const [cadastralError, setCadastralError] = useState<string | null>(null)
  // PB-1 (пункт 1): автодополнение адреса — состояние комбобокса.
  const [acOpen, setAcOpen] = useState(false)
  const [suggest, setSuggest] = useState<GeocodeResult[] | null>(null)
  // PB-17 (пункт 5a): подпись «Česko» — экранная позиция центра страны.
  const [cesko, setCesko] = useState<{ x: number; y: number } | null>(null)
  // PB-18 (пункт 3): подписи крупных городов — экранная позиция каждого
  // города на зуме страны (null — скрыты: зум города / off-screen).
  const [cityLabels, setCityLabels] = useState<Array<{ name: string; x: number; y: number }> | null>(null)
  const [acIndex, setAcIndex] = useState(-1)
  const cfg = meta.map

  // Refs для замыканий (load/moveend/hashchange читают свежее состояние,
  // не пересоздавая колбэки).
  const stateRef = useRef(state)
  stateRef.current = state
  const sheetRef = useRef(sheet)
  sheetRef.current = sheet
  // PB-21: выбранная зона — ref для writeUrl/hashchange-замыканий.
  const zoneSelRef = useRef(zoneSel)
  zoneSelRef.current = zoneSel
  // PB-46: desktop-брейкпоинт для замыканий обработчиков пинов.
  const xlRef = useRef(xl)
  xlRef.current = xl
  const urlRef = useRef('')
  const qRef = useRef(q)
  qRef.current = q
  const lastDataRef = useRef<MapResponse | null>(null)
  const areaGjRef = useRef<GeoJSON.FeatureCollection | null>(null)
  // PB-18 (пункт 1): geojson слоя регионов (зум страны) — кэш между
  // style.load и перезагрузками данных.
  const regionGjRef = useRef<GeoJSON.FeatureCollection | null>(null)
  const cadastralGjRef = useRef<GeoJSON.FeatureCollection | null>(null)
  const styleKeyRef = useRef('')
  const reloadAfterMoveRef = useRef(false)
  const cadastralTimerRef = useRef<number | null>(null)

  // PB-57 (пункт 1): districts-гейт — municipal/region choropleth
  // рисуется ТОЛЬКО при включённой галочке «Choropleth cen» (тот же
  // layers.includes(...)-паттерн, что у base/cadastral/heat). Выключение
  // снимает слои с карты; данные кэшируются в refs — включение обратно
  // рисует без повторного запроса. Вызывается из трёх точек: style.load
  // (восстановление после смены стиля), layersKey-эффект (toggle) и
  // load()-эффект (данные пришли/опустели).
  const applyAreaLayers = (map: maplibregl.Map) => {
    if (!stateRef.current.layers.includes('districts')) {
      removeAreaLayers(map)
      return
    }
    // PB-58 (директива 14.12): клик по району — НЕ полноэкранный переход
    // на #/zones/<id>, а боковая панель свойств зоны (та же, что у пина
    // зоны): карта остаётся видимой и интерактивной.
    ensureAreaLayers(map, areaGjRef.current, (id) => {
      openZoneSidebarRef.current(id)
    })
  }
  const applyRegionLayers = (map: maplibregl.Map) => {
    if (!stateRef.current.layers.includes('districts')) {
      removeRegionLayers(map)
      return
    }
    ensureRegionLayers(map, regionGjRef.current, {
      onDrill: () => {
        reloadAfterMoveRef.current = true
      },
    })
  }

  const expOf = (c: string | null | undefined) => meta.currencies.find((x) => x.code === c)?.exponent ?? 2

  const clearMarkers = () => {
    for (const m of markersRef.current) m.remove()
    markersRef.current = []
  }

  // Фильтры → параметры API. Цены в фильтре вводятся в мажорных
  // единицах (Кč); в API уходят минорными (ТЗ §5).
  const buildMapQuery = useCallback(
    (s: MapState) => {
      const code = s.country ? meta.market_currencies[s.country] : undefined
      const exponent = meta.currencies.find((c) => c.code === code)?.exponent ?? 2
      const factor = 10 ** exponent
      const toMinor = (v: string): number | undefined => {
        if (v === '') return undefined
        const f = parseFloat(v)
        return Number.isFinite(f) ? Math.round(f * factor) : undefined
      }
      const num = (v: string): number | undefined => {
        if (v === '') return undefined
        const f = parseFloat(v)
        return Number.isFinite(f) ? f : undefined
      }
      return {
        country: s.country || undefined,
        deal_type: s.deal_type || undefined,
        property_type: s.property_type || undefined,
        price_min: toMinor(s.price_min),
        price_max: toMinor(s.price_max),
        area_min: num(s.area_min),
        area_max: num(s.area_max),
        rooms: s.rooms === '' ? undefined : s.rooms,
        condition: s.condition || undefined,
        ownership_type: s.ownership_type || undefined,
      }
    },
    [meta],
  )

  // st — явный снимок состояния: apply/reset/hashchange вызывают load
  // сразу после setState, а stateRef обновляется лишь на рендере — без
  // явного снимка запрос ушёл бы со старыми фильтрами.
  const load = useCallback(
    async (map: maplibregl.Map, st?: MapState) => {
      if (!cfg?.style_url) return
      setError(null)
      const s = st ?? stateRef.current
      try {
        const d = await getMapObjects({
          bbox: bboxOf(map),
          zoom: Math.round(map.getZoom()),
          ...buildMapQuery(s),
          q: qRef.current.trim().length >= 2 ? qRef.current.trim() : undefined,
        })
        setData(d)
        setMoved(false)
      } catch (e) {
        setError(
          e instanceof ApiError && e.kind !== 'server'
            ? t(`map.error_${e.kind}`)
            : String(e),
        )
      }
    },
    [cfg?.style_url, buildMapQuery],
  )

  // PB-30 (паритет с Valuo): nationwide-endpoint'ы legend-pill —
  // viewport-независимые. Pill Valuo питается статичным nationwide-
  // эндпоинтом (api/gis/regions, prices.min/max) и стабилен при пан/
  // зуме; PB-шный питался ppsm_stats viewport-bbox (на городском зуме
  // n=0 → pill скрывалась). Перезапрос — при смене фильтров (state) и
  // поиска (q); пан/зум на pill не влияет.
  const [priceStats, setPriceStats] = useState<MapPriceStats | null>(null)
  useEffect(() => {
    let alive = true
    getMapPriceStats({
      ...buildMapQuery(state),
      q: q.trim().length >= 2 ? q.trim() : undefined,
    })
      .then((st) => {
        if (alive) setPriceStats(st)
      })
      .catch(() => {
        // Отказ secondary-запроса легенды не поднимает баннер страницы:
        // pill падает в своё штатное пустое состояние (скрыта, как при
        // n = 0) — прецедент scope-обработки zoneError/cadastralError.
        if (alive) setPriceStats(null)
      })
    return () => {
      alive = false
    }
  }, [buildMapQuery, state, q])

  // Запись состояния в URL. push — применение фильтров/сорт (история
  // навигации); replace — панорамирование, шторка, переключение слоёв.
  const writeUrl = useCallback((push: boolean, s?: MapState) => {
    const st = s ?? stateRef.current
    // PB-21: zone — отдельное состояние (не MapState-фильтр), поэтому
    // подмешивается в сериализацию из ref (writeUrl вызывается из
    // замканий moveend/sheet без свежего state); если вызывающий явно
    // передал zone (клик по пину — setState ещё не отработал), приоритет
    // у переданного значения.
    const zoneStr = st.zone || (zoneSelRef.current != null ? String(zoneSelRef.current) : '')
    const h = serializeMapState(
      { ...st, zone: zoneStr },
      viewOf(mapRef.current),
      sheetRef.current,
    )
    // Для replace-записей пропускаем, если URL уже изменён внешним
    // переходом (goBack/forward/вставка ссылки). Иначе гонка «отложенный
    // moveend + goBack» затирала восстановленный URL устаревшим состоянием,
    // а onHash по совпадению с urlRef считал его «своим» и не восстанавливал.
    if (!push && window.location.hash !== urlRef.current) return
    urlRef.current = h
    if (push) {
      if (window.location.hash !== h) window.location.hash = h
    } else {
      window.history.replaceState(null, '', h)
    }
  }, [])

  // --- PB-21: состояние близкого зума и пины зон.
  // mapZoom — зум карты (обновляется на moveend): пины зон видны только
  // при z ≥ ZONE_PIN_MIN_ZOOM; на moveend также запускается выборка
  // active-объектов видимого bbox (красный акцент пинов зон с продажей).
  const [mapZoom, setMapZoom] = useState(
    initial.zoom ? parseFloat(initial.zoom) : (cfg?.default_zoom ?? 7),
  )
  const [activeZoneIds, setActiveZoneIds] = useState<Set<number>>(new Set())

  // PB-21: открытие/закрытие боковой панели зоны (клик по пину / Close).
  // URL-параметр zone — additive; replace-запись (клик по пину — не
  // фильтр, историю навигации не засоряет).
  const openZoneSidebar = useCallback(
    (id: number) => {
      setZoneSel(id)
      writeUrl(false, { ...stateRef.current, zone: String(id) })
    },
    [writeUrl],
  )
  // applyAreaLayers (выше, до объявления openZoneSidebar) вызывает
  // панель через ref — колбэк клика по полигону всегда свежий.
  const openZoneSidebarRef = useRef(openZoneSidebar)
  useEffect(() => {
    openZoneSidebarRef.current = openZoneSidebar
  }, [openZoneSidebar])
  const closeZoneSidebar = useCallback(() => {
    // Ref обновляем синхронно: writeUrl читает zoneSelRef до ре-рендера
    // (setState асинхронный), иначе в URL останется устаревший zone=….
    zoneSelRef.current = null
    setZoneSel(null)
    writeUrl(false)
  }, [writeUrl])

  // PB-32: «Sdílet» (Valuo: icon-кнопка секции адреса) — копирование
  // deep-link'а (текущий URL с view + zone=…) в буфер обмена; feedback —
  // toast (DESIGN.md §6.5: копирующее действие подтверждается через
  // sonner). Текст — чешская лексика фиксирована вне локали (прецедент
  // chrome-сообщений карты: «Katastr: vrstva nenačetla»). Продакшн
  // живёт по http (не secure context) — navigator.clipboard может
  // отсутствовать или отклонять: fallback через textarea + execCommand.
  const copyToClipboard = useCallback(async (href: string): Promise<boolean> => {
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(href)
        copied = true
      }
    } catch {
      copied = false
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea')
        ta.value = href
        ta.setAttribute('readonly', '')
        // Фиксированная невидимая позиция: вставка в поток страницы
        // дала бы скачок раскладки (CLS) при focus/select.
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        copied = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {
        copied = false
      }
    }
    if (copied) toast.success('Odkaz zkopírován do schránky')
    else toast.error('Nepodařilo se zkopírovat odkaz')
    return copied
  }, [])
  const copyZoneLink = useCallback(async () => {
    await copyToClipboard(window.location.href)
  }, [copyToClipboard])
  // PB-46: «Sdílet» в колонке объекта — deep-link на экран объекта
  // (тот же toast-feedback, что у «Sdílet» зоны, PB-32).
  const copyObjectLink = useCallback(
    async (id: number) => {
      const { origin, pathname } = window.location
      await copyToClipboard(`${origin}${pathname}#/objects/${id}`)
    },
    [copyToClipboard],
  )

  // PB-46: Escape закрывает колонку объекта (чтение — через ref: см.
  // объявление слоя). PB-58: модала нет — слой один.
  useEffect(() => {
    if (!objColOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      closeObjColumn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [objColOpen, closeObjColumn])

  // PB-33: heart «Oblíbené» (Valuo: первая icon-кнопка секции адреса;
  // для анонима Valuo скрывает её за логином — probe4/probe5 12.12:
  // bbox 0×0 + тост «Pro zobrazení všech funkcí … přihlašte»; у PB нет
  // пользовательской системы — локальный избранного в localStorage
  // pb.favoriteZones, owner-confirmed 12.12). Toggle текущей зоны;
  // feedback — toast (DESIGN.md §6.5). Лексика — чешская фиксирована
  // вне локали (прецедент «Sdílet»/copy-toast PB-32).
  const [favZones, setFavZones] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY)
      const arr: unknown = raw == null ? [] : JSON.parse(raw)
      return Array.isArray(arr) ? arr.filter((x): x is number => typeof x === 'number') : []
    } catch {
      // Повреждённый/нечитаемый флаг — стартуем с пустого списка
      // (граница браузера, не сбой продукта).
      return []
    }
  })
  const zoneFav = zoneSel != null && favZones.includes(zoneSel)
  const toggleZoneFavorite = useCallback(() => {
    if (zoneSel == null) return
    const has = favZones.includes(zoneSel)
    const next = has ? favZones.filter((id) => id !== zoneSel) : [...favZones, zoneSel]
    setFavZones(next)
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next))
    } catch {
      // localStorage недоступен (quota/private mode) — состояние живёт
      // в компоненте (до перезагрузки); toggle не блокируем.
    }
    if (has) toast.message('Zóna odebrána z oblíbených')
    else toast.success('Zóna přidána k oblíbeným')
  }, [zoneSel, favZones])

  // PB-34: header-heart → вход в избранное (Valuo: header-heart — вход в
  // избранное, login-gated там — probe5 12.12; PB — локальный аналог
  // PB-33, owner-confirmed 12.12). Клик — поповер со списком избранных
  // зон; строка — перелёт к зоне (fitBounds по bbox полигона, прецедент
  // drill-down региона) + открытие сайдбара (openZoneSidebar). Имена —
  // getZone (/api/zones/{id}); fallback «Zóna {id}» (прецедент заголовка
  // сайдбара). Пустой список — empty-state; загрузка — «Načítám…»
  // (прецедент skeleton «Nahrávám ...»).
  const [favOpen, setFavOpen] = useState(false)
  const [favNames, setFavNames] = useState<Record<number, string> | null>(null)
  const favWrapRef = useRef<HTMLDivElement>(null)

  // Обновление списка при открытии (Promise.allSettled: один упавший
  // запрос не ломает список — строке достаётся fallback-имя).
  useEffect(() => {
    if (!favOpen) return
    let alive = true
    setFavNames(null)
    void Promise.allSettled(favZones.map((id) => getZone(id))).then((res) => {
      if (!alive) return
      const names: Record<number, string> = {}
      res.forEach((r, i) => {
        const id = favZones[i]
        names[id] = r.status === 'fulfilled' ? (r.value.zone?.name ?? `Zóna ${id}`) : `Zóna ${id}`
      })
      setFavNames(names)
    })
    return () => {
      alive = false
    }
  }, [favOpen, favZones])

  // Закрытие по Esc / клику вне поповера (a11y поповера).
  useEffect(() => {
    if (!favOpen) return
    const onDown = (e: PointerEvent) => {
      if (!favWrapRef.current?.contains(e.target as Node)) setFavOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFavOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [favOpen])

  // PB-59 D-04: Esc / клик вне для поповеров Vrstvy и O mapě — тот же
  // паттерн, что у fav-popover выше; клик по кнопке поповера её не
  // закрывает (toggling остаётся на onClick кнопки).
  useEffect(() => {
    if (!layersOpen && !aboutOpen) return
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement
      if (layersOpen && (el.closest('.map-layers') || el.closest('button[aria-label="Vrstvy"]'))) return
      if (aboutOpen && (el.closest('.map-about') || el.closest('button[aria-label="O mapě"]'))) return
      setLayersOpen(false)
      setAboutOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLayersOpen(false)
        setAboutOpen(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [layersOpen, aboutOpen])

  const gotoFavorite = useCallback(
    (id: number) => {
      setFavOpen(false)
      openZoneSidebar(id)
      void getZonesGeoJSON([id]).then((fc) => {
        const ext = fc.features[0]
          ? featureExtent(fc.features[0].geometry as GeoJSON.Geometry)
          : null
        const map = mapRef.current
        if (!ext || !map) return
        map.fitBounds([[ext[0], ext[1]], [ext[2], ext[3]]], { padding: 48, maxZoom: 16, duration: 600 })
      })
    },
    [openZoneSidebar],
  )

  // Кадастр ČÚZK: перелёт bbox при каждом moveend (дебаунс 600 мс) и
  // при включении слоя; упрощение геометрии — maxAllowableOffset.
  const fetchCadastral = useCallback(
    async (map: maplibregl.Map) => {
      const b = map.getBounds()
      const w = b.getWest()
      const s = b.getSouth()
      const e = b.getEast()
      const n = b.getNorth()
      const offset = Math.max(1e-6, (e - w) / 1000)
      const qs = new URLSearchParams({
        f: 'geojson',
        where: '1=1',
        outFields: '*',
        returnGeometry: 'true',
        maxAllowableOffset: String(offset),
        geometry: `${w},${s},${e},${n}`,
        geometryType: 'esriGeometryEnvelope',
        inSR: '4326',
        outSR: '4326',
        spatialRel: 'esriSpatialRelIntersects',
        resultRecordCount: '2000',
      })
      try {
        const res = await fetch(`${CUZK_PARCEL_URL}?${qs.toString()}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const gj = (await res.json()) as GeoJSON.FeatureCollection
        cadastralGjRef.current = gj
        setCadastralError(null)
        ensureCadastralLayer(map, gj)
      } catch {
        // PB-10 (пункт 1): ошибка в поповере «Vrstvy» — chrome карты,
        // чешская лексика фиксирована вне локали.
        setCadastralError('Katastr: vrstva nenačetla')
      }
    },
    [t],
  )

  useEffect(() => {
    if (!wrapRef.current || !cfg?.style_url) return
    const map = new maplibregl.Map({
      container: wrapRef.current,
      style: initial.layers.includes('base') ? cfg.style_url : MINIMAL_STYLE,
      center:
        initial.lat && initial.lng
          ? [parseFloat(initial.lng), parseFloat(initial.lat)]
          : [cfg.default_lng, cfg.default_lat],
      zoom: initial.zoom ? parseFloat(initial.zoom) : cfg.default_zoom,
      attributionControl: { compact: true },
    })
    mapRef.current = map
    styleKeyRef.current = initial.layers.includes('base') ? cfg.style_url : 'plain'
    urlRef.current = serializeMapState(initial, viewOf(map), sheetRef.current)
    // Санитизация при входе: мусор/ненормализованный hash → нормализованная
    // запись (replace — без новой записи в истории). urlRef и hash должны
    // совпадать, иначе guard replace-записей в writeUrl заблокирует обновление
    // вида после restore.
    if (window.location.hash !== urlRef.current) {
      window.history.replaceState(null, '', urlRef.current)
    }
    map.on('load', () => {
      void load(map)
      if (initial.layers.includes('cadastral')) void fetchCadastral(map)
    })
    // Смена базового стиля уничтожает источники/слои — восстановиваем
    // слои PB-1 из refs (данные кэшируются в компонете).
    map.on('style.load', () => {
      const layers = stateRef.current.layers
      styleKeyRef.current = layers.includes('base') ? cfg.style_url : 'plain'
      ensureCadastralLayer(map, cadastralGjRef.current)
      ensureHeatLayer(map, lastDataRef.current, layers.includes('heat'))
      // PB-57 (пункт 1): choropleth районов восстанавливается только при
      // включённой галочке «Choropleth cen» (гейты читают stateRef;
      // данные кэшируются в refs).
      applyAreaLayers(map)
      applyRegionLayers(map)
    })
    // PB-17 (пункт 5a) + PB-18 (пункты 1, 3): UI зума страны — уровень
    // choropleth (регион/municipal), подпись «Česko» и подписи городов;
    // все три завязаны на единый порог CHORO_COUNTRY_ZOOM_MAX.
    // «Česko» видна только на зуме всей ЧР (≤7.6); вне экрана/зума —
    // скрыта; подписи городов — тот же порог.
    const updateCountryUI = () => {
      applyChoroplethZoom(map)
      // PB-21: зум карты для порога пинов зон (z ≥ ZONE_PIN_MIN_ZOOM) —
      // обновление на каждом moveend (единая точка с
      // choropleth-переключением).
      setMapZoom(map.getZoom())
      const el = wrapRef.current
      if (map.getZoom() > CHORO_COUNTRY_ZOOM_MAX || !el) {
        setCesko(null)
        setCityLabels(null)
        return
      }
      const pt = map.project([15.475, 49.82])
      if (pt.x < 0 || pt.y < 0 || pt.x > el.clientWidth || pt.y > el.clientHeight) setCesko(null)
      else setCesko({ x: pt.x, y: pt.y })
      const labels: Array<{ name: string; x: number; y: number }> = []
      for (const c of CITY_LABELS) {
        const p = map.project([c.lng, c.lat])
        if (p.x < 0 || p.y < 0 || p.x > el.clientWidth || p.y > el.clientHeight) continue
        labels.push({ name: c.name, x: p.x, y: p.y })
      }
      setCityLabels(labels)
    }
    // PB-26 (реакция, приоритет 1): во время pan/zoom-жестов подписи
    // «Česko» и городов должны двигаться В СИНХРОНЕ с картой — прямое
    // наблюдение владельца: «карта перемещается отдельно от названий».
    // Раньше проекция завязана только на moveend: до конца жеста DOM-
    // лейблы стояли на месте и «догоняли» рывком. 'move' стреляет на
    // каждом кадре жеста; rAF-троттлинг — не больше одной проекции на
    // кадр (setState батчится React-ом).
    let moveRaf = 0
    const onMove = () => {
      if (moveRaf) return
      moveRaf = requestAnimationFrame(() => {
        moveRaf = 0
        updateCountryUI()
      })
    }
    map.on('move', onMove)
    map.on('moveend', updateCountryUI)
    updateCountryUI()
    map.on('moveend', () => {
      setMoved(true)
      writeUrl(false)
      if (reloadAfterMoveRef.current) {
        reloadAfterMoveRef.current = false
        void load(map)
      }
      if (stateRef.current.layers.includes('cadastral')) {
        if (cadastralTimerRef.current != null) window.clearTimeout(cadastralTimerRef.current)
        cadastralTimerRef.current = window.setTimeout(() => void fetchCadastral(map), 600)
      }
    })
    return () => {
      if (moveRaf) cancelAnimationFrame(moveRaf)
      clearMarkers()
      popupRef.current?.remove()
      popupRef.current = null
      if (cadastralTimerRef.current != null) window.clearTimeout(cadastralTimerRef.current)
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [cfg?.style_url, cfg?.default_lng, cfg?.default_lat, cfg?.default_zoom])

  // Позиция шторки — в URL (replace): reload возвращает раскрытый список.
  useEffect(() => {
    if (!mapRef.current) return
    writeUrl(false)
  }, [sheet, writeUrl])

  // PB-1 (пункт 5): переключение слоёв — базовый стиль, cadastral, heat.
  const layersKey = state.layers.join(',')
  useEffect(() => {
    const map = mapRef.current
    if (!map || !cfg?.style_url) return
    const layers = stateRef.current.layers
    const wantKey = layers.includes('base') ? cfg.style_url : 'plain'
    const styleChanged = styleKeyRef.current !== wantKey
    if (styleChanged) {
      styleKeyRef.current = wantKey
      map.setStyle(wantKey === 'plain' ? MINIMAL_STYLE : cfg.style_url)
    }
    if (layers.includes('cadastral')) {
      if (cadastralGjRef.current) {
        if (!styleChanged) ensureCadastralLayer(map, cadastralGjRef.current)
        // При смене стиля слой восстановит style.load (данные в refs).
      } else {
        void fetchCadastral(map)
      }
    } else {
      removeCadastralLayer(map)
      cadastralGjRef.current = null
      setCadastralError(null)
    }
    if (!styleChanged) ensureHeatLayer(map, lastDataRef.current, layers.includes('heat'))
    // При смене стиля heat восстановит style.load.
    // PB-57 (пункты 1, 2): districts-гейт — вкл/выкл choropleth районов
    // (municipal + regions) по чекбоксу «Choropleth cen»: выключение
    // снимает слои/источники/хендлеры, включение рисует из кэша refs.
    // При смене стиля восстановит style.load (данные в refs).
    if (!styleChanged) {
      applyAreaLayers(map)
      applyRegionLayers(map)
    }
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [layersKey, cfg?.style_url, fetchCadastral])

  // PB-1 (пункт 4): внешняя навигация по hash (back/forward, вставка
  // ссылки) — восстановление состояния; собственный push уже сверен
  // по urlRef и игнорируется.
  useEffect(() => {
    const onHash = () => {
      const raw = window.location.hash.replace(/^#/, '')
      const path = raw.split('?')[0]
      if (path !== '/map' && path !== '/' && path !== '') return
      const next = parseMapState(meta)
      // PB task2 (пункт 4): нормализация — от целевого вида (lat/lng/zoom
      // из разобранного hash), а не от старой позиции карты: иначе h
      // совпадает с urlRef.current (последняя записанная URL-запись), и
      // guard считает ВНЕШНИЙ hashchange (deep-link/вставка в той же
      // вкладке, back/forward) «своим» и блокирует восстановление
      // (flyTo + load не выполняются).
      const view =
        next.lat && next.lng
          ? {
              lat: parseFloat(next.lat).toFixed(5),
              lng: parseFloat(next.lng).toFixed(5),
              zoom: next.zoom,
            }
          : viewOf(mapRef.current)
      const h = serializeMapState(next, view, sheetRef.current)
      if (h === urlRef.current) return
      urlRef.current = h
      // Нормализация URL при внешнем переходе (back/forward/вставка ссылки):
      // синхронизируем hash с нормализованной формой. replaceState не порождает
      // hashchange, поэтому безопасно. Без этого hash и urlRef разошлись бы, и
      // guard replace-записей в writeUrl заблокировал обновление вида.
      if (window.location.hash !== h) window.history.replaceState(null, '', h)
      setState(next)
      setDraft(draftOf(next))
      setRangeInvalid(false)
      setSheet(next.sheet === 'expanded' ? 'expanded' : 'collapsed')
      // PB-21: восстановление выбранной зоны из hash (back/forward).
      setZoneSel(next.zone ? Number(next.zone) : null)
      const map = mapRef.current
      if (map && next.lat && next.lng) {
        const lat = parseFloat(next.lat)
        const lng = parseFloat(next.lng)
        const zoom = next.zoom === '' ? map.getZoom() : parseFloat(next.zoom)
        const c = map.getCenter()
        if (
          Math.abs(c.lat - lat) > 1e-6 ||
          Math.abs(c.lng - lng) > 1e-6 ||
          Math.abs(map.getZoom() - zoom) > 1e-6
        ) {
          // PB task2 (пункт 4): после полёта — перезагрузка выборки на
          // moveend (reloadAfterMoveRef): ppsm_stats/choropleth
          // соответствуют восстановленному виду deep-link'а.
          reloadAfterMoveRef.current = true
          map.flyTo({ center: [lng, lat], zoom })
        }
      }
      if (map) void load(map, next)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [meta, load])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !data) return
    clearMarkers()
    lastDataRef.current = data

    const addPin = (
      lng: number,
      lat: number,
      cls: DevClass,
      onClick: () => void,
      extra?: string,
      aria?: string,
      extraClass?: string,
      markerOpacity?: number,
    ) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `map-pin map-pin-${cls}${extraClass ? ` ${extraClass}` : ''}`
      el.textContent = extra ?? DEV_SIGN[cls]
      el.setAttribute('aria-label', aria ?? cls)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        onClick()
      })
      // PB-7 (пункт 2): opacity маркера — только через API Marker:
      // MapLibre пишет opacity инлайн-стилем на элемент (перебивает CSS-
      // класс), поэтому приглушение через setOpacity/option, не через CSS.
      const opts: maplibregl.MarkerOptions = { element: el }
      if (markerOpacity != null) opts.opacity = markerOpacity
      const mk = new maplibregl.Marker(opts).setLngLat([lng, lat]).addTo(map)
      markersRef.current.push(mk)
    }

    // PB-11 (пункт 1): маркеры — opt-in; по умолчанию OFF (дефолтный
    // вид Valuo — district-choropleth без номерных маркеров).
    if (markersOn) {
      if (data.mode === 'points') {
        for (const p of data.points) {
          // PB-1 (пункт 6): осмысленный aria-label — класс отклонения +
          // цена; клик открывает попап-карточку и шторку.
          const priceTxt =
            p.price_minor != null && p.currency
              ? formatMoney(p.price_minor, p.currency, expOf(p.currency), locale)
              : t('objects.no_price')
          addPin(
            p.lng,
            p.lat,
            p.dev_class,
            () => {
              void getObject(p.id).then((o) => {
                setSelected(o)
                setSheet('mid')
                openPopup(p, o)
              })
            },
            undefined,
            `${t(`map.class_${p.dev_class}`)}, ${priceTxt}`,
          )
        }
      } else {
        for (const c of data.cells) {
          const cls = (c.mixed ? 'none' : c.dev_class) ?? 'none'
          // PB-7 (пункт 2): номерные маркеры количества поверх choropleth —
          // вторичный слой: приглушены (opacity 0.7 через Marker API + меньший
          // шрифт map-pin-count), кликабельность цела.
          // PB-53: human-форма счётчика по локали — convention того же
          // файла (zone-чип n_objects и Ø цены уже через toLocaleString);
          // count для плюрализации i18next остаётся сырым числом,
          // отображаемое число группируется.
          const countTxt = c.count.toLocaleString(locale)
          addPin(
            c.lng,
            c.lat,
            cls,
            () => setSheet('expanded'),
            countTxt,
            `${t(`map.class_${cls}`)}, ${countTxt} ${t('objects.count_word', { count: c.count })}`,
            'map-pin-count',
            0.7,
          )
        }
      }
    }

    // PB-1 (пункт 5): вес тепловой карты обновляется вместе с данными.
    ensureHeatLayer(map, data, stateRef.current.layers.includes('heat'))

    // PB-13 (пункт 1) + PB-14 (пункт 1): intermediate-гранулярность —
    // choropleth читает `districts` (municipality-агрегат) с ПОЛНЫМ
    // покрытием: все зоны с count ≥ 1 — в градиенте (neutral-враппер
    // count<N → muted ОТМЕНЁН; meta.map.zone_color_min_n в API сохранён
    // additive, но фронт больше не нейтрализует). Regions/areas в API
    // сохранены (additive), но choropleth их не читает. Один fill-слой;
    // чанковка ≤200 и ошибка/«Повторить» — как были.
    // PB-15 (пункт 2): choropleth читает districts_all (ВСЕ CZ-
    // муниципалитеты, включая count=0 — светлый tint, без белых
    // «дырок»); старые серверы/мок-фикстуры без ряда падают на
    // districts (прежнее поведение PB-14).
    const ids = (data.districts_all ?? data.districts ?? []).map((d) => d.zone_id)
    if (ids.length === 0) {
      // Запрос геометрии не ставится — зависшую ошибку зоны чистим здесь
      // (иначе баннер висит вечно без запроса, который мог бы его снять).
      setZoneError(null)
      areaGjRef.current = null
      // PB-21: пины зон очищаются (геометрии нет).
      setAreaGjV((v) => v + 1)
      // PB-57 (пункт 1): гейт — слои рисуются только при districts.
      applyAreaLayers(map)
      return
    }
    void getZonesGeoJSON(ids)
      .then((fc) => {
        // Ошибка чистится ТОЛЬКО после успешного запроса (не в начале
        // эффекта): «Zkusit znovu» скрывает сообщение лишь после удачного
        // повтора. Раньше ошибка снималась в начале эффекта — сообщение
        // исчезало до прихода повторного запроса, и состояние не
        // соответствовало результату повтора (гейт PB-57, D-1).
        setZoneError(null)
        const src = data.districts_all ?? data.districts ?? []
        const byId = new Map<number, MapDistrict>()
        for (const d of src) byId.set(d.zone_id, d)
        const features = fc.features.map((f) => ({
          ...f,
          geometry: f.geometry as GeoJSON.Geometry,
          properties: {
            ...f.properties,
            count: byId.get(f.properties.id)?.count ?? 0,
            mixed: byId.get(f.properties.id)?.mixed ?? false,
            dev_class: byId.get(f.properties.id)?.dev_class ?? 'none',
            // PB-6 (пункт 1): цена за м² зоны для choropleth.
            // PB-13 (пункт 1): теперь по districts (municipality-
            // агрегат). PB-14 (пункт 1): count больше не отсекает —
            // полное покрытие градиентом.
            ppsm_minor: byId.get(f.properties.id)?.ppsm_minor ?? null,
          },
        }))
        // PB-15 (пункт 3): kernel-сглаживание цены по соседям — цвет
        // от ppsm_smooth (raw count/ppsm_minor сохранены в properties).
        smoothPpsm(features)
        const gj = { type: 'FeatureCollection' as const, features } as unknown as GeoJSON.FeatureCollection
        areaGjRef.current = gj
        // PB-21: геометрия municipal-зон загружена — пины зон могут
        // появиться (центриды из этих полигонов).
        setAreaGjV((v) => v + 1)
        // PB-57 (пункт 1): гейт — слои рисуются только при districts.
        applyAreaLayers(map)
      })
      .catch((e) => {
        if (e instanceof ApiError) {
          // PB-10 (пункт 1): баннеры ошибки зоны — chrome карты.
          setZoneError(
            e.kind === 'offline'
              ? 'Chybí připojení. Zkontrolujte připojení.'
              : `Chyba: ${e.message}`,
          )
        } else {
          setZoneError(String(e))
        }
      })
    // PB-18 (пункт 1): уровень регионов для зума страны — additive к
    // municipal-уровню. ids — ряд regions_all API (ВСЕ CZ-регионы с
    // geom, включая регионы без объектов под фильтром — покрытие без
    // «дырок»); значения (count/ppsm_minor) — ряд regions (те же
    // фильтры). Геометрия — тот же /api/zones/geojson (14 ids ≤ 200).
    // Старые серверы / мок-фикстуры без regions_all — слой не создаётся
    // (municipal-поведение прежнее).
    const regionIds = (data.regions_all ?? []).map((d) => d.zone_id)
    if (regionIds.length === 0) {
      regionGjRef.current = null
      // PB-57 (пункт 1): гейт — слои рисуются только при districts.
      applyRegionLayers(map)
    } else {
      const byRid = new Map<number, MapDistrict>()
      for (const d of data.regions ?? []) byRid.set(d.zone_id, d)
      // PB task2 (пункт 1): цена для hover-тултипа — валюта рынка страны.
      const curR = stateRef.current.country
        ? meta.market_currencies[stateRef.current.country]
        : null
      void getZonesGeoJSON(regionIds)
        .then((fc) => {
          const features = fc.features.map((f) => {
            const d = byRid.get(f.properties.id)
            // Цена тултипа — то же значение, что красит choropleth
            // (regionFillColor: ppsm_med_minor ?? ppsm_minor).
            const priceV = d?.ppsm_med_minor ?? d?.ppsm_minor
            return {
              ...f,
              geometry: f.geometry as GeoJSON.Geometry,
              properties: {
                ...f.properties,
                count: d?.count ?? 0,
                mixed: d?.mixed ?? false,
                dev_class: d?.dev_class ?? 'none',
                ppsm_minor: d?.ppsm_minor ?? null,
                // PB-19 (пункт 1): winsorized-медиана муниципалитетов —
                // value-источник binningа уровня регионов (regionFillColor).
                ppsm_med_minor: d?.ppsm_med_minor ?? null,
                // PB task2 (пункт 1): «Průměrná cena: X Kč/m²» — формат
                // по локали/валюте (прецедент KPI/легенды, PB-8).
                price_txt:
                  priceV != null && priceV > 0 && curR
                    ? `${formatNumberOnly(priceV, curR, expOf(curR), locale)} ${currencySymbol(curR)}/m²`
                    : null,
              },
            }
          })
          const gj = { type: 'FeatureCollection' as const, features } as unknown as GeoJSON.FeatureCollection
          regionGjRef.current = gj
          // PB-57 (пункт 1): гейт — слои рисуются только при districts.
          // PB task2 (пункт 2): ctrl — drill-down зашит в гейт.
          applyRegionLayers(map)
        })
        .catch(() => {
          // Региональный уровень — additive-слой; при сбое выборки
          // карта деградирует к municipal-уровню (на зуме страны будет
          // голый basemap). Явная деградация, не пустой catch:
          // ref очищается и слой пересоздаётся пустым.
          regionGjRef.current = null
          // PB-57 (пункт 1): гейт — слои рисуются только при districts.
          applyRegionLayers(map)
        })
    }
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [data, zonesRetry, markersOn])

  // --- PB-21: пины зон на близком зуме + левая боковая панель.
  // Active-объекты видимого bbox — красный акцент пинов зон с продажей
  // ( Valuo: активные объявления выделены). Выборка только при
  // z ≥ ZONE_PIN_MIN_ZOOM (пины видимы); пересчёт при смене
  // данных/фильтров.
  useEffect(() => {
    if (mapZoom < ZONE_PIN_MIN_ZOOM || !data) return
    const map = mapRef.current
    if (!map) return
    let cancelled = false
    void listObjects({
      country: stateRef.current.country || undefined,
      status: 'active',
      bbox: bboxOf(map),
      per_page: 200,
    })
      .then((p) => {
        if (cancelled) return
        setActiveZoneIds(
          new Set(p.objects.map((o) => o.zone_id).filter((z): z is number => z != null)),
        )
      })
      .catch(() => {
        if (!cancelled) setActiveZoneIds(new Set())
      })
    return () => {
      cancelled = true
    }
  }, [mapZoom, data])

  // PB-21/PB-22 §2: пины зон (z ≥ ZONE_PIN_MIN_ZOOM; PB task2 пункт 3:
  // порог 15 — пузыри цен на городском зуме) — additive к choropleth,
  // не трогают PB-11-маркеры (отдельный ref/классы). PB-22 §2: composite
  // Valuo (white-card + chip 22×22 + лейбл Helvetica/Arial 12px):
  //  • estimate-пин — «Ø Y tis. Kč/m²» (цена за м² зоны в тысячах,
  //    districts ppsm_minor), chip violet-light + house-глиф
  //    violet-dark (PB-39 := Valuo js-pin-estimate);
  //  • count-пин — «N prodejů»/«N objektů» (districts count), chip
  //    building-глиф; yellow-light, если в зоне есть active-объекты
  //    (Valuo: js-pin-sale = yellow-light).
  // Позиция — центроид полигона зоны (municipal-геометрия). На зуме
  // страны (z < ZONE_PIN_MIN_ZOOM) пины полностью скрыты (Valuo: на
  // виде страны пинов нет).
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const m of zonePinMarkersRef.current) m.remove()
    zonePinMarkersRef.current = []
    if (mapZoom < ZONE_PIN_MIN_ZOOM) return
    const gj = areaGjRef.current
    if (!gj) return
    const currency = stateRef.current.country
      ? meta.market_currencies[stateRef.current.country]
      : null
    const sym = currencySymbol(currency ?? 'CZK')
    const deal = stateRef.current.deal_type
    const countWord = (n: number): string => {
      if (deal === 'rent') return czPlural(n, 'pronájem', 'pronájmy', 'pronájmů')
      if (deal === 'sale') return czPlural(n, 'prodej', 'prodeje', 'prodejů')
      return czPlural(n, 'objekt', 'objekty', 'objektů')
    }
    const byId = new Map<number, MapDistrict>()
    for (const d of data?.districts_all ?? data?.districts ?? []) byId.set(d.zone_id, d)
    const addZonePin = (
      cls: string,
      lng: number,
      lat: number,
      text: string,
      icon: string,
      offset: [number, number],
      onClick: () => void,
    ) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = cls
      el.setAttribute('aria-label', text)
      // PB-22 §2: composite Valuo — белый card с цветным chip 22×22
      // (svg-иконка) + лейбл (span.map-pin-label; текст пина — только
      // в лейбле, чтобы allTextContents() не ловил служебный DOM).
      const chipEl = document.createElement('span')
      chipEl.className = 'map-pin-chip'
      chipEl.setAttribute('aria-hidden', 'true')
      chipEl.innerHTML = icon
      const labelEl = document.createElement('span')
      labelEl.className = 'map-pin-label'
      labelEl.textContent = text
      el.append(chipEl, labelEl)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        onClick()
      })
      // Offset: estimate-пин — над точкой зоны, count-пин — под точкой
      // (пины одной зоны не перекрывают друг друга).
      const mk = new maplibregl.Marker({ element: el, offset })
        .setLngLat([lng, lat])
        .addTo(map)
      zonePinMarkersRef.current.push(mk)
    }
    for (const f of gj.features) {
      const id = Number((f.properties as { id?: number } | null)?.id)
      if (!Number.isFinite(id)) continue
      const c = polygonCentroid(f.geometry)
      if (!c) continue
      const d = byId.get(id)
      const ppsm = d?.ppsm_minor
      if (d != null && (d.count ?? 0) > 0 && ppsm != null && ppsm > 0) {
        // Estimate-пин: «Ø Y tis. Kč/m²» — над точкой (offset вверх).
        const y = Math.round(ppsm / 100 / 1000)
        const text = `Ø ${y.toLocaleString(locale)} tis. ${sym}/m²`
        addZonePin(
          `map-pin-estimate${zoneSel === id ? ' map-pin-zone-active' : ''}`,
          c[0],
          c[1],
          text,
          PIN_ICON_BUILDING,
          [0, -18],
          () => openZoneSidebar(id),
        )
      }
      if (d != null && (d.count ?? 0) > 0) {
        // Count-пин: «N prodejů»/«N objektů» — под точкой (offset вниз).
        const sale = activeZoneIds.has(id)
        const text = `${d.count} ${countWord(d.count)}`
        addZonePin(
          `map-pin-zone-count${sale ? ' map-pin-zone-sale' : ''}${
            zoneSel === id ? ' map-pin-zone-active' : ''
          }`,
          c[0],
          c[1],
          text,
          PIN_ICON_BUILDING,
          [0, 18],
          () => openZoneSidebar(id),
        )
      }
    }
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [mapZoom, areaGjV, activeZoneIds, zoneSel, state.deal_type, state.country, meta, locale, openZoneSidebar])

  // PB-23 (пункт 3): per-object estimate-пины на городском зуме
  // (PB-29: порог OBJECT_PIN_MIN_ZOOM = ZONE_PIN_MIN_ZOOM = 15 —
  // Valuo показывает per-object пины уже на z15). Valuo: круглый
  // маркер — white-кольцо
  // + цветной круг с house-иконкой. Additive к пирам зон: отдельный
  // ref/классы. Ряды API: object_points (объекты с ценой или оценкой
  // модели; пуст при z < 15 — PB-29) и filtered_points (PB-62 ось 2:
  // объекты в bbox, НЕ прошедшие активные фильтры; пуст без фильтров).
  // Палитры кругов PB-62: с ценой — red (active), без цены но с оценкой
  // модели — violet (estimate), без цены и оценки — yellow (sold);
  // не-матч фильтру — grey с тултипом «Neodpovídá filtru».
  // Клик — полная карточка объекта (SheetCard) в средней шторке: точный
  // адрес + цена.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const m of objectPointMarkersRef.current) m.remove()
    objectPointMarkersRef.current = []
    if (mapZoom < OBJECT_PIN_MIN_ZOOM) return
    const countryCur = stateRef.current.country
      ? meta.market_currencies[stateRef.current.country]
      : null
    // PB-62: клик по кругу — полная карточка объекта; общий
    // обработчик openObject (component scope — PB-63: тот же
    // обработчик у строк списка объектов зоны в панели района).
    for (const op of data?.object_points ?? []) {
      const cur = op.currency ?? countryCur
      const priceTxt =
        op.price_minor != null && cur
          ? formatMoney(op.price_minor, cur, expOf(cur), locale)
          : null
      const addr = cleanAddress(op.address)
      const aria =
        priceTxt != null && addr
          ? `${priceTxt}, ${addr}`
          : (priceTxt ?? (addr || t('map.no_value')))
      const el = document.createElement('button')
      el.type = 'button'
      // PB-37: per-object пин := Valuo circle-container — white-кольцо
      // 40×40 + inner-круг 32×32 + глиф-печать 20×20; текста на пине
      // нет (Valuo: circle без лейбла — цена в aria-label и в карточке
      // по клику). Пары палитры — Valuo bundle (getColorClass/
      // getPinTypeClass): с ценой (активный листинг) — red-light inner +
      // глиф red-dark (.map-pin-round-active); без цены но с оценкой
      // модели — violet-light + глиф violet-dark (PB-62 ось 3:
      // .map-pin-round-estimate); без цены и оценки — yellow-light +
      // глиф yellow-dark (.map-pin-round-sold).
      const hasPrice = op.price_minor != null && cur != null
      // PB-62 (ось 3): estimate-класс — объект с published-оценкой
      // модели без цены листинга (бэкенд: has_valuation из LATERAL
      // valuation-join); у старого сервера/мока поле отсутствует →
      // прежнее поведение (sold).
      const hasValuation = op.has_valuation === true
      el.className = hasPrice
        ? 'map-pin-round map-pin-round-active'
        : hasValuation
          ? 'map-pin-round map-pin-round-estimate'
          : 'map-pin-round map-pin-round-sold'
      el.setAttribute('aria-label', aria)
      const inner = document.createElement('span')
      inner.className = 'map-pin-round-inner'
      inner.setAttribute('aria-hidden', 'true')
      inner.innerHTML = hasPrice ? PIN_ICON_SEAL_DOT : PIN_ICON_SEAL_CHECK
      el.append(inner)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        openObject(op.id)
      })
      const mk = new maplibregl.Marker({ element: el }).setLngLat([op.lng, op.lat]).addTo(map)
      objectPointMarkersRef.current.push(mk)
    }
    // PB-62 (ось 2): grey-ряд — объекты в bbox, не прошедшие активные
    // фильтры (Valuo: pb39-отчёт §7.3 — PB фильтровал на сервере и пины
    // исчезали; теперь бэкенд отдаёт complement-ряд filtered_points при
    // активных фильтрах). Серый круг + тултип «Neodpovídá filtru»;
    // клик — та же карточка объекта (openObject).
    for (const op of data?.filtered_points ?? []) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'map-pin-round map-pin-round-grey'
      el.title = PIN_NO_MATCH_TIP
      el.setAttribute('aria-label', PIN_NO_MATCH_TIP)
      const inner = document.createElement('span')
      inner.className = 'map-pin-round-inner'
      inner.setAttribute('aria-hidden', 'true')
      inner.innerHTML = PIN_ICON_SEAL_CHECK
      el.append(inner)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        openObject(op.id)
      })
      const mk = new maplibregl.Marker({ element: el }).setLngLat([op.lng, op.lat]).addTo(map)
      objectPointMarkersRef.current.push(mk)
    }
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [mapZoom, data, meta, locale, state.country])

  // PB task2 (пункт 3): центральный bubble средней цены на глубоком
  // зуме (Valuo: пурпурный bubble «Ø X tis. Kč/m²», markerBoundaryLevel
  // = 15) — средняя цена за м² текущего вида (ppsm_stats.avg_minor —
  // bbox-scoped, тот же источник, что легенда/KPI). Позиция — центр
  // extent зон с продажами (districts_all count > 0 + municipal-
  // геометрия); клик — zoom к содержимому кластера (fitBounds по
  // extent). На зуме страны (z < 15) bubble нет (вид чистый); без
  // данных — bubble нет (nodata-вид чистый, прецедент PB-16).
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const m of areaBubbleMarkersRef.current) m.remove()
    areaBubbleMarkersRef.current = []
    if (mapZoom < ZONE_PIN_MIN_ZOOM) return
    const st = data?.ppsm_stats
    const gj = areaGjRef.current
    if (!st || st.avg_minor == null || !gj) return
    const byId = new Map<number, MapDistrict>()
    for (const d of data?.districts_all ?? data?.districts ?? []) byId.set(d.zone_id, d)
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let n = 0
    for (const f of gj.features) {
      const id = Number((f.properties as { id?: number } | null)?.id)
      if (!Number.isFinite(id)) continue
      const d = byId.get(id)
      if (!d || (d.count ?? 0) <= 0) continue
      const ext = featureExtent(f.geometry)
      if (!ext) continue
      minX = Math.min(minX, ext[0])
      maxX = Math.max(maxX, ext[2])
      minY = Math.min(minY, ext[1])
      maxY = Math.max(maxY, ext[3])
      n += d.count ?? 0
    }
    if (!Number.isFinite(minX)) return
    const currency = stateRef.current.country
      ? meta.market_currencies[stateRef.current.country]
      : null
    const sym = currencySymbol(currency ?? 'CZK')
    const y = Math.round(st.avg_minor / 100 / 1000)
    const text = `Ø ${y.toLocaleString(locale)} tis. ${sym}/m²`
    // Лексика Valuo фиксирована вне локали (прецедент chrome PB-8);
    // склонение — czPlural (прецедент PB-21).
    const deal = stateRef.current.deal_type
    const word =
      deal === 'rent'
        ? czPlural(n, 'pronájem', 'pronájmy', 'pronájmů')
        : deal === 'sale'
          ? czPlural(n, 'prodej', 'prodeje', 'prodejů')
          : czPlural(n, 'objekt', 'objekty', 'objektů')
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'map-pin-area-bubble'
    el.textContent = text
    el.setAttribute('aria-label', `${text}, ${n} ${word}`)
    el.addEventListener('click', (ev) => {
      ev.stopPropagation()
      // Клик по bubble — zoom к содержимому кластера (Valuo: zoom к
      // кластеру зданий); maxZoom — порог городского зума (пины зон).
      map.fitBounds(
        [
          [minX, minY],
          [maxX, maxY],
        ],
        { padding: 48, maxZoom: 16, duration: 500 },
      )
    })
    const mk = new maplibregl.Marker({ element: el })
      .setLngLat([(minX + maxX) / 2, (minY + maxY) / 2])
      .addTo(map)
    areaBubbleMarkersRef.current.push(mk)
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [mapZoom, data, areaGjV, meta, locale, state.country, state.deal_type])

  // PB-21: данные боковой панели — карточка зоны (статистика) + первый
  // объект зоны (блок «Vlastnosti»: комнаты, тип). Ошибка выборки —
  // панель скрывается (additive-слой, не критичный путь).
  useEffect(() => {
    if (zoneSel == null) {
      setZoneCard(null)
      setZoneObj(null)
      setZoneObjList(null)
      setZoneObjects(null)
      return
    }
    let cancelled = false
    void getZone(zoneSel)
      .then((zc) => {
        if (!cancelled) setZoneCard(zc)
      })
      .catch(() => {
        if (!cancelled) setZoneCard(null)
      })
    void listObjects({ zone_id: zoneSel, per_page: 20 })
      .then((p) => {
        if (!cancelled) {
          setZoneObj(p.objects[0] ?? null)
          setZoneObjList(p.objects)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setZoneObj(null)
          setZoneObjList(null)
        }
      })
    // PB-63: полный ряд объектов зоны (без капа): страницы ≤200 (кап
    // backend — queryInt per_page 200) в порядке ppsm_asc (NULLS LAST,
    // id DESC); ошибка выборки — список скрыт (additive-слой, не
    // критичный путь, прецедент PB-21).
    void (async () => {
      const acc: ObjectItem[] = []
      let ok = true
      for (let page = 1; page <= 10; page++) {
        try {
          const p = await listObjects({ zone_id: zoneSel, per_page: 200, page, sort: 'ppsm_asc' })
          acc.push(...p.objects)
          if (acc.length >= p.total || p.objects.length === 0) break
        } catch {
          ok = false
          break
        }
      }
      if (!cancelled) setZoneObjects(ok ? acc : null)
    })()
    return () => {
      cancelled = true
    }
  }, [zoneSel])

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
      ...buildMapQuery(state),
      bbox: bboxOf(mapRef.current),
      per_page: 50,
      q: q.trim().length >= 2 ? q.trim() : undefined,
      display_currency: displayCurrency || undefined,
      sort: state.sort,
    }).then((p) => setList(p.objects))
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [sheet, state, q, displayCurrency, data, buildMapQuery])

  // PB-1 (пункт 1): дебаунс-запрос подсказок адреса (Nominatim через
  // /api/geocode). Ошибка провайдера — пустой список, не тост.
  const qTrimmed = q.trim()
  const acActive = acOpen && qTrimmed.length >= 2
  useEffect(() => {
    if (!acActive) {
      setSuggest(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      geocodeSearch(qTrimmed, stateRef.current.country || undefined, 5)
        .then((d) => {
          if (cancelled) return
          setSuggest(d.results ?? [])
          setAcIndex(-1)
        })
        .catch(() => {
          if (!cancelled) setSuggest([])
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [acActive, qTrimmed])

  // PB-61 ось 3: активная подсказка — в зоне видимости listbox при
  // навигации ↑↓ (длинный список; block: 'nearest' — страница не
  // скроллится, скроллится только ul с overflow-auto).
  useEffect(() => {
    if (acIndex < 0) return
    document.getElementById(`pb-ac-opt-${acIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [acIndex])

  const pickSuggestion = (r: GeocodeResult) => {
    setQ(r.display_name)
    qRef.current = r.display_name
    setAcOpen(false)
    setSuggest(null)
    setAcIndex(-1)
    const map = mapRef.current
    if (!map) return
    reloadAfterMoveRef.current = true
    map.flyTo({ center: [r.lng, r.lat], zoom: Math.max(map.getZoom(), 15), duration: 500 })
    // Страховка: flyTo без изменения вида не порождает moveend —
    // перезагрузка выборки выполняется по таймауту.
    window.setTimeout(() => {
      if (reloadAfterMoveRef.current && mapRef.current) {
        reloadAfterMoveRef.current = false
        void load(mapRef.current)
      }
    }, 900)
  }

  const searchAddr = async () => {
    setAcOpen(false)
    setSuggest(null)
    if (q.trim().length < 2) return
    const p = await listObjects({
      ...buildMapQuery(stateRef.current),
      q: q.trim(),
      per_page: 20,
    })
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

  // PB-4 (пункт 1): очистка поиска и открытие фильтров — общая логика для
  // «голой» строки и для rounded-поля/кнопки Filtrovat шапки.
  const clearSearch = () => {
    setQ('')
    qRef.current = ''
    setAcOpen(false)
    setSuggest(null)
    setAcIndex(-1)
  }

  const openFilters = () => {
    setDraft(draftOf(stateRef.current))
    setRangeInvalid(false)
    setFiltersOpen(true)
  }

  // PB-4 (пункт 1): сегмент-тогл Koupě/Pronájem — вторая репрезентация
  // существующего фильтра deal_type (Valuo-паттерн): клик по активному
  // сегменту снимает его («Не важно»). Применяется сразу; черновик диалога
  // синхронизируется, чтобы «Применить» не затирал выбор тогла.
  const setDealType = (v: string) => {
    const next: MapState = {
      ...stateRef.current,
      deal_type: stateRef.current.deal_type === v ? '' : v,
    }
    setState(next)
    setDraft(draftOf(next))
    writeUrl(true, next)
    if (mapRef.current) void load(mapRef.current, next)
  }

  const toggleLayer = (id: string, on: boolean) => {
    const cur = stateRef.current.layers
    const nextLayers = on
      ? LAYER_IDS.filter((x) => x === id || cur.includes(x))
      : cur.filter((x) => x !== id)
    const next = { ...stateRef.current, layers: nextLayers }
    setState(next)
    writeUrl(false, next)
  }

  const setDraftField = (k: keyof FilterDraft, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }))
    if (k === 'price_min' || k === 'price_max' || k === 'area_min' || k === 'area_max') {
      setRangeInvalid(false)
    }
  }

  const applyFilters = () => {
    if (rangeBad(draft.price_min, draft.price_max) || rangeBad(draft.area_min, draft.area_max)) {
      setRangeInvalid(true)
      return
    }
    setRangeInvalid(false)
    const next = { ...stateRef.current, ...draft }
    setState(next)
    setFiltersOpen(false)
    writeUrl(true, next)
    if (mapRef.current) void load(mapRef.current, next)
  }

  // Сброс — в исходное состояние (страна CZ, сортировка по дате,
  // базовый слой); положение карты сохраняется.
  const resetFilters = () => {
    const next: MapState = { ...DEFAULT_STATE, layers: [...DEFAULT_STATE.layers] }
    setState(next)
    setDraft(draftOf(next))
    setRangeInvalid(false)
    setFiltersOpen(false)
    writeUrl(true, next)
    if (mapRef.current) void load(mapRef.current, next)
  }

  // Попап пина (PB-1, пункт 6): карточка ≥4 полей + ссылка «Подробнее».
  const openPopup = (p: MapPoint, o: ObjectItem) => {
    const map = mapRef.current
    if (!map) return
    popupRef.current?.remove()
    const sfx = o.deal_type === 'rent' ? `/${t('objects.per_month')}` : ''
    const priceTxt =
      displayCurrency && o.price_display
        ? formatMoney(o.price_display.minor, o.price_display.currency, expOf(o.price_display.currency), locale) + sfx
        : o.price_minor != null && o.currency
          ? formatMoney(o.price_minor, o.currency, expOf(o.currency), locale) + sfx
          : t('objects.no_price')
    const v = o.valuation
    const devPrefix = v?.null_reason ? v.null_reason.split(':')[0].trim() : ''
    const devTxt =
      v && v.price_deviation != null
        ? formatPercent(v.price_deviation, locale)
        : v == null
          ? t('objects.detail_reason_missing')
          : t(`objects.reason_${devPrefix}`, { defaultValue: v.null_reason })
    const attrs = { ...(o.attributes ?? {}), ...(o.attributes_unmapped ?? {}) }
    const av = (k: string): string | null =>
      attrs[k] != null && attrs[k] !== '' ? String(attrs[k]) : null
    // PB-10 (пункт 1): подписи попапа пина — тултип карты, чешская
    // лексика фиксирована вне локали; ЗНАЧЕНИЯ (цена, состояние, rooms)
    // остаются i18n — они зеркалят локализованный список.
    const rows: Array<[string, string]> = [['Cena', priceTxt]]
    if (o.area_sqm != null && o.area_sqm > 0 && o.price_minor != null && o.currency) {
      rows.push([
        'Cena za m²',
        formatPricePerSqm(o.price_minor, o.currency, expOf(o.currency), locale, o.area_sqm, t('search.sqm')),
      ])
    }
    if (o.rooms != null) rows.push(['Místnosti', t('objects.rooms_n', { count: o.rooms })])
    if (o.area_sqm != null) rows.push(['Plocha', `${o.area_sqm.toLocaleString(locale)} ${t('search.sqm')}`])
    const floor = av('floor')
    if (floor) rows.push(['Podlaží', floor])
    const cond = av('condition')
    if (cond) rows.push(['Stav', t(`objects.val_${cond}`, { defaultValue: cond })])
    const year = av('year_built')
    if (year) rows.push(['Rok', year])
    rows.push(['Odhad', devTxt])
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const html =
      `<div class="map-pop"><div class="map-pop-title">${esc(cleanAddress(o.address) || t('objects.untitled', { id: o.id }))}</div>` +
      rows
        .map(
          ([k, val]) =>
            `<div class="map-pop-row"><span class="map-pop-k">${esc(k)}</span><span>${esc(val)}</span></div>`,
        )
        .join('') +
      // PB-58 (директива 14.12): ссылка «Více» на полноэкранный экран
      // объекта закрыта — полные свойства в колонке/mid-панели шторки.
      `</div>`
    const pop = new maplibregl.Popup({ offset: 12, closeButton: true, maxWidth: '320px' })
    pop.setLngLat([p.lng, p.lat]).setHTML(html).addTo(map)
    popupRef.current = pop
  }

  if (!cfg?.style_url) {
    return (
      <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
        Styl mapy není nastaven (dashboard.map.style_url).
      </div>
    )
  }

  const total = data?.total ?? 0

  // PB-1 (пункт 7): KPI области — агрегаты цены за м² по всему
  // отфильтрованному множеству (ppsm_stats сервера), не по точкам в
  // viewport. При n = 0 строка скрыта.
  const kpi = (() => {
    const st = data?.ppsm_stats
    if (!st || st.n <= 0 || st.currency == null) return null
    const cur = st.currency
    const exp = expOf(cur)
    // PB-10 (пункт 1): единица площади фиксирована вне локали — латинская
    // «m²» как у Valuo («Kč/m²»); i18n search.sqm остаётся для локализованных
    // значений (попап, карточки, список).
    const sqmL = 'm²'
    // PB-8 (пункт 2): единица как у Valuo — символ валюты, не код «CZK»;
    // формат числа — прежний (целые кроны).
    const fmt = (v: number | null): string =>
      v == null ? '—' : `${formatMoneySymbol(v, cur, exp, locale)}/${sqmL}`
    return {
      avg: fmt(st.avg_minor),
      median: fmt(st.median_minor),
      min: fmt(st.min_minor),
      max: fmt(st.max_minor),
      n: st.n.toLocaleString(locale),
    }
  })()

  // PB-4 (пункт 3): градиентная pill — диапазон цены за м² по всему
  // отфильтрованному множеству. При n = 0 или отсутствии агрегатов
  // pill скрыта (как KPI).
  // PB-30: endpoint'ы — nationwide-эндпоинт (GET /api/objects/map/stats,
  // priceStats): viewport-независимые — паритет с Valuo (их pill
  // питается статичным nationwide-эндпоинтом и стабилен при пан/зуме).
  // Квантили p02–p98 вместо сырых min/max-выбросов (PB task3); на
  // пустом множестве сервер отдаёт NULL → pill скрыта.
  // PB-12 (пункт 3): единица показывается у КАЖДОГО endpoint — как у Valuo.
  const grad = (() => {
    const st = priceStats
    if (!st || st.n <= 0 || st.currency == null) return null
    const lo = st.p02_minor
    const hi = st.p98_minor
    if (lo == null || hi == null) return null
    const cur = st.currency
    const exp = expOf(cur)
    // PB-8 (пункт 2): единица как у Valuo — числа голое, «Kč/m²».
    // PB-10 (пункт 1): единица «m²» фиксирована вне локали (латиница,
    // как у Valuo). PB-12 (пункт 3): единица повторяется у каждого
    // endpoint («30 129 Kč/m² [градиент] 104 041 Kč/m²»).
    return {
      min: formatNumberOnly(lo, cur, exp, locale),
      max: formatNumberOnly(hi, cur, exp, locale),
      unit: `${currencySymbol(cur)}/m²`,
    }
  })()

  // PB-21: данные левой боковой панели свойств (статистика зоны +
  // первый объект зоны). Пока карточка зоны не загружена (deep-link /
  // быстрый клик) — панель скрыта; загрузка быстрая, панель появляется
  // после ответа /api/zones/{id}.
  const pb21 = (() => {
    if (zoneSel == null || zoneCard == null) return null
    const zc = zoneCard
    const cur =
      zc.currency ??
      (state.country ? meta.market_currencies[state.country] : undefined) ??
      'CZK'
    const exp = expOf(cur)
    const obj = zoneObj
    return {
      id: zoneSel,
      title: zc.zone?.name ?? `Zóna ${zoneSel}`,
      subtitle: cleanAddress(obj?.address),
      rooms: obj?.rooms != null ? String(obj.rooms) : '—',
      // PB-26 (bag B1): тип — cz-лексика Valuo вне локали (см.
      // PROPERTY_TYPE_LABELS); неизвестный тип — как есть.
      ptype: obj?.property_type
        ? (PROPERTY_TYPE_LABELS[obj.property_type] ?? obj.property_type)
        : '—',
      // PB-26 (bag B3): символ валюты «Kč» (форма Valuo), не код «CZK»
      // (прецедент currencySymbol PB-8).
      median:
        zc.median_price_minor != null ? formatMoneySymbol(zc.median_price_minor, cur, exp, locale) : '—',
      ppsm:
        zc.avg_ppsm_minor != null && zc.avg_ppsm_minor > 0
          ? `Ø ${Math.round(zc.avg_ppsm_minor / 100 / 1000).toLocaleString(locale)} tis. ${currencySymbol(cur)}/m²`
          : '—',
      // PB-25: odhad-карточка (Valuo «cenový odhad») — реальные данные
      // зоны: медиана цены в «mil. Kč» + цена за м².
      odhad:
        zc.median_price_minor != null ? formatMil(zc.median_price_minor, cur, exp, locale) : null,
      odhadPpsm:
        zc.avg_ppsm_minor != null && zc.avg_ppsm_minor > 0
          ? formatMoneySymbol(zc.avg_ppsm_minor, cur, exp, locale)
          : null,
      // PB-26 (bag B2): голое число — лейбл «Objektů» уже несёт слово
      // (без дублирования, форма Valuo).
      count: zc.n_objects.toLocaleString(locale),
      trend: zc.trend_down_share != null ? `↓ ${Math.round(zc.trend_down_share * 100)} %` : null,
      // PB-58 (директива 14.12): панель зоны содержит ВСЮ статистику
      // ZoneCard — средняя цена рядом с медианой; уровень/родитель/
      // источник зоны (ZoneItem) — под названием; предупреждение о
      // недостаточных данных для раскраски (zone_color_min_n).
      avg: zc.avg_price_minor != null ? formatMoneySymbol(zc.avg_price_minor, cur, exp, locale) : '—',
      zoneMeta: zc.zone
        ? [
            t(`zones.level_${zc.zone.level}`, { defaultValue: zc.zone.level }),
            zc.zone.parent_name,
            zc.zone.source,
          ]
            .filter(Boolean)
            .join(' · ')
        : null,
      insufficient:
        zc.n_objects < zc.zone_color_min_n
          ? t('zones.insufficient', { n: zc.zone_color_min_n, have: zc.n_objects })
          : null,
      // PB-22 §3: секция «Počet aktivních nabídek» (счёт active из
      // списка объектов зоны) и таблица свойств (первый объект).
      activeCount: zoneObjList
        ? zoneObjList.filter((o) => o.status === 'active').length
        : 0,
      // PB-63: список объектов зоны (секция «в» под «Počet aktivních
      // nabídek»): строка = микрофото + адрес + kk-нотация + площадь +
      // цена за м²; порядок — server-side ppsm_asc (сортировка
      // listObjects, NULLS LAST); null — ряд загружается или ошибка
      // выборки (секция скрыта, не пустое состояние).
      zoneRows:
        zoneObjects == null
          ? null
          : zoneObjects.map((o) => ({
              id: o.id,
              thumb: o.cover_photo ? photoSrcOf(o.cover_photo) : null,
              address: cleanAddress(o.address),
              kk:
                typeof o.attributes?.disposition === 'string'
                  ? dispositionKkText(o.attributes.disposition as string, t)
                  : '',
              area:
                o.area_sqm != null ? `${o.area_sqm.toLocaleString(locale)} ${t('search.sqm')}` : '—',
              ppsm:
                o.price_minor != null && o.area_sqm != null && o.area_sqm > 0
                  ? formatPricePerSqm(
                      o.price_minor,
                      o.currency ?? cur,
                      exp,
                      locale,
                      o.area_sqm,
                      t('search.sqm'),
                    )
                  : '—',
            })),
      attrRows: (() => {
        if (!obj) return [] as Array<[string, string]>
        const attrs: Record<string, unknown> = {
          ...(obj.attributes ?? {}),
          ...(obj.attributes_unmapped ?? {}),
        }
        const rows: Array<[string, string]> = []
        for (const [key, label] of SIDEBAR_ATTR_KEYS) {
          const v = attrs[key]
          if (v == null || v === '') continue
          let txt = String(v)
          if (typeof v === 'string') {
            const low = v.trim().toLowerCase()
            if (low === 'ne' || low === 'no' || low === 'false') txt = t('objects.no')
            else if (low === 'ano' || low === 'yes' || low === 'true') txt = t('objects.yes')
            else {
              const mapped = t(`objects.val_${v}`, { defaultValue: '' })
              if (mapped) txt = mapped
            }
          }
          rows.push([label, txt])
        }
        return rows
      })(),
    }
  })()

  const filterCurrency = state.country ? meta.market_currencies[state.country] : undefined
  const priceMinLabel = filterCurrency
    ? t('search.price_min', { currency: filterCurrency })
    : t('objects.price_min_plain')
  const priceMaxLabel = filterCurrency
    ? t('search.price_max', { currency: filterCurrency })
    : t('objects.price_max_plain')

  return (
    <div className="map-page relative h-[100dvh] overflow-hidden">
      {/* PB-6 (пункт 2): full-bleed — холст карты на весь вьюпорт; chrome
          (панель / контролы / легенда / шторка) плавает НАД картой.
          Overlay-колонка pointer-events-none: клики карты (пины, полигоны)
          проходят сквозь неё; интерактивные дети получают pointer-events-auto. */}
      <div className="absolute inset-0">
        <div ref={wrapRef} className="map-canvas h-full w-full" />
        {/* PB-17 (пункт 5a): подпись региона — на зуме всей ЧР;
            PB-20 (пункт 3): крупнее и жирнее базовых меток городов;
            PB-24 (пункт 2): крупная чёрная жирная подпись с белой
            обводкой (Valuo) — класс .map-cesko (ink + halo из токенов,
            theme-aware foreground); pointer-events-none: клики
            карты проходят сквозь неё. */}
        {cesko && (
          <span
            className="map-cesko pointer-events-none absolute z-[1] -translate-x-1/2 -translate-y-1/2 text-2xl font-extrabold tracking-widest select-none"
            style={{ left: cesko.x, top: cesko.y }}
          >
            Česko
          </span>
        )}
        {/* PB-18 (пункт 3): подписи крупных городов — поверх choropleth
            на зуме страны (Valuo: названия городов поверх полигонов);
            PB-20 (пункт 3): мельче и мягче по контрасту (10px, /70),
            чтобы подписи не доминировали над полигонами; класс
            map-city-label — hook для подсчёта плотности (pb20);
            pointer-events-none: клики карты проходят сквозь. */}
        {cityLabels?.map((c) => (
          <span
            key={c.name}
            className="map-city-label pointer-events-none absolute z-[1] -translate-x-1/2 -translate-y-1/2 text-[10px] font-semibold text-muted-foreground/70 select-none"
            style={{ left: c.x, top: c.y }}
          >
            {c.name}
          </span>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0 z-[4] flex flex-col pb-[calc(56px+env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2 px-3 pt-2">
          {/* PB task1 §1: шапка в два ряда как у Valuo — ряд 1: вордмарк +
              сабтйтл слева, heart справа; ряд 2: поиск на всю ширину
              (лупа слева, «×» и иконка фильтров справа). Сегмент
              Koupě/Pronájem: в диалоге фильтров (task1 §1) и в шапке
              (PB-35: Valuo-кластер на ≥md; в диалоге — вторая
              репрезентация). .map-search остаётся в DOM и интерактивен
              для PB1-регрессии;
              панель pointer-events-none, её кликабельные дети — auto (пины
              под фоном панели остаются кликабельными). */}
          {/* PB-13 (пункт 2) / PB task1: шапка НЕПРОЗРАЧНА — bg-card без
              альфы и backdrop-blur (opaque — новый дизайн, решение
              владельца 12.12); border и функциональность — как были. */}
          <div className="map-header-panel pointer-events-none -mx-3 -mt-2 flex items-center gap-2 border-x-0 border-t-0 border-border bg-card px-3 py-2 shadow-[0_8px_13px_rgba(0,0,0,0.08)]">
            {/* PB-61 ось 1: одноуровневая шапка — ОДИН ряд на всех
                вьюпортах (прежние два ряда PB task1 §1): левая группа —
                вордмарк + сабтйтл (на <md свёрнута — один ряд не душит
                поле поиска), поиск по центру (flex-1 + центрирование в
                своей колонке, ширина ≤36rem — прецедент PB-8), правая
                группа — Valuo-кластер ≥md + heart + иконка фильтров
                <md (PB-35). Панель pointer-events-none, её кликабельные
                дети — auto (пины под фоном панели остаются кликабельными). */}
            {/* PB-13 (пункт 2) / PB task1: шапка НЕПРОЗРАЧНА — bg-card без
                альфы и backdrop-blur (opaque — новый дизайн, решение
                владельца 12.12); border и функциональность — как были. */}
            <span className="flex shrink-0 items-center gap-2 max-md:hidden">
              <span className="text-[15px] font-semibold lowercase tracking-tight text-foreground">
                propertyboss
              </span>
              {/* Вертикальный разделитель между вордмарком и claim —
                  как у Valuo (header__logo-wrap: лого + claim через
                  разделитель). */}
              <span className="h-6 w-px shrink-0 bg-[var(--pb-header-divider)]" aria-hidden="true" />
              {/* PB-8 (пункт 3): подпись как у Valuo — чешская лексика
                  фиксирована вне локали; размер — Valuo (11px, две
                  строки). Цвет — --pb-claim-fg: в light затемнённый
                  Valuo #728890 (axe color-contrast 3.72 < 4.5 на белом
                  card), в dark — сам Valuo-токен. PB-61: на <md вся
                  левая группа свёрнута (max-md:hidden) — прежняя
                  max-[360px]:hidden-правило на неё покрыто. */}
              <span className="text-[11px] leading-snug text-[var(--pb-claim-fg)]">
                mapa nemovitostí
              </span>
            </span>
            {/* PB-61: поиск по центру — flex-1 + justify-center в своей
                колонке; ширина ≤36rem (PB-8: min(36rem,34vw) — теперь
                один cap: на <md колонка узка и max-w не срабатывает,
                поле заполняет колонку). Класс-инвариант .map-search,
                лупа, input, автодополнение и URL-state сохранены;
                PB-42: pill-контейнер := Valuo probe 12.13 — белая pill
                + inset-ring 1px + тень 0 1px 2px rgba(0,0,0,0.05). */}
            <div className="flex min-w-0 flex-1 items-center justify-center">
              <label className="map-search pointer-events-auto relative flex min-w-0 w-full max-w-[36rem] items-center gap-2 rounded-full bg-card px-3 shadow-[inset_0_0_0_1px_var(--border),0_1px_2px_rgba(0,0,0,0.05)]">
          {/* PB-10 (пункт 1): a11y-подписи поиска — chrome карты, чешская
              лексика фиксирована вне локали (прецедент placeholder PB-8). */}
          <span className="sr-only">Hledat adresu</span>
          <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <input
            className="min-w-0 flex-1 border-0 bg-transparent px-0 py-0"
            value={q}
            onChange={(e) => {
              const v = e.target.value
              setQ(v)
              qRef.current = v
              setAcOpen(v.trim().length >= 2)
              setSuggest(null)
              setAcIndex(-1)
            }}
            onKeyDown={(e) => {
              const opts = suggest ?? []
              if (e.key === 'ArrowDown' && acOpen && opts.length > 0) {
                e.preventDefault()
                setAcIndex((i) => (i < opts.length - 1 ? i + 1 : 0))
              } else if (e.key === 'ArrowUp' && acOpen && opts.length > 0) {
                e.preventDefault()
                setAcIndex((i) => (i > 0 ? i - 1 : opts.length - 1))
              } else if (e.key === 'Enter') {
                if (acOpen && acIndex >= 0 && acIndex < opts.length) {
                  e.preventDefault()
                  pickSuggestion(opts[acIndex])
                } else {
                  void searchAddr()
                }
              } else if (e.key === 'Escape') {
                setAcOpen(false)
                setAcIndex(-1)
              }
            }}
            onBlur={() => setAcOpen(false)}
            /* PB-8 (пункт 3): placeholder как у Valuo — чешская лексика
               фиксирована вне локали (прецедент Koupě/Pronájem, сабтйтл).
               PB-14 (пункт 4): формулировка Valuo — «Zadejte adresu». */
            placeholder="Zadejte adresu"
            aria-label="Hledat adresu"
            role="combobox"
            aria-expanded={acOpen && suggest !== null && suggest.length > 0}
            aria-controls={acOpen && suggest !== null && suggest.length > 0 ? 'pb-ac-list' : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              acOpen && suggest !== null && acIndex >= 0 && acIndex < suggest.length
                ? `pb-ac-opt-${acIndex}`
                : undefined
            }
          />
          {/* PB-13 (пункт 3): trailing «×» виден ВСЕГДА (как у Valuo):
              при пустом input — disabled (aria-disabled + cursor-
              default), при непустом — активная очистка (прежнее
              поведение); класс-инвариант .map-clear сохранён. */}
          <button
            type="button"
            className="map-clear min-w-touch min-h-touch cursor-pointer border-0 bg-transparent text-2xl text-foreground disabled:cursor-default"
            onClick={clearSearch}
            aria-label="Vymazat"
            aria-disabled={q.length === 0}
            disabled={q.length === 0}
          >
            ×
          </button>
          {/* PB-1 (пункт 1): выпадающие подсказки адреса. Пустая выдача —
              вне listbox (у listbox должны быть только option).
              PB-42: дропдауны — по краям контейнера (left-0/right-0;
              было left-3/right-3 — inset по padding-у borderless-поля). */}
          {acOpen && suggest !== null && suggest.length === 0 && (
            <div className="absolute left-0 right-0 top-full z-[6] mt-1 rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground shadow-lg">
              Nenalezeno
            </div>
          )}
          {acOpen && suggest !== null && suggest.length > 0 && (
            <ul
              id="pb-ac-list"
              role="listbox"
              aria-label="Nápověda adresy"
              className="absolute left-0 right-0 top-full z-[6] mt-1 max-h-64 overflow-auto rounded-lg border border-border bg-card shadow-lg"
            >
              {suggest.map((r, i) => (
                <li
                  key={`${r.lat}-${r.lng}-${i}`}
                  id={`pb-ac-opt-${i}`}
                  role="option"
                  aria-selected={i === acIndex}
                  className={
                    // PB-60 D-06: строка подсказки ≥44 по меньшей стороне
                    // на mobile (min-h-touch); desktop — прежняя высота.
                    'cursor-pointer px-3 py-2 text-sm text-foreground max-sm:min-h-touch ' +
                    (i === acIndex ? 'bg-accent text-accent-foreground' : '')
                  }
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pickSuggestion(r)}
                >
                  {r.display_name}
                </li>
              ))}
            </ul>
          )}
              </label>
            </div>
            {/* PB-35: правый кластер := Valuo probe6 (12.12):
                сегмент Koupě/Pronájem + «Filtrovat» + heart (крайний).
                Сегмент возвращён из диалога фильтров (task1 §1 перенёс
                его в диалог — решение владельца 12.12 PB-35); общий
                обработчик setDealType (сразу, URL + синхронизация
                черновика); «Filtrovat» — тот же openFilters, что и
                иконка правой группы. Тап-таргет 44×44 (h-11, U41.2).
                На <md кластер скрыт — точка входа: иконка в правой
                группе; на ≥md иконка скрыта (md:hidden) — ровно один
                «Filtrovat» на вьюпорт (role-локаторы strict-mode). */}
            <div className="pointer-events-auto flex shrink-0 items-center gap-2">
            <div className="map-header-cluster hidden items-center gap-2 md:flex">
              <span
                className="flex overflow-hidden rounded-xl bg-muted"
                role="group"
                aria-label="Prodej / pronájem"
              >
                <button
                  type="button"
                  aria-pressed={state.deal_type === 'sale'}
                  className={cn(
                    'flex h-11 cursor-pointer items-center justify-center rounded-lg px-3 text-sm text-foreground',
                    state.deal_type === 'sale' && 'map-deal-seg-active',
                  )}
                  onClick={() => setDealType('sale')}
                >
                  Koupě
                </button>
                <button
                  type="button"
                  aria-pressed={state.deal_type === 'rent'}
                  className={cn(
                    'flex h-11 cursor-pointer items-center justify-center rounded-lg px-3 text-sm text-foreground',
                    state.deal_type === 'rent' && 'map-deal-seg-active',
                  )}
                  onClick={() => setDealType('rent')}
                >
                  Pronájem
                </button>
              </span>
              <button
                type="button"
                aria-label="Filtrovat"
                className="flex h-11 cursor-pointer items-center gap-2 px-3 text-sm font-medium text-foreground"
                onClick={openFilters}
              >
                <SlidersHorizontal className="size-5" />
                Filtrovat
              </button>
            </div>
            {/* PB-34: heart — button, вход в поповер избранного (Valuo:
                header-heart — вход в избранное; там login-gated, PB —
                локальный аналог PB-33). Hit-area 44×44 (size-11, U41.2
                тап-таргет); глиф size-4 — визуальный паритет с Valuo. */}
            <div className="relative" ref={favWrapRef}>
              <button
                type="button"
                aria-label="Oblíbené zóny"
                aria-haspopup="true"
                aria-expanded={favOpen}
                className="map-heart flex size-11 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
                onClick={() => setFavOpen((v) => !v)}
              >
                <Heart className="size-4" />
              </button>
              {favOpen && (
                <div className="map-fav-pop absolute right-0 top-full z-[60] mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card py-2 shadow-[0_8px_13px_rgba(0,0,0,0.08)]">
                  <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Oblíbené zóny
                  </div>
                  {favZones.length === 0 ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">
                      Zatím nejsou žádné oblíbené zóny
                    </div>
                  ) : favNames == null ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Načítám…</div>
                  ) : (
                    <ul className="max-h-64 overflow-y-auto">
                      {favZones.map((id) => (
                        <li key={id}>
                          <button
                            type="button"
                            className="flex w-full cursor-pointer items-center px-3 py-2 text-left text-sm text-foreground hover:bg-accent"
                            onClick={() => gotoFavorite(id)}
                          >
                            {favNames[id] ?? `Zóna ${id}`}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            {/* PB task1 §1: иконка фильтров — тот же глиф
                SlidersHorizontal (PB-14); aria-label «Filtrovat» —
                инвариант для тестов; map-ctrl — хук control-кнопок
                (U36). PB-35: точка входа на <md; на ≥md скрыта
                (md:hidden) — кластер в шапке (map-header-cluster).
                PB-61: перенесена в правую группу — шапка
                одноуровневая (единый ряд). */}
            <button
              type="button"
              aria-label="Filtrovat"
              className="map-ctrl map-filt-row2 pointer-events-auto flex h-11 min-w-touch shrink-0 cursor-pointer items-center justify-center px-2 text-foreground md:hidden"
              onClick={openFilters}
            >
              <SlidersHorizontal className="size-5" />
            </button>
            </div>
          </div>
          {/* Ошибка зон — в плавающей колонке: на 320×568 не перекрывает
              фиксированный tabbar, кнопка «Повторить» достижима */}
          {zoneError && (
            <>
              <div className="error map-err whitespace-pre-wrap text-[15px] text-destructive">
                {zoneError}
              </div>
              <button
                type="button"
                className="retry-btn map-err pointer-events-auto min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
                onClick={() => setZonesRetry((n) => n + 1)}
              >
                Zkusit znovu
              </button>
            </>
          )}
        </div>
        {/* PB-6 (пункт 2): свободная зона между шапкой и нижним chrome —
            клики проходят сквозь неё на карту (колонка pointer-events-none) */}
        <div className="min-h-0 flex-1" />
        {/* PB-4 (пункт 3): на мобиле KPI уходит под градиентную pill
            (max-sm:top-12), на десктопе ограничивается слева от неё.
            PB-6 (пункт 4): KPI приглушён (полупрозрачная карточка, мелкий
            шрифт) — данные сохранены полностью; главный легенда-элемент —
            градиентная pill. */}
        {kpi && kpiOn && (
          <div
            className="map-kpi pointer-events-none absolute left-3 top-[4.75rem] z-[3] flex max-w-[calc(100%_-_1.5rem)] max-sm:top-[8.25rem] sm:max-w-[calc(100%_-_15rem)] flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg bg-card/70 px-3 py-1.5 text-[11px] text-muted-foreground opacity-80 tabular-nums"
            aria-label="Statistiky oblasti"
          >
            <span>
              prům. <b className="font-semibold text-foreground">{kpi.avg}</b>
            </span>
            <span>
              medián <b className="font-semibold text-foreground">{kpi.median}</b>
            </span>
            <span>
              rozpětí{' '}
              <b className="font-semibold text-foreground">
                {kpi.min}–{kpi.max}
              </b>
            </span>
            <span>n={kpi.n}</span>
          </div>
        )}
        {/* PB-4 (пункт 3): градиентная legend-pill справа-сверху — шкала
            green→yellow→orange→red + диапазон цены за м². KPI-полоса и
            легенда отклонений сохранены (соседствуют).
            PB task3: endpoint'ы — квантили p02–p98 (grad выше, паритет
            Valuo); сырые min/max остаются в KPI-полосе. */}
        {grad && (
          <div
            className="map-grad-pill pointer-events-none absolute right-3 top-[4.75rem] z-[3] flex items-center gap-2 rounded-full border-0 bg-card px-4 py-2 text-sm font-medium text-foreground tabular-nums shadow-[0_4px_14px_rgba(0,0,0,0.12)]"
            aria-label="Rozsah ceny za m²"
          >
            {/* PB-12 (пункт 3): endpoint-значения ПО ОБЕ СТОРОНЫ градиента
                с единицей (Valuo-формат); PB task3: значения — квантили
                p02/p98 (паритет Valuo). Единица «Kč/m²» — серая
                и мельче числа, как у Valuo. */}
            <span>
              {grad.min}{' '}
              <span className="text-xs text-muted-foreground">{grad.unit}</span>
            </span>
            <span className="map-grad h-3 w-24 shrink-0 rounded-full" aria-hidden="true" />
            <span>
              {grad.max}{' '}
              <span className="text-xs text-muted-foreground">{grad.unit}</span>
            </span>
          </div>
        )}
        {/* PB-21/PB-22 §3: левая боковая панель := Valuo object-структура
            (секции а–ж task-22 §3). Открывается кликом по пину/зоне
            (z ≥ 16); Close — закрывает панель и очищает URL-параметр
            zone=…; активный пин подсвечен. Структура: адрес h4 24/500 +
            p 14/500 grey-green; chip 28×28 + h5 16/700 на каждую секцию;
            card grey-light; footer-атрибуция. Пока карточка зоны не
            загружена — skeleton «Nahrávám ...» (Valuo lazy-секции).
            Подписи — чешская лексика фиксирована вне локали (прецедент
            PB-8: Koupě/Pronájem); значения (цена, комнаты) — i18n.
            Секции б (форма-калькулятор odhad) и е (аккордеоны/paywall)
            отложены — нет механизма/данных в PB (флаг владельцу). */}
        {zoneSel != null && (
          <aside
            className={
              'map-sidebar pointer-events-auto absolute left-3 top-[4.75rem] z-[5] flex max-h-[calc(100%_-_14rem)] w-[416px] max-w-[calc(100%_-_1.5rem)] flex-col gap-4 overflow-auto rounded-xl p-4 max-sm:top-[8.25rem]' +
              // PB-60 D-08: при открытой колонке объекта (≥xl — единственное
              // место, где колонка fixed-слева 464px) сайдбар смещается
              // правее колонки + 24px зазор — оба видны, наложения нет.
              (objColOpen && selected ? ' xl:left-[30.5rem]' : '')
            }
            role="complementary"
            aria-label="Vlastnosti zóny"
          >
            {/* PB-32: icon-кнопки правого верха сайдбара := Valuo (секция
                адреса: heart + «Sdílet» + close). Close остаётся крайней
                справа — позиция не менялась; chrome кнопок единый
                (40×40 white radius-8 dark-teal — язык сайдбар-хрома PB).
                PB-33: heart добавлен слева от share — порядок heart →
                share сохранён Valuo (probe3: heart = первая кнопка
                группы); у PB heart функционален (локальное избранное),
                у Valuo для анонима скрыт за логином. */}
            <div className="absolute right-4 top-4 z-[1] flex gap-2">
              <button
                type="button"
                aria-label={zoneFav ? 'Odebrat z oblíbených' : 'Přidat k oblíbeným'}
                aria-pressed={zoneFav}
                className="map-sidebar-fav flex h-10 w-10 max-sm:h-11 max-sm:w-11 shrink-0 cursor-pointer items-center justify-center"
                onClick={toggleZoneFavorite}
              >
                <Heart className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Sdílet"
                className="map-sidebar-share flex h-10 w-10 max-sm:h-11 max-sm:w-11 shrink-0 cursor-pointer items-center justify-center"
                onClick={copyZoneLink}
              >
                <Share2 className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Zavřít"
                className="map-sidebar-close flex h-10 w-10 max-sm:h-11 max-sm:w-11 shrink-0 cursor-pointer items-center justify-center"
                onClick={closeZoneSidebar}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            {pb21 == null ? (
              <div className="space-y-10 pt-2">
                <section className="map-sidebar-skeleton">Nahrávám ...</section>
                <section className="map-sidebar-skeleton">Nahrávám ...</section>
                <section className="map-sidebar-skeleton">Nahrávám ...</section>
              </div>
            ) : (
              <>
                {/* а — адрес зоны + адрес первого объекта (Valuo: h4 + p);
                    pr — под три icon-кнопки правого верха (PB-33: heart +
                    share + close = 3×40 + 2×8 + 16 = 152px = 9.5rem). */}
                <section className="pr-[9.5rem]">
                  <h4 className="map-sidebar-title truncate">{pb21.title}</h4>
                  {pb21.subtitle && <p className="map-sidebar-address">{pb21.subtitle}</p>}
                  {/* PB-58: уровень зоны, родительский элемент и источник
                      данных (ZoneItem) — полнота модели в панели. */}
                  {pb21.zoneMeta && <p className="map-sidebar-address">{pb21.zoneMeta}</p>}
                </section>
                {/* PB-25: odhad-карточка (Valuo «Valuo® cenový odhad»:
                    «Aktuální odhad» + крупное violet-значение + цена за
                    м²) — реальные данные зоны (медиана + avg ppsm);
                    без медианы секция скрыта (не фабрикуем). */}
                {pb21.odhad != null && (
                  <section className="map-sidebar-card flex flex-col gap-1">
                    <span className="map-sidebar-odhad-label">Aktuální odhad</span>
                    <span className="map-sidebar-odhad-val tabular-nums">{pb21.odhad}</span>
                    {pb21.odhadPpsm != null && (
                      <span className="map-sidebar-odhad-pps tabular-nums">
                        Cena za m²: {pb21.odhadPpsm}
                      </span>
                    )}
                  </section>
                )}
                {/* в — активные объявления (Valuo: red chip + h5) */}
                <section>
                  <div className="map-sidebar-head">
                    <span className="map-sidebar-chip map-sidebar-chip--red" aria-hidden="true">
                      <Tag className="size-4" aria-hidden="true" />
                    </span>
                    <h5 className="map-sidebar-h5">
                      Počet aktivních nabídek: {pb21.activeCount}
                    </h5>
                  </div>
                  {/* PB-63: список объектов зоны — строка микрофото +
                      адрес + kk-нотация + площадь + цена за м²; порядок
                      = цена за м² по возрастанию (server ppsm_asc);
                      клик по строке = колонка объекта (openObject,
                      PB-58/62); список скроллится внутри панели (панель
                      overflow-auto), без капа; пустая зона — empty-state. */}
                  {pb21.zoneRows != null &&
                    (pb21.zoneRows.length === 0 ? (
                      <div className="map-zone-objects-empty map-sidebar-card map-sidebar-card--grey map-sidebar-empty mt-2 flex items-center justify-center gap-2">
                        <FileSearch className="size-6 shrink-0" aria-hidden="true" />
                        <span>
                          {t('zones.objects_empty', { defaultValue: 'V zóně zatím nejsou žádné objekty' })}
                        </span>
                      </div>
                    ) : (
                      <ul className="map-zone-objects mt-2">
                        {pb21.zoneRows.map((r) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              className="map-zone-object-row"
                              onClick={() => openObject(r.id)}
                            >
                              {r.thumb ? (
                                <img
                                  className="map-zone-object-thumb"
                                  src={r.thumb}
                                  alt=""
                                  loading="lazy"
                                />
                              ) : (
                                <span className="map-zone-object-thumb map-zone-object-thumb--empty">
                                  <ImageIcon className="size-4" aria-hidden="true" />
                                </span>
                              )}
                              <span className="map-zone-object-main">
                                <span className="map-zone-object-address">
                                  {r.address || t('objects.untitled', { id: r.id })}
                                </span>
                                <span className="map-zone-object-facts tabular-nums">
                                  {r.kk && <span>{r.kk}</span>}
                                  <span>{r.area}</span>
                                </span>
                              </span>
                              <span className="map-zone-object-ppsm tabular-nums">{r.ppsm}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ))}
                </section>
                {/* г — история продаж (Valuo: yellow chip; в PB данных нет
                    — empty-state: иконка + текст «Nebyly nalezeny žádné
                    záznamy o prodeji» в центрированной grey-light card,
                    формулировка и композиция := Valuo, PB-32) */}
                <section>
                  <div className="map-sidebar-head">
                    <span
                      className="map-sidebar-chip map-sidebar-chip--yellow"
                      aria-hidden="true"
                    >
                      <History className="size-4" aria-hidden="true" />
                    </span>
                    <h5 className="map-sidebar-h5">Historie prodejů</h5>
                  </div>
                  <div className="map-sidebar-card map-sidebar-card--grey map-sidebar-empty flex items-center justify-center gap-2">
                    <FileSearch className="size-6 shrink-0" aria-hidden="true" />
                    <span>Nebyly nalezeny žádné záznamy o prodeji</span>
                  </div>
                </section>
                {/* д — свойства объекта (Valuo: violet chip + table;
                    атрибуты extract-пайплайна ПОЛНОСТЬЮ — PB-58: cap 4
                    строки и «Zobrazit více» закрыты директивой
                    14.12 «без обрезки»; без атрибутов — disabled
                    «Doplnit údaje») */}
                <section>
                  <div className="map-sidebar-head">
                    <span className="map-sidebar-chip map-sidebar-chip--violet" aria-hidden="true">
                      <Home className="size-4" aria-hidden="true" />
                    </span>
                    <h5 className="map-sidebar-h5">Vlastnosti nemovitosti</h5>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <span className="map-sidebar-k">Místnosti</span>
                    <span className="map-sidebar-v tabular-nums">{pb21.rooms}</span>
                    <span className="map-sidebar-k">Typ</span>
                    <span className="map-sidebar-v">{pb21.ptype}</span>
                  </div>
                  {pb21.attrRows.length > 0 && (
                    <table className="map-sidebar-table mt-2">
                      <tbody>
                        {pb21.attrRows.map(([k, v]) => (
                          <tr key={k}>
                            <td className="map-sidebar-k">{k}</td>
                            <td className="map-sidebar-v">{v}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {pb21.attrRows.length === 0 && (
                    <button type="button" disabled className="map-sidebar-btn-link">
                      Doplnit údaje
                    </button>
                  )}
                </section>
                {/* Statistiky зоны (PB-специфично; Valuo-структура:
                    grey chip + h5, card grey-light) */}
                <section>
                  <div className="map-sidebar-head">
                    <span className="map-sidebar-chip map-sidebar-chip--grey" aria-hidden="true">
                      <BarChart3 className="size-4" aria-hidden="true" />
                    </span>
                    <h5 className="map-sidebar-h5">Statistiky</h5>
                  </div>
                  <div className="map-sidebar-card map-sidebar-card--grey grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <span className="map-sidebar-k">Medián</span>
                    <span className="map-sidebar-v tabular-nums">{pb21.median}</span>
                    <span className="map-sidebar-k">Průměrná cena</span>
                    <span className="map-sidebar-v tabular-nums">{pb21.avg}</span>
                    <span className="map-sidebar-k">Cena za m²</span>
                    <span className="map-sidebar-v tabular-nums">{pb21.ppsm}</span>
                    <span className="map-sidebar-k">Objektů</span>
                    <span className="map-sidebar-v tabular-nums">{pb21.count}</span>
                    {pb21.trend && (
                      <>
                        <span className="map-sidebar-k">Trend</span>
                        <span className="map-sidebar-v tabular-nums">{pb21.trend}</span>
                      </>
                    )}
                  </div>
                  {/* PB-58: insufficient-data warning как на экране зоны
                      (ZonePage: zone_color_min_n против n_objects). */}
                  {pb21.insufficient && (
                    <p className="mt-1 text-[13px] text-muted-foreground">{pb21.insufficient}</p>
                  )}
                </section>
                {/* PB-58 (директива 14.12): ссылка «Podrobnosti» на
                    полноэкранный экран зоны закрыта — панель содержит
                    всю статистику зоны целиком. */}
              </>
            )}
            {/* ж — footer-атрибуция (Valuo: «Made with love Valuo© 2026»
                #9BB9C4; PB: своя атрибуция) */}
            <footer className="map-sidebar-footer">PropertyBoss © 2026</footer>
          </aside>
        )}
        {/* PB-4 (пункт 2): круглые icon-контролы правого края
            (locate / info / zoom+ / zoom−). Прямоугольные контролы под
            картой сохранены; движок карты и map-данные не тронуты —
            контролы вызывают публичные API существующего экземпляра.
            PB-5 (пункт 1): эта колонка — визуальный основной ряд правого
            края (белые круги Valuo); прямоугольный ряд под картой на ≥sm
            приглушён в текстовые ссылки (в DOM ради тестов PB1). */}
        {/* 320×568: колонка из 5 кнопок (252px при 44×44, PB-41 mobile)
            прижата под pill (top-[13rem], translate сброшен): шапка+pill
            сверху (до ~186px), колонка 208–460px, атрибуция снизу (от
            ~504px) — без наложений (замер 12.12, геометрия 44px — как до
            PB-41). На ≥360px — вертикальная центровка; на ≥sm кнопки
            48×48 (PB-41 parity) — колонка 272px. */}
        <div
          className={`map-cluster pointer-events-auto absolute right-2 z-[3] flex gap-2 ${
            sheetRaised
              ? 'flex-row'
              : 'top-1/2 -translate-y-1/2 flex-col max-[360px]:top-[13rem] max-[360px]:translate-y-0'
          }`}
          style={
            sheetRaised
              ? {
                  bottom:
                    raisedBottom != null
                      ? `${raisedBottom}px`
                      : `calc(${sheet === 'expanded' ? 55 : 42}dvh + 3.5rem)`,
                }
              : undefined
          }
        >
          <button
            type="button"
            aria-label="Geolokace"
            className={ROUND_CTRL}
            onClick={myLocation}
          >
            <Locate className="size-5" />
          </button>
          <button
            type="button"
            aria-label="O mapě"
            aria-expanded={aboutOpen}
            className={ROUND_CTRL}
            onClick={() => setAboutOpen((v) => !v)}
          >
            <Info className="size-5" />
          </button>
          <button
            type="button"
            aria-label="Přiblížit"
            className={ROUND_CTRL}
            onClick={() => mapRef.current?.zoomIn()}
          >
            {/* PB-48: ≥sm — текстовый глиф +/− := Valuo (probe #1 PB-41:
                28px/700); PB-49: <sm — текстовый глиф 22px/700 mono :=
                Valuo mobile (probe 14.12: 22px/700, «Lucida Console»,
                Monaco, monospace, U+2212); цвет наследуется
                currentColor на обеих ветках (токены тем). */}
            <span aria-hidden="true" className="block font-mono text-[22px] font-bold leading-none sm:hidden">+</span>
            <span aria-hidden="true" className="hidden sm:block text-[28px] font-bold leading-none">+</span>
          </button>
          <button
            type="button"
            aria-label="Oddálit"
            className={ROUND_CTRL}
            onClick={() => mapRef.current?.zoomOut()}
          >
            <span aria-hidden="true" className="block font-mono text-[22px] font-bold leading-none sm:hidden">−</span>
            <span aria-hidden="true" className="hidden sm:block text-[28px] font-bold leading-none">−</span>
          </button>
          {/* PB task1 §3: доступ к слоям — иконка в правом стеке
              (решение владельца); поповер Vrstvy — без изменений. */}
          <button
            type="button"
            aria-label="Vrstvy"
            aria-expanded={layersOpen}
            aria-haspopup="true"
            className={ROUND_CTRL}
            onClick={() => setLayersOpen((v) => !v)}
          >
            <Layers className="size-5" />
          </button>
        </div>
        {aboutOpen && (
          <div
            className="map-about pointer-events-auto absolute right-16 top-1/2 z-[6] w-64 -translate-y-1/2 rounded-lg border border-border bg-card p-3 text-sm text-foreground shadow-lg"
            role="note"
          >
            PropertyBoss zobrazuje inzáty a odchylky cen od trhu. Filtry —
            podle země, typu inzáty, ceny, plochy, místností a stavu.
          </div>
        )}
        {/* PB-6 (пункт 4): легенда отклонений приглушена (данные сохранены
            полностью) — градиентная pill — главный легенда-элемент.
            PB-8 (пункт 2): по умолчанию скрыта (Valuo: слева внизу ничего
            нет) — возвращается чекбоксом «Легенда отклонений» в поповере
            «Слои» (опциональный слой, не по умолчанию). */}
        {legendOn && (
          <div
            className="map-legend pointer-events-none mx-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 self-start rounded-lg bg-card/80 px-2 py-1 text-xs text-muted-foreground opacity-80"
            aria-label="Legenda odchylek ceny"
          >
            {DEV_ORDER.map((c) => (
              <span key={c} className={`map-leg-item map-pin-${c}`}>
                <b aria-hidden="true">{DEV_SIGN[c]}</b> {CLASS_LABELS[c]}
              </span>
            ))}
          </div>
        )}
      {/* PB task1 §3: текстовые кнопки нижнего ряда удалены (Valuo: внизу
          пусто); «Hledat v této oblasti» — плавающая pill при движении
          карты; слои — иконка Vrstvy в правом стеке. */}
      <div className="pointer-events-none relative flex flex-wrap gap-2 px-3 pt-1">
        {moved && (
          <button
            type="button"
            className="map-ctrl pointer-events-auto mx-auto min-h-touch cursor-pointer rounded-full border border-border bg-card px-4 text-sm text-foreground shadow-md"
            onClick={() => mapRef.current && void load(mapRef.current)}
          >
            Hledat v této oblasti
          </button>
        )}
        {/* PB-1 (пункт 5): панель слоёв — поповер над кнопкой (bottom-full),
            не блок в потоке: в потоке она отнимала ~150px вертикального
            бюджета, и на 320×568 её нижние строки уходили под фиксированный
            tabbar (чекбокс «Тепловая карта» недостижим). Состояние — в URL
            (layers=…). PB task1 §3: right-16 (не right-3) — кнопка Vrstvy
            теперь в правом стеке; поповер не должен накрывать саму кнопку,
            иначе второй клик (закрытие) ловит чекбокс вместо неё (замер
            12.12: на 320 и 390 поповер перекрывал кнопку на 40×44px). */}
        {layersOpen && (
          <div
            // PB-60 D-10: на ≥sm поповер не тянется на всю ширину карты
            // (на 1280 — ~1200px под 7 чекбоксов); cap 400px; mobile —
            // прежняя полная ширина (left-3/right-16).
            className="map-layers pointer-events-auto absolute bottom-full left-3 right-16 z-[6] mb-1 rounded-lg border border-border bg-card px-3 py-2 shadow-lg sm:max-w-[25rem]"
            role="group"
            aria-label="Vrstvy"
          >
            {(
              [
                ['base', 'Základní mapa'],
                ['cadastral', 'Katastr (ČÚZK)'],
                ['heat', 'Teplá mapa cen'],
                // PB-57 (пункт 1): districts — choropleth районов как
                // честный слой меню: рендерится только при галочке.
                ['districts', 'Choropleth cen'],
              ] as const
            ).map(([id, label]) => (
              <label
                key={id}
                className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground"
              >
                <input
                  type="checkbox"
                  checked={state.layers.includes(id)}
                  onChange={(e) => toggleLayer(id, e.target.checked)}
                />
                {label}
              </label>
            ))}
            {/* PB-8 (пункт 2): легенда отклонений — 4-й чекбокс опционального
                слоя; данные легенды (.map-legend) сохранены полностью. */}
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={legendOn}
                onChange={(e) => setLegendOn(e.target.checked)}
              />
              Legenda odchylek
            </label>
            {/* PB-9 (пункт 2): KPI-полоса и нижняя панель разделов —
                opt-in (Valuo ни того, ни другого не имеет); функционал и
                данные сохранены полностью — чекбоксы включают обратно. */}
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={kpiOn}
                onChange={(e) => setKpiOn(e.target.checked)}
              />
              Panel statistik
            </label>
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={tabbarOn}
                onChange={(e) => onTabbarChange(e.target.checked)}
              />
              Panely sekcí
            </label>
            {/* PB-10 (пункт 2): нижняя панель со счётчиком — opt-in (у
                Valuo нижней панели нет); сортировка/список/карточка
                выбранных объектов сохранены полностью. */}
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={sheetOn}
                onChange={(e) => setSheetOn(e.target.checked)}
              />
              Panel seznamu
            </label>
            {/* PB-11 (пункт 1): маркеры точек/ячеек — opt-in (дефолтный
                вид Valuo — choropleth по районам без маркеров); pin-логика
                и попапы сохранены полностью — чекбокс включает обратно. */}
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={markersOn}
                onChange={(e) => setMarkersOn(e.target.checked)}
              />
              Markery objektů
            </label>
            {cadastralError && (
              <div className="mt-1 text-[13px] text-destructive">{cadastralError}</div>
            )}
          </div>
        )}
      </div>
      {error && (
        <>
          <div className="error map-err mx-3 my-2 whitespace-pre-wrap text-[15px] text-destructive">
            {error}
          </div>
          {/* PB-59 D-05: retry — тот же паттерн, что у zoneError. */}
          <button
            type="button"
            className="retry-btn map-err mx-3 pointer-events-auto min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
            onClick={() => {
              const m = mapRef.current
              if (m) void load(m)
            }}
          >
            Zkusit znovu
          </button>
        </>
      )}
      {/* PB-6 (пункт 2): шторка — часть плавающего chrome: скруглённый
          верх, полупрозрачность не нужна (контентный список), но тень
          отделяет её от холста карты.
          PB-10 (пункт 2): opt-in (Valuo нижней панели не имеет) — по
          умолчанию ВЫКЛ, чекбокс «Panel seznamu» в поповере «Vrstvy»;
          aria/счётчик — чешская лексика вне локали (прецедент PB-8). */}
      {sheetOn && (
      <div
        ref={sheetElRef}
        className={`map-sheet map-sheet-${sheet} pointer-events-auto overflow-auto rounded-t-xl border-t border-border bg-background shadow-[0_-4px_16px_rgba(0,0,0,0.10)]`}
        role="region"
        aria-label="Objekty v oblasti"
      >
        <button
          type="button"
          className="sheet-handle flex min-h-touch w-full cursor-pointer flex-col items-center gap-1 border-0 bg-transparent text-sm text-foreground"
          onClick={() =>
            setSheet((s) => (s === 'collapsed' ? 'mid' : s === 'mid' ? 'expanded' : 'collapsed'))
          }
        >
          <span className="block h-1 w-9 rounded-[2px] bg-border" aria-hidden="true" />
          <span>{`${total} v oblasti`}</span>
        </button>
        {/* PB-1 (пункт 3): сортировка — внутри sheet (критерий задания:
            «в sheet есть контрол сортировки»); видна в среднем и
            раскрытом положении, значения те же, что у сортировки списка
            объектов (API из C52). Смена sort перезапрашивает список
            (эффект listObjects зависит от state). */}
        {sheet !== 'collapsed' && (
          <label className="flex min-h-touch items-center gap-2 border-t border-border px-3">
            <span className="sr-only">{t('objects.filter_sort')}</span>
            <select
              className="w-full border-0 bg-transparent p-0 text-sm text-foreground"
              aria-label={t('objects.filter_sort')}
              value={state.sort}
              onChange={(e) => {
                const next = { ...stateRef.current, sort: e.target.value }
                setState(next)
                writeUrl(true, next)
              }}
            >
              <option value="date_desc">{t('objects.sort_date_desc')}</option>
              <option value="date_asc">{t('objects.sort_date_asc')}</option>
              <option value="price_asc">{t('objects.sort_price_asc')}</option>
              <option value="price_desc">{t('objects.sort_price_desc')}</option>
              <option value="ppsm_asc">{t('objects.sort_ppsm_asc')}</option>
              <option value="ppsm_desc">{t('objects.sort_ppsm_desc')}</option>
            </select>
          </label>
        )}
        {/* PB-46: на desktop среднее положение — чистый список (модель
            объекта = колонка); SheetCard — только ниже xl. PB-58
            (директива 14.12): mid-шторка ниже xl — ПАНЕЛЬ полных
            свойств объекта (колонка на <xl не открывается; шторка —
            существующая панель из директивы, карта остаётся видимой
            над ней); обрезанный SheetCard-превью заменён всеми
            секциями карточки объекта. */}
        {sheet === 'mid' && selected && !xl && (
          <div className="map-sheet-obj px-3 pt-2 pb-4">
            <section>
              <h4 className="map-sidebar-title truncate">
                {cleanAddress(selected.address) || selected.title || t('objects.untitled', { id: selected.id })}
              </h4>
              <p className="map-sidebar-address">
                {t(`countries.${selected.country}`, { defaultValue: selected.country })} —{' '}
                {t(`search.deal_${selected.deal_type}`, { defaultValue: selected.deal_type })}
              </p>
            </section>
            <ObjectDetailSections
              ctx={{ o: selected, expOf, displayCurrency }}
              withStatus
              zoneLink={false}
            />
          </div>
        )}
        {sheet === 'expanded' && (
          <ul className="object-list sheet-list px-3 pb-4">
            {list.map((o) => (
              <li key={o.id}>
                {/* PB-58 (директива 14.12): строка списка НЕ ведёт на
                    полноэкранный #/objects/<id> — открывает панель:
                    колонку (xl) или mid-шторку с полными свойствами
                    (<xl). */}
                <button
                  type="button"
                  className="row flex w-full gap-3 border-b border-border py-[13px] text-left touch-manipulation"
                  onClick={() => {
                    if (o.lat != null && o.lng != null && o.geom_kind === 'point' && mapRef.current) {
                      mapRef.current.flyTo({ center: [o.lng, o.lat], zoom: 14 })
                    }
                    setSelected(o)
                    // PB-46: на desktop строка списка открывает колонку
                    // (модель Valuo); ниже xl — mid с панелью свойств.
                    if (xl) {
                      openObjLayers()
                    } else {
                      setSheet('mid')
                    }
                  }}
                >
                  <SheetCard o={o} locale={locale} expOf={expOf} displayCurrency={displayCurrency} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}
      </div>
      {/* PB-46: модель Valuo на desktop — колонка (probe pb46_click5
          13.12). PB-58 (директива 14.12): модал поверх scrim закрыт —
          карта остаётся видимой и интерактивной справа от колонки.
          Слой рендерится только при выбранном объекте; ниже xl клик
          по пину его не открывает (mid-шторка с панелью свойств). */}
      {objColOpen && selected && (
        <ObjectColumnPanel
          o={selected}
          expOf={expOf}
          displayCurrency={displayCurrency}
          onClose={closeObjColumn}
          onShare={() => void copyObjectLink(selected.id)}
        />
      )}
      {/* PB-45: фильтр := Valuo drawer (решение владельца 13.12): probe
          pb44 (live Valuo 1440×900) — правая панель 448×820 (отступы
          top/right/bottom 40), radius 45px, shadow-3xl 0 8px 13px
          rgba(0,0,0,0.08), бэкдроп fixed inset-0 bg-black/25 (не
          responsive-gated — затемняет и на mobile); ниже xl (<1280)
          Valuo рендерит w-screen шторку — PB mobile-шторка уже
          full-width, остаётся как есть (inset-x-0 bottom-0).
          Бэкдроп — на стороне вызывающего (прецедент U07/onboarding);
          тап по нему = onClose. PB-59: на 320×568 контент выше вьюпорта
          (stacked-пары D-02) — cap 92dvh + внутренний скролл <xl, иначе
          верхние поля диалога (Сделка) вне viewport и некликабельны. */}
      {filtersOpen && (
        <div
          className="map-filter-backdrop fixed inset-0 z-[50] bg-black/25"
          onClick={() => setFiltersOpen(false)}
          aria-hidden="true"
        />
      )}
      <Dialog
        open={filtersOpen}
        label={t('objects.filter_title')}
        onClose={() => setFiltersOpen(false)}
        className="sheet fixed inset-x-0 bottom-0 z-[51] mx-auto max-w-[30rem] border-t border-border bg-card p-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-xl:max-h-[92dvh] max-xl:overflow-y-auto xl:inset-x-auto xl:right-10 xl:top-10 xl:bottom-10 xl:mx-0 xl:w-[28rem] xl:overflow-y-auto xl:rounded-[45px] xl:border-0 xl:pb-4 xl:shadow-[0_8px_13px_rgba(0,0,0,0.08)]"
      >
        {/* PB-1 (пункт 2): фильтры map-view — те же группы, что у списка
            (internal/api listParams); страна сохранена первой. */}
        <div className="mb-3 grid gap-3">
          <label className="block text-sm text-muted-foreground">
            {t('objects.filter_country')}
            {/* Страна — черновик наравне с остальными: применяться
                кнопкой «Применить» (иначе Apply затирал бы выбор
                старым draft.country). */}
            <select value={draft.country} onChange={(e) => setDraftField('country', e.target.value)}>
              {meta.countries.map((c) => (
                <option key={c} value={c}>
                  {t(`countries.${c}`, { defaultValue: c })}
                </option>
              ))}
            </select>
          </label>
          {/* Сегмент Koupě/Pronájem в диалоге (task1 §1) — вторая
              репрезентация фильтра deal_type; PB-35: в шапке теперь
              Valuo-кластер (map-header-cluster) с тем же обработчиком
              setDealType (сразу, URL + синхронизация черновика). */}
          <div className="block text-sm text-muted-foreground">
            <span className="mb-1 block">{t('map.filter_deal')}</span>
            <span
              className="flex overflow-hidden rounded-full bg-muted"
              role="group"
              aria-label="Prodej / pronájem"
            >
              <button
                type="button"
                aria-pressed={state.deal_type === 'sale'}
                className={cn(
                  'flex h-11 flex-1 cursor-pointer items-center justify-center px-3 text-sm text-foreground',
                  state.deal_type === 'sale' && 'map-deal-seg-active',
                )}
                onClick={() => setDealType('sale')}
              >
                Koupě
              </button>
              <button
                type="button"
                aria-pressed={state.deal_type === 'rent'}
                className={cn(
                  'flex h-11 flex-1 cursor-pointer items-center justify-center px-3 text-sm text-foreground',
                  state.deal_type === 'rent' && 'map-deal-seg-active',
                )}
                onClick={() => setDealType('rent')}
              >
                Pronájem
              </button>
            </span>
          </div>
          <label className="block text-sm text-muted-foreground">
            {t('map.filter_property_type')}
            <select
              value={draft.property_type}
              onChange={(e) => setDraftField('property_type', e.target.value)}
            >
              <option value="">{t('objects.all_property_types')}</option>
              {PROPERTY_TYPES.map((p) => (
                <option key={p} value={p}>
                  {t(`objects.type_${p}`, { defaultValue: p })}
                </option>
              ))}
            </select>
          </label>
          <div className="block text-sm text-muted-foreground">
            <span className="mb-1 block">{t('map.filter_price')}</span>
            <div className="flex gap-2 max-sm:flex-col">
              <input
                type="number"
                min="0"
                step="any"
                className="flex-1"
                value={draft.price_min}
                onChange={(e) => setDraftField('price_min', e.target.value)}
                placeholder={priceMinLabel}
                aria-label={priceMinLabel}
              />
              <input
                type="number"
                min="0"
                step="any"
                className="flex-1"
                value={draft.price_max}
                onChange={(e) => setDraftField('price_max', e.target.value)}
                placeholder={priceMaxLabel}
                aria-label={priceMaxLabel}
              />
            </div>
          </div>
          <div className="block text-sm text-muted-foreground">
            <span className="mb-1 block">{t('map.filter_area')}</span>
            <div className="flex gap-2 max-sm:flex-col">
              <input
                type="number"
                min="0"
                step="any"
                className="flex-1"
                value={draft.area_min}
                onChange={(e) => setDraftField('area_min', e.target.value)}
                placeholder={t('search.area_min')}
                aria-label={t('search.area_min')}
              />
              <input
                type="number"
                min="0"
                step="any"
                className="flex-1"
                value={draft.area_max}
                onChange={(e) => setDraftField('area_max', e.target.value)}
                placeholder={t('search.area_max')}
                aria-label={t('search.area_max')}
              />
            </div>
          </div>
          <label className="block text-sm text-muted-foreground">
            {t('map.filter_condition')}
            <select
              value={draft.condition}
              onChange={(e) => setDraftField('condition', e.target.value)}
            >
              <option value="">{t('map.filter_any')}</option>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {t(`objects.val_${c}`, { defaultValue: c })}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-muted-foreground">
            {t('objects.filter_rooms')}
            <select value={draft.rooms} onChange={(e) => setDraftField('rooms', e.target.value)}>
              <option value="">{t('objects.all_rooms')}</option>
              {ROOM_OPTIONS.map((n) => (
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
          <label className="block text-sm text-muted-foreground">
            {t('map.filter_ownership')}
            <select
              value={draft.ownership_type}
              onChange={(e) => setDraftField('ownership_type', e.target.value)}
            >
              <option value="">{t('map.filter_any')}</option>
              {OWNERSHIPS.map((o) => (
                <option key={o} value={o}>
                  {t(`objects.val_${o}`, { defaultValue: o })}
                </option>
              ))}
            </select>
          </label>
        </div>
        {rangeInvalid && (
          <div className="mb-2 text-sm text-destructive">{t('objects.filter_range_invalid')}</div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="min-h-touch cursor-pointer rounded-[10px] border border-foreground bg-foreground px-[18px] py-2.5 text-base font-medium text-background"
            onClick={applyFilters}
          >
            {t('objects.filter_apply')}
          </button>
          <button
            type="button"
            className="min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[18px] py-2.5 text-base font-medium text-foreground"
            onClick={resetFilters}
          >
            {t('objects.empty_reset')}
          </button>
        </div>
      </Dialog>
      {/* PB-22 §5: onboarding-карточка «Inzerát» — первый визит; карта
          затемнена вуалью, после закрытия свободна (Dialog → null).
          Примитив даёт focus-trap и Escape; бэкдроп — на стороне
          вызывающего (прецедент TZ UI v5 U07). */}
      <Dialog
        open={onboardOpen}
        label="Inzerát"
        onClose={closeOnboard}
        className="fixed inset-0 z-[60] flex items-center justify-center"
      >
        <div className="map-modal-backdrop absolute inset-0" aria-hidden="true" />
        <div className="map-modal-card relative">
          <h2 className="map-modal-title">Inzerát</h2>
          <div className="map-modal-chips">
            <span className="map-modal-chip">
              <span className="map-modal-chip-ico">
                <Building size={14} aria-hidden="true" />
              </span>
              7,7 mil. Kč
            </span>
            <span className="map-modal-chip">
              <span className="map-modal-chip-ico">
                <Home size={14} aria-hidden="true" />
              </span>
              15,5 mil. Kč
            </span>
          </div>
          <p className="map-modal-text">
            Červeně zobrazujeme nemovitosti, které jsou momentálně na prodej.
            Prohlédněte si detail inzerátu.
          </p>
          <div className="map-modal-footer">
            {/* Единственный шаг онбординга: «назад» на первом шаге нет. */}
            <button type="button" className="map-modal-prev" disabled>
              <ChevronLeft size={16} aria-hidden="true" />
              Předchozí
            </button>
            <button type="button" className="map-modal-next" onClick={closeOnboard}>
              Další
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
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
  // PB-1 (пункт 8): характеристики строки шторки — комнатам, площади,
  // этажу, состоянию и году всегда место; пустые значения — «—».
  const attrs = { ...(o.attributes ?? {}), ...(o.attributes_unmapped ?? {}) }
  const av = (k: string): string | null =>
    attrs[k] != null && attrs[k] !== '' ? String(attrs[k]) : null
  const floor = av('floor')
  const cond = av('condition')
  const year = av('year_built')
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      {/* C51.3: заголовок карточки шторки — цена + адрес; статус
          оценки уходит второй строкой: первая строка идентифицирует
          объект, вторая — оценивает его. */}
      <span className="flex items-baseline gap-2">
        <span className="price text-base font-semibold whitespace-nowrap tabular-nums">{price}</span>
        <span className="addr min-w-0 flex-1 text-base font-medium leading-[1.3] line-clamp-2">
          {cleanAddress(o.address)}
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
          `${t('map.fact_area')}: ${o.area_sqm != null ? `${o.area_sqm.toLocaleString(locale)} ${t('search.sqm')}` : '—'}`,
          `${t('map.fact_rooms')}: ${o.rooms != null ? t('objects.rooms_n', { count: o.rooms }) : '—'}`,
          `${t('map.fact_floor')}: ${floor ?? '—'}`,
          `${t('map.fact_condition')}: ${cond ? t(`objects.val_${cond}`, { defaultValue: cond }) : '—'}`,
          `${t('map.fact_year')}: ${year ?? '—'}`,
          o.deal_type ? t(`search.deal_${o.deal_type}`, { defaultValue: o.deal_type }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  )
}

// PB-46: левая колонка 464px := Valuo (probe pb46_click5 13.12): white,
// прямые углы, без тени, полная высота, scrollable. PB-58 (директива
// 14.12): модал поверх scrim закрыт (pb46_click6 отменён владельцем);
// тело колонки — полные свойства объекта (objectDetails.tsx), карта
// остаётся видимой справа. Хром шапки — токены сайдбара PB-22 §3
// (.map-sidebar-*). Heart «Oblíbené» отложен — у PB нет per-object
// избранного (PB-33 — только pb.favoriteZones); флаг владельцу.
function ObjectColumnPanel({
  o,
  expOf,
  displayCurrency,
  onClose,
  onShare,
}: {
  o: ObjectItem
  expOf: (c: string | null | undefined) => number
  displayCurrency: string
  onClose: () => void
  onShare: () => void
}) {
  const { t } = useTranslation()
  return (
    <aside className="map-obj-column" role="complementary" aria-label="Objekt">
      <div className="absolute right-4 top-4 z-[1] flex gap-2">
        <button
          type="button"
          aria-label="Sdílet"
          className="map-sidebar-share flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
          onClick={onShare}
        >
          <Share2 className="size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zavřít"
          className="map-sidebar-close flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
          onClick={onClose}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {/* а — адрес объекта + сделка (Valuo: h4 24/500 + p 14/500);
          pr — под две icon-кнопки правого верха (share + close). */}
      <section className="pr-[6.5rem]">
        <h4 className="map-sidebar-title truncate">{cleanAddress(o.address) || o.title || t('objects.untitled', { id: o.id })}</h4>
        <p className="map-sidebar-address">
          {t(`countries.${o.country}`, { defaultValue: o.country })} —{' '}
          {t(`search.deal_${o.deal_type}`, { defaultValue: o.deal_type })}
        </p>
      </section>
      {/* PB-58 (директива 14.12): тело колонки — ВСЕ свойства объекта:
          те же секции карточки, что на экране объекта
          (objectDetails.tsx) — фото, оценка, цена, статус, уход с
          рынка, характеристики, описание, расположение (зона без
          ссылки — полноэкранный переход закрыт), продавец, объявления,
          служебные сведения. Ссылка «Podrobnosti» закрыта. */}
      <ObjectDetailSections ctx={{ o, expOf, displayCurrency }} withStatus zoneLink={false} />
      <footer className="map-sidebar-footer">PropertyBoss © 2026</footer>
    </aside>
  )
}

