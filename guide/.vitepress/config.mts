// The user guide: published to GitHub Pages by .github/workflows/guide.yml.
import { defineConfig } from 'vitepress'

const repo = 'https://github.com/itst/tafel'

export default defineConfig({
  title: 'Tafel',
  // Served at https://itst.github.io/tafel/. With a custom domain, set this to '/'.
  base: '/tafel/',
  cleanUrls: true,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/tafel/favicon.svg' }]],

  themeConfig: {
    logo: '/favicon.svg',
    socialLinks: [{ icon: 'github', link: repo }],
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
        nav: [{ text: 'tafel.itst.org', link: 'https://tafel.itst.org' }],
        sidebar: [
          {
            text: 'Getting started',
            items: [
              { text: 'Join a board', link: '/join' },
              { text: 'Run a session', link: '/run-a-session' },
            ],
          },
        ],
        editLink: { pattern: `${repo}/edit/main/guide/:path`, text: 'Suggest a change to this page' },
        footer: { message: 'Free software under the AGPL-3.0.' },
      },
    },
    de: {
      label: 'Deutsch',
      lang: 'de',
      description: 'So arbeitest du mit Tafel, dem Whiteboard für Gruppen, die gemeinsam denken.',
      themeConfig: {
        nav: [{ text: 'tafel.itst.org', link: 'https://tafel.itst.org' }],
        sidebar: [
          {
            text: 'Erste Schritte',
            items: [
              { text: 'Einem Board beitreten', link: '/de/join' },
              { text: 'Eine Sitzung leiten', link: '/de/run-a-session' },
            ],
          },
        ],
        editLink: { pattern: `${repo}/edit/main/guide/:path`, text: 'Änderung an dieser Seite vorschlagen' },
        footer: { message: 'Freie Software unter der AGPL-3.0.' },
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
