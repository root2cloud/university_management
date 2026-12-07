import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";
import { Component, onMounted, onPatched, onWillUnmount, useRef, useState } from "@odoo/owl";
import { UniversityCharts } from "./charts";

/* ===========================================================================
   DashboardFX  ·  motion + interaction toolkit
   ---------------------------------------------------------------------------
   Works purely on the DOM *after* OWL has rendered, so none of the 9 module
   templates need to be touched. Every effect is opt-out for people who set
   "reduce motion" in their OS.

     · scroll progress  -> --uni-scroll var, hairline bar, floating % pill
     · scroll-linked fade of hero / page-header text (the "text disappears as
       you scroll" effect) + condensed sticky top bar
     · reveal-on-scroll (staggered) for cards, rings, marquee ...
     · split-text word reveal for [data-split] headings
     · count-up for .uni-cu / .uni-kpi-value / .uni-acc-value
     · cursor spotlight + 3D tilt on cards, magnetic buttons
     · drag-to-scroll carousel (.uni-drag) with a "DRAG" cursor chip
   =========================================================================== */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

const REVEAL_SELECTOR = [
    ".uni-kpi-card", ".uni-chart-card", ".uni-ring-card", ".uni-marquee",
    ".uni-bento-dark", ".uni-mod-card", ".uni-hero-stats",
].join(",");
const SPOT_SELECTOR = ".uni-kpi-card, .uni-chart-card, .uni-mod-card, .uni-ring-card, .uni-bento-dark";
const COUNT_SELECTOR = ".uni-cu, .uni-kpi-value, .uni-acc-value";

class DashboardFX {
    constructor(root) {
        this.root = root;
        this.reduced = prefersReducedMotion();
        this.coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
        this.scroller = null;
        this.io = null;
        this.countIO = null;
        this.fadeEls = [];
        this.timers = new Set();
        this._scrollRaf = 0;
        this._moveRaf = 0;
        this._pendingMove = null;
        this._magnet = new Set();
        this._drag = null;
        this._suppressClick = false;

        this._onScroll = this._onScroll.bind(this);
        this._onPointerMove = this._onPointerMove.bind(this);
        this._onPointerOut = this._onPointerOut.bind(this);
        this._onPointerDown = this._onPointerDown.bind(this);
        this._onDragMove = this._onDragMove.bind(this);
        this._onDragEnd = this._onDragEnd.bind(this);
        this._onClickCapture = this._onClickCapture.bind(this);

        root.addEventListener("pointermove", this._onPointerMove, { passive: true });
        root.addEventListener("pointerout", this._onPointerOut, { passive: true });
        root.addEventListener("pointerdown", this._onPointerDown);
        root.addEventListener("click", this._onClickCapture, true);
    }

    destroy() {
        const r = this.root;
        r.removeEventListener("pointermove", this._onPointerMove);
        r.removeEventListener("pointerout", this._onPointerOut);
        r.removeEventListener("pointerdown", this._onPointerDown);
        r.removeEventListener("click", this._onClickCapture, true);
        window.removeEventListener("pointermove", this._onDragMove);
        window.removeEventListener("pointerup", this._onDragEnd);
        this._unbindScroller();
        this.timers.forEach((t) => clearTimeout(t));
        this.timers.clear();
        cancelAnimationFrame(this._scrollRaf);
        cancelAnimationFrame(this._moveRaf);
    }

    _later(fn, ms) {
        const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
        this.timers.add(t);
    }

    // ── scroller binding ────────────────────────────────────────────────────
    _unbindScroller() {
        if (this.scroller) {
            this.scroller.removeEventListener("scroll", this._onScroll);
        }
        this.io && this.io.disconnect();
        this.countIO && this.countIO.disconnect();
        this.io = this.countIO = this.scroller = null;
    }

