<template>
  <ul class="tree-ul" :class="{ nested: depth > 0 }">
    <li v-for="node in nodes" :key="node.relPath" class="tree-li">
      <div
        class="tree-row"
        :class="{ selected: selectedPath === node.relPath }"
        @click="$emit('select', node)"
        @dblclick="$emit('activate', node)"
        @contextmenu.prevent="$emit('contextmenu', node, $event)"
      >
        <button
          v-if="showDirToggle(node)"
          type="button"
          class="tw-toggle"
          :aria-expanded="node.expanded"
          @click.stop="$emit('toggle', node)"
        >
          {{ node.expanded ? '▼' : '▶' }}
        </button>
        <span v-else class="tw-spacer" />
        <span class="tw-ico">{{ node.kind === 'directory' ? '📁' : '📄' }}</span>
        <span class="tw-name">{{ node.name }}</span>
      </div>
      <FsTreeNode
        v-if="node.kind === 'directory' && node.expanded && node.children && node.children.length > 0"
        :nodes="node.children"
        :depth="depth + 1"
        :selected-path="selectedPath"
        :empty-label="emptyLabel"
        @select="$emit('select', $event)"
        @toggle="$emit('toggle', $event)"
        @activate="$emit('activate', $event)"
        @contextmenu="(n, ev) => $emit('contextmenu', n, ev)"
      />
      <p
        v-else-if="node.kind === 'directory' && node.expanded && node.loaded && (!node.children || node.children.length === 0)"
        class="tree-empty"
      >
        {{ emptyLabel }}
      </p>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { TreeNode } from './fsTreeTypes';
import FsTreeNode from './FsTreeNode.vue';

withDefaults(
  defineProps<{
    nodes: TreeNode[];
    depth: number;
    selectedPath: string;
    /** Label when an expanded folder has no subfolders */
    emptyLabel?: string;
  }>(),
  { emptyLabel: '（空）' }
);

defineEmits<{
  select: [node: TreeNode];
  toggle: [node: TreeNode];
  activate: [node: TreeNode];
  contextmenu: [node: TreeNode, ev: MouseEvent];
}>();

/** 未加载时可展开；已加载且无任何子文件夹则不显示展开（叶子目录） */
function showDirToggle(node: TreeNode): boolean {
  if (node.kind !== 'directory') return false;
  if (!node.loaded) return true;
  return !!(node.children && node.children.length > 0);
}
</script>

<style scoped>
.tree-ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.tree-ul.nested {
  margin-left: 0;
  padding-left: 18px;
  border-left: 1px solid #cbd5e1;
}
.tree-li {
  margin: 0;
}
.tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}
.tree-row:hover {
  background: #e0f2fe;
}
.tree-row.selected {
  background: #bae6fd;
  outline: 1px solid #0284c7;
}
.tw-toggle {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid #64748b;
  border-radius: 3px;
  background: #fff;
  cursor: pointer;
  font-size: 10px;
  line-height: 1;
  flex-shrink: 0;
  color: #0f172a;
}
.tw-toggle:hover {
  background: #f1f5f9;
}
.tw-spacer {
  width: 22px;
  flex-shrink: 0;
}
.tw-ico {
  flex-shrink: 0;
}
.tw-name {
  word-break: break-all;
  color: #0f172a;
}
.tree-empty {
  margin: 4px 0 8px 28px;
  font-size: 12px;
  color: #94a3b8;
}
</style>
