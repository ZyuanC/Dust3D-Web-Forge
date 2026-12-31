// Smoke test for copy / paste / duplicate at the document level (no browser needed).
import { EditorDocument } from '../src/document/document.ts';
import {
  clipboardAssets,
  copyParts,
  decodeClipboard,
  encodeClipboard,
  isPartsClipboard,
} from '../src/document/clipboard.ts';

const results: { name: string; ok: boolean; extra?: string }[] = [];
function check(name: string, ok: unknown, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}
const counts = (doc: EditorDocument) => {
  const s = doc.snapshot;
  return { parts: s.parts.size, nodes: s.nodes.size, edges: s.edges.size, components: s.components.size };
};
const rootChildren = (doc: EditorDocument) => (doc.snapshot.rootComponent.children ?? '').split(',').filter(Boolean);

// --- build a document: part1 (A-B), part2 (C-D), part3 (E); part1+part2 grouped ---
const doc = new EditorDocument();
let part1 = '', part2 = '', part3 = '';
let a = '', b = '', c = '', d = '', e = '';
doc.edit(() => {
  a = doc.addNode({ x: 0, y: 0, z: 0, radius: 0.1 })!;
  b = doc.addNode({ x: 1, y: 0, z: 0, radius: 0.1 }, a)!;
  c = doc.addNode({ x: 0, y: 2, z: 0, radius: 0.1 })!;
  d = doc.addNode({ x: 1, y: 2, z: 0, radius: 0.1 }, c)!;
  e = doc.addNode({ x: 0, y: 4, z: 0, radius: 0.1 })!;
}, 'Build');
const pOf = (nodeId: string) => doc.node(nodeId)!.partId;
part1 = pOf(a);
part2 = pOf(c);
part3 = pOf(e);
check('3 parts, 2 edges built', doc.snapshot.parts.size === 3 && doc.snapshot.edges.size === 2, JSON.stringify(counts(doc)));

let groupId = '';
doc.edit(() => {
  groupId = doc.groupComponents([doc.componentOfPart(part1)!, doc.componentOfPart(part2)!])!;
}, 'Group');
check('group created', !!groupId && rootChildren(doc).length === 2);

// attributes to survive the round trip; part2's cutFace points at part1, node d too
doc.edit(() => {
  doc.setPartAttributes([part1], { name: 'Arm' });
  doc.setPartAttributes([part2], { cutFace: part1 });
  doc.snapshot.nodes.get(d)!.cutFace = part1;
  doc.setComponentAttributes([doc.componentOfPart(part1)!], { color: '#ff0000', name: 'Arm comp' });
}, 'Set attrs');

// --- copy the group ---
const clip = copyParts(doc, [part1, part2], groupId)!;
check('copy of group yields group with 2 parts', clip.items.length === 1 && clip.items[0].kind === 'group' && clip.items[0].children.length === 2);
const text = encodeClipboard(clip);
const decoded = decodeClipboard(text);
check('encoded clipboard decodes back', !!decoded && isPartsClipboard(decoded) && JSON.stringify(decoded) === text);
check('foreign / malformed text is rejected', decodeClipboard('hello') === undefined && decodeClipboard('{"app":"other"}') === undefined);

// --- paste into the same document ---
const before = counts(doc);
const rootBefore = rootChildren(doc);
let newIds: string[] = [];
doc.edit(() => {
  newIds = doc.insertCopiedParts(decoded!);
}, 'Paste parts');
const after = counts(doc);
check('paste adds 2 parts / 4 nodes / 2 edges / 3 components', after.parts === before.parts + 2 && after.nodes === before.nodes + 4 && after.edges === before.edges + 2 && after.components === before.components + 3, JSON.stringify(after));
check('new part ids returned and distinct', newIds.length === 2 && new Set(newIds).size === 2 && newIds.every((id) => !before || ![part1, part2, part3].includes(id)));
const rootAfter = rootChildren(doc);
const groupAt = rootAfter.indexOf(groupId);
check('copied group sits right after the original group at root', rootAfter.length === rootBefore.length + 1 && rootAfter[groupAt + 1] !== undefined && rootAfter[groupAt + 1] !== doc.componentOfPart(part3) && doc.snapshot.components.get(rootAfter[groupAt + 1]!)?.children?.split(',').length === 2);

