const qs = (s, root=document) => root.querySelector(s);
const qsa = (s, root=document) => Array.from(root.querySelectorAll(s));
const el = (tag, attrs = {}, children = []) => {
  const d = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'style') Object.assign(d.style, attrs[k]);
    else if (k.startsWith('data-')) d.setAttribute(k, attrs[k]);
    else d[k] = attrs[k];
  }
  children.forEach(c => d.appendChild(c));
  return d;
};


const jsonInput = qs('#jsonInput');
const generateBtn = qs('#generateBtn');
const sampleBtn = qs('#sampleBtn');
const exportBtn = qs('#exportBtn');
const searchInput = qs('#searchInput');
const searchBtn = qs('#searchBtn');
const themeToggle = qs('#themeToggle');
const canvasEl = qs('#canvas');
const nodeLayer = qs('#nodeLayer');
const svg = qs('#connectorSVG');
const debugEl = qs('#debug');

/* ---------------------------
   Configuration variables
   --------------------------- */
const NODE_W = 110;      // node width (px)
const NODE_H = 44;       // node height (px)
const LEVEL_GAP = 100;   // vertical gap between levels
const SIBLING_GAP = 20;  // horizontal gap between siblings base
const CANVAS_WIDTH = 2000, CANVAS_HEIGHT = 2000;

/* ---------------------------
   Internal model structures
   --------------------------- */
/*
 Node model:
 { id, keyLabel, value, type: 'object'|'array'|'primitive', depth, parentId, children:[], x, y }
*/
let model = {
  nodes: [],  // array of node objects
  byId: {},   // map id->node
  rootId: null
};

/* ---------------------------
   Sample JSON (friendly data)
   --------------------------- */
const SAMPLE_JSON = {
  user: {
    id: 1,
    name: "John Doe",
    active: true,
    address: {
      city: "Bengaluru",
      pin: 560001,
      geo: { lat: 12.9716, lng: 77.5946 }
    },
    
  },
};
jsonInput.value = JSON.stringify(SAMPLE_JSON, null, 2);

/* ---------------------------
   ID generator
   --------------------------- */
let _idCounter = 1;
function genId(prefix='n') {
  return prefix + (_idCounter++).toString(36);
}

/* ---------------------------
   Parse & build model
   --------------------------- */
function buildModelFromJson(json) {
  model = { nodes: [], byId: {}, rootId: null };
  _idCounter = 1;

  function addNode(node) {
    model.nodes.push(node);
    model.byId[node.id] = node;
  }

  function nodeType(val) {
    if (val === null) return 'primitive';
    if (Array.isArray(val)) return 'array';
    if (typeof val === 'object') return 'object';
    return 'primitive';
  }

  function walk(value, keyLabel = 'root', depth = 0, parentId = null) {
    const id = genId();
    const type = nodeType(value);
    const node = { id, keyLabel, value: (type === 'primitive' ? value : null), type, depth, parentId, children: [], x: 0, y: 0 };
    addNode(node);
    if (parentId) model.byId[parentId].children.push(id);

    if (type === 'object') {
      const keys = Object.keys(value);
      for (const k of keys) {
        walk(value[k], k, depth + 1, id);
      }
    } else if (type === 'array') {
      for (let i = 0; i < value.length; i++) {
        walk(value[i], String(i), depth + 1, id);
      }
    }
    return id;
  }

  const rootId = walk(json, 'root', 0, null);
  model.rootId = rootId;

  return model;
}


