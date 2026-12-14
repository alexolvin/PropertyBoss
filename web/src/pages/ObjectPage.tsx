// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-14
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, getObject, type Meta, type ObjectItem } from '../api'
import { cleanAddress } from '../format'
import Dialog from '../blocks/Dialog'
import { ObjectDetailSections, photoSrcOf } from '../objectDetails'

const MiniMap = lazy(() => import('../blocks/MiniMap'))

interface Props {
  id: number
  meta: Meta
  displayCurrency: string
}

/**
 * Экран объекта (TZ_UI v3 §6.3): блоки по макету Этапа 2 —
 * оценка, цена, уход с рынка, характеристики, расположение,
 * объявление на площадке, служебные сведения.
 * Число модели всегда с признаком достоверности (ТЗ §7.1):
 * модель + выборка + замещение зоны в метке под числом.
 * PB-58: разметка блоков вынесена в objectDetails.tsx (единый
 * источник правды с панелями карты); здесь — загрузка, шапка и
 * полноэкранный просмотр фото.
 */
export default function ObjectPage({ id, meta, displayCurrency }: Props) {
  const { t } = useTranslation()
  const [data, setData] = useState<ObjectItem | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  // TZ UI v5 U09: скелетон — только если запрос длится > 300 мс.
  const [loading, setLoading] = useState(true)
  const [slow, setSlow] = useState(false)
  const [reload, setReload] = useState(0)
  // TZ_UI v5 U17: полноэкранный просмотр фото (примитив U07); фид
  // и его счётчик — внутри PhotosSection (objectDetails.tsx).
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerIdx, setViewerIdx] = useState(0)
  const viewerFeedRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setViewerOpen(false)
    let cancelled = false
    setLoading(true)
    setSlow(false)
    const timer = setTimeout(() => {
      if (!cancelled) setSlow(true)
    }, 300)
    getObject(id)
      .then((d) => {
        if (!cancelled) {
          setData(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e : new ApiError('network', String(e)))
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
          setSlow(false)
        }
      })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, reload])

  // При открытии — скролл полноэкранного фида к нажатому фото
  // (хук — до ранних return, с остальными).
  useEffect(() => {
    if (viewerOpen && viewerFeedRef.current) {
      const el = viewerFeedRef.current
      el.scrollTo({ left: viewerIdx * el.clientWidth })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerOpen])

  const expOf = (code: string | null | undefined) =>
    meta.currencies.find((c) => c.code === code)?.exponent ?? 2

  // TZ UI v5 U09: ошибка — причина человеческим языком и одна кнопка
  // «Повторить»; офлайн — сообщение, отличное от ошибки сервера.
  if (error) {
    return (
      <>
        <div className="error text-destructive text-[15px] my-2 whitespace-pre-wrap">
          {error.kind === 'offline'
            ? t('common.offline')
            : t('common.error', { message: error.message })}
        </div>
        <button
          className="retry-btn mt-2 min-h-touch cursor-pointer rounded-[10px] border border-border bg-card px-[14px] py-2 text-[15px] text-foreground"
          onClick={() => setReload((r) => r + 1)}
        >
          {t('common.retry')}
        </button>
      </>
    )
  }
  if (!data) {
    // TZ UI v5 U09: запрос > 300 мс — скелетон-блок, не текст «Загрузка…».
    return loading && slow ? <div className="skeleton-block" aria-hidden="true" /> : null
  }

  const o = data
  const photos = o.photos ?? []
  const openViewer = (i: number) => {
    setViewerIdx(i)
    setViewerOpen(true)
  }
  const closeViewer = () => setViewerOpen(false)
  // Счётчик просмотрщика — по скроллу (какой кадр в центре); ref
  // читаем в момент события, не в момент рендера.
  const onViewScroll = () => {
    const el = viewerFeedRef.current
    if (el) setViewerIdx(Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))))
  }

  // --- Полноэкранный просмотр (U07 Dialog: Escape, возврат фокуса). -------
  // Закрытие: кнопка, Escape, тап по фону (letterbox); листание — свайп
  // (scroll-snap того же фида).
  const viewer =
    viewerOpen && photos.length > 0 ? (
      <Dialog
        open
        label={t('objects.detail_photos')}
        onClose={closeViewer}
        className="viewer fixed inset-0 z-[60] bg-background"
      >
        <div
          className="absolute inset-0 flex flex-col"
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('img, button')) closeViewer()
          }}
        >
          <button
            type="button"
            className="viewer-close absolute top-0 right-0 z-[2] text-base font-semibold text-background bg-foreground border-0 rounded-bl-[10px] min-w-touch min-h-touch px-4 cursor-pointer"
            onClick={closeViewer}
          >
            {t('common.close')}
          </button>
          <div
            className="viewer-feed flex-1 min-h-0 flex overflow-x-auto snap-x snap-mandatory [-webkit-overflow-scrolling:touch]"
            ref={viewerFeedRef}
            onScroll={onViewScroll}
          >
            {photos.map((p, i) => (
              <div
                className="viewer-slide flex-none basis-full snap-center flex items-center justify-center min-h-0 p-0"
                key={p.ord}
              >
                <img
                  src={photoSrcOf(p)}
                  alt={t('objects.photo_alt', { n: i + 1 })}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            ))}
          </div>
          <p className="viewer-count text-center text-sm text-muted-foreground pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
            {t('objects.photo_count', { cur: viewerIdx + 1, total: photos.length })}
          </p>
        </div>
      </Dialog>
    ) : null

  return (
    <>
      <header className="obj-head pt-4 pb-1">
        {/* TZ_UI v5 U19: «← Объекты» — как на экране децилей */}
        <a
          className="back-link inline-flex items-center min-h-touch text-[15px] font-semibold text-foreground underline underline-offset-[3px] mb-1 touch-manipulation"
          href="#/list"
        >
          ← {t('objects.back_objects')}
        </a>
        <h1 className="obj-addr m-0 text-lg font-semibold leading-[1.3]">
          {o.title || cleanAddress(o.address) || t('objects.untitled', { id: o.id })}
        </h1>
        {o.title && cleanAddress(o.address) ? (
          <p className="obj-sub mt-0.5 text-sm text-muted-foreground">{cleanAddress(o.address)}</p>
        ) : null}
        <p className="obj-sub mt-0.5 text-sm text-muted-foreground">
          {t('objects.deal', {
            country: t(`countries.${o.country}`, { defaultValue: o.country }),
            deal: t(`search.deal_${o.deal_type}`, { defaultValue: o.deal_type }),
          })}
        </p>
      </header>
      {/* Порядок блоков — ТЗ v4 §6.4: фото, оценка, цена (+ цена/м²),
          уход с рынка, характеристики, расположение, продавец, объявление,
          служебные сведения. PB-46: на xl (.object-cols, index.css) блоки
          раскладываются в две колонки — порядок потока сохраняется.
          PB-58: разметка — общий модуль objectDetails.tsx (панели карты
          получают те же блоки; здесь без статуса объекта и с мини-картой). */}
      <div className="object-cols">
        <ObjectDetailSections
          ctx={{ o, expOf, displayCurrency }}
          onOpenPhoto={openViewer}
          miniMap={
            <Suspense fallback={null}>
              <MiniMap o={o} meta={meta} />
            </Suspense>
          }
        />
      </div>
      {viewer}
    </>
  )
}