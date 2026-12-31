<script setup lang="ts">
// The selected part's or group's options (the desktop's component property widget).
// The sections and rows come from editor/part-options-model.ts.
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { optionSections, type Row } from '../editor/part-options-model.ts';
import { doc, docRef, optionsTarget, partName, partNumbers, renameGroup, renamePart, setStatus } from '../app/store.ts';
import { parseHexColor } from '../hex-color.ts';
import OptionSlider from './OptionSlider.vue';

const target = computed(() => optionsTarget());
/** The name the title edits, and what shows without one. */
const title = computed(() => {
  const t = target.value;
  if (!t || t.partIds) return undefined;
  if (t.partId) return { value: partName(t.partId), placeholder: `Part ${partNumbers().get(t.partId) ?? ''}` };
  return { value: doc().snapshot.components.get(t.componentId!)?.name ?? '', placeholder: 'Group' };
});
// set from here rather than bound, so a re-render never undoes what is being typed
const titleField = ref<HTMLInputElement>();
watch([() => title.value?.value, titleField], ([value, field]) => {
  if (field && document.activeElement !== field) field.value = value ?? '';
}, { immediate: true });
function rename(e: Event) {
  const t = target.value;
  const name = (e.target as HTMLInputElement).value;
  if (!t) return;
  if (t.partId) renamePart(t.partId, name);
  else renameGroup(t.componentId!, name);
  // shows the name as stored (trimmed), or the placeholder if the same one came back
  (e.target as HTMLInputElement).value = title.value?.value ?? '';
}
function titleKey(e: KeyboardEvent) {
  const input = e.target as HTMLInputElement;
  if (e.key === 'Escape') input.value = title.value?.value ?? '';
  if (e.key === 'Enter' || e.key === 'Escape') input.blur();
}

const sections = computed(() => (target.value ? optionSections(doc(), target.value, setStatus) : []));

