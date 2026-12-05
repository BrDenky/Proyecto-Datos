/* Where did the violence concentrate? — coordinated views (V1 map, V3 trajectories,
 * V2 ranking, V4 profile). Data are pre-aggregated by src/05_build_app_data.py;
 * every period-dependent number (rates, CIs, ranking, profile) is computed here. */
(() => {
  "use strict";

  const D = window.APP_DATA;
  const GEO = window.GEO;
  const NM = D.meta.nMonths;
  const FY = D.meta.firstYear;
  const PRELIM = D.meta.preliminaryFrom;
  const SMALL_N = D.meta.smallN;
  const C = D.cantons;
  const NC = C.length;
  const byCode = new Map(C.map((c, i) => [c.code, i]));

  // ---------------------------------------------------------------- encodings
  const BREAKS = [5, 10, 25, 50, 100];
  const RATE_COLORS = ["#feedde", "#fdd0a2", "#fdae6b", "#fd8d3c", "#e6550d", "#a63603"]; // ColorBrewer Oranges-6
  const RATE_LABELS = ["< 5", "5–10", "10–25", "25–50", "50–100", "≥ 100"];
  const rateClass = d3.scaleThreshold().domain(BREAKS).range(d3.range(6));
  // Group names and colours come from the pipeline (src/common.py), so k can change there.
  const GROUP_COLORS = D.groupColors;
  const GROUP_LINE = D.groupLines;
  const NAT_COLOR = "#3d3d3d";
  const FADE = 0.32;
  const FOCUS_BG = "#e8e7e2"; // cantons outside the focus of a selection
  // Comparison: up to 5 cantons, each with a colour that stays with it while it is compared.
  // Dark hues that stay legible over the orange choropleth and the grey trajectory lines, contrast >= 4.5:1
  // on white, and stay distinguishable under protan-, deutan- and tritanopia (min. CIEDE2000 11.8 between any
  // pair; checked with tools/check_palette.py). The first ones, used most often, are the most distinct.
  const COMPARE_COLORS = ["#3b4cc0", "#8c6d00", "#882255", "#00838f", "#332288"];
  const MAX_COMPARE = COMPARE_COLORS.length;

  // ---------------------------------------------------------------- helpers
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mLabel = (m) => `${MONTHS[m % 12]} ${FY + Math.floor(m / 12)}`;
  const fmt1 = d3.format(",.1f");
  const fmt0 = d3.format(",.0f");
  const fmtPct = (v) => (v >= 0.995 || v === 0 ? d3.format(".0%")(v) : v < 0.01 ? "<1%" : d3.format(".0%")(v));
  const fmtRate = (r) => (r >= 100 ? fmt0(r) : fmt1(r));
  const victimsTxt = (v) => `${fmt0(v)} victim${v === 1 ? "" : "s"}`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  /** 95% CI for a Poisson count, Byar's approximation (as in the pipeline). */
  function byar(x) {
    const z = 1.959964;
    const lo = x > 0 ? x * Math.pow(1 - 1 / (9 * x) - z / (3 * Math.sqrt(x)), 3) : 0;
    const x1 = x + 1;
    const hi = x1 * Math.pow(1 - 1 / (9 * x1) + z / (3 * Math.sqrt(x1)), 3);
    return [lo, hi];
  }

  // Prefix sums: any period sum in O(1)
  const cumV = [], cumP = [];
  for (let i = 0; i < NC; i++) {
    const v = new Float64Array(NM + 1), p = new Float64Array(NM + 1);
    for (let m = 0; m < NM; m++) {
      v[m + 1] = v[m] + D.victims[i][m];
      p[m + 1] = p[m] + D.personYears[i][m];
    }
    cumV.push(v); cumP.push(p);
  }
  // National and group monthly totals
  const natV = new Float64Array(NM), natP = new Float64Array(NM);
  const grpV = D.groups.map(() => new Float64Array(NM)), grpP = D.groups.map(() => new Float64Array(NM));
  for (let i = 0; i < NC; i++) {
    const g = C[i].group;
    for (let m = 0; m < NM; m++) {
      natV[m] += D.victims[i][m]; natP[m] += D.personYears[i][m];
      grpV[g][m] += D.victims[i][m]; grpP[g][m] += D.personYears[i][m];
    }
  }
  const prefix = (arr) => { const c = new Float64Array(arr.length + 1); arr.forEach((x, k) => (c[k + 1] = c[k] + x)); return c; };
  const natCV = prefix(natV), natCP = prefix(natP);

  function stat(v, p) {
    const [lo, hi] = byar(v);
    return { v, p, rate: p > 0 ? (1e5 * v) / p : 0, lo: p > 0 ? (1e5 * lo) / p : 0, hi: p > 0 ? (1e5 * hi) / p : 0 };
  }
  const cantonStat = (i, m0, m1) => stat(cumV[i][m1 + 1] - cumV[i][m0], cumP[i][m1 + 1] - cumP[i][m0]);
  const nationalStat = (m0, m1) => stat(natCV[m1 + 1] - natCV[m0], natCP[m1 + 1] - natCP[m0]);
  const avgPop = (s, m0, m1) => (s.p * 12) / (m1 - m0 + 1);

  /** Annualised rate over a centred 3-month window (m-1..m+1), for every month. */
  function rolling(vArr, pArr) {
    const out = new Array(NM);
    for (let m = 0; m < NM; m++) {
      let v = 0, p = 0;
      for (let k = Math.max(0, m - 1); k <= Math.min(NM - 1, m + 1); k++) { v += vArr[k]; p += pArr[k]; }
      out[m] = { m, rate: p > 0 ? (1e5 * v) / p : 0, v };
    }
    return out;
  }
  const natSeries = rolling(natV, natP);
  const grpSeries = D.groups.map((_, g) => rolling(grpV[g], grpP[g]));
  const cantonSeries = (i) => rolling(D.victims[i], D.personYears[i]);

  // ---------------------------------------------------------------- state
  const DEFAULT_PERIOD = [(2023 - FY) * 12, Math.min((2026 - FY) * 12 - 1, NM - 1)];
  const state = {
    m0: DEFAULT_PERIOD[0],
    m1: DEFAULT_PERIOD[1],
    selected: null,          // canton index
    mapMode: "rate",         // "rate" | "group"
    density: false,
    compareMode: false,      // clicks add/remove cantons to a comparison instead of selecting
    compare: [],             // [{ i, color }] in the order they were added
    rankTab: "rank",         // V2 in compare mode: "rank" | "compare"
    expanded: null,          // null | "rank" | "profile": V2 or V4 takes the whole bottom row
    profileFocus: 0,         // expanded V4: index of the dimension shown large
  };
  const compareColor = (i) => { const d = state.compare.find((c) => c.i === i); return d ? d.color : null; };
  /** Cantons in focus: the compared ones in compare mode, otherwise the selected one. */
  const focusSet = () => (state.compareMode ? state.compare.map((d) => d.i) : state.selected !== null ? [state.selected] : []);
  /** Cantons the map should frame: in compare mode only from two cantons on (null = leave the view as it is). */
  const zoomList = () => (state.compareMode ? (state.compare.length >= 2 ? state.compare.map((d) => d.i) : state.compare.length ? null : []) : focusSet());
  const autoZoom = () => { const zl = zoomList(); if (zl) map.zoomTo(zl); };
  let period = {};           // derived per period: canton stats, national stat
  function computePeriod() {
    const stats = new Array(NC);
    for (let i = 0; i < NC; i++) stats[i] = cantonStat(i, state.m0, state.m1);
    period = { stats, nat: nationalStat(state.m0, state.m1) };
  }

  // ---------------------------------------------------------------- tooltip
  const tip = document.getElementById("tooltip");
  function showTip(html, ev) {
    tip.innerHTML = html;
    tip.hidden = false;
    moveTip(ev);
  }
  function moveTip(ev) {
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > window.innerWidth - 6) x = ev.clientX - w - pad;
    if (y + h > window.innerHeight - 6) y = ev.clientY - h - pad;
    tip.style.left = `${Math.max(6, x)}px`;
    tip.style.top = `${Math.max(6, y)}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  function cantonTipHTML(i) {
    const c = C[i], s = period.stats[i], nat = period.nat.rate;
    const ratio = nat > 0 ? s.rate / nat : 0;
    const reliable = s.v >= SMALL_N;
    return `<h4>${esc(c.name)}</h4>
      <div class="tt-sub">${esc(c.provName)} · ${mLabel(state.m0)} – ${mLabel(state.m1)}</div>
      <table>
        <tr><td>Victims</td><td>${fmt0(s.v)}</td></tr>
        <tr><td>Rate per 100k</td><td>${fmtRate(s.rate)}</td></tr>
        <tr><td>95% CI</td><td>${fmtRate(s.lo)} – ${fmtRate(s.hi)}</td></tr>
        <tr><td>vs national (${fmtRate(nat)})</td><td>${ratio ? d3.format(".1f")(ratio) + "×" : "–"}</td></tr>
        <tr><td>Avg. population</td><td>${fmt0(avgPop(s, state.m0, state.m1))}</td></tr>
        <tr><td>Trajectory group</td><td><span class="sw" style="background:${GROUP_COLORS[c.group]}"></span>${D.groups[c.group]}</td></tr>
      </table>
      ${reliable ? "" : `<div class="warn">⚠ Fewer than ${SMALL_N} victims: rate is unreliable (wide interval).</div>`}
      ${c.unreliableGroup ? `<div class="warn">Group assignment mostly reflects the province (&lt; ${SMALL_N} victims 2014–2025).</div>` : ""}
      <div class="hint">${state.compareMode
        ? (compareColor(i) ? "Click to remove from the comparison" : state.compare.length >= MAX_COMPARE ? `Comparison is full (${MAX_COMPARE})` : "Click to add to the comparison")
        : `${state.selected === i ? "Click to deselect" : "Click to select"} · Shift+click to compare`}</div>`;
  }

  // ---------------------------------------------------------------- selection API
  function select(i, opts = {}) {
    if (opts.shift && !state.compareMode) {
      // Shift+click starts a comparison with the current selection (if any) and this canton
      const s0 = state.selected;
      state.compareMode = true;
      state.selected = null;
      state.compare = s0 !== null && s0 !== i ? [{ i: s0, color: COMPARE_COLORS[0] }] : [];
    }
    if (state.compareMode) { toggleCompare(i, opts); return; }
    state.selected = state.selected === i && !opts.force ? null : i;
    map.zoomTo(focusSet());
    renderAll("selection");
  }
  let compareMsg = null;
  function toggleCompare(i, opts = {}) {
    const k = state.compare.findIndex((d) => d.i === i);
    if (k >= 0 && !opts.force) state.compare.splice(k, 1);
    else if (k < 0) {
      if (state.compare.length >= MAX_COMPARE) {
        compareMsg = `Up to ${MAX_COMPARE} cantons: remove one to add ${C[i].name}`;
        renderKPIs();
        return;
      }
      const used = new Set(state.compare.map((d) => d.color));
      state.compare.push({ i, color: COMPARE_COLORS.find((c) => !used.has(c)) });
      state.rankTab = "compare";
    }
    compareMsg = null;
    if (!state.compare.length) state.rankTab = "rank";
    autoZoom();
    renderAll("selection");
  }
  function setCompareMode(on) {
    if (on === state.compareMode) return;
    state.compareMode = on;
    compareMsg = null;
    if (on) {
      state.compare = state.selected !== null ? [{ i: state.selected, color: COMPARE_COLORS[0] }] : [];
      state.rankTab = state.compare.length ? "compare" : "rank";
    } else {
      // Leaving compare mode keeps the first compared canton as the selection
      state.selected = state.compare.length ? state.compare[0].i : null;
      state.compare = [];
    }
    state.selected = on ? null : state.selected;
    autoZoom();
    renderAll("selection");
  }
  function clearSelection() {
    if (state.compareMode) {
      if (!state.compare.length) return;
      state.compare = []; state.rankTab = "rank"; compareMsg = null;
    } else {
      if (state.selected === null) return;
      state.selected = null;
    }
    map.zoomTo([]);
    renderAll("selection");
  }

  function setPeriod(m0, m1, source) {
    m0 = Math.max(0, Math.min(NM - 1, m0));
    m1 = Math.max(m0, Math.min(NM - 1, m1));
    if (m0 === state.m0 && m1 === state.m1) return;
    state.m0 = m0; state.m1 = m1;
    computePeriod();
    renderAll("period", source);
  }

  // ======================================================================
  // V1 · MAP
  // ======================================================================
  const map = (() => {
    const svg = d3.select("#map");
    const cantonsFC = topojson.feature(GEO, GEO.objects.cantons);
    const featByIdx = new Array(NC);
    cantonsFC.features.forEach((f) => (featByIdx[byCode.get(f.properties.code)] = f));
    const isGal = (i) => C[i].prov === "20";
    const mainland = { type: "FeatureCollection", features: cantonsFC.features.filter((f) => !isGal(byCode.get(f.properties.code))) };
    const gal = { type: "FeatureCollection", features: cantonsFC.features.filter((f) => isGal(byCode.get(f.properties.code))) };
    const provMesh = topojson.mesh(GEO, GEO.objects.provinces, (a, b) => a !== b);
    const provOutline = topojson.mesh(GEO, GEO.objects.provinces, (a, b) => a === b);

    const proj = d3.geoMercator();
    const projGal = d3.geoMercator();
    const path = d3.geoPath(proj);
    const pathGal = d3.geoPath(projGal);

    const defs = svg.append("defs");
    const root = svg.append("g").attr("class", "zoom-root");
    const gCantons = root.append("g");
    const gBorders = root.append("g");
    const gSel = root.append("g");
    // Labels and capital markers live in an overlay SVG above the event dots (canvas), so names stay readable
    const overlay = d3.create("svg").attr("id", "map-overlay").attr("aria-hidden", "true");
    const overlayRoot = overlay.append("g");
    const gMarkers = overlayRoot.append("g").attr("class", "markers");
    const gLabels = overlayRoot.append("g").attr("class", "labels");
    const gInset = svg.append("g").attr("class", "inset");

    // Event layer: one dot per geolocated victim at its recorded location (canvas: ~45k points).
    const canvas = document.createElement("canvas");
    canvas.className = "map-points";
    svg.node().after(canvas);
    canvas.after(overlay.node());
    const ctx = canvas.getContext("2d");
    const PTS = D.points, NP = PTS.length / 4;
    const ptX = new Float32Array(NP), ptY = new Float32Array(NP);
    const ptGal = new Uint8Array(NP);
    for (let j = 0; j < NP; j++) ptGal[j] = C[PTS[4 * j + 3]].prov === "20" ? 1 : 0;
    let dpr = 1;

    let W = 0, H = 0, k = 1;
    const zoom = d3.zoom().scaleExtent([1, 14])
      .filter((ev) => (!ev.ctrlKey || ev.type === "wheel") && !ev.button && ev.type !== "dblclick")
      .on("zoom", (ev) => {
        k = ev.transform.k;
        root.attr("transform", ev.transform);
        overlayRoot.attr("transform", ev.transform);
        styleForZoom();
        placeLabels(ev.transform);
        drawPoints(ev.transform);
        updateInset();
      });
    svg.call(zoom).on("dblclick.zoom", null);
    // Clicking the sea (not a canton) clears the selection; d3-zoom suppresses this click after a drag.
    svg.on("click", (ev) => { if (ev.target === svg.node()) clearSelection(); });

    function layout() {
      const box = svg.node().getBoundingClientRect();
      W = box.width; H = box.height;
      if (!W || !H) return;
      zoom.extent([[0, 0], [W, H]]).translateExtent([[0, 0], [W, H]]); // the map can't be dragged out of view
      // The legend and the Galápagos inset sit in the bottom-right corner, over Peru, where
      // they cover no canton; the mainland can therefore use the full height of the panel.
      // Reserve the height of the taller legend (trajectory groups) so the inset never overlaps it.
      const legendH = 142;
      proj.fitExtent([[12, 10], [W - 44, H - 10]], mainland);
      const iw = Math.min(150, W * 0.26), ih = iw * 0.62;
      const ix = W - iw - 10, iy = Math.max(10, H - legendH - ih - 18);
      projGal.fitExtent([[ix + 8, iy + 16], [ix + iw - 8, iy + ih - 6]], gal);
      gInset.selectAll("*").remove();
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
      for (let j = 0; j < NP; j++) {
        const xy = (ptGal[j] ? projGal : proj)([PTS[4 * j] / 1e4, PTS[4 * j + 1] / 1e4]);
        ptX[j] = xy[0]; ptY[j] = xy[1];
      }
      gInset.append("rect").attr("class", "inset-frame").attr("x", ix).attr("y", iy).attr("width", iw).attr("height", ih).attr("rx", 6);
      gInset.append("text").attr("class", "inset-label").attr("x", ix + 7).attr("y", iy + 12).text("Galápagos (inset)");
      gInset.selectAll("path.canton").data(gal.features, (f) => f.properties.code).join("path")
        .attr("class", "canton").attr("d", pathGal);
      bindCantonEvents(gInset.selectAll("path.canton"));
      draw();
      svg.call(zoom.transform, focusTransform(zoomList() || [])); // a resize keeps the focus on the selection
    }

    function bindCantonEvents(sel) {
      sel
        .on("pointerenter", function (ev, f) { showTip(cantonTipHTML(byCode.get(f.properties.code)), ev); })
        .on("pointermove", (ev) => moveTip(ev))
        .on("pointerleave", hideTip)
        .on("click", (ev, f) => {
          ev.stopPropagation();
          select(byCode.get(f.properties.code), { shift: ev.shiftKey });
          showTip(cantonTipHTML(byCode.get(f.properties.code)), ev);
        });
    }

    function draw() {
      const ps = gCantons.selectAll("path.canton").data(mainland.features, (f) => f.properties.code).join("path")
        .attr("class", "canton").attr("d", path);
      bindCantonEvents(ps);
      gBorders.selectAll("*").remove();
      gBorders.append("path").attr("class", "prov-borders").attr("d", path(provMesh));
      gBorders.append("path").attr("class", "prov-borders").style("stroke", "#9a9a9a").attr("d", path(provOutline));

      // Labels: provincial capitals + 12 cantons with most victims (+ selected)
      const labelIdx = C.map((c, i) => i).filter((i) => (C[i].capital || C[i].top) && !isGal(i));
      gMarkers.selectAll("rect").data(labelIdx.filter((i) => C[i].capital)).join("rect")
        .attr("class", "marker")
        .attr("data-x", (i) => proj([C[i].lx, C[i].ly])[0]).attr("data-y", (i) => proj([C[i].lx, C[i].ly])[1]);
      gLabels.selectAll("g.label").data(labelIdx, (i) => i).join((enter) => {
        const g = enter.append("g").attr("class", (i) => `label${C[i].capital ? " capital" : ""}`);
        g.append("text").text((i) => C[i].name);
        return g;
      }).attr("data-x", (i) => proj([C[i].lx, C[i].ly])[0]).attr("data-y", (i) => proj([C[i].lx, C[i].ly])[1]);
      gLabels.selectAll("g.label text").each(function () { this.__w = this.getComputedTextLength(); });

      update();
    }

    /** The Galápagos inset would cover the zoomed-in mainland: hide it then, unless a Galápagos canton is in focus. */
    function updateInset() {
      const fs = focusSet();
      svg.classed("focus-main", k > 1.05 && fs.length > 0 && !fs.some(isGal));
    }

    /** Dots for the victims of the period (only the selected canton's when one is in focus). */
    function drawPoints(t = d3.zoomTransform(svg.node())) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!state.density || !W) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { m0, m1 } = state;
      const fs = focusSet();
      const focus = fs.length > 0;
      const inFocus = new Uint8Array(NC);
      fs.forEach((i) => (inFocus[i] = 1));
      const r = Math.min(3.2, (focus ? 1.7 : 1.25) * Math.pow(t.k, 0.3));
      ctx.fillStyle = focus ? "rgba(15, 15, 15, .62)" : "rgba(25, 25, 25, .42)";
      ctx.beginPath();
      for (let j = 0; j < NP; j++) {
        const m = PTS[4 * j + 2];
        if (m < m0 || m > m1 || (focus && !inFocus[PTS[4 * j + 3]])) continue;
        // Galápagos dots live in the fixed inset; mainland dots follow the zoom
        const sx = ptGal[j] ? ptX[j] : t.applyX(ptX[j]), sy = ptGal[j] ? ptY[j] : t.applyY(ptY[j]);
        if (sx < -4 || sy < -4 || sx > W + 4 || sy > H + 4) continue;
        ctx.moveTo(sx + r, sy);
        ctx.arc(sx, sy, r, 0, 2 * Math.PI);
      }
      ctx.fill();
    }

    function styleForZoom() {
      const s = 5 / k;
      gMarkers.selectAll("rect").attr("width", s).attr("height", s)
        .attr("x", function () { return +this.getAttribute("data-x") - s / 2; })
        .attr("y", function () { return +this.getAttribute("data-y") - s / 2; });
    }

    /** Greedy label placement in screen space; priority: selected, top-victim cantons, capitals. */
    function placeLabels(t = d3.zoomTransform(svg.node())) {
      const placed = [];
      const nodes = gLabels.selectAll("g.label").nodes().map((n) => ({ n, i: d3.select(n).datum() }));
      const fset = new Set(focusSet());
      const prio = (i) => (fset.has(i) ? 0 : C[i].top ? 1 + (C[i].capital ? 0 : 0.5) : 3);
      nodes.sort((a, b) => prio(a.i) - prio(b.i));
      const fs = 1 / t.k;
      for (const { n, i } of nodes) {
        const x = +n.getAttribute("data-x"), y = +n.getAttribute("data-y");
        const sx = t.applyX(x), sy = t.applyY(y);
        const text = n.firstChild;
        const big = fset.has(i);
        const w = (text.__w || 40) * (big ? 1.18 : 1), h = big ? 13 : 11;
        const cands = [[6, 4], [-w - 6, 4], [-w / 2, -7], [-w / 2, 15]];
        let ok = null;
        for (const [dx, dy] of cands) {
          const b = { x0: sx + dx - 1, x1: sx + dx + w + 1, y0: sy + dy - h, y1: sy + dy + 2 };
          if (b.x0 < 0 || b.x1 > W - 40 || b.y0 < 0 || b.y1 > H) continue;
          if (placed.every((p) => b.x1 < p.x0 || b.x0 > p.x1 || b.y1 < p.y0 || b.y0 > p.y1)) { ok = [dx, dy, b]; break; }
        }
        if (ok || big) {
          const [dx, dy, b] = ok || [6, 4, null];
          if (b) placed.push(b);
          n.style.display = null;
          n.setAttribute("transform", `translate(${x},${y}) scale(${fs}) translate(${dx},${dy})`);
        } else n.style.display = "none";
      }
    }

    function update() {
      const s = period.stats;
      const fill = (i) => (state.mapMode === "rate" ? RATE_COLORS[rateClass(s[i].rate)] : GROUP_COLORS[C[i].group]);
      const faded = (i) => (state.mapMode === "rate" ? s[i].v < SMALL_N : C[i].unreliableGroup);
      // Focus: only the selected (or compared) cantons keep their colour and react to the period
      const fs = focusSet();
      const fset = new Set(fs);
      const out = (i) => fs.length > 0 && !fset.has(i);
      const outline = (i) => compareColor(i) || "#111";
      svg.selectAll("path.canton")
        .classed("out-of-focus", (f) => out(byCode.get(f.properties.code)))
        .attr("fill", (f) => (out(byCode.get(f.properties.code)) ? FOCUS_BG : fill(byCode.get(f.properties.code))))
        .attr("fill-opacity", (f) => { const i = byCode.get(f.properties.code); return !out(i) && faded(i) ? FADE : 1; });
      svg.classed("focus", fs.length > 0);
      overlay.classed("focus", fs.length > 0);
      updateInset();
      drawPoints();

      // Outlines of the cantons in focus (drawn on top; never intercept clicks)
      const main = fs.filter((i) => !isGal(i));
      gSel.selectAll("path").data(main.flatMap((i) => [{ i, halo: true }, { i, halo: false }]), (d) => `${d.i}${d.halo}`).join("path")
        .attr("class", (d) => (d.halo ? "sel-outline-halo" : "sel-outline")).attr("d", (d) => path(featByIdx[d.i]))
        .style("stroke", (d) => (d.halo ? null : outline(d.i)));
      gInset.selectAll("path.sel").data(fs.filter(isGal), (i) => i).join("path")
        .attr("class", "sel sel-outline").attr("d", (i) => pathGal(featByIdx[i])).style("fill", "none")
        .style("stroke", (i) => outline(i)).style("stroke-width", 2.4).style("pointer-events", "none");

      // Cantons in focus always get a label
      gLabels.selectAll("g.label.extra").remove();
      main.filter((i) => !(C[i].capital || C[i].top)).forEach((i) => {
        const g = gLabels.append("g").datum(i).attr("class", "label extra")
          .attr("data-x", proj([C[i].lx, C[i].ly])[0]).attr("data-y", proj([C[i].lx, C[i].ly])[1]);
        const t = g.append("text").text(C[i].name);
        t.node().__w = t.node().getComputedTextLength();
      });
      gLabels.selectAll("g.label").classed("selected", (i) => fset.has(i))
        .select("text").style("fill", (i) => compareColor(i));
      styleForZoom();
      placeLabels();
      legend();
    }

    function legend() {
      const el = d3.select("#map-legend");
      const dots = state.density
        ? `<div class="faded"><i class="dot"></i>1 dot = 1 victim at its recorded location${focusSet().length === 1 ? ` (${esc(C[focusSet()[0]].name)})` : focusSet().length > 1 ? " (compared cantons)" : ""}</div>`
        : "";
      if (state.mapMode === "rate") {
        el.html(`<div class="legend-title">Rate per 100,000 (annual-equivalent)</div>
          <div class="row">${RATE_COLORS.map((c, j) => `<div class="sw"><i style="background:${c}"></i>${RATE_LABELS[j]}</div>`).join("")}</div>
          <div class="faded"><i style="background:${RATE_COLORS[4]};opacity:${FADE}"></i>faded: &lt; ${SMALL_N} victims in period</div>${dots}`);
      } else {
        el.html(`<div class="legend-title">Trajectory group, 2014–2025</div>
          ${D.groups.map((g, j) => `<div class="cat"><i style="background:${GROUP_COLORS[j]}"></i>${g} <span style="color:var(--muted)">(${C.filter((c) => c.group === j).length})</span></div>`).join("")}
          <div class="faded"><i style="background:${GROUP_COLORS[0]};opacity:${FADE}"></i>faded: &lt; ${SMALL_N} victims 2014–2025</div>${dots}`);
      }
    }

    /** Zoom that frames the mainland cantons in `list` (identity when there are none). */
    function focusTransform(list) {
      const main = list.filter((i) => !isGal(i));
      if (!main.length || (main.length < list.length)) return d3.zoomIdentity; // a Galápagos canton lives in the inset
      const bs = main.map((i) => path.bounds(featByIdx[i]));
      const x0 = d3.min(bs, (b) => b[0][0]), y0 = d3.min(bs, (b) => b[0][1]);
      const x1 = d3.max(bs, (b) => b[1][0]), y1 = d3.max(bs, (b) => b[1][1]);
      const fill = main.length > 1 ? 0.75 : 0.6;
      const kk = Math.max(1, Math.min(14, fill / Math.max((x1 - x0) / W, (y1 - y0) / H)));
      return d3.zoomIdentity.translate(W / 2, H / 2).scale(kk).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    }
    function zoomTo(list) {
      if (!W) return;
      svg.interrupt("focus").transition("focus").duration(list.length ? 850 : 650).ease(d3.easeCubicInOut)
        .call(zoom.transform, focusTransform(list));
    }

    d3.selectAll(".map-zoom button").on("click", function () {
      const a = this.dataset.zoom;
      if (a === "reset") svg.transition().duration(450).call(zoom.transform, d3.zoomIdentity);
      else svg.transition().duration(250).call(zoom.scaleBy, a === "in" ? 1.6 : 1 / 1.6);
    });

    return { layout, update, zoomTo };
  })();

  // ======================================================================
  // V3 · TRAJECTORIES + BRUSH
  // ======================================================================
  const lines = (() => {
    const svg = d3.select("#lines");
    const defs = svg.append("defs");
    defs.append("pattern").attr("id", "hatch").attr("patternUnits", "userSpaceOnUse").attr("width", 6).attr("height", 6)
      .attr("patternTransform", "rotate(45)")
      .call((p) => { p.append("rect").attr("width", 6).attr("height", 6).attr("fill", "#f6f5f1"); p.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6).attr("stroke", "#e2e0d9").attr("stroke-width", 2); });

    const g = svg.append("g");
    const gGrid = g.append("g").attr("class", "gridline");
    const gPrelim = g.append("g").attr("class", "prelim");
    const gX = g.append("g").attr("class", "axis");
    const gY = g.append("g").attr("class", "axis");
    const yTitle = g.append("text").attr("class", "axis-title");
    const gBrush = g.append("g").attr("class", "brush");
    const gEvents = g.append("g").attr("class", "event-layer").style("pointer-events", "none");
    const gLines = g.append("g").style("pointer-events", "none");
    const gLabels = g.append("g").style("pointer-events", "none");
    const gCross = g.append("g").attr("class", "crosshair").style("pointer-events", "none").style("display", "none");

    const M = { top: 22, right: 134, bottom: 22, left: 44 };
    let W = 0, H = 0, iw = 0, ih = 0;
    const x = d3.scaleLinear().domain([0, NM]);
    const y = d3.scaleLinear();
    const brush = d3.brushX().on("brush end", brushed);
    let silent = false;

    function layout() {
      const box = svg.node().getBoundingClientRect();
      W = box.width; H = box.height;
      if (!W || !H) return;
      iw = W - M.left - M.right; ih = H - M.top - M.bottom;
      g.attr("transform", `translate(${M.left},${M.top})`);
      x.range([0, iw]);
      brush.extent([[0, 0], [iw, ih]]);
      gBrush.call(brush);
      gBrush.on("pointermove.cross", crosshair).on("pointerleave.cross", () => { gCross.style("display", "none"); hideTip(); });

      // year axis: ticks at year boundaries, labels centered in each year
      const years = d3.range(0, Math.ceil(NM / 12));
      gX.attr("transform", `translate(0,${ih})`).selectAll("*").remove();
      gX.append("line").attr("x1", 0).attr("x2", iw);
      const every = iw / years.length < 34 ? 2 : 1;
      years.forEach((yy) => {
        gX.append("line").attr("x1", x(yy * 12)).attr("x2", x(yy * 12)).attr("y2", 4);
        if (yy % every === 0) {
          gX.append("text").attr("x", x(Math.min(yy * 12 + 6, (yy * 12 + NM) / 2))).attr("y", 15).attr("text-anchor", "middle")
            .text(FY + yy + (FY + yy >= 2026 ? "*" : ""));
        }
      });
      // preliminary band
      gPrelim.selectAll("*").remove();
      if (PRELIM < NM) {
        gPrelim.append("rect").attr("x", x(PRELIM)).attr("width", x(NM) - x(PRELIM)).attr("y", 0).attr("height", ih);
        gPrelim.append("text").attr("x", x(NM) - 2).attr("y", ih - 5).attr("text-anchor", "end").text("preliminary");
      }
      draw();
      moveBrush();
    }

    function draw() {
      const sel = state.selected;
      const selSeries = sel !== null ? cantonSeries(sel) : null;
      const cmp = state.compareMode ? state.compare.map((d) => ({ ...d, s: cantonSeries(d.i) })) : [];
      // Selected / compared cantons are shown on their own: the reference lines would hide them
      const all = cmp.length ? cmp.map((d) => d.s) : selSeries ? [selSeries] : [natSeries, ...grpSeries];
      const ymax = d3.max(all, (s) => d3.max(s, (d) => d.rate));
      y.domain([0, ymax * 1.04]).nice().range([ih, 0]);

      gY.call(d3.axisLeft(y).ticks(Math.max(3, Math.floor(ih / 45))).tickSize(0).tickPadding(6)).call((a) => a.select(".domain").remove());
      gGrid.call(d3.axisLeft(y).ticks(Math.max(3, Math.floor(ih / 45))).tickSize(-iw).tickFormat(""));
      yTitle.attr("transform", `translate(${-34},${ih / 2}) rotate(-90)`).attr("text-anchor", "middle").text("Homicides per 100k (annualised)");

      // event annotations
      const ev = gEvents.selectAll("g.event").data(D.events).join((e) => {
        const gg = e.append("g").attr("class", "event");
        gg.append("line"); gg.append("text");
        return gg;
      });
      ev.select("line").attr("x1", (d) => x(d.m)).attr("x2", (d) => x(d.m)).attr("y1", -8).attr("y2", ih);
      // first annotation reads to the left of its rule, the second to the right: they never collide
      ev.select("text").attr("x", (d, j) => x(d.m) + (j === 0 ? -4 : 4)).attr("y", -10)
        .attr("text-anchor", (d, j) => (j === 0 ? "end" : "start")).text((d) => d.label);

      const line = d3.line().x((d) => x(d.m + 0.5)).y((d) => y(d.rate)).curve(d3.curveMonotoneX);
      const series = (cmp.length
        ? cmp.map((d, j) => ({ key: `c${d.i}`, s: d.s, cls: "series compared", color: d.color, label: C[d.i].name, order: 10 + j }))
        : selSeries
        ? [{ key: "sel", s: selSeries, cls: "series selected", color: "#111", label: C[sel].name, order: 9 }]
        : [
          ...grpSeries.map((s, j) => ({ key: `g${j}`, s, cls: "series", color: GROUP_LINE[j], label: D.groups[j], order: D.groups.length - 1 - j })),
          { key: "nat", s: natSeries, cls: "series national", color: NAT_COLOR, label: "National", order: 5 },
        ]).sort((a, b) => a.order - b.order);

      gLines.selectAll("g.s").data(series, (d) => d.key).join((e) => {
        const gg = e.append("g").attr("class", "s");
        gg.append("path").attr("class", "series-halo");
        gg.append("path");
        return gg;
      }).each(function (d) {
        const gg = d3.select(this);
        gg.select(".series-halo").attr("d", line(d.s)).style("display", d.key === "sel" || d.key === "nat" || d.key[0] === "c" ? null : "none");
        gg.select("path:last-child").attr("class", d.cls).attr("d", line(d.s)).style("stroke", d.key === "nat" || d.key === "sel" ? null : d.color);
      }).order();

      // direct labels at line ends, dodged vertically
      const ends = series.map((d) => ({ ...d, y: y(d.s[NM - 1].rate) })).sort((a, b) => a.y - b.y);
      const gap = 12;
      for (let it = 0; it < 30; it++) {
        for (let j = 1; j < ends.length; j++) if (ends[j].y - ends[j - 1].y < gap) {
          const mid = (ends[j].y + ends[j - 1].y) / 2;
          ends[j - 1].y = mid - gap / 2; ends[j].y = mid + gap / 2;
        }
      }
      ends.forEach((d) => (d.y = Math.max(4, Math.min(ih, d.y))));
      gLabels.selectAll("text.end-label").data(ends, (d) => d.key).join("text")
        .attr("class", "end-label").attr("x", iw + 6).attr("y", (d) => d.y + 4)
        .style("fill", (d) => (d.key === `g${D.groups.length - 1}` ? "#7d7d7d" : d.color))
        .text((d) => (d.key === "nat" ? "National (dashed)" : d.label.length > 20 ? d.label.slice(0, 19) + "…" : d.label));
    }

    function moveBrush() {
      silent = true;
      gBrush.call(brush.move, [x(state.m0), x(state.m1 + 1)]);
      silent = false;
    }

    let raf = null;
    function brushed(ev) {
      if (silent) return;
      if (!ev.selection) { // a click without drag: keep previous period
        moveBrush();
        return;
      }
      const [a, b] = ev.selection.map(x.invert);
      const m0 = Math.round(a), m1 = Math.max(m0 + 1, Math.round(b)) - 1;
      if (ev.type === "end" && ev.sourceEvent) {
        setPeriod(m0, m1, "brush");
        moveBrush(); // snap to month boundaries
        return;
      }
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setPeriod(m0, m1, "brush"));
    }

    function crosshair(ev) {
      const [px] = d3.pointer(ev, g.node());
      const m = Math.max(0, Math.min(NM - 1, Math.floor(x.invert(px))));
      const sel = state.selected;
      const cmpRows = state.compareMode ? state.compare.map((c) => ({ label: C[c.i].name, color: c.color, d: cantonSeries(c.i)[m] })) : [];
      const rows = cmpRows.length
        ? cmpRows.sort((a, b) => b.d.rate - a.d.rate)
        : sel !== null
        ? [{ label: C[sel].name, color: "#111", d: cantonSeries(sel)[m] }]
        : [
          { label: "National", color: NAT_COLOR, d: natSeries[m], dashed: true },
          ...grpSeries.map((s, j) => ({ label: D.groups[j], color: GROUP_LINE[j], d: s[m] })),
        ];
      gCross.style("display", null);
      gCross.selectAll("line").data([0]).join("line").attr("x1", x(m + 0.5)).attr("x2", x(m + 0.5)).attr("y1", 0).attr("y2", ih);
      gCross.selectAll("circle").data(rows).join("circle").attr("r", 3.5).attr("cx", x(m + 0.5)).attr("cy", (r) => y(r.d.rate)).attr("fill", (r) => r.color);
      const months3 = `${mLabel(Math.max(0, m - 1))} – ${mLabel(Math.min(NM - 1, m + 1))}`;
      showTip(`<h4>${mLabel(m)}${m >= PRELIM ? " (preliminary)" : ""}</h4><div class="tt-sub">3-month window ${months3}</div>
        <table>${rows.map((r) => `<tr><td><span class="sw" style="background:${r.color}"></span>${esc(r.label)}</td><td>${fmtRate(r.d.rate)}</td></tr>`).join("")}</table>
        <div class="hint">Drag to set the analysis period</div>`, ev);
    }

    return { layout, draw, moveBrush };
  })();

  // ======================================================================
  // V2 · RANKING
  // ======================================================================
  const rank = (() => {
    const svg = d3.select("#rank");
    const g = svg.append("g");
    const gGrids = g.append("g");
    const gAxes = g.append("g");
    const gRows = g.append("g");
    const gCmp = svg.append("g").attr("class", "compare");
    const M = { top: 4, right: 40, bottom: 34, left: 112 };
    let W = 0, H = 0;

    function layout() {
      const box = svg.node().getBoundingClientRect();
      W = box.width; H = box.height;
      draw();
    }

    function draw() {
      if (!W || !H) return;
      const showCmp = state.compareMode && state.rankTab === "compare" && state.compare.length > 0;
      d3.select("#rank-tabs").property("hidden", !state.compareMode)
        .selectAll("button").attr("aria-checked", function () { return String(this.dataset.tab === (showCmp ? "compare" : "rank")); })
        .property("disabled", function () { return this.dataset.tab === "compare" && !state.compare.length; });
      d3.select("#v2-title-text").text(showCmp ? "Comparison: cantons in the period" : "Ranking: highest rates in the period");
      if (showCmp) d3.select("#v2-sub").html(compareInsight(compareRows(), period.nat));
      else if (state.compareMode) d3.select("#v2-sub").text(`Click rows (or cantons on the map) to add them to the comparison · up to ${MAX_COMPARE}`);
      ({ width: W, height: H } = svg.node().getBoundingClientRect()); // header may have changed height
      g.style("display", showCmp ? "none" : null);
      gCmp.style("display", showCmp ? null : "none");
      if (showCmp) drawCompare(); else drawRank();
    }

    /** Ranking of the period; the selected / compared cantons always appear (with their rank or why they are not ranked).
     *  Expanded, the panel is wide enough for two columns. */
    function drawRank() {
      const s = period.stats;
      const sel = state.selected;
      const fs = focusSet();
      const eligible = d3.range(NC).filter((i) => s[i].v >= SMALL_N).sort((a, b) => s[b].rate - s[a].rate);
      const rankOf = new Map(eligible.map((i, r) => [i, r]));
      const wide = state.expanded === "rank";
      const ncol = wide && W > 620 ? 2 : 1;
      const colGap = 22;
      const colW = (W - colGap * (ncol - 1)) / ncol;
      const ih = H - M.top - M.bottom, iw = colW - M.left - M.right;
      const perCol = Math.max(5, Math.min(20, Math.floor(ih / 15)));
      const slots = perCol * ncol;
      const notRanked = fs.filter((i) => !rankOf.has(i));
      let nTop = Math.max(0, Math.min(eligible.length, slots - notRanked.length));
      let extras = [];
      for (;;) {
        extras = fs.filter((i) => rankOf.has(i) && rankOf.get(i) >= nTop).sort((a, b) => rankOf.get(a) - rankOf.get(b));
        if (nTop + extras.length + notRanked.length <= slots || nTop <= 3) break;
        nTop--;
      }
      const items = [
        ...eligible.slice(0, nTop).map((i, r) => ({ key: i, i, r: r + 1 })),
        ...extras.map((i) => ({ key: i, i, r: rankOf.get(i) + 1, extra: true })),
        ...notRanked.map((i) => ({ key: `n${i}`, i, note: true })),
      ];
      const per = Math.max(1, Math.ceil(items.length / ncol));
      items.forEach((d, k) => { d.col = Math.floor(k / per); d.row = k % per; });
      const band = d3.scaleBand().domain(d3.range(per)).range([0, Math.min(ih, per * 19)]).paddingInner(0.28).paddingOuter(0.1);
      const xmax = d3.max(items.filter((d) => !d.note), (d) => s[d.i].hi) || 1;
      const x = d3.scaleLinear().domain([0, xmax]).nice().range([0, iw]);
      const colX = (c) => c * (colW + colGap) + M.left;
      const ticks = Math.max(3, Math.floor(iw / 70));

      g.attr("transform", `translate(0,${M.top})`);
      const axisY = band.range()[1] + 4;
      gAxes.selectAll("g.axis").data(d3.range(ncol)).join("g").attr("class", "axis")
        .attr("transform", (c) => `translate(${colX(c)},${axisY})`)
        .each(function () {
          d3.select(this).call(d3.axisBottom(x).ticks(ticks).tickSize(0).tickPadding(5)).call((a) => a.select(".domain").remove());
          d3.select(this).selectAll(".axis-title").data([0]).join("text").attr("class", "axis-title").attr("x", iw / 2).attr("y", 27).attr("text-anchor", "middle")
            .text("Rate per 100k in period (bar) and 95% CI (whisker)");
        });
      gGrids.selectAll("g.gridline").data(d3.range(ncol)).join("g").attr("class", "gridline")
        .attr("transform", (c) => `translate(${colX(c)},0)`)
        .each(function () { d3.select(this).call(d3.axisBottom(x).ticks(ticks).tickSize(band.range()[1]).tickFormat("")).call((a) => a.select(".domain").remove()); });

      const bh = band.bandwidth();
      const rowSel = gRows.selectAll("g.row").data(items, (d) => d.key).join((e) => {
        const gg = e.append("g").attr("class", "row");
        gg.append("rect").attr("class", "row-bg");
        gg.append("text").attr("class", "name").attr("text-anchor", "end");
        gg.append("rect").attr("class", "bar");
        gg.append("line").attr("class", "ci");
        gg.append("line").attr("class", "ci cap0");
        gg.append("line").attr("class", "ci cap1");
        gg.append("text").attr("class", "value");
        return gg;
      });
      rowSel.attr("transform", (d) => `translate(${colX(d.col)},${band(d.row)})`).classed("selected", (d) => d.i === sel || compareColor(d.i) !== null)
        .classed("note-row", (d) => !!d.note)
        .on("pointerenter", (ev, d) => showTip(cantonTipHTML(d.i), ev))
        .on("pointermove", (ev) => moveTip(ev))
        .on("pointerleave", hideTip)
        .on("click", (ev, d) => { select(d.i, { shift: ev.shiftKey }); showTip(cantonTipHTML(d.i), ev); });
      const rowTop = -band.step() * band.paddingInner() / 2;
      // compared cantons carry their comparison colour as a tab at the left of the row
      rowSel.selectAll("rect.cmp-tab").data((d) => (compareColor(d.i) ? [d] : [])).join("rect").attr("class", "cmp-tab")
        .attr("x", -M.left + 2).attr("y", rowTop).attr("width", 4).attr("height", band.step()).attr("rx", 2)
        .attr("fill", (d) => compareColor(d.i));
      rowSel.select(".row-bg").attr("x", -M.left + 2).attr("y", rowTop).attr("width", colW - 4).attr("height", band.step()).attr("rx", 4);
      rowSel.select(".name").attr("x", -8).attr("y", bh / 2 + 4)
        .text((d) => {
          const nm = C[d.i].name;
          const t = nm.length > (wide ? 13 : 15) ? nm.slice(0, wide ? 12 : 14) + "…" : nm;
          return d.note ? t : d.extra || wide ? `${d.r}. ${t}` : t;
        });
      const ranked = (d) => !d.note;
      rowSel.select(".bar").style("display", (d) => (ranked(d) ? null : "none")).attr("x", 0).attr("y", 0).attr("height", bh).attr("rx", 2)
        .attr("width", (d) => Math.max(1, x(s[d.i].rate)))
        .attr("fill", (d) => GROUP_COLORS[C[d.i].group])
        .attr("stroke", (d) => compareColor(d.i) || (d.i === sel ? "#111" : "none")).attr("stroke-width", 1.8);
      const cy = bh / 2;
      rowSel.select(".ci").style("display", (d) => (ranked(d) ? null : "none")).attr("x1", (d) => x(s[d.i].lo)).attr("x2", (d) => x(s[d.i].hi)).attr("y1", cy).attr("y2", cy);
      rowSel.select(".cap0").style("display", (d) => (ranked(d) ? null : "none")).attr("x1", (d) => x(s[d.i].lo)).attr("x2", (d) => x(s[d.i].lo)).attr("y1", cy - 3).attr("y2", cy + 3);
      rowSel.select(".cap1").style("display", (d) => (ranked(d) ? null : "none")).attr("x1", (d) => x(s[d.i].hi)).attr("x2", (d) => x(s[d.i].hi)).attr("y1", cy - 3).attr("y2", cy + 3);
      // A focused canton below the threshold is listed but not ranked, saying why
      rowSel.select(".value").attr("x", (d) => (ranked(d) ? x(s[d.i].hi) + 4 : 0)).attr("y", cy + 3.5)
        .text((d) => (ranked(d) ? fmtRate(s[d.i].rate)
          : `${victimsTxt(s[d.i].v)} (< ${SMALL_N}) · not ranked · rate ${fmtRate(s[d.i].rate)}`));

      // Separator before the focused cantons that are out of the top
      const firstOut = items.find((d) => d.extra || d.note);
      gRows.selectAll("line.sep").data(firstOut && firstOut.row > 0 ? [firstOut] : []).join("line").attr("class", "sep")
        .attr("x1", (d) => colX(d.col) - M.left + 6).attr("x2", (d) => colX(d.col) + iw + M.right - 6)
        .attr("y1", (d) => band(d.row) + rowTop).attr("y2", (d) => band(d.row) + rowTop);

      d3.select("#v2-sub").text(state.compareMode
        ? `Click rows (or cantons on the map) to add them to the comparison · up to ${MAX_COMPARE}${state.compare.length ? " · compared cantons are outlined in their colour" : ""}`
        : `Top ${nTop} of ${eligible.length} cantons with ≥ ${SMALL_N} victims · bar = rate, whisker = 95% CI · colour = trajectory group`);
    }

    function compareRows() {
      const { m0, m1 } = state;
      const L = m1 - m0 + 1;
      return state.compare.map((d) => {
        const st = period.stats[d.i];
        const prev = m0 - L >= 0 ? cantonStat(d.i, m0 - L, m0 - 1) : null;
        return { ...d, st, prev, change: prev && prev.rate > 0 ? st.rate / prev.rate - 1 : null };
      }).sort((a, b) => b.st.rate - a.st.rate);
    }

    /** Forest plot of the compared cantons: rate and 95% CI on a shared axis, national rate as reference. */
    function drawCompare() {
      const s = period.stats, nat = period.nat;
      const { m0, m1 } = state;
      const L = m1 - m0 + 1;
      const hasPrev = m0 - L >= 0;
      const rows = compareRows();
      const natPrev = hasPrev ? nationalStat(m0 - L, m0 - 1) : null;
      const all = [...rows, { i: null, color: NAT_COLOR, st: nat, change: natPrev && natPrev.rate > 0 ? nat.rate / natPrev.rate - 1 : null }];

      const CM = { top: 20, right: 96, bottom: 18, left: 120 };
      const iw = Math.max(60, W - CM.left - CM.right);
      const rowH = Math.max(17, Math.min(44, (H - CM.top - CM.bottom) / all.length));
      const x = d3.scaleLinear().domain([0, d3.max(all, (d) => d.st.hi) * 1.04 || 1]).nice().range([0, iw]);
      gCmp.attr("transform", `translate(${CM.left},${CM.top})`);
      const bodyH = rowH * all.length;

      // axis below the rows + light grid
      const ticks = Math.max(2, Math.floor(iw / 60));
      gCmp.selectAll("g.axis").data([0]).join("g").attr("class", "axis").attr("transform", `translate(0,${bodyH})`)
        .call(d3.axisBottom(x).ticks(ticks).tickSize(0).tickPadding(4)).call((a) => a.select(".domain").remove());
      gCmp.selectAll("g.gridline").data([0]).join("g").attr("class", "gridline")
        .call(d3.axisBottom(x).ticks(ticks).tickSize(bodyH).tickFormat("")).call((a) => a.select(".domain").remove()).lower();
      gCmp.selectAll("text.col-head").data([
        { x: -CM.left + 8, a: "start", t: "Canton" },
        { x: 0, a: "start", t: "95% CI" },
        { x: iw + CM.right - 8, a: "end", t: hasPrev ? "Rate · ×nat · Δ" : "Rate · ×nat" },
      ]).join("text").attr("class", "col-head").attr("x", (d) => d.x).attr("y", -7).attr("text-anchor", (d) => d.a).text((d) => d.t);

      // national reference line through every row
      gCmp.selectAll("line.nat-ref").data([nat.rate]).join("line").attr("class", "nat-ref")
        .attr("x1", (v) => x(v)).attr("x2", (v) => x(v)).attr("y1", 0).attr("y2", bodyH);

      const row = gCmp.selectAll("g.crow").data(all, (d) => (d.i === null ? "nat" : d.i)).join((e) => {
        const r = e.append("g").attr("class", "crow");
        r.append("rect").attr("class", "row-bg");
        r.append("circle").attr("class", "swatch");
        r.append("text").attr("class", "name");
        r.append("text").attr("class", "sub");
        r.append("line").attr("class", "ci");
        r.append("line").attr("class", "ci cap0");
        r.append("line").attr("class", "ci cap1");
        r.append("circle").attr("class", "dot");
        r.append("text").attr("class", "rate");
        r.append("text").attr("class", "meta");
        r.append("text").attr("class", "remove").text("×");
        return r;
      }).attr("transform", (d, k) => `translate(0,${k * rowH})`).classed("national", (d) => d.i === null);

      const cy = rowH / 2;
      const two = rowH >= 32; // room for a second text line
      row.select(".row-bg").attr("x", -CM.left + 2).attr("width", W - 4).attr("height", rowH - 2).attr("y", 1).attr("rx", 5);
      row.select(".swatch").attr("cx", -CM.left + 12).attr("cy", two ? cy - 6 : cy).attr("r", 4.5).attr("fill", (d) => d.color);
      row.select(".name").attr("x", -CM.left + 22).attr("y", two ? cy - 2 : cy + 4)
        .text((d) => { const n = d.i === null ? "National" : C[d.i].name; return n.length > 15 ? n.slice(0, 14) + "…" : n; });
      row.select(".sub").attr("x", -CM.left + 22).attr("y", cy + 11).style("display", two ? null : "none")
        .text((d) => (d.i === null ? `${victimsTxt(d.st.v)} · dashed line` : `${C[d.i].provName} · ${victimsTxt(d.st.v)}`));
      row.select(".ci").attr("x1", (d) => x(d.st.lo)).attr("x2", (d) => x(d.st.hi)).attr("y1", cy).attr("y2", cy).style("stroke", (d) => d.color);
      row.select(".cap0").attr("x1", (d) => x(d.st.lo)).attr("x2", (d) => x(d.st.lo)).attr("y1", cy - 4).attr("y2", cy + 4).style("stroke", (d) => d.color);
      row.select(".cap1").attr("x1", (d) => x(d.st.hi)).attr("x2", (d) => x(d.st.hi)).attr("y1", cy - 4).attr("y2", cy + 4).style("stroke", (d) => d.color);
      // hollow dot = fewer than SMALL_N victims (unreliable rate)
      row.select(".dot").attr("cx", (d) => x(d.st.rate)).attr("cy", cy).attr("r", (d) => (d.i === null ? 4 : 5.5))
        .attr("fill", (d) => (d.st.v < SMALL_N ? "#fff" : d.color)).attr("stroke", (d) => (d.st.v < SMALL_N ? d.color : "#fff"))
        .attr("stroke-width", (d) => (d.st.v < SMALL_N ? 2 : 1.5));
      const right = iw + CM.right - 8;
      const pct = (c) => (c === null ? "" : `${c >= 0 ? "▲" : "▼"} ${d3.format(".0%")(Math.abs(c))}`);
      row.select(".rate").attr("x", right - 14).attr("y", two ? cy - 2 : cy + 4).attr("text-anchor", "end").text((d) => fmtRate(d.st.rate));
      row.select(".meta").attr("x", right - 14).attr("y", cy + 11).attr("text-anchor", "end").style("display", two ? null : "none")
        .text((d) => [d.i === null ? "1.0×" : nat.rate > 0 ? `${d3.format(".1f")(d.st.rate / nat.rate)}×` : "–", pct(d.change)].filter(Boolean).join(" · "));
      row.select(".remove").attr("x", right + 2).attr("y", cy + 4).attr("text-anchor", "end").style("display", (d) => (d.i === null ? "none" : null))
        .on("click", (ev, d) => { ev.stopPropagation(); hideTip(); toggleCompare(d.i); });

      row.on("pointerenter pointermove", (ev, d) => showTip(compareTipHTML(d, hasPrev ? [m0 - L, m0 - 1] : null), ev)).on("pointerleave", hideTip);

    }

    function compareTipHTML(d, prevWin) {
      const nat = period.nat;
      const name = d.i === null ? "National" : C[d.i].name;
      const st = d.st;
      return `<h4><span class="sw" style="background:${d.color}"></span>${esc(name)}</h4>
        <div class="tt-sub">${d.i === null ? "Ecuador" : esc(C[d.i].provName)} · ${mLabel(state.m0)} – ${mLabel(state.m1)}</div>
        <table>
          <tr><td>Victims</td><td>${fmt0(st.v)}</td></tr>
          <tr><td>Rate per 100k</td><td>${fmtRate(st.rate)}</td></tr>
          <tr><td>95% CI</td><td>${fmtRate(st.lo)} – ${fmtRate(st.hi)}</td></tr>
          ${d.i === null ? "" : `<tr><td>vs national</td><td>${nat.rate > 0 ? d3.format(".1f")(st.rate / nat.rate) + "×" : "–"}</td></tr>`}
          ${d.i === null ? "" : `<tr><td>Avg. population</td><td>${fmt0(avgPop(st, state.m0, state.m1))}</td></tr>`}
          ${prevWin ? `<tr><td>Change vs ${mLabel(prevWin[0])} – ${mLabel(prevWin[1])}</td><td>${d.change === null ? "–" : d3.format("+.0%")(d.change)}</td></tr>` : ""}
          ${d.i === null ? "" : `<tr><td>Trajectory group</td><td><span class="sw" style="background:${GROUP_COLORS[C[d.i].group]}"></span>${D.groups[C[d.i].group]}</td></tr>`}
        </table>
        ${d.i !== null && st.v < SMALL_N ? `<div class="warn">⚠ Fewer than ${SMALL_N} victims: rate is unreliable (wide interval).</div>` : ""}
        ${d.i !== null ? `<div class="hint">× removes it from the comparison</div>` : ""}`;
    }

    /** One plain-language sentence on whether the gap between compared cantons is statistically clear. */
    function compareInsight(rows, nat) {
      const nm = (d) => `<b style="color:${d.color}">${esc(C[d.i].name)}</b>`;
      if (rows.length === 1) {
        const d = rows[0], st = d.st;
        const where = st.lo > nat.rate ? "entirely above" : st.hi < nat.rate ? "entirely below" : "overlapping";
        return `${nm(d)} ${d3.format(".1f")(nat.rate > 0 ? st.rate / nat.rate : 0)}× national · 95% interval ${where} the national rate`;
      }
      const a = rows[0], b = rows[rows.length - 1];
      if (b.st.rate === 0) return `${nm(a)} has the highest rate; ${nm(b)} recorded no victims in the period.`;
      const clear = a.st.lo > b.st.hi;
      return `${nm(a)} ${d3.format(".1f")(a.st.rate / b.st.rate)}× ${nm(b)} · ${clear
        ? "95% intervals don't overlap: the gap is statistically clear"
        : "95% intervals overlap: the gap could be chance"}`;
    }
    return { layout, draw };
  })();

  // ======================================================================
  // V4 · PROFILE (small multiples)
  // ======================================================================
  const profile = (() => {
    const svg = d3.select("#profile");
    const g = svg.append("g");
    const gBig = svg.append("g").attr("class", "big");
    const dims = D.profile.dims;
    const rows = D.profile.rows;
    let W = 0, H = 0;

    function compute() {
      const nat = dims.map((d) => new Float64Array(d.cats.length));
      const sel = dims.map((d) => new Float64Array(d.cats.length));
      const { m0, m1, selected } = state;
      // one profile per compared canton (slot k in the comparison order)
      const slot = new Map(state.compareMode ? state.compare.map((d, k) => [d.i, k]) : []);
      const cmp = state.compare.map(() => dims.map((d) => new Float64Array(d.cats.length)));
      for (let r = 0; r < rows.length; r += 5) {
        const m = rows[r + 1];
        if (m < m0 || m > m1) continue;
        const di = rows[r + 2], ci = rows[r + 3], n = rows[r + 4];
        nat[di][ci] += n;
        if (rows[r] === selected) sel[di][ci] += n;
        const k = slot.get(rows[r]);
        if (k !== undefined) cmp[k][di][ci] += n;
      }
      return { nat, sel, cmp };
    }

    function layout() {
      const box = svg.node().getBoundingClientRect();
      W = box.width; H = box.height;
      draw();
    }

    /** Shorten an SVG text with an ellipsis until it fits in `maxW` pixels (the full name stays in the tooltip). */
    function fitText(node, full, maxW) {
      if (node.getComputedTextLength() <= maxW) return;
      let t = full;
      while (t.length > 3 && node.getComputedTextLength() > maxW) { t = t.slice(0, -1); node.textContent = t.trimEnd() + "…"; }
    }

    /** Tooltip for one category: national share and that of each canton in focus. */
    function tipHTML(dim, k, j, nat, subjects) {
      const N = d3.sum(nat[k]) || 1;
      return `<h4>${esc(dim.title)}: ${esc(dim.cats[j])}</h4><div class="tt-sub">${mLabel(state.m0)} – ${mLabel(state.m1)}</div>
        <table><tr><td><span class="sw" style="background:var(--nat-bar)"></span>National</td><td>${fmtPct(nat[k][j] / N)} (${fmt0(nat[k][j])})</td></tr>
        ${subjects.map((sb) => {
          const n = d3.sum(sb.counts[k]);
          return `<tr><td><span class="sw" style="background:${sb.color}"></span>${esc(sb.name)}</td><td>${n ? `${fmtPct(sb.counts[k][j] / n)} (${fmt0(sb.counts[k][j])})` : "no victims"}</td></tr>`;
        }).join("")}</table>`;
    }

    function draw() {
      if (!W || !H) return;
      const { nat, sel, cmp } = compute();
      const expanded = state.expanded === "profile";
      const hasSel = state.selected !== null;
      const cmpList = state.compareMode ? state.compare : [];
      const hasCmp = cmpList.length > 0;
      // cantons drawn next to the national profile: the compared ones, or the selected one
      const subjects = hasCmp ? cmpList.map((c, k) => ({ key: `c${c.i}`, name: C[c.i].name, color: c.color, counts: cmp[k] }))
        : hasSel ? [{ key: "sel", name: C[state.selected].name, color: "#111", counts: sel }] : [];
      d3.select("#v4-sub").html((hasCmp
        ? `<span class="key key-nat"></span>National · ${cmpList.map((d) => `<span class="key-dot" style="background:${d.color}"></span>${esc(C[d.i].name)}`).join(" ")} · share of victims`
        : `<span class="key key-nat"></span>National <span class="key key-sel"></span>${hasSel ? esc(C[state.selected].name) : "Selected canton"} · share of victims`)
);
      // Expanded, the enlarged chart carries its own legend (with counts): the subtitle would only repeat it
      d3.select("#v4-sub").style("display", expanded ? "none" : null);
      ({ width: W, height: H } = svg.node().getBoundingClientRect()); // the legend line may wrap

      // Expanded: the enlarged chart on the left, the four small charts on the right
      const bigW = expanded ? Math.round(W * 0.58) : 0;
      const sx0 = bigW, sW = W - bigW;
      const cols = 2, padX = 14, padTop = 2, gapY = 8;
      const cw = (sW - padX * (cols + 1)) / cols;
      // rows of the 2x2 grid share height in proportion to their number of categories
      const gridRows = [[0, 1], [2, 3]];
      const rowCats = gridRows.map((r) => d3.max(r, (k) => dims[k].cats.length));
      const titleH = 15, axisH = 16;
      const avail = H - padTop - gapY - 2 * (titleH + axisH) - 4;
      const step = Math.min(17, avail / d3.sum(rowCats));
      const labelW = Math.min(118, cw * 0.46);
      const x = d3.scaleLinear().domain([0, 1]).range([0, cw - labelW - 8]);
      const ticks = cw - labelW - 8 < 170 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];

      let yOff = padTop;
      const panels = [];
      gridRows.forEach((r, ri) => {
        r.forEach((k, ci) => panels.push({ k, x: sx0 + padX + ci * (cw + padX), y: yOff, h: titleH + rowCats[ri] * step + axisH }));
        yOff += titleH + rowCats[ri] * step + axisH + gapY;
      });

      const pg = g.selectAll("g.dim").data(panels, (p) => p.k).join((e) => {
        const gg = e.append("g").attr("class", "dim");
        gg.append("rect").attr("class", "dim-frame");
        gg.append("text").attr("class", "dim-title");
        gg.append("g").attr("class", "axis");
        gg.append("g").attr("class", "gridline");
        gg.append("g").attr("class", "bars");
        return gg;
      }).attr("transform", (p) => `translate(${p.x},${p.y})`)
        .classed("clickable", expanded)
        .classed("active", (p) => expanded && p.k === state.profileFocus)
        .on("click", (ev, p) => {
          if (state.expanded !== "profile" || p.k === state.profileFocus) return;
          state.profileFocus = p.k;
          hideTip();
          draw();
        });
      pg.select(".dim-frame").attr("x", -8).attr("y", -2).attr("width", cw + 14).attr("height", (p) => p.h + 2).attr("rx", 6);

      pg.each(function (p) {
        const gg = d3.select(this);
        const dim = dims[p.k];
        const nTot = d3.sum(nat[p.k]) || 1, sTot = d3.sum(sel[p.k]) || 0;
        gg.select(".dim-title").attr("y", 11).text(dim.title);
        const by = titleH, bh = dim.cats.length * step;
        const inner = gg.select(".bars").attr("transform", `translate(${labelW},${by})`);
        gg.select(".gridline").attr("transform", `translate(${labelW},${by})`)
          .call(d3.axisBottom(x).tickValues(ticks).tickSize(bh).tickFormat("")).call((a) => a.select(".domain").remove());
        gg.select(".axis").attr("transform", `translate(${labelW},${by + bh + 2})`)
          .call(d3.axisBottom(x).tickValues(ticks).tickFormat(d3.format(".0%")).tickSize(0).tickPadding(3))
          .call((a) => a.select(".domain").remove());
        const data = dim.cats.map((c, j) => ({ c, j, n: nat[p.k][j], s: sel[p.k][j], ns: nat[p.k][j] / nTot, ss: sTot ? sel[p.k][j] / sTot : 0 }));
        const row = inner.selectAll("g.r").data(data, (d) => d.c).join((e) => {
          const r = e.append("g").attr("class", "r");
          r.append("rect").attr("class", "hit");
          r.append("text").attr("class", "cat").attr("text-anchor", "end");
          r.append("rect").attr("class", "bar-nat");
          r.append("rect").attr("class", "bar-sel");
          r.append("g").attr("class", "cmp-dots");
          return r;
        }).attr("transform", (d) => `translate(0,${d.j * step})`);
        const hb = Math.max(4, step * 0.72);
        row.select(".hit").attr("x", -labelW).attr("width", labelW + x(1)).attr("height", step);
        // long category names are shortened to the label column, so they never run into the neighbouring chart
        row.select(".cat").attr("x", -6).attr("y", step / 2 + 3.5).text((d) => d.c).each(function (d) { fitText(this, d.c, labelW - 8); });
        row.select(".bar-nat").attr("y", (step - hb) / 2).attr("height", hb).attr("rx", 1.5).attr("width", (d) => x(d.ns));
        row.select(".bar-sel").attr("y", step / 2 - Math.max(1.5, hb * 0.2)).attr("height", Math.max(3, hb * 0.4)).attr("rx", 1)
          .attr("width", (d) => (hasSel && !hasCmp ? x(d.ss) : 0));
        // Comparison: one dot per compared canton on the national bar (dodged a little when they coincide)
        const cTot = cmp.map((c) => d3.sum(c[p.k]));
        const share = (k, j) => (cTot[k] ? cmp[k][p.k][j] / cTot[k] : null);
        const dodge = Math.min(2.2, (step - 6) / Math.max(1, cmpList.length));
        row.select(".cmp-dots").selectAll("circle").data((d) => cmpList.map((c, k) => ({ c, k, v: share(k, d.j) })).filter((e) => e.v !== null), (e) => e.c.i)
          .join("circle").attr("r", Math.max(2.6, Math.min(4, step * 0.24)))
          .attr("cx", (e) => x(e.v)).attr("cy", (e) => step / 2 + (e.k - (cmpList.length - 1) / 2) * dodge)
          .attr("fill", (e) => e.c.color);
        row.on("pointerenter pointermove", (ev, d) => showTip(tipHTML(dim, p.k, d.j, nat, subjects)
          + (expanded && p.k !== state.profileFocus ? `<div class="hint">Click to enlarge ${esc(dim.title.toLowerCase())}</div>` : ""), ev))
          .on("pointerleave", hideTip);
      });

      gBig.selectAll("*").remove();
      if (expanded) drawBig(bigW, nat, subjects);
    }

    /** The enlarged chart: one bar per series (national + cantons in focus) and category, values written out. */
    function drawBig(bigW, nat, subjects) {
      const k = state.profileFocus, dim = dims[k];
      const series = [{ key: "nat", name: "National", color: null, counts: nat }, ...subjects]
        .map((sb) => ({ ...sb, n: d3.sum(sb.counts[k]) }));
      const P = { l: 16, r: 16, t: 50, b: 26 };
      const labelW = Math.min(150, bigW * 0.28), valueW = 74;
      const plotW = Math.max(60, bigW - P.l - labelW - valueW - P.r);
      const ncat = dim.cats.length;
      const rowH = (H - P.t - P.b) / ncat;
      const shown = series.filter((sb) => sb.n > 0);
      const barH = Math.max(3, Math.min(18, (rowH * 0.9) / shown.length));
      const maxShare = d3.max(shown, (sb) => d3.max(sb.counts[k], (v) => v / sb.n)) || 1;
      const x = d3.scaleLinear().domain([0, Math.min(1, maxShare * 1.05)]).nice().range([0, plotW]);
      const ox = P.l + labelW;

      gBig.append("rect").attr("class", "big-bg").attr("x", 4).attr("y", 0).attr("width", bigW - 10).attr("height", H - 2).attr("rx", 8);
      const title = gBig.append("text").attr("class", "big-title").attr("x", P.l).attr("y", 18).text(dim.title);
      gBig.append("text").attr("class", "big-sub").attr("x", P.l + title.node().getComputedTextLength() + 10).attr("y", 18)
        .text(`share of victims · ${mLabel(state.m0)} – ${mLabel(state.m1)}`);
      // legend on its own line: series name and its number of victims
      const leg = gBig.append("g").attr("class", "big-legend").attr("transform", `translate(${P.l},36)`);
      let lx = 0;
      series.forEach((sb) => {
        const it = leg.append("g").attr("transform", `translate(${lx},0)`);
        it.append("rect").attr("y", -8).attr("width", 10).attr("height", 10).attr("rx", 2)
          .attr("class", sb.key === "nat" ? "bar-nat" : null).attr("fill", sb.color);
        const t = it.append("text").attr("x", 14).text(`${sb.name.length > 14 ? sb.name.slice(0, 13) + "…" : sb.name} (${fmt0(sb.n)})`);
        lx += 14 + t.node().getComputedTextLength() + 12;
      });
      if (lx > bigW - P.l - P.r) leg.attr("transform", `translate(${P.l},36) scale(${(bigW - P.l - P.r) / lx})`);

      const plot = gBig.append("g").attr("transform", `translate(${ox},${P.t})`);
      const ticks = Math.max(3, Math.floor(plotW / 80));
      plot.append("g").attr("class", "gridline").call(d3.axisBottom(x).ticks(ticks).tickSize(ncat * rowH).tickFormat("")).call((a) => a.select(".domain").remove());
      plot.append("g").attr("class", "axis").attr("transform", `translate(0,${ncat * rowH + 3})`)
        .call(d3.axisBottom(x).ticks(ticks).tickFormat(d3.format(".0%")).tickSize(0).tickPadding(4)).call((a) => a.select(".domain").remove());

      const rows = plot.selectAll("g.big-row").data(dim.cats.map((c, j) => ({ c, j }))).join("g").attr("class", "big-row")
        .attr("transform", (d) => `translate(0,${d.j * rowH})`);
      rows.append("rect").attr("class", "hit").attr("x", -labelW).attr("width", labelW + plotW + valueW).attr("height", rowH);
      rows.append("text").attr("class", "big-cat").attr("x", -10).attr("y", rowH / 2 + 4).attr("text-anchor", "end").text((d) => d.c);
      const top = (rowH - barH * shown.length) / 2;
      rows.each(function (d) {
        const r = d3.select(this);
        shown.forEach((sb, si) => {
          const v = sb.counts[k][d.j] / sb.n;
          const y0 = top + si * barH;
          r.append("rect").attr("class", sb.key === "nat" ? "bar-nat" : "big-bar").attr("x", 0).attr("y", y0 + 0.5)
            .attr("height", Math.max(2, barH - 1.5)).attr("width", Math.max(v > 0 ? 1.5 : 0, x(Math.min(v, x.domain()[1]))))
            .attr("rx", 1.5).attr("fill", sb.color);
          if (barH >= 6) {
            r.append("text").attr("class", "big-val").attr("x", x(Math.min(v, x.domain()[1])) + 4).attr("y", y0 + barH / 2 + Math.min(3.5, barH / 2.6))
              .style("font-size", `${Math.max(8, Math.min(10.5, barH * 0.95))}px`)
              .text(`${fmtPct(v)}${barH >= 12 ? ` (${fmt0(sb.counts[k][d.j])})` : ""}`);
          }
        });
      });
      rows.on("pointerenter pointermove", (ev, d) => showTip(tipHTML(dim, k, d.j, nat, subjects), ev)).on("pointerleave", hideTip);
    }
    return { layout, draw };
  })();

  // ======================================================================
  // Header: KPIs, presets, search
  // ======================================================================
  function renderKPIs() {
    const n = state.m1 - state.m0 + 1;
    const prelim = state.m1 >= PRELIM;
    d3.select("#kpi-period").text(`${mLabel(state.m0)} – ${mLabel(state.m1)}`);
    d3.select("#kpi-period-note").text(`${n} month${n > 1 ? "s" : ""}${prelim ? " · includes preliminary data" : ""}`);
    const nat = period.nat;
    d3.select("#kpi-nat").text(fmtRate(nat.rate));
    d3.select("#kpi-nat-note").text(victimsTxt(nat.v));
    const box = d3.select("#kpi-sel").classed("active", state.selected !== null || state.compare.length > 0);
    d3.select("#kpi-sel-label").text(state.compareMode ? "Comparing" : "Selected canton");
    d3.select("#compare-toggle").attr("aria-pressed", String(state.compareMode));
    if (state.compareMode) {
      const n = state.compare.length;
      d3.select("#kpi-sel-value").html(n
        ? state.compare.map((d) => `<span class="kpi-dot" style="background:${d.color}"></span>`).join("") + ` ${n} canton${n > 1 ? "s" : ""}<small> of ${MAX_COMPARE}</small>`
        : "No cantons yet");
      d3.select("#kpi-sel-note").text(compareMsg || (n ? state.compare.map((d) => C[d.i].name).join(", ") : "Click cantons on the map, ranking or search"));
      box.attr("title", "Click a compared canton again to remove it · Esc clears");
      d3.select("#clear-selection").property("disabled", n === 0);
      return;
    }
    if (state.selected === null) {
      d3.select("#kpi-sel-value").text("None");
      d3.select("#kpi-sel-note").text("Click a canton on the map or in the ranking");
    } else {
      const c = C[state.selected], s = period.stats[state.selected];
      const ratio = nat.rate > 0 ? s.rate / nat.rate : 0;
      d3.select("#kpi-sel-value").html(`${esc(c.name)} · ${fmtRate(s.rate)}<small> per 100k</small>`);
      d3.select("#kpi-sel-note").text(`${c.provName} · ${victimsTxt(s.v)} · ${d3.format(".1f")(ratio)}× national${s.v < SMALL_N ? " · unreliable" : ""}`);
    }
    box.attr("title", state.selected === null ? "" : "Press Esc to clear");
    d3.select("#clear-selection").property("disabled", state.selected === null);
  }

  const PRESETS = [
    { label: "2014–19", m0: 0, m1: (2020 - FY) * 12 - 1 },
    { label: "2020–22", m0: (2020 - FY) * 12, m1: (2023 - FY) * 12 - 1 },
    { label: "2023–25", m0: (2023 - FY) * 12, m1: (2026 - FY) * 12 - 1 },
    { label: "2026*", m0: PRELIM, m1: NM - 1 },
    { label: "All", m0: 0, m1: NM - 1 },
  ].filter((p) => p.m0 < NM);
  d3.select("#presets").selectAll("button").data(PRESETS).join("button").attr("type", "button")
    .text((p) => p.label)
    .attr("title", (p) => `${mLabel(p.m0)} – ${mLabel(Math.min(p.m1, NM - 1))}`)
    .on("click", (ev, p) => setPeriod(p.m0, Math.min(p.m1, NM - 1), "preset"));
  function renderPresets() {
    d3.select("#presets").selectAll("button").attr("aria-pressed", (p) => String(p.m0 === state.m0 && Math.min(p.m1, NM - 1) === state.m1));
  }

  // Search
  const opts = C.map((c, i) => ({ i, label: `${c.name} (${c.provName})` })).sort((a, b) => a.label.localeCompare(b.label, "es"));
  d3.select("#canton-list").selectAll("option").data(opts).join("option").attr("value", (d) => d.label);
  const searchEl = document.getElementById("canton-search");
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  function trySearch(commit) {
    const q = norm(searchEl.value);
    if (!q) return;
    let hit = opts.find((o) => norm(o.label) === q) || opts.find((o) => norm(C[o.i].name) === q);
    if (!hit && commit) hit = opts.find((o) => norm(o.label).startsWith(q)) || opts.find((o) => norm(o.label).includes(q));
    if (hit) { select(hit.i, { force: true }); searchEl.value = ""; searchEl.blur(); }
  }
  searchEl.addEventListener("input", () => trySearch(false));
  searchEl.addEventListener("keydown", (e) => { if (e.key === "Enter") trySearch(true); });
  document.getElementById("clear-selection").addEventListener("click", clearSelection);
  document.getElementById("compare-toggle").addEventListener("click", () => setCompareMode(!state.compareMode));
  d3.selectAll("#rank-tabs button").on("click", function () {
    if (this.disabled) return;
    state.rankTab = this.dataset.tab;
    rank.draw();
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.activeElement !== searchEl) clearSelection(); });

  // Expand V2 or V4 over the whole bottom row
  function setExpanded(which) {
    state.expanded = state.expanded === which ? null : which;
    const grid = document.querySelector(".grid");
    grid.classList.toggle("expand-rank", state.expanded === "rank");
    grid.classList.toggle("expand-profile", state.expanded === "profile");
    d3.selectAll(".btn-expand")
      .attr("aria-pressed", function () { return String(this.dataset.expand === state.expanded); })
      .attr("title", function () { return this.dataset.expand === state.expanded ? "Collapse" : "Expand"; })
      .attr("aria-label", function () { return this.dataset.expand === state.expanded ? "Collapse" : "Expand"; })
      .text(function () { return this.dataset.expand === state.expanded ? "⤡" : "⤢"; });
    hideTip();
    rank.layout();
    profile.layout();
  }
  d3.selectAll(".btn-expand").on("click", function () { setExpanded(this.dataset.expand); });

  // Map mode & density
  d3.selectAll(".seg [data-mode]").on("click", function () {
    state.mapMode = this.dataset.mode;
    d3.selectAll(".seg [data-mode]").attr("aria-checked", function () { return String(this.dataset.mode === state.mapMode); });
    d3.select("#v1-mode-title").text(state.mapMode === "rate" ? "homicide rate in the period" : "trajectory groups, 2014–2025");
    d3.select("#v1-sub").text(state.mapMode === "rate"
      ? `Click a canton to select it · scroll to zoom · faded = fewer than ${SMALL_N} victims (unreliable rate)`
      : `Groups of cantons with similar 2014–2025 trajectories · faded = fewer than ${SMALL_N} victims in 2014–2025`);
    map.update();
  });
  d3.select("#toggle-density").on("change", function () { state.density = this.checked; map.update(); });

  // ---------------------------------------------------------------- render loop
  function renderAll(what, source) {
    renderKPIs();
    renderPresets();
    map.update();
    rank.draw();
    profile.draw();
    if (what === "selection") lines.draw();
    if (what === "period" && source !== "brush") lines.moveBrush();
  }

  function layoutAll() {
    map.layout();
    lines.layout();
    rank.layout();
    profile.layout();
  }

  d3.select("#data-span").text(`${FY}–${D.meta.lastMonth.slice(0, 4)}`);
  d3.select("#footer-note").text(`${fmt0(D.meta.victims)} victims, ${D.meta.firstMonth} to ${D.meta.lastMonth}; ${mLabel(PRELIM)}–${mLabel(NM - 1)} preliminary · rates = victims / person-years`);

  computePeriod();
  renderKPIs();
  renderPresets();
  layoutAll();

  let resizeT = null;
  new ResizeObserver(() => { clearTimeout(resizeT); resizeT = setTimeout(layoutAll, 120); }).observe(document.querySelector(".grid"));
})();
