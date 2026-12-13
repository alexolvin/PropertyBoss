// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-12
import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, getMeta, type Meta } from './api'
import { Toaster } from './components/ui/sonner'
import AppShell from './layouts/AppShell'
import ListPage from './pages/ListPage'
import ObjectPage from './pages/ObjectPage'
import ModelsPage from './pages/ModelsPage'
import CalibrationPage from './pages/CalibrationPage'
import SettingsPage from './pages/SettingsPage'
import ZonePage from './pages/ZonePage'

const MapPage = lazy(() => import('./pages/MapPage'))

// Hash-маршруты (TZ_UI v3 §6): #/ — список объектов, #/objects/{id} — объект,
// #/models — «Модели», #/models/calibration/{страна}/{сделка} — числовые
// значения децилей кривой (отдельный экран, §6.5), #/settings — «Настройки».
// Внешний роутер не нужен: hash-ссылки дают системную кнопку «назад»,
// клавиатурную доступность и прямые ссылки без серверного маршрутизатора.
type Route =
  | { name: 'map'; highlight?: number }
  | { name: 'list' }
  | { name: 'object'; id: number }
  | { name: 'models' }
  | { name: 'calibration'; country: string; dealType: string }
  | { name: 'settings' }
  | { name: 'zone'; id: number }

function parseRoute(): Route {
  // C52: маршрут списка может нести query фильтров/сортировки
  // (#/list?country=CZ&…); роутеру видна только path-часть — query
  // читает сам ListPage.
  const h = window.location.hash.replace(/^#/, '').split('?')[0]
  const m = h.match(/^\/objects\/(\d+)$/)
  if (m) return { name: 'object', id: Number(m[1]) }
  const zm = h.match(/^\/zones\/(\d+)$/)
  if (zm) return { name: 'zone', id: Number(zm[1]) }
  const cm = h.match(/^\/models\/calibration\/([A-Z]{2})\/(sale|rent)$/)
  if (cm) return { name: 'calibration', country: cm[1], dealType: cm[2] }
  if (h === '/list' || h === '/objects') return { name: 'list' }
  if (h === '/models') return { name: 'models' }
  if (h === '/settings') return { name: 'settings' }
  const hm = h.match(/^\/map\/(\d+)$/)
  if (hm) return { name: 'map', highlight: Number(hm[1]) }
  return { name: 'map' }
}

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseRoute)
  useEffect(() => {
    const onHash = () => {
      setRoute((prev) => {
        const next = parseRoute()
        // Смена экрана — чтение сверху, как в макетах (TZ_UI v3 §6);
        // C52: смена только query того же экрана (фильтры) — без скролла.
        if (next.name !== prev.name) window.scrollTo(0, 0)
        return next
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return route
}

export default function App() {
  const { t } = useTranslation()
  const route = useRoute()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [displayCurrency, setDisplayCurrency] = useState<string>(
    () => localStorage.getItem('pb.displayCurrency') ?? '',
  )
  // PB-9 (пункт 2): нижняя панель разделов на карте — opt-in (Valuo вкладок
  // не имеет): по умолчанию ВЫКЛ, чекбокс в поповере «Слои» (MapPage);
  // в остальных разделах панель видна всегда — навигация сохранена.
  const [tabbarOn, setTabbarOn] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  // TZ UI v5 U09: скелетон при старте — только если /api/meta дольше 300 мс.
  const [metaLoading, setMetaLoading] = useState(true)
  const [metaSlow, setMetaSlow] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    setMetaLoading(true)
    setMetaSlow(false)
    const timer = setTimeout(() => {
      if (!cancelled) setMetaSlow(true)
    }, 300)
    getMeta()
      .then((d) => {
        if (!cancelled) {
          setMeta(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e : new ApiError('network', String(e)))
      })
      .finally(() => {
        if (!cancelled) {
          setMetaLoading(false)
          setMetaSlow(false)
        }
      })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [reload])

  const changeDisplayCurrency = (code: string) => {
    if (code) localStorage.setItem('pb.displayCurrency', code)
    else localStorage.removeItem('pb.displayCurrency')
    setDisplayCurrency(code)
  }

  // TZ UI v5 U09: мета не загрузилась — ошибка с кнопкой «Повторить»
  // внутри <main> (тестовый инвариант main > .error). Панели разделов
  // здесь нет: до меты навигация бессмысленна.
  if (error) {
    return (
      <main id="main">
        <div className="error">
          {error.kind === 'offline'
            ? t('common.offline')
            : t('common.error', { message: error.message })}
        </div>
        <button className="ghost retry-btn" onClick={() => setReload((r) => r + 1)}>
          {t('common.retry')}
        </button>
      </main>
    )
  }
  // TZ UI v5 U09: запрос > 300 мс — скелетон-список, не текст «Загрузка…».
  if (!meta) {
    return metaLoading && metaSlow ? (
      <main id="main">
        <div className="skeleton-list" aria-hidden="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      </main>
    ) : null
  }

  // Экран объекта считается разделом «Объекты», экран децилей —
  // разделом «Модели» для подсветки вкладки.
  const section =
    route.name === 'object' || route.name === 'list'
      ? 'list'
      : route.name === 'calibration'
        ? 'models'
        : route.name === 'zone'
          ? 'map'
          : route.name

  return (
    <>
      <AppShell
        section={section}
        mapMode={route.name === 'map'}
        // PB-46 (решение владельца 13.12): экран объекта на desktop —
        // широкая колонка (object-main) вместо узкой 30rem.
        // PB-47 (решение владельца 13.12): те же три слоя — список,
        // модели, настройки — получают широкую колонку на desktop;
        // tabbar и mobile не трогаются.
        wideMode={
          route.name === 'object' ||
          route.name === 'list' ||
          route.name === 'models' ||
          route.name === 'settings'
        }
        hideTabbar={route.name === 'map' && !tabbarOn}
      >
        {route.name === 'map' && (
          <Suspense fallback={<div className="skeleton-block" aria-hidden="true" />}>
            <MapPage
              meta={meta}
              displayCurrency={displayCurrency}
              highlightId={route.highlight}
              tabbarOn={tabbarOn}
              onTabbarChange={setTabbarOn}
            />
          </Suspense>
        )}
        {route.name === 'list' && (
          <ListPage meta={meta} displayCurrency={displayCurrency} />
        )}
        {route.name === 'object' && (
          <ObjectPage
            id={route.id}
            meta={meta}
            displayCurrency={displayCurrency}
          />
        )}
        {route.name === 'zone' && <ZonePage id={route.id} meta={meta} />}
        {route.name === 'models' && <ModelsPage />}
        {route.name === 'calibration' && (
          <CalibrationPage country={route.country} dealType={route.dealType} />
        )}
        {route.name === 'settings' && (
          <SettingsPage
            meta={meta}
            displayCurrency={displayCurrency}
            onDisplayCurrency={changeDisplayCurrency}
          />
        )}
      </AppShell>
      {/* PB-32: toast-обратная связь мутирующих действий (DESIGN.md §6.5);
          первый потребитель — «Sdílet» на карте (копирование ссылки). */}
      <Toaster />
    </>
  )
}