/** Sections the property panel starts closed with; the user's open/closed choices are kept. */
const CLOSED_BY_DEFAULT = ['Material', 'Texture', 'Ornament', 'Shading', 'Equipment'];
function storedClosedSections(): string[] | undefined {
  try {
    const value = JSON.parse(localStorage.getItem('dust3d.collapsedSections') ?? 'null');
    return Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
const closed = reactive(new Set<string>(storedClosedSections() ?? CLOSED_BY_DEFAULT));
function toggled(title: string, e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (open === !closed.has(title)) return;
  if (open) closed.delete(title);
  else closed.add(title);
  localStorage.setItem('dust3d.collapsedSections', JSON.stringify([...closed]));
}

// texture image previews, as object URLs (released when the image changes)
const urls = new Map<Uint8Array, string>();
function imageUrl(data: Uint8Array): string {
  let url = urls.get(data);
  if (!url) {
    url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
    urls.set(data, url);
  }
  return url;
}
watch(sections, (now) => {
  const used = new Set(now.flatMap((s) => s.rows).flatMap((r) => (r.kind === 'image' && r.data ? [r.data] : [])));
  for (const [data, url] of urls) if (!used.has(data)) (URL.revokeObjectURL(url), urls.delete(data));
});
onBeforeUnmount(() => urls.forEach((url) => URL.revokeObjectURL(url)));

function colorInput(row: Extract<Row, { kind: 'color' }>, e: Event) {
  const hex = (e.target as HTMLInputElement).value;
  const d = docRef.value;
  d.beginGesture('Change colour');
  d.edit(() => row.write(hex), 'Change colour');
}

type ColorRow = Extract<Row, { kind: 'color' }>;

function applyHexColor(row: ColorRow, hex: string) {
  if (hex === row.value.toLowerCase() && !row.auto?.on) return;
  docRef.value.edit(() => row.write(hex), 'Change colour');
}

function focusHexColor(e: FocusEvent) {
  const input = e.target as HTMLInputElement;
  input.dataset.initial = input.value;
  delete input.dataset.applied;
}

/** Applies the typed hex on Enter/blur; an invalid value reverts to the current colour. */
function commitHexColor(row: ColorRow, e: Event) {
  const input = e.target as HTMLInputElement;
  const hex = parseHexColor(input.value);
  if (!hex) {
    input.value = row.value;
    return;
  }
  input.value = hex;
  if (input.dataset.applied === hex) {
    delete input.dataset.applied;
    return; // already applied on paste
  }
  applyHexColor(row, hex);
}

function pasteHexColor(row: ColorRow, e: ClipboardEvent) {
  const hex = parseHexColor(e.clipboardData?.getData('text') ?? '');
  if (!hex) return; // an ordinary paste: the text stays editable
  e.preventDefault();
  const input = e.target as HTMLInputElement;
  input.value = hex;
  input.dataset.applied = hex;
  applyHexColor(row, hex);
}

function hexColorKey(e: KeyboardEvent) {
  const input = e.target as HTMLInputElement;
  if (e.key === 'Enter') {
    input.blur(); // the change event applies the value
  } else if (e.key === 'Escape') {
    input.value = input.dataset.initial ?? input.value;
    input.blur();
  }
}

function cutFacePolygon(points: [number, number][]) {
  // y up in the cut face
  return points.map(([x, y]) => `${x},${-y}`).join(' ');
}
</script>

<template>
  <div class="part-options">
    <p v-if="!target || !sections.length" class="rig-hint">Select a part, or click a group, to see its options.</p>
    <template v-else>
      <h3 v-if="target.partIds" class="options-title multi">{{ target.label }}</h3>
      <input
        v-else
        ref="titleField"
        class="options-title"
        type="text"
        :placeholder="title?.placeholder"
        title="Click to rename"
        aria-label="Name"
        autocomplete="off"
        spellcheck="false"
        data-1p-ignore
        data-lpignore="true"
        data-bwignore="true"
        @keydown.stop="titleKey"
        @change="rename"
      />
      <details v-for="section in sections" :key="section.title" class="options-section" :open="!closed.has(section.title)" @toggle="toggled(section.title, $event)">
        <summary>{{ section.title }}</summary>
        <template v-for="row in section.rows" :key="row.key">
          <OptionSlider v-if="row.kind === 'slider'" :row="row" />

          <div v-else-if="row.kind === 'select'" class="rig-row">
            <label>{{ row.label }}</label>
            <select :value="row.value" :title="row.title" @change="row.set(($event.target as HTMLSelectElement).value)">
              <option v-for="[value, label] in row.options" :key="value" :value="value">{{ label }}</option>
            </select>
            <svg v-if="row.cutFace" class="cut-face-preview" viewBox="-1.5 -1.5 3 3" width="28" height="28">
              <!-- the rotation slider spans ±180° -->
              <polygon :points="cutFacePolygon(row.cutFace.points)" :transform="`rotate(${-row.cutFace.rotation * 180})`" />
            </svg>
          </div>

          <label v-else-if="row.kind === 'check'" class="check-row" :title="row.tip">
            <input type="checkbox" :checked="row.checked" @change="row.set(($event.target as HTMLInputElement).checked)" />
            {{ row.label }}
          </label>

          <div v-else-if="row.kind === 'flags'" class="part-flags">
            <button v-for="flag in row.flags" :key="flag.key" type="button" class="flag" :class="{ on: flag.on }" :title="flag.tip" :aria-pressed="flag.on" @click="flag.toggle()">{{ flag.label }}</button>
          </div>

          <div v-else-if="row.kind === 'choice'" class="choice-row" :title="row.tip">
            <label>{{ row.label }}</label>
            <div class="part-flags" role="radiogroup" :aria-label="row.label">
              <button v-for="option in row.options" :key="option.value" type="button" role="radio" class="flag" :class="{ on: option.on }" :aria-checked="option.on" :title="option.tip" @click="option.select()">{{ option.label }}</button>
            </div>
          </div>

          <p v-else-if="row.kind === 'hint'" class="rig-hint">{{ row.text }}</p>

          <div v-else-if="row.kind === 'color'" class="rig-row" :title="row.tip">
            <label>{{ row.label }}</label>
            <input type="color" class="swatch" :class="{ auto: row.auto?.on }" :value="row.value" :title="row.tip" @input="colorInput(row, $event)" @change="docRef.endGesture()" />
            <input
              class="hex-input"
              type="text"
              :value="row.value"
              maxlength="40"
              spellcheck="false"
              autocomplete="off"
              aria-label="Hex colour"
              placeholder="#rrggbb"
              title="Paste or type a hex colour (#rrggbb), then press Enter"
              @focus="focusHexColor"
              @keydown.stop="hexColorKey($event)"
              @paste="pasteHexColor(row, $event)"
              @change="commitHexColor(row, $event)"
            />
            <button v-if="row.auto" type="button" class="flag" :class="{ on: row.auto.on }" title="Automatic colour" @click="row.auto.set()">Auto</button>
          </div>

          <div v-else-if="row.kind === 'image'" class="rig-row">
            <label>Image</label>
            <div class="image-preview" title="The colour texture for this part (or every part in the group)" :style="row.data ? { backgroundImage: `url(&quot;${imageUrl(row.data)}&quot;)` } : {}">
              {{ row.data ? '' : row.state === 'missing' ? 'missing' : 'none' }}
            </div>
            <button type="button" @click="row.choose()">{{ row.data ? 'Replace…' : 'Choose…' }}</button>
            <button type="button" :disabled="row.state === 'none'" @click="row.clear()">Clear</button>
          </div>

          <div v-else-if="row.kind === 'buttons'" class="button-row">
            <button v-for="b in row.buttons" :key="b.label" type="button" :title="b.title" @click="b.action()">{{ b.label }}</button>
          </div>

          <div v-else-if="row.kind === 'text'" class="rig-row">
            <label>{{ row.label }}</label>
            <input
              type="text"
              :value="row.value"
              :placeholder="row.placeholder"
              :title="row.title"
              autocomplete="off"
              data-1p-ignore
              data-lpignore="true"
        data-bwignore="true"
              @keydown.stop="$event.key === 'Enter' && ($event.target as HTMLInputElement).blur()"
              @change="row.set(($event.target as HTMLInputElement).value)"
            />
          </div>
        </template>
      </details>
    </template>
  </div>
</template>