    _bindScroller(sc) {
        this._unbindScroller();
        this.scroller = sc;
        if (!sc) return;
        sc.addEventListener("scroll", this._onScroll, { passive: true });
        this.io = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting) continue;
                const el = e.target;
                this.io.unobserve(el);
                el.classList.add("in");
                if (el.classList.contains("uni-rv")) {
                    // drop the reveal class afterwards so the card's own hover transforms / delays work normally
                    this._later(() => { el.classList.remove("uni-rv"); el.style.removeProperty("--rv-d"); }, 1500);
                }
            }
        }, { root: sc, threshold: 0.12, rootMargin: "0px 0px -4% 0px" });
        this.countIO = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting) continue;
                this.countIO.unobserve(e.target);
                this._runCount(e.target);
            }
        }, { root: sc, threshold: 0.3 });
    }

    // ── per-render scan: called after every OWL mount / patch ───────────────
    refresh() {
        const root = this.root;
        const sc = root.querySelector(".uni-main-content");
        if (sc !== this.scroller) {
            this._bindScroller(sc);
        }
        if (!sc) {
            return;
        }

        // 1. headings: split text into words (static headings only)
        root.querySelectorAll(".uni-page-header h2:not([data-split])").forEach((h) => { h.dataset.split = "1"; });
        root.querySelectorAll("[data-split]:not([data-split-done])").forEach((el) => this._split(el));

        // 2. scroll-linked fade targets
        root.querySelectorAll(".uni-page-header:not([data-fade])").forEach((h) => { h.dataset.fade = "soft"; });
        this.fadeEls = Array.from(root.querySelectorAll("[data-fade]"));

        // 3. reveal on scroll
        const stagger = new WeakMap();
        root.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
            if (el.dataset.rv) return;
            el.dataset.rv = "1";
            if (this.reduced) return;
            const parent = el.parentElement;
            const k = stagger.get(parent) || 0;
            stagger.set(parent, k + 1);
            el.style.setProperty("--rv-d", Math.min(k, 7) * 80 + "ms");
            el.classList.add("uni-rv");
            this.io.observe(el);
        });
        root.querySelectorAll("[data-split]").forEach((el) => {
            if (el.dataset.splitObs) return;
            el.dataset.splitObs = "1";
            if (this.reduced) { el.classList.add("in"); return; }
            this.io.observe(el);
        });

        // 4. count-up
        root.querySelectorAll(COUNT_SELECTOR).forEach((el) => {
            if (el.dataset.cu) return;
            el.dataset.cu = "1";
            if (this.reduced) return;
            const parts = this._countParts(el);
            if (!parts.length) return;
            el._cuParts = parts;
            parts.forEach((p) => { p.node.data = p.pre + this._fmt(0, p) + p.post; p.last = p.node.data; });
            this.countIO.observe(el);
        });

        this._applyScroll();
    }

    // ── split text ──────────────────────────────────────────────────────────
    _split(el) {
        el.dataset.splitDone = "1";
        if (Array.from(el.childNodes).some((n) => n.nodeType === 1)) return;
        const text = (el.textContent || "").trim();
        if (!text) return;
        el.setAttribute("aria-label", text);
        el.textContent = "";
        text.split(/\s+/).forEach((word, i) => {
            const outer = document.createElement("span");
            outer.className = "uni-w";
            outer.setAttribute("aria-hidden", "true");
            const inner = document.createElement("span");
            inner.className = "uni-wi";
            inner.style.setProperty("--wi", i);
            inner.textContent = word;
            outer.appendChild(inner);
            el.appendChild(outer);
            el.appendChild(document.createTextNode(" "));
        });
    }

    // ── count-up ────────────────────────────────────────────────────────────
    _countParts(el) {
        const parts = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
            const m = n.data.match(/-?\d[\d,]*(?:\.\d+)?/);
            if (!m) continue;
            const raw = m[0];
            const num = parseFloat(raw.replace(/,/g, ""));
            if (!isFinite(num) || num === 0) continue;
            parts.push({
                node: n,
                pre: n.data.slice(0, m.index),
                post: n.data.slice(m.index + raw.length),
                num,
                dec: (raw.split(".")[1] || "").length,
                comma: raw.includes(","),
                final: n.data,
                last: n.data,
            });
        }
        return parts;
    }

    _fmt(v, p) {
        if (p.comma) {
            return v.toLocaleString("en-IN", { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec });
        }
        return v.toFixed(p.dec);
    }

    _runCount(el) {
        const parts = el._cuParts;
        if (!parts) return;
        const dur = 1400;
        const t0 = performance.now();
        const step = (now) => {
            if (!el.isConnected) return;
            const t = clamp((now - t0) / dur);
            const k = easeOutExpo(t);
            for (const p of parts) {
                if (p.node.data !== p.last && t > 0) {
                    // somebody else (OWL) wrote a new value -> leave it alone
                    p.done = true;
                }
                if (p.done) continue;
                p.node.data = p.last = p.pre + this._fmt(p.num * k, p) + p.post;
            }
            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                for (const p of parts) {
                    if (!p.done && p.node.data === p.last) p.node.data = p.final;
                }
            }
        };
        requestAnimationFrame(step);
    }

    // ── scroll handling ─────────────────────────────────────────────────────
    _onScroll() {
        if (this._scrollRaf) return;
        this._scrollRaf = requestAnimationFrame(() => {
            this._scrollRaf = 0;
            this._applyScroll();
        });
    }

    _applyScroll() {
        const s = this.scroller;
        if (!s) return;
        const root = this.root;
        const top = s.scrollTop;
        const max = s.scrollHeight - s.clientHeight;
        const pct = max > 0 ? clamp(top / max) : 0;

        root.style.setProperty("--uni-scroll", pct.toFixed(4));

        const pill = root.querySelector(".uni-scrollpill");
        if (pill) {
            pill.classList.toggle("show", top > 240);
            const num = pill.querySelector(".uni-sp-num");
            if (num) num.textContent = Math.round(pct * 100);
            const fg = pill.querySelector("circle.fg");
            if (fg) fg.setAttribute("stroke-dasharray", `${(pct * 100).toFixed(1)} 100`);
        }
        const bar = root.querySelector(".uni-topbar");
        if (bar) bar.classList.toggle("is-scrolled", top > 24);

        if (this.reduced) return;

        // text that fades / blurs / lifts away while you scroll (hero + page titles)
        for (const el of this.fadeEls) {
            if (!el.isConnected) continue;
            const h = el.offsetHeight || 1;
            const p = clamp(top / (h * 0.85));
            if (p < 0.003) {
                if (el._faded) {
                    el.style.opacity = el.style.transform = el.style.filter = el.style.pointerEvents = "";
                    el._faded = false;
                }
                continue;
            }
            el._faded = true;
            const hero = el.dataset.fade === "hero";
            el.style.opacity = String(Math.max(0, 1 - p * 1.1).toFixed(3));
            el.style.transform = `translate3d(0, ${(-p * (hero ? 56 : 28)).toFixed(1)}px, 0) scale(${(1 - p * 0.05).toFixed(4)})`;
            el.style.filter = hero && p > 0.04 ? `blur(${(p * 7).toFixed(1)}px)` : "";
            el.style.pointerEvents = p > 0.85 ? "none" : "";
        }
        // gentle parallax on the dark hero card
        const bento = root.querySelector(".uni-bento-dark");
        if (bento) bento.style.translate = `0 ${Math.min(60, top * 0.1).toFixed(1)}px`;
    }

    // ── pointer effects ─────────────────────────────────────────────────────
    _onPointerMove(e) {
        if (this.coarse) return;
        this._pendingMove = e;
        if (this._moveRaf) return;
        this._moveRaf = requestAnimationFrame(() => {
            this._moveRaf = 0;
            const ev = this._pendingMove;
            if (ev) this._applyPointer(ev);
        });
    }

    _applyPointer(e) {
        const t = e.target;
        if (!(t instanceof Element)) return;

        // spotlight + tilt
        const card = t.closest(SPOT_SELECTOR);
        if (card) {
            const r = card.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            card.style.setProperty("--mx", x.toFixed(0) + "px");
            card.style.setProperty("--my", y.toFixed(0) + "px");
            if (!this.reduced && card.classList.contains("uni-kpi-card") && !this.root.classList.contains("uni-view-list")) {
                const px = x / r.width - 0.5;
                const py = y / r.height - 0.5;
                card.style.setProperty("--ry", (px * 7).toFixed(2) + "deg");
                card.style.setProperty("--rx", (-py * 7).toFixed(2) + "deg");
            }
        }

        // magnetic buttons (uses the independent `translate` property so :hover transforms keep working)
        if (!this.reduced) {
            this.root.querySelectorAll(".uni-magnetic").forEach((el) => {
                const r = el.getBoundingClientRect();
                const cx = r.left + r.width / 2;
                const cy = r.top + r.height / 2;
                const dx = e.clientX - cx;
                const dy = e.clientY - cy;
                const reach = Math.max(r.width, r.height) * 0.9 + 22;
                if (Math.hypot(dx, dy) < reach) {
                    el.style.translate = `${(dx * 0.22).toFixed(1)}px ${(dy * 0.22).toFixed(1)}px`;
                    this._magnet.add(el);
                } else if (this._magnet.has(el)) {
                    el.style.translate = "";
                    this._magnet.delete(el);
                }
            });
        }

        // "DRAG" cursor chip over the carousel
        const chip = this.root.querySelector(".uni-cursor-chip");
        if (chip) {
            const over = t.closest(".uni-drag");
            if (over) {
                chip.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
                chip.classList.add("show");
            } else if (!this._drag) {
                chip.classList.remove("show");
            }
        }
    }

    _onPointerOut(e) {
        const t = e.target;
        if (!(t instanceof Element)) return;
        const card = t.closest(".uni-kpi-card");
        if (card && !card.contains(e.relatedTarget)) {
            card.style.setProperty("--rx", "0deg");
            card.style.setProperty("--ry", "0deg");
        }
        const drag = t.closest(".uni-drag");
        if (drag && !drag.contains(e.relatedTarget) && !this._drag) {
            const chip = this.root.querySelector(".uni-cursor-chip");
            chip && chip.classList.remove("show");
        }
    }

    // ── drag-to-scroll carousel with inertia ────────────────────────────────
    _onPointerDown(e) {
        if (e.button !== 0 || !(e.target instanceof Element)) return;
        const el = e.target.closest(".uni-drag");
        if (!el) return;
        this._drag = { el, x: e.clientX, sl: el.scrollLeft, moved: 0, vx: 0, lx: e.clientX, lt: performance.now() };
        el.classList.add("dragging");
        const chip = this.root.querySelector(".uni-cursor-chip");
        if (chip) {
            chip.classList.add("down", "show");
            const span = chip.querySelector("span");
            if (span) span.textContent = "DRAGGING";
        }
        window.addEventListener("pointermove", this._onDragMove);
        window.addEventListener("pointerup", this._onDragEnd);
    }

    _onDragMove(e) {
        const d = this._drag;
        if (!d) return;
        const dx = e.clientX - d.x;
        d.moved = Math.max(d.moved, Math.abs(dx));
        d.el.scrollLeft = d.sl - dx;
        const now = performance.now();
        const dt = Math.max(1, now - d.lt);
        d.vx = (e.clientX - d.lx) / dt;
        d.lx = e.clientX;
        d.lt = now;
        const chip = this.root.querySelector(".uni-cursor-chip");
        if (chip) chip.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }

    _onDragEnd(e) {
        window.removeEventListener("pointermove", this._onDragMove);
        window.removeEventListener("pointerup", this._onDragEnd);
        const d = this._drag;
        this._drag = null;
        if (!d) return;
        const chip = this.root.querySelector(".uni-cursor-chip");
        if (chip) {
            chip.classList.remove("down");
            const span = chip.querySelector("span");
            if (span) span.textContent = "DRAG";
            const over = e.target instanceof Element && e.target.closest(".uni-drag");
            if (!over) chip.classList.remove("show");
        }
        if (d.moved > 6) {
            this._suppressClick = true;
            this._later(() => { this._suppressClick = false; }, 60);
        }
        // inertia
        let v = d.vx * -16;
        const glide = () => {
            if (!d.el.isConnected || Math.abs(v) < 0.3 || this._drag) {
                d.el.classList.remove("dragging");
                return;
            }
            d.el.scrollLeft += v;
            v *= 0.94;
            requestAnimationFrame(glide);
        };
        if (d.moved > 6 && !this.reduced) {
            requestAnimationFrame(glide);
        } else {
            d.el.classList.remove("dragging");
        }
    }

    _onClickCapture(e) {
        if (this._suppressClick) {
            e.stopPropagation();
            e.preventDefault();
            this._suppressClick = false;
        }
    }
}

/* ===========================================================================
   UniversityDashboard
   =========================================================================== */

// ── Custom UI tooltip ──────────────────────────────────────────────────────
// Replaces the browser's native title="" bubbles with a styled chip. Any
// element with data-uni-tooltip="text" (and optional data-uni-tip-pos =
// right | bottom | left | top) gets one. It is a single fixed-position node
// in <body>, so it is never clipped by the scrolling sidebar or the cards.
class UniTooltip {
    constructor() {
        // listens on the whole document: the AI assistant button is mounted
        // outside the dashboard root (as a main component)
        const root = this.root = document;
        this.el = document.createElement("div");
        this.el.className = "uni-tip";
        this.el.setAttribute("role", "tooltip");
        document.body.appendChild(this.el);
        this.target = null;
        this._over = (e) => {
            const t = e.target.closest && e.target.closest("[data-uni-tooltip]");
            if (t) this.show(t); else this.hide();
        };
        this._hide = () => this.hide();
        root.addEventListener("mouseover", this._over);
        document.documentElement.addEventListener("mouseleave", this._hide);
        root.addEventListener("focusin", this._over);
        root.addEventListener("focusout", this._hide);
        root.addEventListener("pointerdown", this._hide, true);
        window.addEventListener("scroll", this._hide, true);
    }
    show(t) {
        const text = t.getAttribute("data-uni-tooltip");
        if (!text) return this.hide();
        if (this.target === t && this.el.classList.contains("show")) return;
        this.target = t;
        const el = this.el;
        el.textContent = text;
        const pos = t.getAttribute("data-uni-tip-pos") || "bottom";
        el.dataset.pos = pos;
        el.style.left = "0px"; el.style.top = "0px";
        const r = t.getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight, gap = 12, m = 8;
        let x, y;
        if (pos === "right") { x = r.right + gap; y = r.top + r.height / 2 - h / 2; }
        else if (pos === "left") { x = r.left - gap - w; y = r.top + r.height / 2 - h / 2; }
        else if (pos === "top") { x = r.left + r.width / 2 - w / 2; y = r.top - gap - h; }
        else { x = r.left + r.width / 2 - w / 2; y = r.bottom + gap; }
        const cx = Math.max(m, Math.min(window.innerWidth - w - m, x));
        const cy = Math.max(m, Math.min(window.innerHeight - h - m, y));
        // keep the little arrow pointing at the element even when clamped
        el.style.setProperty("--tip-arrow-x", (x - cx) * -1 + "px");
        el.style.setProperty("--tip-arrow-y", (y - cy) * -1 + "px");
        el.style.left = cx + "px";
        el.style.top = cy + "px";
        el.classList.add("show");
    }
    hide() {
        this.target = null;
        this.el.classList.remove("show");
    }
    destroy() {
        this.root.removeEventListener("mouseover", this._over);
        document.documentElement.removeEventListener("mouseleave", this._hide);
        this.root.removeEventListener("focusin", this._over);
        this.root.removeEventListener("focusout", this._hide);
        this.root.removeEventListener("pointerdown", this._hide, true);
        window.removeEventListener("scroll", this._hide, true);
        this.el.remove();
    }
}


