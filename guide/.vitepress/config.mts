// The user guide: published to GitHub Pages by .github/workflows/guide.yml.
// Self-contained: it explains everything itself and links out only to the downloads.
// Every page exists in English (guide/) and German (guide/de/) under the same path.
import { defineConfig, type DefaultTheme } from 'vitepress'

type Labels = Record<string, string>

const en: Labels = {
  'take-part': 'Take part',
  'take-part/join': 'Join a board',
  'take-part/during-a-session': 'During a session',
  workshop: 'Run a workshop',
  'workshop/what-you-need': 'What you need',
  'workshop/prepare': 'Prepare the board',
  'workshop/share': 'Share and invite',
  'workshop/guide-the-room': 'Guide the room',
  'workshop/timer-and-private-writing': 'Timer and private writing',
  'workshop/voting': 'Dot voting and results',
  'workshop/after-the-session': 'After the session',
  privacy: 'Sharing and privacy',
  'privacy/how-sharing-works': 'How sharing works',
  'privacy/moderation-limits': 'What moderation does not protect',
  'privacy/change-password': 'Change the password',
  'privacy/deletion': 'When a shared board is deleted',
  hosting: 'Run your own server',
  'hosting/requirements': 'What you need',
  'hosting/install': 'Install',
  'hosting/nginx': 'Behind nginx',
  'hosting/who-may-share': 'Who may share boards',
  'hosting/restrict-access': 'Restrict who reaches the server',
  'hosting/storage': 'Storage and deletion',
  'hosting/maintenance': 'Look after the server',
  'hosting/update': 'Update to a new release',
  'hosting/settings': 'Settings reference',
  help: 'Help',
  'help/shortcuts': 'Keyboard shortcuts and gestures',
  'help/troubleshooting': 'Troubleshooting',
}

const de: Labels = {
  'take-part': 'Mitmachen',
  'take-part/join': 'Einem Board beitreten',
  'take-part/during-a-session': 'Während einer Sitzung',
  workshop: 'Einen Workshop leiten',
  'workshop/what-you-need': 'Was du brauchst',
  'workshop/prepare': 'Das Board vorbereiten',
  'workshop/share': 'Teilen und einladen',
  'workshop/guide-the-room': 'Die Gruppe anleiten',
  'workshop/timer-and-private-writing': 'Timer und privates Schreiben',
  'workshop/voting': 'Punktabstimmung und Ergebnisse',
  'workshop/after-the-session': 'Nach der Sitzung',
  privacy: 'Teilen und Datenschutz',
  'privacy/how-sharing-works': 'So funktioniert das Teilen',
  'privacy/moderation-limits': 'Was Moderation nicht schützt',
  'privacy/change-password': 'Das Passwort ändern',
  'privacy/deletion': 'Wann ein geteiltes Board gelöscht wird',
  hosting: 'Einen eigenen Server betreiben',
  'hosting/requirements': 'Was du brauchst',
  'hosting/install': 'Installieren',
  'hosting/nginx': 'Hinter nginx',
  'hosting/who-may-share': 'Wer Boards teilen darf',
  'hosting/restrict-access': 'Den Zugang beschränken',
  'hosting/storage': 'Speicher und Löschen',
  'hosting/maintenance': 'Den Server pflegen',
  'hosting/update': 'Auf eine neue Version aktualisieren',
  'hosting/settings': 'Alle Einstellungen',
  help: 'Hilfe',
  'help/shortcuts': 'Tastenkürzel und Gesten',
  'help/troubleshooting': 'Wenn etwas nicht klappt',
}

const sections: [string, string[]][] = [
  ['take-part', ['join', 'during-a-session']],
  ['workshop', ['what-you-need', 'prepare', 'share', 'guide-the-room', 'timer-and-private-writing', 'voting', 'after-the-session']],
  ['privacy', ['how-sharing-works', 'moderation-limits', 'change-password', 'deletion']],
  ['hosting', ['requirements', 'install', 'nginx', 'who-may-share', 'restrict-access', 'storage', 'maintenance', 'update', 'settings']],
  ['help', ['shortcuts', 'troubleshooting']],
]

function sidebar(labels: Labels, prefix: string): DefaultTheme.SidebarItem[] {
  return sections.map(([section, pages]) => ({
    text: labels[section],
    collapsed: false,
    items: pages.map((page) => ({ text: labels[`${section}/${page}`], link: `${prefix}/${section}/${page}` })),
  }))
}

export default defineConfig({
  title: 'Tafel',
  // Served at https://itst.github.io/tafel/. With a custom domain, set this to '/'.
  base: '/tafel/',
  cleanUrls: true,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/tafel/favicon.svg' }]],

  themeConfig: {
    logo: '/favicon.svg',
    search: {
      provider: 'local',
      options: {
        locales: {
          de: {
            translations: {
              button: { buttonText: 'Suchen', buttonAriaLabel: 'Suchen' },
              modal: {
                displayDetails: 'Details zeigen',
                resetButtonTitle: 'Suche zurücksetzen',
                backButtonTitle: 'Suche schließen',
                noResultsText: 'Keine Treffer für',
                footer: { selectText: 'öffnen', navigateText: 'wechseln', closeText: 'schließen' },
              },
            },
          },
        },
      },
    },
  },

  locales: {
    root: {
      label: 'English',
      lang: 'en',
      description: 'How to use Tafel, the whiteboard for groups that think together.',
      themeConfig: {
        sidebar: sidebar(en, ''),
        footer: { message: 'Tafel is free software under the AGPL-3.0.' },
      },
    },
    de: {
      label: 'Deutsch',
      lang: 'de',
      description: 'So arbeitest du mit Tafel, dem Whiteboard für Gruppen, die gemeinsam denken.',
      themeConfig: {
        sidebar: sidebar(de, '/de'),
        footer: { message: 'Tafel ist freie Software unter der AGPL-3.0.' },
        outline: { label: 'Auf dieser Seite' },
        docFooter: { prev: 'Zurück', next: 'Weiter' },
        darkModeSwitchLabel: 'Darstellung',
        lightModeSwitchTitle: 'Helle Darstellung',
        darkModeSwitchTitle: 'Dunkle Darstellung',
        sidebarMenuLabel: 'Menü',
        returnToTopLabel: 'Nach oben',
        langMenuLabel: 'Sprache wechseln',
        notFound: {
          title: 'Seite nicht gefunden',
          quote: 'Diese Seite gibt es nicht (mehr).',
          linkText: 'Zur Startseite',
        },
      },
    },
  },
})
