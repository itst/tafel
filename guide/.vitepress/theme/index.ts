import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { nextTick, onMounted, watch } from 'vue'
import { useRoute } from 'vitepress'
import GuideHome from './GuideHome.vue'
import './style.css'

/** Screenshots are taken at twice their size: show each at most that size, so small crops are not blown up. */
function sizeShots(): void {
  for (const img of document.querySelectorAll<HTMLImageElement>('.vp-doc img[src*="/shots/"]')) {
    const fit = () => (img.style.maxWidth = `min(100%, ${img.naturalWidth / 2}px)`)
    if (img.complete && img.naturalWidth) fit()
    else img.addEventListener('load', fit, { once: true })
  }
}

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('guide-home', GuideHome)
  },
  setup() {
    const route = useRoute()
    onMounted(sizeShots)
    watch(
      () => route.path,
      () => nextTick(sizeShots)
    )
  }
} satisfies Theme
