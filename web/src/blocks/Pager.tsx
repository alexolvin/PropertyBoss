// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

interface Props {
  page: number
  pages: number
  onPage: (page: number) => void
}

// Пагинация списков (TZ_UI v3 §2.8): статичная строка — без липкости.
// TZ UI v5 U11: кнопки несут и текст («назад/вперёд»), и стрелку ‹/›;
// в узком контейнере (< 400px, @container) текст скрывается и остаётся
// стрелка — строка пагинации не переносится на две линии (E11).
// Поле быстрого перехода остаётся: листать сотни страниц кнопками
// непрактично.
export default function Pager({ page, pages, onPage }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const [draft, setDraft] = useState(String(page))

  // Переход по полю — только по Enter/blur: ввод «15» не должно
  // прыгать на страницу 1 после первой цифры.
  useEffect(() => setDraft(String(page)), [page])

  const commit = () => {
    const n = Number(draft)
    setDraft(String(page))
    if (!Number.isInteger(n) || n < 1) return
    const p = Math.min(pages, n)
    if (p !== page) onPage(p)
  }

  if (pages <= 1) return null

  return (
    <nav
      className="pager flex flex-wrap items-center justify-center gap-2 mt-3 text-[15px]"
      aria-label={t('common.prev_page')}
    >
      <button
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
        aria-label={t('common.prev_page')}
        className="min-w-touch min-h-touch rounded-[10px] bg-card text-foreground border border-border px-3.5 py-1.5 cursor-pointer touch-manipulation disabled:opacity-40 @max-[399.98px]:px-2.5"
      >
        <span className="pager-word @max-[399.98px]:hidden">{t('common.prev_short')}</span>
        <span className="pager-arrow hidden @max-[399.98px]:inline" aria-hidden="true">
          ‹
        </span>
      </button>
      <span className="page-of text-sm text-muted-foreground whitespace-nowrap">
        {/* PB-54: human-форма по локали (U23 «без машинной формы»): числа
            здесь — JSX-дочерние, а не i18n-интерполяция, поэтому sweep
            toLocaleString по t()-вызовам (PB-51/53) их не затронул —
            «Стр. 1 из 5152» на проде диссонансен human-форме соседних
            чисел списка («103 008 объектов», цены строк). В узком
            контейнере (< 400px, тот же breakpoint, что у текста кнопок)
            префикс «Стр.» скрыт — текущая страница и так видна в поле
            перехода, а «из N» с группировкой влезает в 288px (E11:
            полная форма 293px — кнопка «вперёд» переносилась на 2-ю
            строку при 320px). */}
        <span className="@max-[399.98px]:hidden">
          {t('objects.page')}{' '}
        </span>
        {page.toLocaleString(locale)} {t('objects.of')} {pages.toLocaleString(locale)}
      </span>
      <input
        className="w-[3.5rem] text-center"
        type="number"
        inputMode="numeric"
        min={1}
        max={pages}
        value={draft}
        aria-label={t('objects.page')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
      <button
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
        aria-label={t('common.next_page')}
        className="min-w-touch min-h-touch rounded-[10px] bg-card text-foreground border border-border px-3.5 py-1.5 cursor-pointer touch-manipulation disabled:opacity-40 @max-[399.98px]:px-2.5"
      >
        <span className="pager-word @max-[399.98px]:hidden">{t('common.next_short')}</span>
        <span className="pager-arrow hidden @max-[399.98px]:inline" aria-hidden="true">
          ›
        </span>
      </button>
    </nav>
  )
}
