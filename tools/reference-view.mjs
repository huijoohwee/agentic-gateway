import { mountDataView, mountRecordViewToolbar } from './shared/base.js';

const section = document.querySelector('#gateway-reference-browser');
const interactive = section.querySelector('#reference-interactive');
const fallback = section.querySelector('#reference-fallback');
const toolbar = section.querySelector('#reference-toolbar');
const view = section.querySelector('#reference-view');
const category = section.querySelector('#reference-category');
const search = section.querySelector('#reference-search');
const sharedReference = section.querySelector('#shared-reference');
const sharedReferenceLink = sharedReference.querySelector('a');
const selection = section.querySelector('#reference-selection');
const source = selection.querySelector('a');
const selectedTitle = selection.querySelector('span');
const details = section.querySelector('#reference-details');
const detailBody = details.querySelector('pre');
const guidance = section.querySelector('#reference-guidance');
const purpose = guidance.querySelector('#guidance-summary');
const coverage = guidance.querySelector('#guidance-coverage');
const relations = guidance.querySelector('#guidance-relations');
const sourceLinks = new Map();

const VALID_LAYOUTS = new Set(['table', 'multiDimensional', 'kanban']);
const VALID_ORIENTATIONS = new Set(['rows', 'columns']);
const VALID_CATEGORIES = new Set([...category.options].map(option => option.value));

const columns = [
  { id: 'reference', name: 'Reference' },
  { id: 'kind', name: 'Type', kind: 'select' },
  { id: 'owner', name: 'Owner', kind: 'select' },
  { id: 'summary', name: 'Description' },
];
const [{ entries }, { descriptions, records, dependencies }] = await Promise.all(
  ['index.json', 'browse.json'].map(async name => {
    const response = await fetch(new URL('./references/' + name, import.meta.url));
    if (!response.ok) throw new Error('Could not load Gateway references: ' + name);
    return response.json();
  }),
);
const owners = new Map(entries.map(({ id, owner }) => [id, owner]));
for (const { id, owner, revision, path } of entries) {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  sourceLinks.set(id, `https://github.com/huijoohwee/${encodeURIComponent(owner)}/blob/${revision}/${encodedPath}`);
}
const portable = new Map(entries.filter(entry => ['skill', 'agent'].includes(entry.kind))
  .map(entry => [entry.id, entry]));
const declarations = new Map();
for (const { name, kind, declaration, details } of records) {
  if (kind !== 'binding' || declaration !== 'Invocation catalog' || !['@agent:', '@skill:'].includes(name)) continue;
  for (const item of [details.descriptor, ...(details.sharedDescriptors ?? []), ...(details.localDescriptors ?? [])]) {
    if (item) declarations.set(name.slice(1, -1) + '/' + item.id, item);
  }
}

const inventory = [
  ...entries.map(({ id, kind, version }) => ({
    id, name: id, kind, referenceId: id, summary: [version, descriptions[id]].filter(Boolean).join(' · '),
  })),
  ...records.map((record, index) => ({ id: 'catalog-' + index, ...record })),
].map(record => ({
  ...record,
  owner: owners.get(record.referenceId),
  type: record.declaration ? record.kind + ' · ' + record.declaration : record.kind,
}));

let layout = 'table';
let orientation = 'rows';
let selectedRowId = null;
let matching = inventory;
let exportActions = undefined;

function computeMatching() {
  const query = search.value.trim().toLowerCase();
  const selectedKind = category.value;
  const terms = query.split(/\s+/u);
  const next = inventory.filter(({ kind, name, type, owner, summary }) => {
    if (selectedKind !== 'all' && selectedKind !== kind) return false;
    const fields = [name, type, owner, summary].map(value => value.toLowerCase());
    return terms.every(term => fields.some(value => value.includes(term)));
  });
  if (query) {
    next.sort((left, right) => Number(right.name.toLowerCase() === query) - Number(left.name.toLowerCase() === query));
  }
  return next;
}

