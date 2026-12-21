<script setup lang="ts">
/** The start page: VitePress' own `home` layout never shows the sidebar, so this one shows the same hero and cards next to it. */
import { useData } from 'vitepress'
import { VPHomeFeatures, VPHomeHero } from 'vitepress/theme'

const { theme } = useData()
</script>

<template>
  <div class="GuideHome">
    <VPHomeHero />
    <VPHomeFeatures />
    <p v-if="theme.footer?.message" class="license">{{ theme.footer.message }}</p>
  </div>
</template>

<style scoped>
@media (min-width: 960px) {
  .GuideHome :deep(.VPFeatures .items) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    gap: 16px;
    margin: 0;
  }

  .GuideHome :deep(.VPFeatures .item) {
    width: auto;
    padding: 0;
  }
}

.license {
  padding: 48px 24px 32px;
  text-align: center;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
</style>