function layoutTree() {
  // compute subtree sizes (# of leaves)
  function computeSubtreeCount(nodeId) {
    const node = model.byId[nodeId];
    if (!node.children || node.children.length === 0) {
      node._leafCount = 1;
      return 1;
    }
    let total = 0;
    for (const childId of node.children) {
      total += computeSubtreeCount(childId);
    }
    node._leafCount = Math.max(total, 1);
    return node._leafCount;
  }
  computeSubtreeCount(model.rootId);

  // assign x positions left-to-right
  let currentX = 40; // starting left margin
  function assignPositions(nodeId, depth) {
    const node = model.byId[nodeId];
    node.depth = depth;
    node.y = 40 + depth * LEVEL_GAP;

    if (!node.children || node.children.length === 0) {
      // leaf: place at currentX
      node.x = currentX;
      currentX += NODE_W + SIBLING_GAP;
    } else {
      // internal: position children first
      const firstChild = node.children[0];
      const lastChild = node.children[node.children.length - 1];
      for (const childId of node.children) {
        assignPositions(childId, depth + 1);
      }
      // center node over children
      const left = model.byId[firstChild].x;
      const right = model.byId[lastChild].x;
      node.x = left + (right - left) / 2;
    }
  }

  assignPositions(model.rootId, 0);

  // after assign, apply small normalization to keep canvas within bounds
  // compute min x
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of model.nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y > maxY) maxY = n.y;
  }
  // shift if minX too close to left
  if (minX < 20) {
    const shift = 20 - minX;
    for (const n of model.nodes) n.x += shift;
  }
  // ensure nodeLayer size large enough
  const requiredWidth = Math.max(maxX + NODE_W + 100, CANVAS_WIDTH);
  const requiredHeight = Math.max(maxY + NODE_H + 200, CANVAS_HEIGHT);

  nodeLayer.style.width = requiredWidth + 'px';
  nodeLayer.style.height = requiredHeight + 'px';
  svg.setAttribute('width', requiredWidth);
  svg.setAttribute('height', requiredHeight);
}

/* ---------------------------
   Render functions
   --------------------------- */
function clearRender() {
  nodeLayer.innerHTML = '';
  svg.innerHTML = '';
}

/* Create DOM node for a model node */
function renderNode(n) {
  const div = document.createElement('div');
  div.className = 'node ' + (n.type === 'object' ? 'obj' : n.type === 'array' ? 'arr' : 'prim');
  div.setAttribute('data-id', n.id);
  div.setAttribute('tabindex', '0');
  const label = (n.keyLabel === 'root') ? 'root' : String(n.keyLabel);
  div.textContent = label;
  div.style.left = (n.x) + 'px';
  div.style.top = (n.y) + 'px';
  // store bounding size later after appended
  return div;
}

/* Draw value node for primitive children (small box below) */
function renderValueNode(n) {
  const div = document.createElement('div');
  div.className = 'node value prim';
  div.setAttribute('data-id', n.id + '-val');
  const valText = n.value === null ? 'null' : String(n.value);
  div.textContent = valText;
  // place below the node later (we compute after layout)
  div.style.left = (n.x) + 'px';
  div.style.top = (n.y + NODE_H + 8) + 'px';
  return div;
}

/* Draw connectors as smooth cubic-bezier (SVG path) */
function renderConnector(parent, child) {
  const startX = parent.x + NODE_W / 2;
  const startY = parent.y + NODE_H;
  const endX = child.x + NODE_W / 2;
  const endY = child.y;
  const midX = (startX + endX) / 2;
  // curve control points for smooth arc
  const cp1x = midX, cp1y = startY + 30;
  const cp2x = midX, cp2y = endY - 30;
  const d = `M ${startX} ${startY} C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${endX} ${endY}`;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('stroke', getComputedStyle(document.documentElement).getPropertyValue('--connector') || '#cbd5e1');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('fill', 'none');
  path.setAttribute('data-from', parent.id);
  path.setAttribute('data-to', child.id);
  svg.appendChild(path);
  return path;
}

/* Full render pass */
function renderAll() {
  clearRender();
  // render connectors first (so they are behind nodes)
  for (const node of model.nodes) {
    if (node.parentId) {
      // connectors will be created through parent's perspective to avoid duplicates
    }
  }
  // create connectors for each parent->child
  for (const parent of model.nodes) {
    for (const childId of parent.children) {
      const child = model.byId[childId];
      renderConnector(parent, child);
    }
  }
  // render nodes after connectors
  for (const n of model.nodes) {
    const dom = renderNode(n);
    nodeLayer.appendChild(dom);
    // if primitive, render value node under it
    if (n.type === 'primitive') {
      const valDom = renderValueNode(n);
      nodeLayer.appendChild(valDom);
    }
  }
  // attach interaction handlers
  attachNodeHandlers();
}

/* ---------------------------
   Interaction handlers (highlight/search)
   --------------------------- */
