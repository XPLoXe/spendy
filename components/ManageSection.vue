<template>
  <UiTabs
    v-model="activeTab"
    :tabs="tabs"
  >
    <template #expense>
      <ExpenseForm />
    </template>
    <template #categories>
      <CategoryManager />
    </template>
    <template #claude>
      <ClaudeConnect :active="activeTab === 'claude'" />
    </template>
  </UiTabs>
</template>

<script setup lang="ts">
const activeTab = ref<'expense' | 'categories' | 'claude'>('expense')

const tabs = [
  { value: 'expense', label: 'Add Expense' },
  { value: 'categories', label: 'Categories' },
  { value: 'claude', label: 'Claude' }
]
</script>