// ── Custom select (replaces native <select> and its OS-styled popup) ────────
// Pill trigger + floating panel with a sliding highlight, check on the
// current choice, keyboard support and theme-aware colours. The panel is
// portalled to <body> so no card's overflow/transform can clip it.
class UniSelect extends Component {
    static template = "university_management.UniSelect";
    static _seq = 0;
    static props = {
        options: Array,                         // [{ value, label }]
        value: { optional: true },              // current value, null = "all"
        placeholder: { type: String, optional: true },
        allLabel: { type: String, optional: true },
        onChange: Function,
    };

    setup() {
        this.state = useState({ open: false, left: 0, top: 0, minWidth: 0, ready: false, active: -1, gTop: 0, gH: 0, gReady: false });
        this.rootRef = useRef("root");
        this.triggerRef = useRef("trigger");
        this.uid = "uni-sel-" + (++UniSelect._seq);
        this._onDocDown = (e) => {
            if (!this.state.open) return;
            const t = e.target;
            const root = this.rootRef.el, panel = this.panelEl;
            if ((root && root.contains(t)) || (panel && panel.contains(t))) return;
            this.close();
        };
        this._onScroll = (e) => {
            const panel = this.panelEl;
            if (this.state.open && !(panel && panel.contains(e.target))) this.close();
        };
        this._onResize = () => this.state.open && this.close();
        onMounted(() => {
            document.addEventListener("pointerdown", this._onDocDown, true);
            window.addEventListener("scroll", this._onScroll, true);
            window.addEventListener("resize", this._onResize);
        });
        onWillUnmount(() => {
            document.removeEventListener("pointerdown", this._onDocDown, true);
            window.removeEventListener("scroll", this._onScroll, true);
            window.removeEventListener("resize", this._onResize);
        });
    }

    // the panel is portalled to <body>, so find it by a unique attribute
    get panelEl() {
        return document.querySelector('[data-sel-uid="' + this.uid + '"]');
    }

    get items() {
        return [{ value: null, label: this.props.allLabel || this.props.placeholder || "All" }, ...this.props.options];
    }
    isSelected(it) {
        const v = this.props.value === undefined || this.props.value === "" ? null : this.props.value;
        return v === it.value;
    }
    get hasValue() {
        return this.props.value !== null && this.props.value !== undefined && this.props.value !== "";
    }
    get selectedLabel() {
        const it = this.items.find((i) => this.isSelected(i));
        return this.hasValue && it ? it.label : (this.props.placeholder || it.label);
    }

