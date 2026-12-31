<script setup lang="ts">
// A live slider: the document follows it while dragging, as one undo step per drag;
// double-click resets it (removes the attribute).
//
// Inputs are coalesced to at most one document edit per animation frame. A range input
// fires `input` on every pointer move (125–1000 Hz), and every edit re-serializes the
// document, re-renders the panels and queues a mesh generation — without coalescing
// that made the slider lag and skip.
import { onBeforeUnmount, ref, watch } from 'vue';
import type { SliderRow } from '../editor/part-options-model.ts';
import { docRef } from '../app/store.ts';

const props = defineProps<{ row: SliderRow }>();
const value = ref(props.row.value);
let dragging = false;
let frame = 0;
let pending: { row: SliderRow; v: number } | undefined;

function apply({ row, v }: { row: SliderRow; v: number }) {
  pending = undefined;
  const d = docRef.value;
  d.beginGesture();
  d.edit(() => row.write(v), `Change ${row.label}`);
}

function cancel() {
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}

function flush() {
  frame = 0;
  if (pending !== undefined) apply(pending);
}

watch(
  () => props.row.value,
  (v) => {
    if (!dragging) value.value = v;
  },
);

function input(e: Event) {
  dragging = true;
  const v = Number((e.target as HTMLInputElement).value);
  value.value = v; // the thumb and the readout follow every event
  pending = { row: props.row, v };
  if (!frame) frame = requestAnimationFrame(flush);
}
function change() {
  dragging = false;
  cancel();
  if (pending) apply(pending);
  docRef.value.endGesture();
}
function reset() {
  cancel();
  pending = undefined;
  value.value = props.row.def;
  docRef.value.edit(() => props.row.write(undefined), `Reset ${props.row.label}`);
}

onBeforeUnmount(() => {
  cancel();
  if (dragging) docRef.value.endGesture();
});
</script>

<template>
  <label class="anim-param" :class="{ inactive: row.inactive }" :title="`${row.tip ? `${row.tip}\n` : ''}Double-click to reset (${row.def})`">
    <span>{{ row.label }}</span>
    <input type="range" :min="row.min" :max="row.max" :step="row.step" :value="value" @input="input" @change="change" @dblclick="reset" />
    <output>{{ value.toFixed(row.decimals) }}</output>
  </label>
</template>
