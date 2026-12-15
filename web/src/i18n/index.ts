// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import ru from './locales/ru.json'
import en from './locales/en.json'
// PB-61 ось 2: cs — ресурс только для consent-баннера (тот же cs, что и
// map-chrome, фиксирован вне локали). В LOCALES не входит: переключатель
// локалей (ru/en) не расширяется решением owner-директивы batch C.
import cs from './locales/cs.json'

export const LOCALES = ['ru', 'en'] as const
export type Locale = (typeof LOCALES)[number]

const saved = localStorage.getItem('pb.locale')
const initial: Locale = saved === 'ru' || saved === 'en' ? saved : 'ru'

// TZ UI v5 U08: html lang следует локали UI. Статичный lang="ru" в
// index.html врёт en-пользователю (E5): ставим и при старте (сохранённая
// локаль), и при каждом переключении.
document.documentElement.lang = initial

void i18n.use(initReactI18next).init({
  resources: {
    cs: { translation: cs },
    ru: { translation: ru },
    en: { translation: en },
  },
  lng: initial,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export function setLocale(l: Locale): void {
  localStorage.setItem('pb.locale', l)
  document.documentElement.lang = l // TZ UI v5 U08
  void i18n.changeLanguage(l)
}

export default i18n