// node/edge integrity + attribute carry-over + cutFace remap
const newNodes = [...doc.snapshot.nodes.values()].filter((n) => newIds.includes(n.partId));
const newEdges = [...doc.snapshot.edges.values()].filter((x) => newIds.includes(x.partId));
check('new nodes all belong to new parts', newNodes.length === 4);
check('new edges only link new nodes of the same part', newEdges.length === 2 && newEdges.every((x) => {
  const f = doc.snapshot.nodes.get(x.from);
  const t = doc.snapshot.nodes.get(x.to);
  return f && t && f.partId === x.partId && t.partId === x.partId;
}));
const newPart1 = newIds.find((id) => doc.snapshot.parts.get(id)!.name === 'Arm')!;
const newPart2 = newIds.find((id) => id !== newPart1)!;
check('part / component attributes copied', !!newPart1 && doc.snapshot.parts.get(newPart1)!.name === 'Arm');
const newComp1 = doc.snapshot.components.get(doc.componentOfPart(newPart1)!)!;
check('component color + name copied', newComp1.color === '#ff0000' && newComp1.name === 'Arm comp');
check('component linkData points at new part', newComp1.linkData === newPart1 && newComp1.linkDataType === 'partId');
check('copied part cutFace remapped to copied part', doc.snapshot.parts.get(newPart2)!.cutFace === newPart1);
const newD = [...doc.snapshot.nodes.values()].find((n) => n.partId === newPart2 && n.cutFace !== undefined);
check('copied node cutFace remapped to copied part', newD?.cutFace === newPart1);
check('internal __ attrs are not copied', newNodes.every((n) => Object.keys(n).every((k) => !k.startsWith('__'))));

// one undo step reverts the whole paste
doc.undo();
check('one undo reverts the paste', JSON.stringify(counts(doc)) === JSON.stringify(before) && rootChildren(doc).length === rootBefore.length);
doc.redo();
check('redo re-applies the paste', JSON.stringify(counts(doc)) === JSON.stringify(after));

// --- copy single part2 whose cutFace points at part1 (not copied) ---
const single = copyParts(doc, [part2])!;
check('single copy has 1 part item', single.items.length === 1 && single.items[0].kind === 'part');
// into same doc: cutFace to part1 stays (part1 exists here)
let idsSame: string[] = [];
doc.edit(() => {
  idsSame = doc.insertCopiedParts(single);
}, 'Paste one part');
check('single part pasted after original inside the group', idsSame.length === 1 && doc.snapshot.parts.get(idsSame[0]!)!.cutFace === part1 && doc.parentOfComponent(doc.componentOfPart(idsSame[0]!)!) === groupId);
// into an empty doc: cutFace would dangle, so dropped; origin settled
const other = new EditorDocument();
const otherClip = decodeClipboard(encodeClipboard(single))!;
let idsOther: string[] = [];
other.edit(() => {
  idsOther = other.insertCopiedParts(otherClip);
}, 'Paste parts');
check('paste into an empty document works', idsOther.length === 1 && other.snapshot.parts.size === 1 && other.snapshot.nodes.size === 2 && other.snapshot.edges.size === 1);
check('dangling cutFace is dropped in the other document', other.snapshot.parts.get(idsOther[0]!)!.cutFace === undefined && [...other.snapshot.nodes.values()].every((n) => n.cutFace === undefined));
check('first pasted node settles origin', !!other.origin);

