<template>
  <view class="shop-page selection-catalog">
    <view class="selection-frame">
      <view class="shop-selection-head">甄选</view>
      <FeaturePageState :status="status" :error="error" @retry="load" />
      <view v-if="status === 'ready'" class="selection-body">
        <scroll-view scroll-y class="selection-cats">
          <button v-for="category in categories" :key="category.id" :class="{ selected: category.id === activeId }" @click="activeId = category.id">{{ category.label }}</button>
        </scroll-view>
        <scroll-view scroll-y class="selection-items">
          <view v-for="item in visibleItems" :key="item.id" class="selection-item" @click="openItem(item)">
            <image v-if="item.coverUrl" class="selection-cover" :src="item.coverUrl" mode="aspectFill" />
            <view class="selection-copy">
              <text class="selection-title">{{ item.title }}</text>
              <text class="selection-badge">功能开发中</text>
            </view>
          </view>
          <EmptyState v-if="!visibleItems.length" text="暂无商品" />
        </scroll-view>
      </view>
    </view>
    <AppTabBar active="selection" />
  </view>
</template>
<script setup>
import { computed, ref } from 'vue'
import { useAuth } from '../../composables/useAuth'
import { useAppTabBar } from '../../composables/useAppTabBar'
import { useAsyncPage } from '../../composables/useAsyncPage'
import { getCatalog } from '../../services/commerce'
import AppTabBar from '../../components/AppTabBar.vue'
import FeaturePageState from '../../components/FeaturePageState.vue'
import EmptyState from '../../components/EmptyState.vue'
useAuth()
useAppTabBar()
const activeId = ref('')
const { data, status, error, load } = useAsyncPage(async () => {
  const result = await getCatalog()
  const categories = Array.isArray(result.categories) ? result.categories : []
  const items = Array.isArray(result.items) ? result.items : []
  if (!activeId.value) activeId.value = categories[0]?.id || ''
  return { categories, items }
})
const categories = computed(() => data.value?.categories || [])
const visibleItems = computed(() => {
  const items = data.value?.items || []
  const current = categories.value.find(item => item.id === activeId.value)
  if (!current || current.id === 'all') return items
  return items.filter(item => item.categoryId === current.id)
})
function openItem(item) {
  const column = item.categoryId === 'column' || item.fulfillmentType === 'COLUMN_ACCESS'
  const path = column ? '/pages/column/detail' : '/pages/product/detail'
  uni.navigateTo({ url: `${path}?id=${encodeURIComponent(item.id)}` })
}
</script>
<style>@import '../../styles/commerce.css';</style>
<style scoped>
.selection-catalog { height: 100vh; overflow: hidden; background: #26376b; padding-bottom: 0; }
.selection-frame { display: flex; flex-direction: column; height: calc(100vh - 118rpx - env(safe-area-inset-bottom)); max-width: 750px; margin: 0 auto; }
.selection-catalog .shop-selection-head { font-size: 1.15em; padding: calc(.9em + var(--status-bar-height, 0px)) 1.4em .85em; background: #1e3164; line-height: 1.5; }
.selection-body { display: flex; flex: 1; min-height: 0; }
.selection-cats { width: 6.4em; flex: none; background: #1e3164; }
.selection-cats button { display: block; width: 100%; margin: 0; padding: .9em .6em; border: 0; border-radius: 0; background: transparent; color: #c5d0e6; font-size: .86em; line-height: 1.4; text-align: center; }
.selection-cats button.selected { background: #26376b; color: #fff; font-weight: 600; }
.selection-items { flex: 1; min-width: 0; padding: .8em; }
.selection-item { display: flex; gap: .7em; margin-bottom: .7em; padding: .75em; border-radius: .7em; background: #353a59; }
.selection-cover { width: 4.2em; height: 4.2em; flex: none; border-radius: .4em; background: #2a314c; }
.selection-copy { min-width: 0; flex: 1; }
.selection-title { display: block; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.selection-badge { display: inline-block; margin-top: .45em; padding: .1em .55em; border-radius: 1em; background: #243d61; color: #9fcaff; font-size: .75em; }
</style>