function syncUrlState() {
  const params = new URLSearchParams();
  if (category.value !== 'all') params.set('kind', category.value);
  const query = search.value.trim();
  if (query) params.set('q', query);
  if (layout !== 'table') params.set('layout', layout);
  if (layout === 'multiDimensional' && orientation !== 'rows') params.set('orientation', orientation);
  const selected = selectedRowId ? matching.find(row => row.id === selectedRowId) : null;
  if (selected) params.set('ref', selected.name);
  const qs = params.toString();
  const nextHref = window.location.pathname + (qs ? '?' + qs : '');
  if (window.location.pathname + window.location.search !== nextHref) {
    window.history.replaceState(null, '', nextHref);
  }
}

function showGuidance(entry) {
  guidance.hidden = !entry;
  relations.replaceChildren();
  if (!entry) return;
  purpose.textContent = descriptions[entry.id] ?? entry.id;
  const declared = declarations.get(entry.id);
  const sameSource = declared && (entry.owner === 'agentic-os'
    ? declared.owner === entry.owner && declared.source === entry.id
    : declared.owner === 'github.com/huijoohwee/' + entry.owner && declared.source === entry.path);
  coverage.textContent = !sameSource ? 'No matching source in the pinned OS catalog.'
    : declared.digest === 'sha256:' + entry.digest ? 'The pinned OS catalog lists the same digest.'
    : 'The pinned OS catalog lists a different content digest.';

  coverage.textContent += ' Pinned revision ' + entry.revision.slice(0, 12) +
    '. Instructions are unavailable offline. Open the owner source when connected.';
  if (!Array.isArray(dependencies)) {
    relations.textContent = 'Dependency information unavailable. Refresh the catalog when online.';
    return;
  }
  const role = entry.kind === 'agent';
  const targets = dependencies.filter(link => (role ? link.agent : link.skill) === entry.id)
    .map(link => portable.get(role ? link.skill : link.agent));
  if (!targets.length) return;
  const label = document.createElement('strong');
  label.textContent = role ? 'Required skills' : 'Used by';
  relations.append(label);
  for (const target of targets) {
    if (!target || target.kind !== (role ? 'skill' : 'agent')
      || target.owner !== entry.owner || target.revision !== entry.revision) {
      relations.append('Reference unavailable');
      continue;
    }
    const link = document.createElement('a');
    const params = new URLSearchParams({ kind: target.kind, ref: target.id });
    if (layout !== 'table') params.set('layout', layout);
    if (layout === 'multiDimensional') params.set('orientation', orientation);
    link.href = '?' + params + '#gateway-reference-browser';
    link.textContent = target.id;
    relations.append(link);
  }
}

function applySelectionRecord(record) {
  showGuidance(portable.get(record.id));
  selectedRowId = record.id;
  selectedTitle.textContent = record.name;
  source.href = sourceLinks.get(record.referenceId) + (record.anchor ? '#' + record.anchor : '');
  source.hidden = false;
  details.hidden = !record.details;
  details.open = false;
  detailBody.textContent = record.details ? JSON.stringify(record.details, null, 2) : '';
}

function selectReference(id) {
  const record = matching.find(row => row.id === id);
  if (!record) return;
  applySelectionRecord(record);
  dataView.update(viewState());
  syncUrlState();
}

function viewState() {
  const rows = matching.map(({ id, name, type, owner, summary }) => ({
    id, cells: [name, type, owner, summary],
  }));
  return {
    columns, rows, layout, wrapText: true, selectedRowId, onActivateRow: selectReference,
    ariaLabel: 'Gateway reference records',
    ...(layout === 'kanban' && { groupByColumnId: 'kind' }),
    ...(layout === 'multiDimensional' && { orientation, onOrientationChange: next => {
      orientation = next;
      showGuidance(portable.get(selectedRowId));
      dataView.update(viewState());
      syncUrlState();
    } }),
  };
}

function toolbarState() {
  const total = matching.length;
  return {
    label: 'Reference views',
    layout,
    actions: [
      { id: 'search', label: 'Focus search (/)', invoke: () => { search.focus(); search.select(); } },
    ],
    ...(exportActions ? { exports: exportActions } : {}),
    status: total + (total === 1 ? ' reference' : ' references'),
    onLayoutChange: next => {
      layout = next;
      showGuidance(portable.get(selectedRowId));
      dataView.update(viewState());
      controls.update(toolbarState());
      syncUrlState();
    },
  };
}