// --- assets travel with the copy ---
const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 250]);
const assetId = doc.addAsset('image', bytes);
doc.edit(() => doc.setComponentAttributes([doc.componentOfPart(newPart1)!], { colorImageId: assetId }), 'Set image');
const withAsset = copyParts(doc, [newPart1])!;
check('clipboard carries referenced asset', withAsset.assets?.length === 1 && withAsset.assets[0]!.name === `images/${assetId}.png`);
const decodedAssets = clipboardAssets(decodeClipboard(encodeClipboard(withAsset))!);
check('asset bytes round-trip', decodedAssets.length === 1 && decodedAssets[0]!.data.length === bytes.length && decodedAssets[0]!.data.every((v, i) => v === bytes[i]));
other.addAssets(decodedAssets.map(({ name, data }) => ({ name, data })));
other.edit(() => {
  other.insertCopiedParts(decodeClipboard(encodeClipboard(withAsset))!);
}, 'Paste parts');
check('pasted component keeps its image reference and the asset exists', [...other.snapshot.components.values()].some((comp) => comp.colorImageId === assetId) && other.assets.some((item) => item.name === `images/${assetId}.png`));

// --- paste offsets the copy (Ctrl+V); duplicate stays in place (Ctrl+D) ---
{
  const doc2 = new EditorDocument();
  let a = '';
  doc2.edit(() => {
    a = doc2.addNode({ x: 0, y: 0, z: 0, radius: 0.1 })!;
    doc2.addNode({ x: 0.3, y: 0, z: 0, radius: 0.1 }, a);
  }, 'Add part');
  const p = doc2.node(a)!.partId;
  const clip2 = copyParts(doc2, [p])!;
  const original = [...doc2.snapshot.nodes.values()].filter((n) => n.partId === p).map((n) => ({ x: n.x, y: n.y }));
  let dupIds: string[] = [];
  doc2.edit(() => {
    dupIds = doc2.insertCopiedParts(clip2);
  }, 'Duplicate parts');
  const dupNodes = [...doc2.snapshot.nodes.values()].filter((n) => dupIds.includes(n.partId));
  check('duplicate stays exactly in place', dupNodes.length === 2 && dupNodes.every((n) => original.some((o) => o.x === n.x && o.y === n.y)));
  let pasteIds: string[] = [];
  doc2.edit(() => {
    pasteIds = doc2.insertCopiedParts(clip2, true);
  }, 'Paste parts');
  const pasteNodes = [...doc2.snapshot.nodes.values()].filter((n) => pasteIds.includes(n.partId));
  // span 0.3, radius 0.1 → d = max(0.045, 0.12, 0.05) = 0.12 on x and y
  const d = 0.12;
  const shifted = pasteNodes.length === 2 && pasteNodes.every((n, i) => Math.abs(Number(n.x) - (Number(original[i]!.x) + d)) < 1e-6 && Math.abs(Number(n.y) - (Number(original[i]!.y) + d)) < 1e-6);
  check('paste nudges the copy diagonally, originals untouched', shifted, pasteNodes.map((n) => `${n.x},${n.y}`).join(' / '));
  const pasteEdges = [...doc2.snapshot.edges.values()].filter((e) => pasteIds.includes(e.partId));
  check('pasted copy keeps its edge and shape', pasteEdges.length === 1 && Math.abs(Number(pasteNodes[1]!.x) - Number(pasteNodes[0]!.x) - 0.3) < 1e-6);
  doc2.undo();
  const afterUndo = [...doc2.snapshot.nodes.values()].filter((n) => pasteIds.includes(n.partId));
  check('one undo removes the offset paste', afterUndo.length === 0 && doc2.snapshot.nodes.size === 4);
}

// --- undo labels ---
const labelled = new EditorDocument();
labelled.edit(() => labelled.addNode({ x: 0, y: 0, z: 0, radius: 0.1 }), 'Add part');
check('undo label recorded', labelled.undoLabel === 'Add part', String(labelled.undoLabel));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
