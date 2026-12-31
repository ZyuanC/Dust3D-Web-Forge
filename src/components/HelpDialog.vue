<script setup lang="ts">
import { ref, watch } from 'vue';
import { state } from '../app/store.ts';

const version = __APP_VERSION__;
const dialog = ref<HTMLDialogElement>();
watch(
  () => state.helpOpen,
  (open) => {
    if (open && !dialog.value!.open) dialog.value!.showModal();
    else if (!open && dialog.value!.open) dialog.value!.close();
  },
);
</script>

<template>
  <dialog ref="dialog" class="help" @close="state.helpOpen = false">
    <section class="about">
      <h2>About</h2>
      <p>
        <strong>Dust3D Web Forge</strong> is a customized, AI-refined edition of
        <a href="https://github.com/tarwin/dust3d-web" target="_blank" rel="noopener">Dust3D Web</a>, the browser
        version of <a href="https://dust3d.org/" target="_blank" rel="noopener">Dust3D</a>. Its modelling, texturing
        and rigging core is Dust3D's own code compiled to WebAssembly; the editor around it is a modified Dust3D
        Web interface.
      </p>
      <p>
        Source of this custom edition:
        <a href="https://github.com/ZyuanC/Dust3D-Web-Forge" target="_blank" rel="noopener">GitHub</a>
        (<a href="https://github.com/ZyuanC/Dust3D-Web-Forge/blob/main/LICENSE" target="_blank" rel="noopener">MIT licence</a>).
        Based on <a href="https://github.com/tarwin/dust3d-web" target="_blank" rel="noopener">Dust3D Web</a> by
        Tarwin Stroh-Spijer (MIT) and
        <a href="https://github.com/huxingyi/dust3d" target="_blank" rel="noopener">Dust3D</a> by the Dust3D
        project (MIT); the original notices are kept in LICENSE.
      </p>
      <p class="version">Version {{ version }}</p>
    </section>
    <h2>Keyboard and mouse</h2>
    <div class="help-columns">
      <dl>
        <dt><kbd>S</kbd> / <kbd>A</kbd></dt><dd>Select mode / Add mode</dd>
        <dt><kbd>X</kbd> <kbd>Y</kbd> <kbd>Z</kbd></dt><dd>Lock that axis while moving nodes</dd>
        <dt>Click, <kbd>⇧</kbd>-click, drag box</dt><dd>Select nodes and edges</dd>
        <dt>Double-click a node</dt><dd>Select its whole part</dd>
        <dt>Drag a node</dt><dd>Move it (front: x/y, side: z/y); <kbd>⇧</kbd> locks the axis</dd>
        <dt>Wheel over a node</dt><dd>Change its radius (or the selection's)</dd>
        <dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Shrink / grow selected radius</dd>
        <dt>Arrows</dt><dd>Nudge selection (<kbd>⇧</kbd> ×10)</dd>
        <dt><kbd>⌫</kbd> / <kbd>Del</kbd></dt><dd>Delete selection</dd>
        <dt>Right-click in the 2D editor</dt><dd>Add mode: switch to Select mode; Select mode: Split / Delete menu</dd>
        <dt><kbd>⌘C</kbd> <kbd>⌘V</kbd> <kbd>⌘D</kbd></dt><dd>Copy, paste, duplicate the selected parts (works across tabs and documents)</dd>
        <dt><kbd>⌘A</kbd></dt><dd>Select all</dd>
        <dt><kbd>Enter</kbd> (Rig tab)</dt><dd>Assign the selected edges to the picked bone</dd>
      </dl>
      <dl>
        <dt>Add mode click</dt><dd>Place a node, extending from the selected one</dd>
        <dt>Add mode, click a node</dt><dd>Connect to it</dd>
        <dt>Add mode wheel</dt><dd>Size of the next node</dd>
        <dt>Wheel on empty space / pinch</dt><dd>Zoom</dd>
        <dt>Middle-drag, <kbd>Space</kbd>-drag</dt><dd>Pan</dd>
        <dt><kbd>F</kbd></dt><dd>Fit view</dd>
        <dt><kbd>W</kbd> / <kbd>T</kbd></dt><dd>Wireframe / texture in the preview</dd>
        <dt>Click the 3D model</dt><dd>Select the part under the pointer (<kbd>⇧</kbd> adds)</dd>
        <dt>Drag a dot in 3D</dt><dd>Move that node; <kbd>⇧</kbd>-drag moves the selection</dd>
        <dt>Overlay layout, <kbd>Alt</kbd>-drag</dt><dd>Orbit the model under the skeleton</dd>
        <dt>Faint mirrored copy</dt><dd>Drag it to edit an x-mirrored part from the other side</dd>
        <dt><kbd>M</kbd> <kbd>B</kbd> <kbd>U</kbd> <kbd>C</kbd> <kbd>J</kbd></dt><dd>Mirror, subdivide, round, chamfer, disable part</dd>
        <dt><kbd>H</kbd> / <kbd>L</kbd></dt><dd>Hide / lock part</dd>
        <dt><kbd>⌘Z</kbd> <kbd>⇧⌘Z</kbd> <kbd>⌘S</kbd> <kbd>⌘O</kbd></dt><dd>Undo, redo, save, open</dd>
      </dl>
    </div>
    <form method="dialog"><button autofocus>Close</button></form>
  </dialog>
</template>
