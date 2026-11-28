import { app } from 'electron'
import type { UiLocale } from '../shared/types'

/**
 * The few strings the main process shows itself (menus, file dialogs). The UI picks the language
 * and reports it (`app:locale`); until then, the system's.
 */
const strings = {
  en: {
    'menu.recording': 'Recording',
    'menu.toggleRecording': 'Start / Stop Recording',
    'menu.focusUrl': 'Go to Address',
    'menu.reload': 'Reload Page',
    'menu.pageDevtools': 'Developer Tools for the Page',
    'menu.view': 'View',
    'menu.appDevtools': 'Developer Tools for the App',
    'import.title': 'Import media',
    'import.all': 'Videos, sounds and images',
    'import.videos': 'Videos',
    'import.audio': 'Sounds',
    'import.images': 'Images',
  },
  es: {
    'menu.recording': 'Grabación',
    'menu.toggleRecording': 'Iniciar / detener grabación',
    'menu.focusUrl': 'Ir a la dirección',
    'menu.reload': 'Recargar página',
    'menu.pageDevtools': 'Herramientas para desarrolladores de la página',
    'menu.view': 'Ver',
    'menu.appDevtools': 'Herramientas para desarrolladores de la app',
    'import.title': 'Importar contenido',
    'import.all': 'Vídeos, sonidos e imágenes',
    'import.videos': 'Vídeos',
    'import.audio': 'Sonidos',
    'import.images': 'Imágenes',
  },
  'pt-BR': {
    'menu.recording': 'Gravação',
    'menu.toggleRecording': 'Iniciar / parar gravação',
    'menu.focusUrl': 'Ir para o endereço',
    'menu.reload': 'Recarregar página',
    'menu.pageDevtools': 'Ferramentas do desenvolvedor da página',
    'menu.view': 'Visualizar',
    'menu.appDevtools': 'Ferramentas do desenvolvedor do app',
    'import.title': 'Importar mídia',
    'import.all': 'Vídeos, áudios e imagens',
    'import.videos': 'Vídeos',
    'import.audio': 'Áudios',
    'import.images': 'Imagens',
  },
} satisfies Record<UiLocale, Record<string, string>>

type Key = keyof (typeof strings)['en']

export function isUiLocale(v: unknown): v is UiLocale {
  return v === 'en' || v === 'es' || v === 'pt-BR'
}

/** `RECFRAME_LOCALE` pins the language (tests, screenshots). */
export const forcedLocale: UiLocale | null = isUiLocale(process.env.RECFRAME_LOCALE) ? process.env.RECFRAME_LOCALE : null

function systemLocale(): UiLocale {
  for (const tag of app.getPreferredSystemLanguages()) {
    const lang = tag.toLowerCase().split(/[-_]/)[0]
    if (lang === 'pt') return 'pt-BR'
    if (lang === 'es') return 'es'
    if (lang === 'en') return 'en'
  }
  return 'en'
}

let locale: UiLocale | null = forcedLocale

export function setMainLocale(next: UiLocale) {
  locale = next
}

export function getMainLocale(): UiLocale {
  return locale ?? (locale = systemLocale())
}

export function tm(key: Key): string {
  return strings[getMainLocale()][key]
}