    toggle() {
        this.state.open ? this.close() : this.open();
    }
    open() {
        const r = this.triggerRef.el.getBoundingClientRect();
        const st = this.state;
        st.minWidth = Math.round(r.width);
        st.left = Math.round(r.left);
        st.top = Math.round(r.bottom + 8);
        st.ready = false;
        st.gReady = false;
        st.active = Math.max(0, this.items.findIndex((i) => this.isSelected(i)));
        st.open = true;
        // the panel is drawn on a later frame: retry until it exists, then
        // fit it inside the viewport (right-align / flip upward when needed)
        const fit = (tries) => {
            const panel = this.panelEl;
            if (!st.open) return;
            if (!panel) { if (tries > 0) requestAnimationFrame(() => fit(tries - 1)); return; }
            const w = panel.offsetWidth, h = Math.min(panel.scrollHeight + 2, 288), m = 8;
            let left = r.left;
            if (left + w > window.innerWidth - m) left = Math.max(m, r.right - w);
            let top = r.bottom + 8;
            if (top + h > window.innerHeight - m && r.top - 8 - h > m) top = r.top - 8 - h;
            st.left = Math.round(left);
            st.top = Math.round(top);
            st.ready = true;
            this._moveGlider(st.active, true);
        };
        requestAnimationFrame(() => fit(12));
    }
    close() {
        this.state.open = false;
        this.state.ready = false;
    }
    select(value) {
        this.close();
        this.props.onChange(value);
        this.triggerRef.el && this.triggerRef.el.focus();
    }
    _moveGlider(idx, instant) {
        const panel = this.panelEl;
        if (!panel) return;
        const row = panel.querySelectorAll(".uni-sel-opt")[idx];
        if (!row) return;
        this.state.gTop = row.offsetTop;
        this.state.gH = row.offsetHeight;
        if (instant) {
            // first placement: show without gliding in from the top
            requestAnimationFrame(() => { this.state.gReady = true; });
        } else {
            this.state.gReady = true;
        }
    }
    onHover(idx) {
        this.state.active = idx;
        this._moveGlider(idx);
    }
    onTriggerKey(ev) {
        const n = this.items.length;
        const k = ev.key;
        if (k === "Escape" && this.state.open) { ev.preventDefault(); this.close(); return; }
        if (["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(k)) ev.preventDefault(); else return;
        if (!this.state.open) { this.open(); return; }
        let a = this.state.active;
        if (k === "ArrowDown") a = (a + 1) % n;
        else if (k === "ArrowUp") a = (a - 1 + n) % n;
        else if (k === "Home") a = 0;
        else if (k === "End") a = n - 1;
        else { this.select(this.items[a].value); return; }
        this.state.active = a;
        this._moveGlider(a);
        const pe = this.panelEl;
        const row = pe && pe.querySelectorAll(".uni-sel-opt")[a];
        row && row.scrollIntoView({ block: "nearest" });
    }
}

class UniversityDashboard extends Component {
    static template = "university_management.DashboardMain";
    static components = { UniSelect };

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");

        this.rootRef = useRef("root");
        this.scrollerRef = useRef("scroller");
        this.splashNum = useRef("splashNum");
        this.splashBar = useRef("splashBar");
        this.paletteInput = useRef("paletteInput");

        // Theme: saved choice, otherwise follow the OS preference
        const stored = localStorage.getItem("university_theme");
        const systemDark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
        const savedTheme = stored || (systemDark ? "dark" : "light");

        this.state = useState({
            activeModule: "overview",
            isLoading: true,
            refreshing: false,
            splash: "off", // splash screen removed (kept as "off" so old code paths are no-ops)
            theme: savedTheme,
            viewMode: localStorage.getItem("university_view_mode") === "list" ? "list" : "grid",
            sidebarCollapsed: localStorage.getItem("university_sidebar_collapsed") === "1",
            notifOpen: false,
            paletteOpen: false,
            profileOpen: false,
            paletteQuery: "",
            paletteIndex: 0,
            overview: {
                total_students: 0,
                total_faculty: 0,
                avg_cgpa: 0,
                new_admissions_this_month: 0,
                placement_rate: 0,
                students_placed: 0,
                active_placement_drives: 0,
                recruiting_companies: 0,
                highest_package: "N/A",
                total_vehicles: 0,
                active_routes: 0,
                transport_students: 0,
            },
            students: {
                total_enrolled: 0,
                new_this_year: 0,
                pending_admissions: 0,
                low_attendance: 0,
                program_distribution: [],
            },
            faculty: {
                total: 0,
                present_today: 0,
                on_leave: 0,
                avg_rating: 0,
            },
            fees: {
                total_collected: 0,
                monthly_collection: 0,
                total_pending: 0,
                late_payments: 0,
                invoices_count: 0,
                journal_entries: 0,
                posted_payments: 0,
                pending_verification: 0,
                scholarships_applied: 0,
                by_program: [],
                today_collection: 0,
                transaction_count_month: 0,
                payment_mode_breakdown: [],
                reconciliation_stats: {
                    fully_reconciled: 0,
                    partially_reconciled: 0,
                    not_reconciled: 0,
                },
                student_ledger_stats: {
                    total_students_with_dues: 0,
                    total_outstanding_fmt: "0",
                    avg_outstanding_fmt: "0",
                },
            },
            exams: {
                active_exams: 0,
                hall_tickets: 0,
                results_published: 0,
                revaluations: 0,
            },
            hostel: {
                total_rooms: 0,
                occupied_beds: 0,
                pending_complaints: 0,
                occupancy_rate: 0,
            },
            library: {
                total_books: 0,
                books_issued: 0,
                overdue: 0,
                fines_collected: 0,
            },
            assets: {
                total_assets: 0,
                available: 0,
                maintenance_due: 0,
                pending_requests: 0,
                low_stock_alerts: 0,
                pending_handovers: 0,
            },
            assetPurchaseRequests: [],
            assetHandovers: [],
            recentAdmissions: [],
            recentPayments: [],
            departmentStats: [],
            feeCollectionMonthly: [],
            semesterAdmissions: [],
            lastUpdated: null,
            batches: [],
            selectedBatch: null,
            departments: [],
            feeTrendBatch: null,
            feeTrendDept: null,
            feeExpanded: false,
        });

        this.fx = null;
        this._loaded = false;
        this._splashRaf = 0;
        this._timers = new Set();

        this._onKey = this._onKey.bind(this);
        this._onDocPointer = this._onDocPointer.bind(this);
        this._onSystemTheme = (e) => {
            if (!localStorage.getItem("university_theme")) {
                this.setTheme(e.matches ? "dark" : "light", { silent: true });
            }
        };

        onMounted(() => {
            // an earlier version leaked data-theme onto <html>; make sure it's gone
            document.documentElement.removeAttribute("data-theme");
            document.body.classList.add("uni-dash-open");
            this._syncBody();
            UniversityCharts.theme = this.state.theme;

            this.fx = new DashboardFX(this.rootRef.el);
            this.tip = new UniTooltip();
            this.fx.refresh();

            document.addEventListener("keydown", this._onKey);
            document.addEventListener("pointerdown", this._onDocPointer, true);
            this._mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
            this._mq && this._mq.addEventListener && this._mq.addEventListener("change", this._onSystemTheme);

            this._startSplash();
            this.loadDashboardData();
        });

        onPatched(() => {
            this.fx && this.fx.refresh();
        });

        onWillUnmount(() => {
            this._removeFeeEsc();
            UniversityCharts.destroyAll();
            this.fx && this.fx.destroy();
            this.fx = null;
            this.tip && this.tip.destroy();
            this.tip = null;
            cancelAnimationFrame(this._splashRaf);
            this._timers.forEach((t) => clearTimeout(t));
            document.removeEventListener("keydown", this._onKey);
            document.removeEventListener("pointerdown", this._onDocPointer, true);
            this._mq && this._mq.removeEventListener && this._mq.removeEventListener("change", this._onSystemTheme);
            document.body.classList.remove("uni-dash-open", "uni-dash-dark");
        });
    }

    _later(fn, ms) {
        const t = setTimeout(() => { this._timers.delete(t); fn(); }, ms);
        this._timers.add(t);
    }

    // ── Splash / preloader ──────────────────────────────────────────────────
    _startSplash() {
        return; // splash screen removed - the dashboard now appears as soon as data loads
        if (prefersReducedMotion()) {
            this._splashSkip = true;
            return;
        }
        const t0 = performance.now();
        let v = 0;
        const tick = () => {
            if (this.state.splash === "off") return;
            const asymptote = Math.min(92, 6 + (performance.now() - t0) / 38);
            const target = this._loaded ? 100 : asymptote;
            v += (target - v) * (this._loaded ? 0.22 : 0.08);
            if (this._loaded && v > 99.4) {
                v = 100;
            }
            const num = this.splashNum.el;
            const bar = this.splashBar.el;
            if (num) num.textContent = String(Math.round(v));
            if (bar) bar.style.transform = `scaleX(${(v / 100).toFixed(4)})`;
            if (v >= 100) {
                this._later(() => {
                    this.state.splash = "leaving";
                    this._later(() => { this.state.splash = "off"; }, 950);
                }, 260);
                return;
            }
            this._splashRaf = requestAnimationFrame(tick);
        };
        this._splashRaf = requestAnimationFrame(tick);
    }

    _finishSplash() {
        if (this._splashSkip) {
            this.state.splash = "off";
        }
    }

    // ── Theme ───────────────────────────────────────────────────────────────
    get rootClass() {
        return [
            this.state.theme === "dark" ? "uni-dark" : "",
            this.state.viewMode === "list" ? "uni-view-list" : "",
        ].filter(Boolean).join(" ");
    }

    _syncBody() {
        document.body.classList.toggle("uni-dash-dark", this.state.theme === "dark");
    }

    setTheme(theme, { silent = false } = {}) {
        // Instant switch: suppress CSS cross-fades while the class flips, and redraw charts
        // without their 1.3s entrance animation.
        document.body.classList.add("uni-theme-switching");
        this.state.theme = theme;
        if (!silent) localStorage.setItem("university_theme", theme);
        UniversityCharts.theme = theme;
        this._syncBody();
        this.renderCharts(this.state.activeModule, { instant: true });
        setTimeout(() => document.body.classList.remove("uni-theme-switching"), 150);
    }

    toggleTheme() {
        this.setTheme(this.state.theme === "dark" ? "light" : "dark");
    }

    setViewMode(mode) {
        this.state.viewMode = mode;
        localStorage.setItem("university_view_mode", mode);
    }

    // ── Chart rendering (single place instead of 3 copies of 19 callbacks) ─
    _chartCallbacks() {
        return [
            (deptId, deptName, count) => this.drillDownDepartment(deptId, deptName, count),
            (progId, progName, count) => this.drillDownProgram(progId, progName, count),
            (label, ds, de) => this.drillDownFeeTrend(label, ds, de),
            (semId, semName, count) => this.drillDownSemester(semId, semName, count),
            (s, l) => this.drillDownFacultyStatus(s, l),
            (dId, dN, cgpa) => this.drillDownDeptCgpa(dId, dN, cgpa),
            (desigId, desigName) => this.drillDownDesignation(desigId, desigName),
            (key) => this.drillDownExam(key),
            (catId, catName) => this.drillDownAssetCategory(catId, catName),
            (stateKey, stateLabel) => this.drillDownAssetState(stateKey, stateLabel),
            (k, l) => this.drillDownHostelOccupancy(k, l),
            (k) => this.drillDownHostelRooms(k),
            (sk, sl) => this.drillDownComplaint(sk, sl),
            (k) => this.drillDownLibrary(k),
            (k) => this.drillDownLibrary(k),
            (dId, dN, t) => this.drillDownPlacement(dId, dN, t),
            (dId, dN, t) => this.drillDownPlacement(dId, dN, t),
            (dId, dN, t) => this.drillDownPlacement(dId, dN, t),
            (k) => this.drillDownTransport(k),
        ];
    }

    renderCharts(moduleKey, { instant = false } = {}) {
        UniversityCharts.theme = this.state.theme;
        const cbs = this._chartCallbacks();
        setTimeout(() => {
            UniversityCharts.instant = instant;
            try {
                if (moduleKey) {
                    UniversityCharts.renderForModule(moduleKey, this.state, ...cbs);
                } else {
                    UniversityCharts.renderAll(this.state, ...cbs);
                }
            } finally {
                // the chart renderers defer their own drawing with setTimeout, so clear the flag afterwards
                setTimeout(() => { UniversityCharts.instant = false; }, 400);
            }
        }, instant ? 0 : (moduleKey ? 60 : 100));
    }

    // ── Data ────────────────────────────────────────────────────────────────
    async loadDashboardData({ silent = false } = {}) {
        if (!silent) this.state.isLoading = true;

        try {
            const [data, batches, departments] = await Promise.all([
                this.orm.call("university.dashboard", "get_dashboard_data", []),
                this.orm.call("university.dashboard", "get_batches", []),
                this.orm.call("university.dashboard", "get_departments", []),
            ]);

            this.updateState(data);
            this.state.batches = batches;
            this.state.departments = departments;
            this.state.lastUpdated = new Date();
        } catch (error) {
            console.error("Failed to load dashboard data:", error);
            this.notification.add("Unable to load dashboard data. Please try again.", { type: "danger" });
        } finally {
            this.state.isLoading = false;
            this._loaded = true;
            this._finishSplash();
            this.renderCharts(null);
        }
    }

    async refresh() {
        if (this.state.refreshing) return;
        this.state.refreshing = true;
        await this.loadDashboardData({ silent: true });
        this._later(() => { this.state.refreshing = false; }, 500);
    }

    updateState(data) {
        this.state.overview = { ...this.state.overview, ...(data.overview || {}) };

        this.state.students = {
            ...this.state.students,
            ...(data.students || {}),
            total_enrolled: (data.students && (
                data.students.total_enrolled ??
                data.students.total_active
            )) || this.state.students.total_enrolled || 0,
        };

        this.state.faculty = { ...this.state.faculty, ...(data.faculty || {}) };
        this.state.fees = { ...this.state.fees, ...(data.fees || {}) };
        this.state.exams = { ...this.state.exams, ...(data.exams || {}) };
        this.state.hostel = { ...this.state.hostel, ...(data.hostel || {}) };
        this.state.library = { ...this.state.library, ...(data.library || {}) };

        if (data.assets) {
            this.state.assets = { ...this.state.assets, ...data.assets };
        }
        this.state.assetPurchaseRequests = data.asset_purchase_requests || [];
        this.state.assetHandovers = data.asset_handovers || [];

        this.state.recentAdmissions = data.recent_admissions || [];
        this.state.recentPayments = data.recent_payments || [];
        this.state.departmentStats = data.department_stats || [];
        this.state.feeCollectionMonthly = data.fee_monthly || [];
        this.state.semesterAdmissions = data.semester_admissions || [];
    }

    // ── Shell interactions ──────────────────────────────────────────────────
    toggleSidebar() {
        this.state.sidebarCollapsed = !this.state.sidebarCollapsed;
        localStorage.setItem("university_sidebar_collapsed", this.state.sidebarCollapsed ? "1" : "0");
    }

    onNavClick(moduleKey) {
        this.setActiveModule(moduleKey);
        // Home doubles as the expand / collapse control
        if (moduleKey === "overview") {
            this.toggleSidebar();
        }
    }

    onMainClick() {
        // clicking anywhere on the dashboard closes an open sidebar
        if (!this.state.sidebarCollapsed) {
            this.toggleSidebar();
        }
    }

    setActiveModule(moduleKey) {
        this.state.activeModule = moduleKey;
        this.state.notifOpen = false;
        const sc = this.scrollerRef.el;
        if (sc) sc.scrollTo({ top: 0, behavior: "instant" });
        this.renderCharts(moduleKey);
    }

    scrollToTop() {
        const sc = this.scrollerRef.el;
        if (sc) sc.scrollTo({ top: 0, behavior: "smooth" });
    }

    // option lists for the UniSelect filters
    get batchOptions() {
        return (this.state.batches || []).map((b) => ({ value: b.id, label: b.name }));
    }
    get departmentOptions() {
        return (this.state.departments || []).map((x) => ({ value: x.id, label: x.name }));
    }

    async filterDeptByBatch(value) {
        const batchId = value ? parseInt(value) : null;
        this.state.selectedBatch = batchId;
        try {
            const stats = await this.orm.call(
                "university.dashboard",
                "get_department_stats_by_batch",
                [batchId]
            );
            this.state.departmentStats = stats;
            setTimeout(() => {
                UniversityCharts.renderDepartmentDistribution(stats, (deptId, deptName, count) => {
                    this.drillDownDepartment(deptId, deptName, count);
                });
            }, 50);
        } catch (e) {
            console.error("Batch filter error:", e);
        }
    }

    // ── Monthly Fee Collection Trend: expand to a large overlay ─────────────
    expandFeeTrend() {
        this.state.feeExpanded = true;
        this._removeFeeEsc();
        this._feeEsc = (ev) => { if (ev.key === "Escape") this.closeFeeTrend(); };
        document.addEventListener("keydown", this._feeEsc);
        // the overlay canvas only exists after the next render
        setTimeout(() => {
            UniversityCharts.renderFeeTrend(
                this.state.feeCollectionMonthly,
                (label, ds, de) => { this.closeFeeTrend(); this.drillDownFeeTrend(label, ds, de); },
                "uni-fee-trend-expanded"
            );
        }, 60);
    }

    closeFeeTrend() {
        this.state.feeExpanded = false;
        UniversityCharts._destroy("uni-fee-trend-expanded");
        this._removeFeeEsc();
    }

    _removeFeeEsc() {
        if (this._feeEsc) {
            document.removeEventListener("keydown", this._feeEsc);
            this._feeEsc = null;
        }
    }

    async filterFeeTrend(field, raw) {
        const value = raw ? parseInt(raw) : null;
        if (field === "batch") this.state.feeTrendBatch = value;
        if (field === "dept") this.state.feeTrendDept = value;

        try {
            const trend = await this.orm.call(
                "university.dashboard",
                "get_fee_trend_filtered",
                [this.state.feeTrendBatch, this.state.feeTrendDept]
            );
            this.state.feeCollectionMonthly = trend;
            setTimeout(() => {
                UniversityCharts.renderFeeTrend(trend, (label, ds, de) => this.drillDownFeeTrend(label, ds, de));
            }, 50);
        } catch (e) {
            console.error("Fee trend filter error:", e);
        }
    }

    // ── User / labels ───────────────────────────────────────────────────────
    get userName() {
        return (user && user.name) || "Administrator";
    }

    get firstName() {
        return String(this.userName).trim().split(/\s+/)[0] || "there";
    }

    get avatarUrl() {
        const id = user && user.userId;
        return id ? `/web/image?model=res.users&field=avatar_128&id=${id}` : "/web/static/img/user_menu_avatar.png";
    }

    get greeting() {
        return this.getGreeting();
    }

    get activeLabel() {
        const m = this.navModules.find((x) => x.key === this.state.activeModule);
        return m ? m.label : "Home";
    }

    get lastUpdatedLabel() {
        const d = this.state.lastUpdated;
        if (!d) return "Syncing…";
        return "Updated " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    }

    // ── Notifications ───────────────────────────────────────────────────────
    get alerts() {
        const s = this.state;
        const out = [];
        const add = (key, n, icon, tone, title, sub, run) => {
            if (n > 0) out.push({ key, icon, tone, title, sub, run });
        };
        const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
        const st = s.students || {};
        const fe = s.fees || {};
        const lb = s.library || {};
        const ho = s.hostel || {};
        const as = s.assets || {};
        add("adm", st.pending_admissions, "fa-user-plus", "orange", pl(st.pending_admissions, "admission pending", "admissions pending"), "Review applications", () => this.openAdmissions());
        add("att", st.low_attendance, "fa-calendar-times-o", "red", pl(st.low_attendance, "student below attendance limit", "students below attendance limit"), "Open students", () => this.setActiveModule("students"));
        add("ver", fe.pending_verification, "fa-check-circle", "blue", pl(fe.pending_verification, "payment to verify", "payments to verify"), "Open fee payments", () => this.openFeePayments());
        add("late", fe.late_payments, "fa-clock-o", "red", pl(fe.late_payments, "late fee payment", "late fee payments"), "See overdue fees", () => this.openFeeOverdue());
        add("lib", lb.overdue, "fa-book", "purple", pl(lb.overdue, "overdue book", "overdue books"), "Open library issues", () => this.openLibraryIssues());
        add("hos", ho.pending_complaints, "fa-building", "teal", pl(ho.pending_complaints, "open hostel complaint", "open hostel complaints"), "Open complaints", () => this.openHostelComplaints());
        add("mnt", as.maintenance_due, "fa-wrench", "gold", pl(as.maintenance_due, "asset due for maintenance", "assets due for maintenance"), "Open assets", () => this.openAssets());
        add("req", as.pending_requests, "fa-cubes", "blue", pl(as.pending_requests, "asset request pending", "asset requests pending"), "Open purchase requests", () => this.openPurchaseRequests());
        add("hnd", as.pending_handovers, "fa-exchange", "purple", pl(as.pending_handovers, "pending handover", "pending handovers"), "Open handovers", () => this.openHandoverRequests());
        add("stk", as.low_stock_alerts, "fa-exclamation-triangle", "orange", pl(as.low_stock_alerts, "low stock alert", "low stock alerts"), "Open assets", () => this.openAssets());
        return out;
    }

    get alertCount() {
        return this.alerts.length;
    }

    toggleNotifications() {
        this.state.notifOpen = !this.state.notifOpen;
        this.state.profileOpen = false;
    }

    toggleProfile() {
        this.state.profileOpen = !this.state.profileOpen;
        this.state.notifOpen = false;
    }

    runAlert(al) {
        this.state.notifOpen = false;
        al.run();
    }

    // ── Command palette ─────────────────────────────────────────────────────
    _paletteBuild() {
        const nav = this.navModules;
        const items = [
            ...nav.map((m) => ({ group: "Go to", label: m.label + " dashboard", icon: m.icon, hint: m.badge ? m.badge + " pending" : "", run: () => this.setActiveModule(m.key) })),
            { group: "Open records", label: "Students", icon: "fa-graduation-cap", run: () => this.openStudents() },
            { group: "Open records", label: "Admissions", icon: "fa-user-plus", run: () => this.openAdmissions() },
            { group: "Open records", label: "Faculty", icon: "fa-users", run: () => this.openFaculty() },
            { group: "Open records", label: "Fee payments", icon: "fa-money", run: () => this.openFeePayments() },
            { group: "Open records", label: "Fee structures", icon: "fa-sitemap", run: () => this.openFeeStructures() },
            { group: "Open records", label: "Overdue fees", icon: "fa-clock-o", run: () => this.openFeeOverdue() },
            { group: "Open records", label: "Examinations", icon: "fa-file-text", run: () => this.openExaminations() },
            { group: "Open records", label: "Hall tickets", icon: "fa-ticket", run: () => this.openHallTickets() },
            { group: "Open records", label: "Exam results", icon: "fa-trophy", run: () => this.openExamResults() },
            { group: "Open records", label: "Hostel", icon: "fa-building", run: () => this.openHostel() },
            { group: "Open records", label: "Hostel complaints", icon: "fa-exclamation-circle", run: () => this.openHostelComplaints() },
            { group: "Open records", label: "Library books", icon: "fa-book", run: () => this.openLibrary() },
            { group: "Open records", label: "Library issues", icon: "fa-bookmark", run: () => this.openLibraryIssues() },
            { group: "Open records", label: "Placement drives", icon: "fa-briefcase", run: () => this.openPlacement() },
            { group: "Open records", label: "Transport vehicles", icon: "fa-bus", run: () => this.openTransport() },
            { group: "Open records", label: "Assets", icon: "fa-cubes", run: () => this.openAssets() },
            { group: "Open records", label: "Asset purchase requests", icon: "fa-shopping-cart", run: () => this.openPurchaseRequests() },
            { group: "Open records", label: "Asset handovers", icon: "fa-exchange", run: () => this.openHandoverRequests() },
            { group: "Actions", label: this.state.theme === "dark" ? "Switch to light mode" : "Switch to dark mode", icon: this.state.theme === "dark" ? "fa-sun-o" : "fa-moon-o", run: () => this.toggleTheme() },
            { group: "Actions", label: this.state.viewMode === "grid" ? "Switch to list layout" : "Switch to grid layout", icon: this.state.viewMode === "grid" ? "fa-list" : "fa-th-large", run: () => this.setViewMode(this.state.viewMode === "grid" ? "list" : "grid") },
            { group: "Actions", label: "Refresh dashboard data", icon: "fa-refresh", run: () => this.refresh() },
            { group: "Actions", label: this.state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar", icon: "fa-columns", run: () => this.toggleSidebar() },
        ];
        const tokens = this.state.paletteQuery.toLowerCase().split(/\s+/).filter(Boolean);
        const filtered = tokens.length
            ? items.filter((it) => {
                const hay = (it.label + " " + it.group).toLowerCase();
                return tokens.every((t) => hay.includes(t));
            })
            : items;
        const groups = [];
        const flat = [];
        for (const it of filtered.slice(0, 40)) {
            let g = groups.find((x) => x.group === it.group);
            if (!g) {
                g = { group: it.group, items: [] };
                groups.push(g);
            }
            g.items.push(it);
        }
        // indices must follow the visual (group) order
        groups.forEach((g) => g.items.forEach((it) => { it.idx = flat.length; flat.push(it); }));
        return { groups, flat };
    }

    get paletteGroups() {
        return this._paletteBuild().groups;
    }

    openPalette() {
        this.state.paletteOpen = true;
        this.state.paletteQuery = "";
        this.state.paletteIndex = 0;
        this.state.notifOpen = false;
        this._later(() => { const i = this.paletteInput.el; i && i.focus(); }, 40);
    }

    closePalette() {
        this.state.paletteOpen = false;
    }

    onPaletteInput(ev) {
        this.state.paletteQuery = ev.target.value;
        this.state.paletteIndex = 0;
    }

    setPaletteIndex(idx) {
        if (this.state.paletteIndex !== idx) this.state.paletteIndex = idx;
    }

    runPaletteItem(it) {
        this.closePalette();
        this._later(() => it.run(), 30);
    }

    onPaletteKey(ev) {
        const flat = this._paletteBuild().flat;
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            if (!flat.length) return;
            const d = ev.key === "ArrowDown" ? 1 : -1;
            this.state.paletteIndex = (this.state.paletteIndex + d + flat.length) % flat.length;
            this._later(() => {
                const el = this.rootRef.el && this.rootRef.el.querySelector(".uni-palette-row.sel");
                el && el.scrollIntoView({ block: "nearest" });
            }, 0);
        } else if (ev.key === "Enter") {
            ev.preventDefault();
            const it = flat[this.state.paletteIndex];
            if (it) this.runPaletteItem(it);
        } else if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            this.closePalette();
        }
    }