function attachNodeHandlers() {
  qsa('.node', nodeLayer).forEach(nodeEl => {
    nodeEl.addEventListener('mouseenter', (e) => {
      nodeEl.style.transform = 'translateY(-4px)';
    });
    nodeEl.addEventListener('mouseleave', (e) => {
      nodeEl.style.transform = 'translateY(0)';
    });
    nodeEl.addEventListener('click', (e) => {
      const id = nodeEl.getAttribute('data-id');
      highlightNodeById(id);
    });
    nodeEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const id = nodeEl.getAttribute('data-id');
        highlightNodeById(id);
      }
    });
  });
}

/* Highlight function */
function highlightNodeById(id) {
  // clear previous
  qsa('.node', nodeLayer).forEach(n => n.style.outline = '');
  // find node element
  const target = nodeLayer.querySelector(`[data-id="${id}"]`);
  if (target) {
    target.style.outline = '4px solid rgba(245,34,45,0.9)';
    target.scrollIntoView({ behavior:'smooth', block:'center', inline:'center' });
  }
}

/* ============================
   Search by JSON path
   Accepts:
    - $.user.address.city
    - user.address.city
    - items[0].name
   Returns node if found
   ============================ */
function parsePathToTokens(path) {
  if (!path) return [];
  let s = path.trim();
  if (s.startsWith('$')) s = s.slice(1);
  s = s.replace(/^\./, ''); // remove leading dot
  // convert [index] -> .index
  s = s.replace(/\[(\d+)\]/g, '.$1');
  if (s === '') return [];
  const parts = s.split('.').filter(Boolean);
  return parts;
}
function findNodeByPathTokens(tokens) {
  if (!tokens || tokens.length === 0) return null;
  // build map depth->nodes at that depth
  const depthMap = {};
  for (const n of model.nodes) {
    if (!depthMap[n.depth]) depthMap[n.depth] = [];
    depthMap[n.depth].push(n);
  }
  // start from root (depth 0)
  let currentCandidates = [model.byId[model.rootId]];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let nextCandidates = [];
    for (const cand of currentCandidates) {
      // find children whose keyLabel matches t
      for (const cid of cand.children) {
        const child = model.byId[cid];
        // compare textual representation: child.keyLabel
        if (String(child.keyLabel) === String(t)) {
          nextCandidates.push(child);
        }
      }
    }
    if (nextCandidates.length === 0) return null;
    currentCandidates = nextCandidates;
  }
  return currentCandidates[0] || null;
}

/* Search handler */
function handleSearch() {
  const path = searchInput.value.trim();
  const tokens = parsePathToTokens(path);
  if (tokens.length === 0) { alert('Enter a JSON path (e.g. $.user.address.city)'); return; }
  const found = findNodeByPathTokens(tokens);
  if (found) {
    highlightNodeById(found.id);
  } else {
    alert('No match found');
  }
}
let pan = {x:0,y:0};
let scale = 1;
let isPanning = false;
let lastPan = {x:0,y:0};

function applyTransform() {
  nodeLayer.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${scale})`;
  svg.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${scale})`;
}

/* Mouse wheel zoom centered under mouse */
canvasEl.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const rect = nodeLayer.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const delta = -e.deltaY;
    const zoomFactor = delta > 0 ? 1.08 : 1/1.08;
    const oldScale = scale;
    scale *= zoomFactor;
    // limit
    scale = Math.max(0.2, Math.min(2.5, scale));
    // adjust pan so that the point under cursor remains under cursor after zoom
    pan.x = pan.x - (cx / oldScale) * (scale - oldScale);
    pan.y = pan.y - (cy / oldScale) * (scale - oldScale);
    applyTransform();
  }
}, {passive:false});
canvasEl.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  isPanning = true;
  lastPan.x = e.clientX;
  lastPan.y = e.clientY;
  canvasEl.style.cursor = 'grabbing';
});
window.addEventListener('mousemove', (e) => {
  if (!isPanning) return;
  const dx = e.clientX - lastPan.x;
  const dy = e.clientY - lastPan.y;
  pan.x += dx;
  pan.y += dy;
  lastPan.x = e.clientX;
  lastPan.y = e.clientY;
  applyTransform();
});
window.addEventListener('mouseup', (e) => {
  if (isPanning) {
    isPanning = false;
    canvasEl.style.cursor = 'default';
  }
});
canvasEl.addEventListener('dblclick', (e) => {
  resetView();
});


