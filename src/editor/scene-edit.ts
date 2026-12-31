// Editing in the 3D view. Click the model to select the part under the pointer (shift
// adds); the selected parts' nodes and bones are drawn over the model. Dragging a node's
// dot moves that node in the plane facing the camera; shift-drag moves the selection.
// Anywhere else, the mouse orbits as before.
//
// The core no longer reports which node each triangle came from, so picking works from
// the skeleton: the part whose bone (an edge, as a capsule of its nodes' radii) or node
// lies nearest the point hit on the mesh. Imported models and wraps sit on their nodes,
// so this finds them too.

import * as THREE from 'three';
import type { EditorDocument } from '../document/document.ts';
import { isTrue } from '../document/snapshot.ts';
import type { Viewer } from '../viewer.ts';

export interface SceneEditHost {
    /** Selected node ids (the skeleton editor's selection, parts included). */
    selectedNodeIds(): string[];
    selectNodes(nodeIds: string[], additive: boolean): void;
}

interface Handle {
    id: string;
    local: THREE.Vector3;
}

const FRONT = 0xf2a444;
const SELECTED = 0xffe680;

export class SceneEditor {
    private doc: EditorDocument;
    private viewer: Viewer;
    private host: SceneEditHost;
    private handles: Handle[] = [];
    private press?: { x: number; y: number; time: number };
    private drag?: { pointerId: number; start: THREE.Vector3; through: THREE.Vector3; origins: Map<string, { x: number; y: number; z: number }>; moved: boolean };
    private ring = ringTexture(false);
    private dot = ringTexture(true);
    private hovered?: string;
    // The overlay objects are kept and updated in place: every edit calls update(), so
    // recreating the sprites, their materials and the line geometry each time was the
    // main per-frame cost while dragging.
    private bones?: THREE.LineSegments;
    private markers = new Map<string, { ring: THREE.Sprite; dot: THREE.Sprite; ringMat: THREE.SpriteMaterial; dotMat: THREE.SpriteMaterial }>();