function refreshResults() {
  selectedRowId = null;
  showGuidance(null);
  selectedTitle.textContent = 'Select a reference to see its pinned source.';
  source.hidden = true;
  details.hidden = true;
  view.scrollTo(0, 0);
  dataView.update(viewState());
  controls.update(toolbarState());
  syncUrlState();
}

function filterReferences() {
  matching = computeMatching();
  refreshResults();
}

function hydrateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const kindParam = params.get('kind');
  if (kindParam && VALID_CATEGORIES.has(kindParam)) category.value = kindParam;
  const queryParam = (params.get('q') ?? params.get('text') ?? '').trim().slice(0, 128);
  if (queryParam) search.value = queryParam;
  const sharedUrl = params.get('url');
  if (sharedUrl) {
    try {
      const target = new URL(sharedUrl);
      if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password) {
        sharedReferenceLink.href = target.href;
        sharedReferenceLink.textContent = params.get('title')?.trim().slice(0, 128) || target.hostname;
        sharedReference.hidden = false;
      }
    } catch { /* Malformed shared URLs stay hidden. */ }
  }
  const layoutParam = params.get('layout');
  if (layoutParam && VALID_LAYOUTS.has(layoutParam)) layout = layoutParam;
  const orientationParam = params.get('orientation');
  if (orientationParam && VALID_ORIENTATIONS.has(orientationParam)) orientation = orientationParam;
  matching = computeMatching();
  const refParam = params.get('ref');
  if (refParam) {
    const found = matching.find(row => row.name === refParam || row.id === refParam);
    if (found) applySelectionRecord(found);
  }
}

hydrateFromUrl();
const dataView = mountDataView(view, viewState());
const controls = mountRecordViewToolbar(toolbar, toolbarState());
category.addEventListener('change', filterReferences);
search.addEventListener('input', filterReferences);

window.addEventListener('keydown', event => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const active = document.activeElement;
    const tag = active?.tagName ?? '';
    if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(tag) && !active?.isContentEditable) {
      event.preventDefault();
      search.focus();
      search.select();
    }
  } else if (event.key === 'Escape' && document.activeElement === search) {
    if (search.value) {
      search.value = '';
      filterReferences();
    } else {
      search.blur();
    }
  }
});

let notifyInput = event => {
  section.dataset.inputMode = event.pointerType || (event.type === 'keydown' ? 'keyboard' : 'mouse');
};
window.addEventListener('pointerdown', event => notifyInput(event), { capture: true, passive: true });
window.addEventListener('keydown', event => notifyInput(event), { capture: true });

interactive.hidden = false;
fallback.hidden = true;

if (document.querySelector('link[rel="manifest"]')) {
  Promise.allSettled([
    import(new URL('./transfer/record-export.mjs', import.meta.url)),
    import(new URL('./connectors/web-app-capabilities.mjs', import.meta.url)),
  ]).then(([exportMod, capMod]) => {
    const items = [];
    if (exportMod.status === 'fulfilled') {
      const { downloadRecordView, recordFormats } = exportMod.value;
      const exportData = () => ({
        name: 'gateway-references',
        columns: columns.map(({ name }) => ({ name })),
        rows: matching.map(({ name, type, owner, summary }) => ({ cells: [name, type, owner, summary] })),
        orientation: layout === 'multiDimensional' ? orientation : 'rows',
      });
      for (const [format, spec] of Object.entries(recordFormats)) {
        items.push({ id: format, label: spec.label, invoke: () => downloadRecordView(document, exportData(), format) });
      }
    }
    if (capMod.status === 'fulfilled') {
      const { createInputModeTracker, shareWithFallback } = capMod.value;
      const tracker = createInputModeTracker();
      notifyInput = event => { section.dataset.inputMode = tracker.observe(event).mode; };
      items.push({
        id: 'share',
        label: 'Share link',
        invoke: () => shareWithFallback(
          { title: document.title, text: selectedTitle.textContent, url: window.location.href },
          { fallback: async ({ url }) => navigator.clipboard?.writeText?.(url) },
        ),
      });
    }
    if (items.length) {
      exportActions = items;
      controls.update(toolbarState());
    }
  });
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    const scriptUrl = new URL('./sw.js', import.meta.url);
    navigator.serviceWorker.register(scriptUrl, { scope: new URL('./', import.meta.url).pathname }).catch(() => {});
  }
}