function fitView() {
  const viewportRect = canvasEl.getBoundingClientRect();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of model.nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x > maxX) maxX = n.x;
    if (n.y > maxY) maxY = n.y;
  }
  if (!isFinite(minX)) { pan={x:0,y:0}; scale=1; applyTransform(); return; }
  const treeW = (maxX - minX) + NODE_W + 200;
  const treeH = (maxY - minY) + NODE_H + 200;
  const scaleX = viewportRect.width / treeW;
  const scaleY = viewportRect.height / treeH;
  scale = Math.max(0.2, Math.min(1.4, Math.min(scaleX, scaleY)));
  // center
  pan.x = (viewportRect.width - (minX + (maxX-minX)/2) * scale) / 2 - minX * scale;
  pan.y = (viewportRect.height - (minY + (maxY-minY)/2) * scale) / 2 - minY * scale;
  applyTransform();
}
function resetView() {
  pan = {x: 0, y: 0};
  scale = 1;
  applyTransform();
}
exportBtn.addEventListener('click', async () => {
  try {
    await exportAsPNG();
  } catch (err) {
    alert('Export failed: ' + err.message);
  }
});

async function exportAsPNG() {
  const rect = nodeLayer.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const svgClone = svg.cloneNode(true);
  svgClone.setAttribute('width', width);
  svgClone.setAttribute('height', height);
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = Math.max(200, Math.min(4000, width));
  tempCanvas.height = Math.max(200, Math.min(4000, height));
  const ctx = tempCanvas.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--card-bg') || '#fff';
  ctx.fillRect(0,0,tempCanvas.width,tempCanvas.height);

  
  const paths = qsa('path', svg);
  ctx.lineWidth = 2;
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--connector') || '#cbd5e1';
  for (const p of paths) {
    const d = p.getAttribute('d');
    const match = d.match(/M\\s*([0-9.+-]+)\\s*,\\s*([0-9.+-]+)\\s*C\\s*([0-9.+-]+)\\s*,\\s*([0-9.+-]+)\\s*([0-9.+-\\s,]+)\\s*([0-9.+-]+)\\s*,\\s*([0-9.+-]+)/);
  }

  alert('Export feature is a best-effort stub in this long sample. For high-fidelity export use html2canvas or implement SVG foreignObject serialization.');
}

/* ---------------------------
   Event wiring
   --------------------------- */
generateBtn.addEventListener('click', () => {
  const txt = jsonInput.value.trim();
  if (!txt) { alert('Paste JSON into the editor'); return; }
  try {
    const parsed = JSON.parse(txt);
    const built = buildModelFromJson(parsed);
    layoutTree();
    renderAll();
    resetView();
    setTimeout(() => fitView(), 120);
  } catch (err) {
    alert('Invalid JSON: ' + err.message);
  }
});

sampleBtn.addEventListener('click', () => {
  jsonInput.value = JSON.stringify(SAMPLE_JSON, null, 2);
  generateBtn.click();
});

searchBtn.addEventListener('click', () => {
  handleSearch();
});

themeToggle.addEventListener('change', () => {
  document.body.classList.toggle('dark');
});

/* Keyboard shortcuts: Ctrl+Enter => Generate, Ctrl+F => Focus search, Ctrl+0 => Reset view */
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    generateBtn.click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchInput.focus();
  } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
    e.preventDefault();
    resetView();
  } else if (e.key === 'Escape') {
    // remove highlights
    qsa('.node', nodeLayer).forEach(n => n.style.outline = '');
  }
});

/* initial auto-generate */
window.addEventListener('load', () => {
  // generate with initial sample
  try {
    const parsed = JSON.parse(jsonInput.value);
    buildModelFromJson(parsed);
    layoutTree();
    renderAll();
    resetView();
    setTimeout(() => fitView(), 50);
  } catch (e) {
    debugEl.style.display = 'block';
    debugEl.textContent = 'Initial parse failed: ' + e.message;
  }
});

/* ---------------------------
   Extra helpful debug functions (exposed for console)
   --------------------------- */
window.__jsonViz = {
  model,
  rebuild: () => {
    try {
      const parsed = JSON.parse(jsonInput.value);
      buildModelFromJson(parsed);
      layoutTree();
      renderAll();
      resetView();
      setTimeout(() => fitView(), 50);
    } catch (e) { console.error(e); }
  },
  fitView,
  resetView,
  highlightById: (id) => highlightNodeById(id)
};

/* End of script */