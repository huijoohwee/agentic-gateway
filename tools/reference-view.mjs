import { mountDataView, mountRecordViewToolbar } from './shared/base.js';

const section = document.querySelector('#gateway-reference-browser');
const interactive = section.querySelector('#reference-interactive');
const fallback = section.querySelector('#reference-fallback');
const toolbar = section.querySelector('#reference-toolbar');
const view = section.querySelector('#reference-view');
const category = section.querySelector('#reference-category');
const search = section.querySelector('#reference-search');
const selection = section.querySelector('#reference-selection');
const source = selection.querySelector('a');
const selectedTitle = selection.querySelector('span');
const details = section.querySelector('#reference-details');
const detailBody = details.querySelector('pre');
const sourceLinks = new Map([...fallback.querySelectorAll('a')].map(link => [link.textContent, link.href]));

const columns = [
  { id: 'reference', name: 'Reference' },
  { id: 'kind', name: 'Type', kind: 'select' },
  { id: 'owner', name: 'Owner', kind: 'select' },
  { id: 'summary', name: 'Description' },
];
const [{ entries }, { descriptions, records }] = await Promise.all(
  ['index.json', 'browse.json'].map(async name => {
    const response = await fetch('/references/' + name);
    if (!response.ok) throw new Error('Could not load Gateway references: ' + name);
    return response.json();
  }),
);
const owners = new Map(entries.map(({ id, owner }) => [id, owner]));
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

function selectReference(id) {
  const record = matching.find(row => row.id === id);
  if (!record) return;
  selectedRowId = id;
  selectedTitle.textContent = record.name;
  source.href = sourceLinks.get(record.referenceId) + (record.anchor ? '#' + record.anchor : '');
  source.hidden = false;
  details.hidden = !record.details;
  details.open = false;
  detailBody.textContent = record.details ? JSON.stringify(record.details, null, 2) : '';
  dataView.update(viewState());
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
      dataView.update(viewState());
    } }),
  };
}

function refreshResults() {
  selectedRowId = null;
  selectedTitle.textContent = 'Select a reference to see its pinned source.';
  source.hidden = true;
  details.hidden = true;
  view.scrollTo(0, 0);
  dataView.update(viewState());
  controls.update(toolbarState());
}

function toolbarState() {
  const total = matching.length;
  return {
    label: 'Reference views',
    layout,
    actions: [],
    status: total + (total === 1 ? ' reference' : ' references'),
    onLayoutChange: next => {
      layout = next;
      dataView.update(viewState());
      controls.update(toolbarState());
    },
  };
}

function filterReferences() {
  const query = search.value.trim().toLowerCase();
  const selectedKind = category.value;
  matching = inventory.filter(({ kind, name, type, owner, summary }) =>
    (selectedKind === 'all' || selectedKind === kind) &&
    [name, type, owner, summary].some(value => value.toLowerCase().includes(query)));
  if (query) {
    matching.sort((left, right) => Number(right.name.toLowerCase() === query) - Number(left.name.toLowerCase() === query));
  }
  refreshResults();
}

const dataView = mountDataView(view, viewState());
const controls = mountRecordViewToolbar(toolbar, toolbarState());
category.addEventListener('change', filterReferences);
search.addEventListener('input', filterReferences);
interactive.hidden = false;
fallback.hidden = true;
