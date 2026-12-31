<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { pickFile } from './files.ts';
import { splitter } from './splitter.ts';
import { doc, docRef, selectedEdgeIds, selectedPartIds, state } from './app/store.ts';
import { chooseFile, exportGlb, newDocument, removeReference, renameDocument, save, setMode, setReferenceFrom, skeletonDelete, skeletonSplit, start, toggleLock } from './app/controller.ts';
import AgentDialog from './components/AgentDialog.vue';
import HelpDialog from './components/HelpDialog.vue';
import SettingsDialog from './components/SettingsDialog.vue';
import SidePanel from './components/SidePanel.vue';

const workspace = ref<HTMLElement>();
const skeletonPane = ref<HTMLElement>();
const skeletonHost = ref<HTMLElement>();
const viewport = ref<HTMLElement>();
const viewportHost = ref<HTMLElement>();
const partsPane = ref<HTMLElement>();
const splitSkeleton = ref<HTMLElement>();
const splitParts = ref<HTMLElement>();
const skeletonWidth = ref<number>();
const partsWidth = ref<number>();

const title = computed(() => `${doc().name}${doc().modified ? ' •' : ''}`);

// Inline rename of the file (click the title in the bar).
const renaming = ref(false);
const renameDraft = ref('');
const renameInput = ref<HTMLInputElement>();
function beginRename() {
  renameDraft.value = doc().name.replace(/\.ds3$/i, '');
  renaming.value = true;
  void nextTick(() => {
    renameInput.value?.focus();
    renameInput.value?.select();
  });
}
function commitRename() {
  if (!renaming.value) return;
  renaming.value = false;
  renameDocument(renameDraft.value);
}
function cancelRename() {
  renaming.value = false;
}
const locks = [
  ['x', 'X', 'Lock X: moving nodes leaves their x alone (X)'],
  ['y', 'Y', 'Lock Y: moving nodes leaves their y alone (Y)'],
  ['z', 'Z', 'Lock Z: moving nodes leaves their z alone (Z)'],
] as const;

async function chooseReference() {
  const file = await pickFile('image/*');
  if (file) void setReferenceFrom(file);
}

onMounted(() => {
  const toolstripWidth = () => workspace.value!.querySelector<HTMLElement>('.toolstrip')!.offsetWidth;
  splitter(splitSkeleton.value!, {
    axis: 'x',
    key: 'dust3d.size.skeleton',
    direction: 1,
    min: 220,
    max: () => workspace.value!.clientWidth - toolstripWidth() - partsPane.value!.offsetWidth - 220,
    current: () => skeletonPane.value!.offsetWidth,
    apply: (size) => (skeletonWidth.value = size),
  });
  splitter(splitParts.value!, {
    axis: 'x',
    key: 'dust3d.size.parts',
    direction: -1,
    min: 200,
    max: () => Math.max(200, Math.min(640, workspace.value!.clientWidth / 2)),
    current: () => partsPane.value!.offsetWidth,
    apply: (size) => (partsWidth.value = size),
  });
  void start({ skeleton: skeletonHost.value!, viewport: viewportHost.value! });
});
</script>