    _onKey(ev) {
        const tag = ev.target && ev.target.tagName;
        const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable);
        if (ev.key === "/" && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !this.state.paletteOpen) {
            ev.preventDefault();
            this.openPalette();
        } else if (ev.key === "Escape") {
            if (this.state.paletteOpen) this.closePalette();
            else if (this.state.notifOpen) this.state.notifOpen = false;
            else if (this.state.profileOpen) this.state.profileOpen = false;
        }
    }

    _onDocPointer(ev) {
        if (this.state.notifOpen && ev.target instanceof Element && !ev.target.closest(".uni-bell-wrap")) {
            this.state.notifOpen = false;
        }
        if (this.state.profileOpen && ev.target instanceof Element && !ev.target.closest(".uni-profile-wrap")) {
            this.state.profileOpen = false;
        }
    }

    // ── Overview data helpers ───────────────────────────────────────────────
    get feeSpark() {
        const data = (this.state.feeCollectionMonthly || []).filter((d) => d && typeof d.value === "number");
        if (data.length < 2) {
            return { has: false, trend: "flat", deltaLabel: "No trend yet" };
        }
        const W = 600, H = 150, padT = 16, padB = 14;
        const vals = data.map((d) => d.value);
        const max = Math.max(...vals);
        const min = Math.min(...vals);
        const span = max - min || 1;
        const pts = vals.map((v, i) => [
            (i * W) / (vals.length - 1),
            padT + (1 - (v - min) / span) * (H - padT - padB),
        ]);
        const f = (n) => n.toFixed(1);
        // monotone cubic (Fritsch–Carlson) → smooth curve that never overshoots / dips below the data
        const n = pts.length;
        const dx = [], m = [], t = new Array(n);
        for (let i = 0; i < n - 1; i++) {
            dx[i] = pts[i + 1][0] - pts[i][0];
            m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
        }
        t[0] = m[0];
        t[n - 1] = m[n - 2];
        for (let i = 1; i < n - 1; i++) {
            t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
        }
        for (let i = 0; i < n - 1; i++) {
            if (m[i] === 0) {
                t[i] = 0;
                t[i + 1] = 0;
            } else {
                const a1 = t[i] / m[i], b1 = t[i + 1] / m[i], h = Math.hypot(a1, b1);
                if (h > 3) {
                    t[i] = (3 * a1 / h) * m[i];
                    t[i + 1] = (3 * b1 / h) * m[i];
                }
            }
        }
        let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
        for (let i = 0; i < n - 1; i++) {
            const k = dx[i] / 3;
            d += ` C${f(pts[i][0] + k)},${f(pts[i][1] + t[i] * k)} ${f(pts[i + 1][0] - k)},${f(pts[i + 1][1] - t[i + 1] * k)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
        }
        const last = vals[vals.length - 1];
        const prev = vals[vals.length - 2];
        const delta = prev ? ((last - prev) / prev) * 100 : 0;
        const trend = delta > 0.5 ? "up" : delta < -0.5 ? "down" : "flat";
        const end = pts[pts.length - 1];
        return {
            has: true,
            line: d,
            area: `${d} L${W},${H} L0,${H} Z`,
            points: pts.slice(0, -1).map((q) => [q[0].toFixed(1), q[1].toFixed(1)]),
            endX: end[0].toFixed(1),
            endY: end[1].toFixed(1),
            trend,
            deltaLabel: `${delta > 0 ? "+" : ""}${delta.toFixed(1)}% vs prev`,
            firstLabel: String(data[0].label || ""),
            lastLabel: String(data[data.length - 1].label || ""),
        };
    }

    get rings() {
        const s = this.state;
        const o = s.overview || {};
        const pct = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
        const collected = s.fees.total_collected || 0;
        const pending = s.fees.total_pending || 0;
        const ratio = collected + pending > 0 ? (collected / (collected + pending)) * 100 : 0;
        return [
            { key: "placement", label: "Placement rate", sub: `${o.students_placed || 0} students placed`, pct: pct(o.placement_rate), display: pct(o.placement_rate) + "%", color: "indigo", run: () => this.openPlacement() },
            { key: "hostel", label: "Hostel occupancy", sub: `${s.hostel.occupied_beds || 0} beds occupied`, pct: pct(s.hostel.occupancy_rate), display: pct(s.hostel.occupancy_rate) + "%", color: "teal", run: () => this.openHostel() },
            { key: "fees", label: "Fees collected", sub: `${this.formatCurrency(pending)} still pending`, pct: pct(ratio), display: pct(ratio) + "%", color: "green", run: () => this.openFeePayments() },
            { key: "cgpa", label: "Average CGPA", sub: "Out of 10.0", pct: pct((o.avg_cgpa || 0) * 10), display: (o.avg_cgpa || 0).toFixed(1), color: "gold", run: () => this.openStudents() },
        ];
    }

    get pulseItems() {
        const s = this.state;
        const o = s.overview || {};
        return [
            { key: "stu", icon: "fa-graduation-cap", tone: "blue", label: "Students", value: String(o.total_students || 0) },
            { key: "fac", icon: "fa-users", tone: "green", label: "Faculty", value: String(o.total_faculty || 0) },
            { key: "plc", icon: "fa-briefcase", tone: "indigo", label: "Placement rate", value: (o.placement_rate || 0) + "%" },
            { key: "fee", icon: "fa-money", tone: "gold", label: "Collected this month", value: this.formatCurrency(s.fees.monthly_collection) },
            { key: "exm", icon: "fa-file-text", tone: "purple", label: "Active exams", value: String(s.exams.active_exams || 0) },
            { key: "hos", icon: "fa-building", tone: "teal", label: "Hostel occupancy", value: (s.hostel.occupancy_rate || 0) + "%" },
            { key: "lib", icon: "fa-book", tone: "orange", label: "Books issued", value: String(s.library.books_issued || 0) },
            { key: "trn", icon: "fa-bus", tone: "cyan", label: "Active routes", value: String(o.active_routes || 0) },
            { key: "ast", icon: "fa-cubes", tone: "navy", label: "Campus assets", value: String(s.assets.total_assets || 0) },
        ];
    }

    get moduleCards() {
        const s = this.state;
        const o = s.overview || {};
        const money = (n) => this.formatCurrency(n);
        return [
            { key: "students", label: "Students", kicker: "Academics", icon: "fa-graduation-cap", tone: "blue", metric: String(s.students.total_enrolled || o.total_students || 0), sub: `${s.students.pending_admissions || 0} pending admissions`, warn: (s.students.pending_admissions || 0) > 0 },
            { key: "faculty", label: "Faculty", kicker: "People", icon: "fa-users", tone: "green", metric: String(s.faculty.total || o.total_faculty || 0), sub: `${s.faculty.present_today || 0} present today`, warn: false },
            { key: "fees", label: "Fees", kicker: "Finance", icon: "fa-money", tone: "gold", metric: money(s.fees.monthly_collection), sub: `${money(s.fees.total_pending)} pending`, warn: (s.fees.total_pending || 0) > 0 },
            { key: "exams", label: "Examinations", kicker: "Assessment", icon: "fa-file-text", tone: "purple", metric: String(s.exams.active_exams || 0), sub: `${s.exams.results_published || 0} results published`, warn: false },
            { key: "hostel", label: "Hostel", kicker: "Residence", icon: "fa-building", tone: "teal", metric: (s.hostel.occupancy_rate || 0) + "%", sub: `${s.hostel.pending_complaints || 0} open complaints`, warn: (s.hostel.pending_complaints || 0) > 0 },
            { key: "library", label: "Library", kicker: "Resources", icon: "fa-book", tone: "orange", metric: String(s.library.books_issued || 0), sub: `${s.library.overdue || 0} overdue books`, warn: (s.library.overdue || 0) > 0 },
            { key: "placement", label: "Placement", kicker: "Careers", icon: "fa-briefcase", tone: "indigo", metric: (o.placement_rate || 0) + "%", sub: `${o.active_placement_drives || 0} active drives`, warn: false },
            { key: "transport", label: "Transport", kicker: "Logistics", icon: "fa-bus", tone: "cyan", metric: String(o.total_vehicles || 0), sub: `${o.active_routes || 0} active routes`, warn: false },
            { key: "assets", label: "Assets", kicker: "Infrastructure", icon: "fa-cubes", tone: "navy", metric: String(s.assets.total_assets || 0), sub: `${s.assets.maintenance_due || 0} due for maintenance`, warn: (s.assets.maintenance_due || 0) > 0 },
        ];
    }

    // ── Navigation helpers ──────────────────────────────────────────────────
    // FIX 3: Wrap all navigateTo calls in try/catch so missing actions
    // don't throw an uncaught OwlError ("Invalid handler: undefined").
    navigateTo(actionXmlId) {
        try {
            this.action.doAction(actionXmlId);
        } catch (e) {
            console.warn("Navigation not available:", actionXmlId, e);
        }
    }

    drillDownTransport(key) {
        const config = {
            vehicles: {
                name: 'Transport — All Vehicles',
                model: 'transport.vehicle',
                domain: [['active', '=', true]],
            },
            routes: {
                name: 'Transport — Active Routes',
                model: 'transport.route',
                domain: [['active', '=', true]],
            },
            students: {
                name: 'Transport — Students Using Transport',
                model: 'transport.allocation',
                domain: [['state', '=', 'active']],
            },
        };
        const c = config[key];
        if (!c) return;
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: c.name,
                res_model: c.model,
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: c.domain,
            });
        } catch (e) { console.warn('drillDownTransport failed:', e); }
    }

    drillDownPlacement(deptId, deptName, type) {
        try {
            if (type === 'placed') {
                const domain = [['state', '=', 'selected']];
                if (deptId) domain.push(['department_id', '=', deptId]);
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: deptId ? `${deptName} — Placed Students` : 'All Placed Students',
                    res_model: 'placement.application',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain,
                });
            } else {
                // not_placed — students with no selected placement application
                const domain = [['state', 'in', ['active', 'enrolled', 'admitted']]];
                if (deptId) domain.push(['department_id', '=', deptId]);
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: deptId ? `${deptName} — Not Yet Placed Students` : 'Students Not Yet Placed',
                    res_model: 'student.student',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain,
                });
            }
        } catch (e) { console.warn('drillDownPlacement failed:', e); }
    }

    drillDownLibrary(key) {
        const config = {
            total: {
                name: 'Library — All Books',
                model: 'library.book',
                domain: [],
            },
            issued: {
                name: 'Library — Currently Issued',
                model: 'library.issue',
                domain: [['state', '=', 'issued']],
            },
            overdue: {
                name: 'Library — Overdue Returns',
                model: 'library.issue',
                domain: [['state', '=', 'overdue']],
            },
            available: {
                name: 'Library — Available Books',
                model: 'library.book',
                domain: [['state', '=', 'available']],
            },
        };
        const c = config[key];
        if (!c) return;
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: c.name,
                res_model: c.model,
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: c.domain,
            });
        } catch (e) { console.warn('drillDownLibrary failed:', e); }
    }

    drillDownHostelOccupancy(key, label) {
        try {
            if (key === 'occupied') {
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: 'Hostel — Occupied Rooms',
                    res_model: 'hostel.allocation',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain: [['state', 'in', ['active', 'allocated', 'occupied']]],
                });
            } else {
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: 'Hostel — Vacant Rooms',
                    res_model: 'hostel.room',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain: [['active', '=', true], ['status', '=', 'available']],
                });
            }
        } catch (e) { console.warn('drillDownHostelOccupancy failed:', e); }
    }

    drillDownHostelRooms(key) {
        try {
            const actions = {
                total: {
                    name: 'Hostel — All Rooms',
                    model: 'hostel.room',
                    domain: [['active', '=', true]],
                },
                occupied: {
                    name: 'Hostel — Occupied Allocations',
                    model: 'hostel.allocation',
                    domain: [['state', 'in', ['active', 'allocated', 'occupied']]],
                },
                vacant: {
                    name: 'Hostel — Vacant Rooms',
                    model: 'hostel.room',
                    domain: [['active', '=', true], ['status', '=', 'available']],
                },
            };
            const a = actions[key];
            if (!a) return;
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: a.name,
                res_model: a.model,
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: a.domain,
            });
        } catch (e) { console.warn('drillDownHostelRooms failed:', e); }
    }

    drillDownComplaint(stateKey, stateLabel) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Hostel Complaints — ${stateLabel}`,
                res_model: 'hostel.complaint',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [['state', '=', stateKey]],
            });
        } catch (e) { console.warn('drillDownComplaint failed:', e); }
    }

    drillDownAssetCategory(catId, catName) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Assets — ${catName}`,
                res_model: 'asset.asset',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['category_id', '=', catId],
                    ['state', 'not in', ['disposed', 'condemned', 'lost']],
                ],
            });
        } catch (e) { console.warn('drillDownAssetCategory failed:', e); }
    }

    drillDownAssetState(stateKey, stateLabel) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Assets — ${stateLabel}`,
                res_model: 'asset.asset',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [['state', '=', stateKey]],
            });
        } catch (e) { console.warn('drillDownAssetState failed:', e); }
    }

    openPurchaseRecord(id) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                res_model: 'asset.purchase.request',
                view_mode: 'form',
                views: [[false, 'form']],
                res_id: id,
                target: 'current',
            });
        } catch (e) { console.warn('openPurchaseRecord failed:', e); }
    }

    openHandoverRecord(id) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                res_model: 'asset.handover',
                view_mode: 'form',
                views: [[false, 'form']],
                res_id: id,
                target: 'current',
            });
        } catch (e) { console.warn('openHandoverRecord failed:', e); }
    }

    drillDownExam(key) {
        const config = {
            active_exams: {
                name: 'Active Examinations',
                model: 'examination.examination',
                domain: [],
            },
            hall_tickets: {
                name: 'Hall Tickets Issued',
                model: 'examination.hall.ticket',
                domain: [['state', 'in', ['generated', 'issued', 'printed']]],
            },
            results_published: {
                name: 'Results Published',
                model: 'examination.result',
                domain: [['state', '=', 'published']],
            },
            revaluations: {
                name: 'Revaluation Requests',
                model: 'examination.revaluation',
                domain: [['state', 'in', ['submitted', 'under_review', 'revaluation_in_progress', 'completed']]],
            },
        };
        const c = config[key];
        if (!c) return;
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: c.name,
                res_model: c.model,
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: c.domain,
            });
        } catch (e) {
            console.warn('drillDownExam failed:', e);
        }
    }

    drillDownFacultyStatus(status, label) {
        const today = new Date().toISOString().split('T')[0];
        try {
            if (status === 'present') {
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: `Faculty — Present Today`,
                    res_model: 'faculty.attendance',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain: [['date', '=', today], ['state', '=', 'present']],
                });
            } else if (status === 'on_leave') {
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: `Faculty — On Leave Today`,
                    res_model: 'faculty.leave',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain: [
                        ['date_from', '<=', today],
                        ['date_to', '>=', today],
                        ['state', '=', 'approved'],
                    ],
                });
            } else {
                // Absent — open attendance with no record today (show all today's attendance to cross-check)
                this.action.doAction({
                    type: 'ir.actions.act_window',
                    name: `Faculty — Attendance Today`,
                    res_model: 'faculty.attendance',
                    view_mode: 'list,form',
                    views: [[false, 'list'], [false, 'form']],
                    domain: [['date', '=', today]],
                });
            }
        } catch (e) {
            console.warn('drillDownFacultyStatus failed:', e);
        }
    }

    drillDownDeptCgpa(deptId, deptName, avgCgpa) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `${deptName} — Students (Avg CGPA: ${avgCgpa})`,
                res_model: 'student.student',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['department_id', '=', deptId],
                    ['state', 'in', ['active', 'enrolled', 'admitted']],
                ],
                context: { search_default_department_id: deptId },
            });
        } catch (e) {
            console.warn('drillDownDeptCgpa failed:', e);
        }
    }

    drillDownDesignation(designationId, designationName) {
        try {
            const domain = designationId
                ? [['designation_id', '=', designationId], ['active', '=', true]]
                : [['designation_id', '=', false], ['active', '=', true]];
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Faculty — ${designationName}`,
                res_model: 'faculty.faculty',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain,
            });
        } catch (e) {
            console.warn('drillDownDesignation failed:', e);
        }
    }

    openPaymentRecord(id) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                res_model: 'fee.payment',
                view_mode: 'form',
                views: [[false, 'form']],
                res_id: id,
                target: 'current',
            });
        } catch (e) {
            console.warn('openPaymentRecord failed:', e);
        }
    }

    openAdmissionRecord(id, model) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                res_model: model || 'student.student',
                view_mode: 'form',
                views: [[false, 'form']],
                res_id: id,
                target: 'current',
            });
        } catch (e) {
            console.warn('openAdmissionRecord failed:', e);
        }
    }

    drillDownSemester(semId, semName, count) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `${semName} — Registrations (${count})`,
                res_model: 'student.registration',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['semester_id', '=', semId],
                ],
                context: {
                    search_default_semester_id: semId,
                },
            });
        } catch (e) {
            console.warn('drillDownSemester failed:', e);
        }
    }

    drillDownFeeTrend(monthLabel, dateStart, dateEnd) {
        try {
            // Show ALL fee payments related to this month:
            // 1. Payments actually received in this month (payment_date in range)
            // 2. Fees that were DUE in this month (due_date in range) — including
            //    those paid late (after the month) or still unpaid
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Fee Collection — ${monthLabel} (due or paid this month)`,
                res_model: 'fee.payment',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    '|',
                    // Paid/received in this calendar month
                    '&',
                        ['payment_date', '>=', dateStart],
                        ['payment_date', '<=', dateEnd],
                    // Due in this calendar month (regardless of when paid)
                    '&',
                        ['due_date', '>=', dateStart],
                        ['due_date', '<=', dateEnd],
                ],
                context: {
                    search_default_group_by_state: 1,
                },
            });
        } catch (e) {
            console.warn('drillDownFeeTrend failed:', e);
        }
    }

    drillDownProgram(progId, progName, studentCount) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `${progName} — Students (${studentCount})`,
                res_model: 'student.student',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['program_id', '=', progId],
                    ['state', 'in', ['active', 'enrolled', 'admitted']],
                ],
                context: {
                    search_default_program_id: progId,
                },
            });
        } catch (e) {
            console.warn('drillDownProgram failed:', e);
        }
    }

    drillDownDepartment(deptId, deptName, studentCount) {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `${deptName} — Students (${studentCount})`,
                res_model: 'student.student',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['department_id', '=', deptId],
                    ['state', 'in', ['active', 'enrolled', 'admitted']],
                ],
                context: {
                    search_default_department_id: deptId,
                },
            });
        } catch (e) {
            console.warn('drillDownDepartment failed:', e);
            // Fallback: navigate to all students filtered
            this.notification.add(
                `Showing students for ${deptName}`,
                { type: 'info', sticky: false }
            );
        }
    }

    openStudents() {
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: 'Total Enrolled Students',
                res_model: 'student.student',
                view_mode: 'kanban,list,form',
                views: [[false, 'kanban'], [false, 'list'], [false, 'form']],
                domain: [],
                context: {
                    search_default_filter_enrolled: 1,
                    search_default_group_by_program: 1,
                },
            });
        } catch (e) {
            console.warn('openStudents failed:', e);
            this.navigateTo("university_management.action_student");
        }
    }

    async openLowAttendance() {
        try {
            const studentIds = await this.orm.call(
                'university.dashboard',
                'get_low_attendance_student_ids',
                [],
                {}
            );
            if (!studentIds || studentIds.length === 0) {
                this.notification.add('No students with attendance below 75%.', { type: 'info' });
                return;
            }
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: 'Low Attendance Students (<75%)',
                res_model: 'student.attendance',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [['student_id', 'in', studentIds]],
                context: { search_default_group_by_student: 1 },
            });
        } catch (e) {
            console.warn('openLowAttendance failed:', e);
        }
    }
    openNewThisYear() {
        const yearStart = new Date(new Date().getFullYear(), 0, 1)
            .toISOString().split('T')[0];
        try {
            this.action.doAction({
                type: 'ir.actions.act_window',
                name: 'New Admissions This Year',
                res_model: 'student.admission',
                view_mode: 'list,form',
                views: [[false, 'list'], [false, 'form']],
                domain: [
                    ['state', 'in', ['approved', 'admitted']],
                    ['application_date', '>=', yearStart],
                ],
                context: { search_default_group_by_program: 1 },
            });
        } catch (e) {
            console.warn('openNewThisYear failed:', e);
        }
    }
    openAdmissions() { this.navigateTo("university_management.action_student_admission"); }
    openFaculty() { this.navigateTo("university_management.action_faculty"); }
    openFacultyPresent() { this.drillDownFacultyStatus('present', 'Present Today'); }
    openFacultyOnLeave() { this.drillDownFacultyStatus('on_leave', 'On Leave Today'); }
    openFeePayments() { this.navigateTo("university_management.action_fee_payment"); }

    openFeeCollectionMonth() {
        try {
            const today = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const monthStartStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`;
            const monthName = today.toLocaleString('en-IN', { month: 'long', year: 'numeric' });

            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Fee Collection — ${monthName}`,
                res_model: 'fee.payment',
                view_mode: 'kanban,list,form',
                views: [[false, 'kanban'], [false, 'list'], [false, 'form']],
                domain: [
                    ['state', 'in', ['paid', 'partial']],
                    ['payment_date', '>=', monthStartStr],
                ],
                context: { search_default_this_month: 1 },
            });
        } catch (e) {
            console.warn('openFeeCollectionMonth failed:', e);
        }
    }

    openFeeCollectionYear() {
        try {
            const today = new Date();
            const yearStartStr = `${today.getFullYear()}-01-01`;

            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Fee Collection — Year ${today.getFullYear()}`,
                res_model: 'fee.payment',
                view_mode: 'kanban,list,form',
                views: [[false, 'kanban'], [false, 'list'], [false, 'form']],
                domain: [
                    ['state', 'in', ['paid', 'partial']],
                    ['payment_date', '>=', yearStartStr],
                ],
            });
        } catch (e) {
            console.warn('openFeeCollectionYear failed:', e);
        }
    }

    openFeeCollectionToday() {
        try {
            const today = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
            const label = today.toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

            this.action.doAction({
                type: 'ir.actions.act_window',
                name: `Fee Collection — ${label}`,
                res_model: 'fee.payment',
                view_mode: 'kanban,list,form',
                views: [[false, 'kanban'], [false, 'list'], [false, 'form']],
                domain: [
                    ['state', 'in', ['paid', 'partial']],
                    ['payment_date', '=', todayStr],
                ],
            });
        } catch (e) {
            console.warn('openFeeCollectionToday failed:', e);
        }
    }

    openFeeStructures() { this.navigateTo("university_management.action_fee_structure"); }

    openFeeOverdue() {
        try {
            this.action.doAction({
                type: "ir.actions.act_window",
                name: "Fee Payments",
                res_model: "fee.payment",
                view_mode: "kanban,list,form",
                views: [[false, "kanban"], [false, "list"], [false, "form"]],
                domain: [["state", "in", ["draft", "invoiced", "pending", "partial", "verified"]]],
                context: {
                    search_default_group_by_state: 1,
                },
            });
        } catch (e) {
            console.warn("openFeeOverdue failed:", e);
        }
    }
    openExaminations() { this.navigateTo("university_management.action_examination"); }
    openHallTickets() { this.navigateTo("university_management.action_examination_hall_ticket"); }
    openExamResults() { this.navigateTo("university_management.action_exam_result"); }
    openHostel() { this.navigateTo("university_management.action_hostel_hostel"); }
    openHostelComplaints() { this.navigateTo("university_management.action_hostel_complaint"); }
    openLibrary() { this.navigateTo("university_management.action_library_book"); }
    openLibraryIssues() { this.navigateTo("university_management.action_library_issue"); }
    openPlacement() { this.navigateTo("university_management.action_placement_drive"); }
    openTransport() { this.navigateTo("university_management.action_transport_vehicle"); }
    openAssets() { this.navigateTo("university_management.action_asset_asset"); }
    openPurchaseRequests() { this.navigateTo("university_management.action_asset_purchase_request"); }
    openHandoverRequests() { this.navigateTo("university_management.action_asset_handover"); }

    openHostelRooms() { this.drillDownHostelRooms('total'); }
    openHostelOccupiedRooms() { this.drillDownHostelRooms('occupied'); }

    // Utility methods
    formatNumber(num) {
        if (!num && num !== 0) return '0';
        if (num >= 10000000) return (num / 10000000).toFixed(1) + 'Cr';
        if (num >= 100000) return (num / 100000).toFixed(1) + 'L';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return num.toString();
    }

    formatCurrency(amount) {
        if (!amount) return '₹0';
        return '₹' + this.formatNumber(amount);
    }

    getCurrentDate() {
        return new Date().toLocaleDateString('en-IN', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    }

    getGreeting() {
        const hour = new Date().getHours();
        if (hour < 12) return 'Good morning';
        if (hour < 17) return 'Good afternoon';
        if (hour < 20) return 'Good evening';
        return 'Good night';
    }

    get navModules() {
        return [
            { key: "overview", label: "Home", icon: "fa-home", badge: null },
            { key: "students", label: "Students", icon: "fa-graduation-cap", badge: this.state.students?.pending_admissions || 0 },
            { key: "faculty", label: "Faculty", icon: "fa-users", badge: null },
            { key: "fees", label: "Fees", icon: "fa-money", badge: this.state.fees?.pending_verification || 0 },
            { key: "exams", label: "Exams", icon: "fa-file-text", badge: this.state.exams?.active_exams || 0 },
            { key: "hostel", label: "Hostel", icon: "fa-building", badge: this.state.hostel?.pending_complaints || 0 },
            { key: "library", label: "Library", icon: "fa-book", badge: this.state.library?.overdue || 0 },
            { key: "placement", label: "Placement", icon: "fa-briefcase", badge: this.state.overview?.active_placement_drives || 0 },
            { key: "transport", label: "Transport", icon: "fa-bus", badge: null },
            { key: "assets", label: "Assets", icon: "fa-cubes", badge: this.state.assets?.pending_requests || 0 },
        ];
    }
}

registry.category("actions").add("university_dashboard_main", UniversityDashboard);
export { UniversityDashboard };