    constructor(viewer: Viewer, doc: EditorDocument, host: SceneEditHost) {
        this.viewer = viewer;
        this.doc = doc;
        this.host = host;
        const canvas = viewer.element;
        // capture: ahead of the orbit controls on the same element
        canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e), { capture: true });
        canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
        canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
        canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    }

    setDocument(doc: EditorDocument) {
        this.doc = doc;
        this.update();
    }

    /** The core's space for a canvas position (see Viewer: "local"). */
    private local(n: { x: number; y: number; z: number }): THREE.Vector3 {
        const o = this.doc.origin ?? { x: 0, y: 0, z: 0 };
        return new THREE.Vector3(n.x - o.x, o.y - n.y, o.z - n.z);
    }

    /** Redraw the handles: the nodes and bones of every part with a selected node. */
    update() {
        const doc = this.doc;
        const overlay = this.viewer.overlay;
        const selected = new Set(this.host.selectedNodeIds());
        const parts = new Set([...selected].map((id) => doc.snapshot.nodes.get(id)?.partId).filter((id): id is string => !!id));
        const origin = doc.origin ?? { x: 0, y: 0, z: 0 };
        this.handles = [];

        // bones: one line geometry, reused; only its buffer values and draw range change
        let linePoints = 0;
        for (const edge of doc.snapshot.edges.values()) {
            if (!parts.has(edge.partId)) continue;
            if (doc.node(edge.from) && doc.node(edge.to)) linePoints += 2;
        }
        if (linePoints) {
            if (!this.bones) {
                const geometry = new THREE.BufferGeometry();
                const material = new THREE.LineBasicMaterial({ color: FRONT, depthTest: false, transparent: true, opacity: 0.9 });
                this.bones = new THREE.LineSegments(geometry, material);
                this.bones.renderOrder = 10;
                this.bones.frustumCulled = false; // no bounding sphere to compute for the reused buffer
                overlay.add(this.bones);
            }
            const geometry = this.bones.geometry;
            let attribute = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
            if (!attribute || attribute.count < linePoints) {
                const capacity = Math.max(linePoints, (attribute?.count ?? 0) * 2);
                attribute = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
                geometry.setAttribute('position', attribute);
            }
            const array = attribute.array as Float32Array;
            let i = 0;
            for (const edge of doc.snapshot.edges.values()) {
                if (!parts.has(edge.partId)) continue;
                const a = doc.node(edge.from);
                const b = doc.node(edge.to);
                if (!a || !b) continue;
                array[i++] = a.x - origin.x;
                array[i++] = origin.y - a.y;
                array[i++] = origin.z - a.z;
                array[i++] = b.x - origin.x;
                array[i++] = origin.y - b.y;
                array[i++] = origin.z - b.z;
            }
            geometry.setDrawRange(0, linePoints);
            attribute.needsUpdate = true;
            this.bones.visible = true;
        } else if (this.bones) {
            this.bones.visible = false;
        }

        // node handles: sprites kept per node id, updated in place (colour, size, position)
        const height = Math.max(1, this.viewer.element.clientHeight);
        const seen = new Set<string>();
        for (const n of doc.nodes()) {
            if (!parts.has(n.partId) || doc.isPartLocked(n.partId)) continue;
            seen.add(n.id);
            const lx = n.x - origin.x;
            const ly = origin.y - n.y;
            const lz = origin.z - n.z;
            const on = selected.has(n.id);
            const hovered = this.hovered === n.id;
            const color = on ? SELECTED : hovered ? 0xffffff : FRONT;
            let marker = this.markers.get(n.id);
            if (!marker) {
                // its size: a faint ring at the node's radius
                const ringMat = new THREE.SpriteMaterial({ map: this.ring, depthTest: false, transparent: true });
                const ring = new THREE.Sprite(ringMat);
                ring.renderOrder = 11;
                // the handle: a dot of fixed screen size (sizeAttenuation off: scale is in view heights / 2)
                const dotMat = new THREE.SpriteMaterial({ map: this.dot, depthTest: false, transparent: true, sizeAttenuation: false });
                const dot = new THREE.Sprite(dotMat);
                dot.renderOrder = 12;
                overlay.add(ring, dot);
                marker = { ring, dot, ringMat, dotMat };
                this.markers.set(n.id, marker);
            }
            marker.ringMat.color.setHex(color);
            marker.ringMat.opacity = hovered ? 0.8 : 0.4;
            marker.ring.position.set(lx, ly, lz);
            marker.ring.scale.setScalar(n.radius * 2);
            marker.dotMat.color.setHex(color);
            marker.dot.position.set(lx, ly, lz);
            marker.dot.scale.setScalar((2 * (hovered ? 13 : 10)) / height);
            this.handles.push({ id: n.id, local: new THREE.Vector3(lx, ly, lz) });
        }
        // drop handles no longer shown (deselected, removed or locked)
        for (const [id, marker] of this.markers) {
            if (seen.has(id)) continue;
            overlay.remove(marker.ring, marker.dot);
            marker.ringMat.dispose();
            marker.dotMat.dispose();
            this.markers.delete(id);
        }
        this.viewer.redraw();
    }

    /** The handle (a node's centre dot) under a client point. Elsewhere the mouse orbits. */
    private handleAt(x: number, y: number): Handle | undefined {
        let best: Handle | undefined;
        let bestDistance = Infinity;
        for (const h of this.handles) {
            const p = this.viewer.project(h.local);
            if (p.z > 1) continue;
            const d = Math.hypot(p.x - x, p.y - y);
            if (d <= 9 && d < bestDistance) {
                bestDistance = d;
                best = h;
            }
        }
        return best;
    }

    /** The part whose skeleton is nearest a point on the mesh (local space). */
    private partNear(point: THREE.Vector3): string | undefined {
        const doc = this.doc;
        let best: string | undefined;
        let bestDistance = Infinity;
        const consider = (partId: string, distance: number) => {
            if (distance < bestDistance) {
                bestDistance = distance;
                best = partId;
            }
        };
        const mirroredToo = (partId: string, at: THREE.Vector3) => (isTrue(doc.part(partId)?.xMirrored) ? [at, new THREE.Vector3(-at.x, at.y, at.z)] : [at]);
        const usable = (partId: string) => doc.isPartVisible(partId) && !doc.isPartLocked(partId);
        for (const n of doc.nodes()) {
            if (!usable(n.partId)) continue;
            for (const c of mirroredToo(n.partId, this.local(n))) consider(n.partId, c.distanceTo(point) - n.radius);
        }
        const segment = new THREE.Line3();
        const closest = new THREE.Vector3();
        for (const edge of doc.snapshot.edges.values()) {
            if (!usable(edge.partId)) continue;
            const a = doc.node(edge.from);
            const b = doc.node(edge.to);
            if (!a || !b) continue;
            const [pa, pb] = [this.local(a), this.local(b)];
            const ends = mirroredToo(edge.partId, pa).map((p, i) => [p, mirroredToo(edge.partId, pb)[i]]);
            for (const [from, to] of ends) {
                segment.set(from, to);
                const t = segment.closestPointToPointParameter(point, true);
                segment.at(t, closest);
                consider(edge.partId, closest.distanceTo(point) - (a.radius + (b.radius - a.radius) * t));
            }
        }
        return best;
    }

    private onPointerDown(e: PointerEvent) {
        if (e.button !== 0) return;
        this.press = { x: e.clientX, y: e.clientY, time: performance.now() };
        const handle = this.handleAt(e.clientX, e.clientY);
        if (!handle) return;
        // a node: this drag is ours, not an orbit
        e.stopImmediatePropagation();
        this.viewer.orbit = false;
        this.viewer.element.setPointerCapture(e.pointerId);
        // Clicking a part selects all its nodes, to show them; so a plain drag moves the one
        // node grabbed, and shift-drag the whole selection (with this node added).
        const additive = e.shiftKey || e.metaKey || e.ctrlKey;
        if (!additive) this.host.selectNodes([handle.id], false);
        else if (!this.host.selectedNodeIds().includes(handle.id)) this.host.selectNodes([handle.id], true);
        const selection = this.host.selectedNodeIds();
        const origins = new Map<string, { x: number; y: number; z: number }>();
        for (const id of selection) {
            const n = this.doc.node(id);
            if (n && !this.doc.isPartLocked(n.partId)) origins.set(id, { x: n.x, y: n.y, z: n.z });
        }
        const start = this.viewer.onViewPlane(e.clientX, e.clientY, handle.local);
        if (!start) return;
        this.doc.beginGesture('Move nodes');
        this.drag = { pointerId: e.pointerId, start, through: handle.local, origins, moved: false };
    }

    private onPointerMove(e: PointerEvent) {
        const drag = this.drag;
        if (!drag) {
            if (e.buttons) return; // orbiting
            const hovered = this.handleAt(e.clientX, e.clientY)?.id;
            this.viewer.element.style.cursor = hovered ? 'grab' : '';
            if (hovered !== this.hovered) {
                this.hovered = hovered;
                this.update();
            }
            return;
        }
        const at = this.viewer.onViewPlane(e.clientX, e.clientY, drag.through);
        if (!at) return;
        const d = at.sub(drag.start);
        if (!drag.moved && d.length() * this.viewer.pixelsPerUnit(drag.through) < 3) return;
        drag.moved = true;
        this.viewer.element.style.cursor = 'grabbing';
        // local → canvas: x follows, y and z are flipped
        const positions: [string, { x: number; y: number; z: number }][] = [...drag.origins].map(([id, n]) => [id, { x: n.x + d.x, y: n.y - d.y, z: n.z - d.z }]);
        this.doc.edit(() => this.doc.setNodePositions(positions), 'Move nodes');
    }

    private onPointerUp(e: PointerEvent) {
        const drag = this.drag;
        if (drag && drag.pointerId === e.pointerId) {
            this.drag = undefined;
            this.doc.endGesture();
            this.viewer.orbit = true;
            if (this.viewer.element.hasPointerCapture(e.pointerId)) this.viewer.element.releasePointerCapture(e.pointerId);
            this.viewer.element.style.cursor = 'grab';
            return;
        }
        // a click (not an orbit): select the part under the pointer
        const press = this.press;
        this.press = undefined;
        if (!press || e.button !== 0) return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4 || performance.now() - press.time > 600) return;
        const additive = e.shiftKey || e.metaKey || e.ctrlKey;
        const point = this.viewer.pickMesh(e.clientX, e.clientY);
        const partId = point && this.partNear(point);
        if (!partId) {
            if (!additive) this.host.selectNodes([], false);
            return;
        }
        const nodes = [...this.doc.snapshot.nodes].filter(([, n]) => n.partId === partId).map(([id]) => id);
        this.host.selectNodes(nodes, additive);
    }
}

/** A thin ring (a node's size), or a dot with a dark edge (its handle). */
function ringTexture(dot: boolean): THREE.Texture {
    const size = dot ? 32 : 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.beginPath();
    if (dot) {
        ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.stroke();
    } else {
        ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}