<template>
  <header class="bar">
    <span class="brand" title="Dust3D Web Forge — a customized edition of Dust3D Web">Dust3D <em>Forge</em></span>
    <div class="group" role="group" aria-label="File">
      <button type="button" title="New document" @click="newDocument">New</button>
      <button type="button" title="Open a .ds3 file (⌘O)" @click="chooseFile">Open…</button>
      <button type="button" title="Download as .ds3 (⌘S)" @click="save">Save</button>
      <button type="button" title="Download the mesh as glTF binary (.glb)" @click="exportGlb()">Export .glb</button>
    </div>
    <div class="group" role="group" aria-label="History">
      <button type="button" :title="doc().undoLabel ? `Undo: ${doc().undoLabel} (⌘Z)` : 'Undo (⌘Z)'" :disabled="!doc().canUndo" @click="docRef.undo()">Undo</button>
      <button type="button" :title="doc().redoLabel ? `Redo: ${doc().redoLabel} (⇧⌘Z)` : 'Redo (⇧⌘Z)'" :disabled="!doc().canRedo" @click="docRef.redo()">Redo</button>
    </div>
    <button type="button" title="Settings" aria-haspopup="dialog" @click="state.settingsOpen = true">Settings</button>
    <span class="spacer" />
    <input
      v-if="renaming"
      ref="renameInput"
      v-model="renameDraft"
      class="doc-title-edit"
      type="text"
      aria-label="File name"
      spellcheck="false"
      autocomplete="off"
      maxlength="80"
      @keydown.enter.prevent="commitRename"
      @keydown.esc.prevent="cancelRename"
      @blur="commitRename"
    />
    <button v-else type="button" class="doc-title" title="Click to rename (Save adds a timestamp after this name)" @click="beginRename">{{ title }}</button>
    <button
      type="button"
      class="agent-toggle"
      :class="[`agent-${state.agent}`, { 'agent-busy': state.agentActivity }]"
      aria-haspopup="dialog"
      :title="state.agent === 'off' ? 'Agent link (off): let an AI agent build models here' : `Agent link: ${state.agentActivity ? `running ${state.agentActivity}` : state.agentDetail}`"
      @click="state.agentOpen = true"
    >
      <span class="agent-dot" aria-hidden="true" /> Agent
    </button>
    <button type="button" title="Keyboard and mouse (?)" aria-label="Help" @click="state.helpOpen = true">?</button>
  </header>

  <main
    ref="workspace"
    class="workspace"
    :class="{ overlay: state.overlay, orbit: state.overlay && state.orbit }"
    :style="{ '--skeleton-width': skeletonWidth ? `${skeletonWidth}px` : undefined, '--parts-width': partsWidth ? `${partsWidth}px` : undefined }"
  >
    <nav class="toolstrip" aria-label="Tools">
      <div role="radiogroup" aria-label="Edit mode">
        <button type="button" role="radio" :aria-checked="state.mode === 'add'" title="Add nodes (A)" aria-label="Add mode" @click="setMode('add')">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>
        </button>
        <button type="button" role="radio" :aria-checked="state.mode === 'select'" title="Select and move (S)" aria-label="Select mode" @click="setMode('select')">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 1.5v12l3.2-3 2.1 4.6 2-.9-2.1-4.5 4.3-.2z" fill="currentColor" /></svg>
        </button>
      </div>
      <span class="tool-sep" />
      <button v-for="[lock, label, tip] in locks" :key="lock" type="button" class="axis-lock" :class="`axis-${lock}`" :aria-pressed="state.locks[lock]" :title="tip" @click="toggleLock(lock)">{{ label }}</button>
      <button type="button" class="axis-lock" :aria-pressed="state.locks.radius" title="Lock radius: wheel and [ ] leave node sizes alone" aria-label="Lock radius" @click="toggleLock('radius')">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" /><circle cx="8" cy="8" r="1.4" fill="currentColor" /></svg>
      </button>
      <span class="tool-sep" />
      <button
        type="button"
        :aria-pressed="state.overlay"
        title="Overlay: draw the skeleton over the 3D view, as the desktop does (hold Alt to orbit the model). Off: side by side."
        aria-label="Overlay layout"
        @click="state.overlay = !state.overlay"
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" /><path class="split-line" d="M8 2.5v11" stroke="currentColor" stroke-width="1.4" /></svg>
      </button>
    </nav>

    <section ref="skeletonPane" class="pane skeleton-pane" aria-label="Skeleton editor">
      <!-- the 2D editor's canvas goes here (skeleton-view.ts) -->
      <div ref="skeletonHost" class="view-host" />
      <div v-show="state.dropHint" class="drop-hint">Drop a .ds3 file to open it</div>
      <div class="viewport-tools reference-tools">
        <button type="button" title="A turnaround image to model over: front view on the left, side view on the right" @click="chooseReference">Reference…</button>
        <template v-if="state.hasReference">
          <input v-model.number="state.referenceOpacity" type="range" min="0" max="1" step="0.05" title="Reference image opacity" />
          <button type="button" class="icon" title="Remove the reference image" @click="removeReference">×</button>
        </template>
      </div>
    </section>
    <div id="split-skeleton" ref="splitSkeleton" class="splitter splitter-x" role="separator" aria-orientation="vertical" title="Drag to resize; double-click to reset" />

    <section ref="viewport" class="pane viewport" aria-label="3D preview">
      <!-- the 3D view's canvas goes here (viewer.ts) -->
      <div ref="viewportHost" class="view-host" />
      <div class="viewport-tools">
        <label class="toggle"><input v-model="state.wireframe" type="checkbox" /> Wireframe <kbd>W</kbd></label>
        <input v-model.number="state.wireframeWidth" class="line-width" type="range" min="0.5" max="4" step="0.25" title="Wireframe line width" aria-label="Wireframe line width" />
        <label class="toggle" title="UV-map and texture the model after each change, as the desktop app does"><input v-model="state.texture" type="checkbox" /> Texture <kbd>T</kbd></label>
        <label class="toggle" title="Show the rig's bones"><input v-model="state.bones" type="checkbox" /> Bones</label>
      </div>
      <aside class="stats" aria-live="polite">
        <div class="status" :class="{ warn: state.statusWarn }">{{ state.status }}</div>
        <dl>
          <dt>Triangles</dt><dd>{{ state.stats.triangles }}</dd>
          <dt>Core</dt><dd>{{ state.stats.engine }}</dd>
          <dt>Round trip</dt><dd>{{ state.stats.roundTrip }}</dd>
          <dt>Texture</dt><dd>{{ state.stats.texture }}</dd>
          <dt>Threads</dt><dd>{{ state.stats.threads }}</dd>
        </dl>
      </aside>
    </section>
    <div id="split-parts" ref="splitParts" class="splitter splitter-x" role="separator" aria-orientation="vertical" title="Drag to resize; double-click to reset" />

    <aside ref="partsPane" class="pane parts-pane" aria-label="Parts and rig">
      <SidePanel />
    </aside>
    <div v-if="state.toast" class="toast" role="status" aria-live="polite">{{ state.toast }}</div>
  </main>

  <Teleport to="body">
    <div v-if="state.skeletonMenu" class="context-menu" role="menu" :style="{ left: `${state.skeletonMenu.x}px`, top: `${state.skeletonMenu.y}px` }">
      <button type="button" role="menuitem" title="Switch to Add mode (A)" @click="setMode('add')">Add…</button>
      <button type="button" role="menuitem" :disabled="!selectedEdgeIds().length" title="Split the selected edge by inserting a middle node" @click="skeletonSplit">Split</button>
      <button type="button" role="menuitem" :disabled="!selectedEdgeIds().length && !selectedPartIds().length" title="Delete the selected nodes and edges (Del)" @click="skeletonDelete">Delete</button>
    </div>
  </Teleport>
  <HelpDialog />
  <AgentDialog />
  <SettingsDialog />
</template>
