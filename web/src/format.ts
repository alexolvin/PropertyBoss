// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
// Форматирование по локали (ТЗ §11: локализация форматов чисел и валют
// — по локали, не строковой конкатенацией).
// Сумма приходит целым в минорных единицах (ТЗ §5).

// C51.2: CZK — всегда целые кроны. Галери (копейки) в недвижимости — шум:
// цена/м² = цена/площадь даёт нецелое число крон (850 000 000 / 54 =
// 157 407,41 Kč), и без округления строка показывает «157 407,4 CZK».
// Округляем до целых крон; для прочих валют — экспонента как раньше.
const INTEGER_CURRENCIES = new Set(['CZK'])

export function formatMoney(
  minor: number | null,
  currency: string | null,
  exponent: number,
  locale: string,
): string {
  if (minor === null || currency === null) return '—'
  const value = minor / 10 ** exponent
  // Минимальное число знаков, сохраняющее значение (макет Этапа 2:
  // «1 250 000 Kč» без копеек у целых цен; EUR с копейками — «850,50 €»).
  const frac = INTEGER_CURRENCIES.has(currency) ? 0 : exponent
  const opts = { minimumFractionDigits: 0, maximumFractionDigits: frac }
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, ...opts }).format(value)
  } catch {
    // Неизвестный код валюты для Intl — честный fallback, не молчаливый
    return `${new Intl.NumberFormat(locale, opts).format(value)} ${currency}`
  }
}

// PB-8 (пункт 2): легенда/KPI карты — валюта как у Valuo: CZK пишется
// «Kč» (не код «CZK»); прочие валюты — код как раньше. Лексика Valuo
// фиксирована вне локали (прецедент Koupě/Pronájem, PB-4/5/6/7).
export function currencySymbol(currency: string): string {
  return currency === 'CZK' ? 'Kč' : currency
}

// PB-8: число + символ валюты (без единицы — единицу подставляет
// вызывающий: «Kč/м²» в legend-пилюле, «Kč/м²» на каждой величине KPI).
export function formatMoneySymbol(
  minor: number | null,
  currency: string | null,
  exponent: number,
  locale: string,
): string {
  if (minor === null || currency === null) return '—'
  const value = minor / 10 ** exponent
  const frac = INTEGER_CURRENCIES.has(currency) ? 0 : exponent
  const opts = { minimumFractionDigits: 0, maximumFractionDigits: frac }
  return `${new Intl.NumberFormat(locale, opts).format(value)} ${currencySymbol(currency)}`
}

// PB-8: голое число (без валюты) — единица показывается один раз во всём
// диапазоне, как у Valuo («30 129 … 104 041 Kč/m²»).
export function formatNumberOnly(
  minor: number | null,
  currency: string | null,
  exponent: number,
  locale: string,
): string {
  if (minor === null) return '—'
  const value = minor / 10 ** exponent
  const frac = currency != null && INTEGER_CURRENCIES.has(currency) ? 0 : exponent
  const opts = { minimumFractionDigits: 0, maximumFractionDigits: frac }
  return new Intl.NumberFormat(locale, opts).format(value)
}

// PB-25: цена в миллионах (Valuo: «9,35 mil. Kč») — sale-пины и odhad-
// карточка панели. Знаков после запятой — 2 (Valuo-формат); валюта —
// через currencySymbol («Kč» для CZK, прецедент PB-8).
export function formatMil(
  minor: number | null,
  currency: string | null,
  exponent: number,
  locale: string,
): string {
  if (minor === null || currency === null) return '—'
  const value = minor / 10 ** exponent / 1_000_000
  const opts = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  return `${new Intl.NumberFormat(locale, opts).format(value)} mil. ${currencySymbol(currency)}`
}

export function formatDate(iso: string | null, locale: string): string {
  if (!iso) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso))
}

export function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  )
}

/**
 * Цена за квадратный метр (ТЗ v4 §6.3: «цена и цена за квадратный метр»):
 * целые минорные / площадь, округление до целых минорных; формат — по
 * локали, единица (м²) подставляется вызывающим (локализация).
 */
export function formatPricePerSqm(
  minor: number,
  currency: string,
  exponent: number,
  locale: string,
  areaSqM: number,
  sqmLabel: string,
): string {
  if (areaSqM <= 0) return ''
  const perSqm = Math.round(minor / areaSqM)
  return `${formatMoney(perSqm, currency, exponent, locale)}/${sqmLabel}`
}

// PB-55: гигиена разделителей адреса — источник (realingo) отдаёт адрес с
// остаточными разделителями от пустых частей («, Severní Porýní-
// Vestfálsko», «Obere Mühle 3, , Bavorsko»: прод-зонд pb55, 3 из 600);
// UI показывает чистую строку, БД хранит источник как есть (прецедент
// C51.7: слой UI терпит грязные исходные данные).
export function cleanAddress(s: string | null | undefined): string {
  if (!s) return ''
  return s
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .join(', ')
}

/** Доля (−0.023) → процент со знаком (−2.3 %), по локали (ТЗ §7.4). */
export function formatPercent(fraction: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    signDisplay: 'always',
    maximumFractionDigits: 1,
  }).format(fraction)
}
