// Copy / paste of parts (the desktop's Ctrl+C / Ctrl+V): the clipboard holds the
// selected parts with their component attributes (name, colour, combine mode, ...),
// their nodes and edges, plus any referenced image / imported model assets. It is
// plain JSON, so it also travels through the system clipboard to another tab/window
// and another document.
//
// Groups are copied as groups (when a group row is the selection): the tree keeps
// its shape. On paste every part, component, node and edge gets a new id; references
// inside the copied set (cut face targets) are remapped, references to parts left
// out of the copy stay valid in the same document and are dropped where they would
// dangle. Pasting inside the same document puts the copies next to the originals in
// the tree (after them); pasting into another document appends them at the root.

import type { EditorDocument } from './document.ts';
import { type Attrs, splitIds } from './snapshot.ts';

export interface CopiedPart {
  /** part attributes (id = the old part id) */
  part: Attrs;
  /** component attributes (id = the old component id; linkData = the old part id) */
  component: Attrs;
  nodes: Attrs[];
  edges: Attrs[];
}

export type CopiedNode =
  | { kind: 'part'; part: CopiedPart }
  | { kind: 'group'; component: Attrs; children: CopiedNode[] };

export interface CopiedAsset {
  name: string;
  type: 'model' | 'asset';
  /** base64 */
  data: string;
}

export interface PartsClipboard {
  app: 'dust3d-parts';
  version: 1;
  items: CopiedNode[];
  assets?: CopiedAsset[];
}

function stripInternal(attrs: Attrs): Attrs {
  const out: Attrs = {};
  for (const [key, value] of Object.entries(attrs)) if (!key.startsWith('__')) out[key] = value;
  return out;
}

function assetNameForComponent(component: Attrs | undefined): string | undefined {
  return component?.colorImageId ? `images/${component.colorImageId}.png` : undefined;
}

function assetNameForPart(part: Attrs | undefined): string | undefined {
  return part?.importedModelId ? `models/${part.importedModelId}.glb` : undefined;
}

/** Builds the clipboard data for the selected parts (and, when given, their group). */
export function copyParts(doc: EditorDocument, partIds: string[], groupId?: string): PartsClipboard | undefined {
  const snap = doc.snapshot;
  const selected = new Set(partIds.filter((id) => snap.parts.has(id)));
  if (!selected.size) return undefined;

  const usedAssets = new Set<string>();

  const copyPart = (partId: string, componentId: string | undefined): CopiedPart | undefined => {
    const part = snap.parts.get(partId);
    if (!part) return undefined;
    const component = componentId ? snap.components.get(componentId) : undefined;
    const partAttrs = stripInternal(part);
    const componentAttrs: Attrs = component ? stripInternal(component) : {};
    componentAttrs.id = componentId ?? '';
    componentAttrs.linkData = partId;
    componentAttrs.linkDataType = 'partId';
    delete componentAttrs.children;
    const nodes = [...snap.nodes.values()].filter((n) => n.partId === partId).map(stripInternal);
    const edges = [...snap.edges.values()].filter((e) => e.partId === partId).map(stripInternal);
    const copy: CopiedPart = { part: partAttrs, component: componentAttrs, nodes, edges };
    for (const asset of [assetNameForComponent(component), assetNameForPart(part)]) {
      if (asset && doc.assets.some((a) => a.name === asset)) usedAssets.add(asset);
    }
    return copy;
  };

  const copySubtree = (componentId: string): CopiedNode | undefined => {
    const component = snap.components.get(componentId);
    if (!component) return undefined;
    if (doc.isGroup(componentId)) {
      const children: CopiedNode[] = [];
      for (const child of splitIds(component.children)) {
        const node = copySubtree(child);
        if (node) children.push(node);
      }
      const attrs = stripInternal(component);
      attrs.id = componentId;
      return { kind: 'group', component: attrs, children };
    }
    const partId = component.linkDataType === 'partId' ? component.linkData : undefined;
    if (!partId || !selected.has(partId)) return undefined;
    const copied = copyPart(partId, componentId);
    return copied ? { kind: 'part', part: copied } : undefined;
  };

  const items: CopiedNode[] = [];
  const groupComponent = groupId ? snap.components.get(groupId) : undefined;
  if (groupId && groupComponent && doc.isGroup(groupId)) {
    const node = copySubtree(groupId);
    if (node) items.push(node);
  } else {
    // selected parts in tree order, each with its own component
    for (const partId of doc.partsInTreeOrder()) {
      if (!selected.has(partId)) continue;
      const copied = copyPart(partId, doc.componentOfPart(partId));
      if (copied) items.push({ kind: 'part', part: copied });
    }
    // (parts not in the tree are covered by partsInTreeOrder's fallback)
  }
  if (!items.length) return undefined;

  const assets: CopiedAsset[] = [];
  for (const name of usedAssets) {
    const asset = doc.assets.find((a) => a.name === name);
    if (asset) assets.push({ name: asset.name, type: asset.type, data: toBase64(asset.data) });
  }
  const clipboard: PartsClipboard = { app: 'dust3d-parts', version: 1, items };
  if (assets.length) clipboard.assets = assets;
  return clipboard;
}

/** Whether `value` looks like clipboard data this module wrote (defensive: it comes from a clipboard). */
export function isPartsClipboard(value: unknown): value is PartsClipboard {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<PartsClipboard>;
  if (data.app !== 'dust3d-parts' || data.version !== 1 || !Array.isArray(data.items) || !data.items.length) return false;
  const validPart = (part: unknown): boolean => {
    if (!part || typeof part !== 'object') return false;
    const p = part as Partial<CopiedPart>;
    if (!p.part || !p.part.id || !Array.isArray(p.nodes) || !Array.isArray(p.edges)) return false;
    if (!p.nodes.every((n) => n && typeof n.id === 'string')) return false;
    return p.edges.every((e) => e && typeof e.from === 'string' && typeof e.to === 'string');
  };
  const validNode = (node: unknown, depth: number): boolean => {
    if (!node || typeof node !== 'object' || depth > 64) return false;
    const n = node as Partial<CopiedNode> & { kind?: string };
    if (n.kind === 'part') return validPart((n as { part?: unknown }).part);
    if (n.kind === 'group') {
      const g = node as { component?: Attrs; children?: unknown };
      return !!g.component && Array.isArray(g.children) && g.children.every((c) => validNode(c, depth + 1));
    }
    return false;
  };
  return data.items.every((node) => validNode(node, 0));
}

export function encodeClipboard(data: PartsClipboard): string {
  return JSON.stringify(data);
}

export function decodeClipboard(text: string): PartsClipboard | undefined {
  if (!text || !text.includes('dust3d-parts')) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isPartsClipboard(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The clip's assets, decoded for EditorDocument.addAssets (skips ones already in the document). */
export function clipboardAssets(data: PartsClipboard): { name: string; type: 'model' | 'asset'; data: Uint8Array }[] {
  const out: { name: string; type: 'model' | 'asset'; data: Uint8Array }[] = [];
  for (const asset of data.assets ?? []) {
    if (typeof asset?.name !== 'string' || typeof asset?.data !== 'string') continue;
    out.push({ name: asset.name, type: asset.type === 'model' ? 'model' : 'asset', data: fromBase64(asset.data) });
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
