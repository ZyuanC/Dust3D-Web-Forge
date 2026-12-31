<script setup lang="ts">
import { ref, watch } from 'vue';
import { setDefaultColor, state } from '../app/store.ts';
import { parseHexColor } from '../hex-color.ts';

const dialog = ref<HTMLDialogElement>();
const hexField = ref<HTMLInputElement>();
watch(
  () => state.settingsOpen,
  (open) => {
    if (open && !dialog.value!.open) {
      dialog.value!.showModal();
      if (hexField.value) hexField.value.value = state.defaultColor;
    } else if (!open && dialog.value!.open) dialog.value!.close();
  },
);

function pickColor(e: Event) {
  setDefaultColor((e.target as HTMLInputElement).value);
}

function resetColor() {
  setDefaultColor('#ffffff');
  if (hexField.value) hexField.value.value = state.defaultColor;
}

function focusHex(e: FocusEvent) {
  delete (e.target as HTMLInputElement).dataset.applied;
}

/** Applies the typed hex on Enter/blur; an invalid value reverts to the current colour. */
function commitHex(e: Event) {
  const input = e.target as HTMLInputElement;
  const hex = parseHexColor(input.value);
  if (!hex) {
    input.value = state.defaultColor;
    return;
  }
  input.value = hex;
  if (input.dataset.applied === hex) {
    delete input.dataset.applied;
    return; // already applied on paste
  }
  setDefaultColor(hex);
}

function pasteHex(e: ClipboardEvent) {
  const hex = parseHexColor(e.clipboardData?.getData('text') ?? '');
  if (!hex) return; // an ordinary paste: the text stays editable
  e.preventDefault();
  const input = e.target as HTMLInputElement;
  input.value = hex;
  input.dataset.applied = hex;
  setDefaultColor(hex);
}

function hexKey(e: KeyboardEvent) {
  const input = e.target as HTMLInputElement;
  if (e.key === 'Enter') input.blur(); // the change event applies the value
  else if (e.key === 'Escape') {
    input.value = state.defaultColor;
    input.dataset.applied = state.defaultColor;
  }
}
</script>

<template>
  <dialog ref="dialog" class="help settings-dialog" aria-labelledby="settings-title" @close="state.settingsOpen = false">
    <h2 id="settings-title">Settings</h2>
    <div class="settings-row">
      <label for="settings-default-color">Default Color</label>
      <input
        type="color"
        class="swatch"
        :value="state.defaultColor"
        title="Pick the default colour"
        aria-label="Pick the default colour"
        @input="pickColor"
      />
      <input
        id="settings-default-color"
        ref="hexField"
        type="text"
        class="hex-input"
        :value="state.defaultColor"
        spellcheck="false"
        autocomplete="off"
        title="Paste or type a hex colour (#rrggbb), then press Enter"
        @focus="focusHex"
        @keydown.stop="hexKey"
        @paste="pasteHex"
        @change="commitHex"
      />
      <button type="button" title="Back to white (#ffffff)" @click="resetColor">Reset</button>
    </div>
    <p class="settings-hint">Applied to every part created from now on.</p>
    <form method="dialog"><button autofocus>Close</button></form>
  </dialog>
</template>
