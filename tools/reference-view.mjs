import { mountDataView, mountRecordViewToolbar } from './shared/base.js';

const section = document.querySelector('#gateway-reference-browser');
const interactive = section.querySelector('#reference-interactive');
const fallback = section.querySelector('#reference-fallback');
const toolbar = section.querySelector('#reference-toolbar');
const view = section.querySelector('#reference-view');
const selection = section.querySelector('#reference-selection');
const source = selection.querySelector('a');
const selectedTitle = selection.querySelector('span');
const sourceLinks = new Map([...fallback.querySelectorAll('a')].map(link => [link.textContent, link.href]));

const columns = [
  { id: 'reference', name: 'Reference' },
  { id: 'kind', name: 'Type', kind: 'select' },
  { id: 'owner', name: 'Owner', kind: 'select' },
  { id: 'version', name: 'Version' },
];
const response = await fetch('/references/index.json');
if (!response.ok) throw new Error('Could not load the Gateway reference index');
const { entries } = await response.json();
const rows = entries.map(({ id, kind, owner, version }) => ({ id, cells: [id, kind, owner, version ?? ''] }));

let layout = 'table';
let orientation = 'rows';
let selectedRowId = null;

function selectReference(id) {
  selectedRowId = id;
  selectedTitle.textContent = id;
  source.href = sourceLinks.get(id);
  source.hidden = false;
  dataView.update(viewState());
}

function viewState() {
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

function toolbarState() {
  return {
    label: 'Reference views', layout, actions: [], status: rows.length + ' references',
    onLayoutChange: next => {
      layout = next;
      dataView.update(viewState());
      controls.update(toolbarState());
    },
  };
}

const dataView = mountDataView(view, viewState());
const controls = mountRecordViewToolbar(toolbar, toolbarState());
interactive.hidden = false;
fallback.hidden = true;
