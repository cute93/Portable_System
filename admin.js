const KINDS = ['휴대용', '분리', '전산장비'];
const INPUTS = ['구분', '관리번호', '시리얼번호', '매체형태', '취급자', '등록일', '비고'];
const dialog = $('device-dialog');
const form = $('device-form');
const fields = form.elements;

let password = '';
let devices = [];
let mediaTypes = [];
let editing = null;
let dirty = false;

function renderDevices() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = devices
    .filter((d) => {
      const text = INPUTS.map((key) => d[key]).join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(
      (a, b) =>
        KINDS.indexOf(a.구분) - KINDS.indexOf(b.구분) ||
        (a.관리번호 || a.시리얼번호).localeCompare(b.관리번호 || b.시리얼번호, 'ko', { numeric: true }),
    );

  $('device-rows').replaceChildren(
    ...found.map((d) => {
      const row = document.createElement('tr');
      for (const key of INPUTS) row.insertCell().textContent = d[key] || '-';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary small';
      button.textContent = '수정';
      button.setAttribute('aria-label', `${d.관리번호 || d.시리얼번호} 수정`);
      button.addEventListener('click', () => openDevice(d));
      row.insertCell().append(button);
      return row;
    }),
  );
  $('device-table').hidden = found.length === 0;
  $('device-empty').hidden = found.length > 0;
  $('device-empty').textContent = devices.length ? '검색 결과가 없습니다.' : '등록된 장비가 없습니다.';
  $('device-count').textContent = words.length ? `${devices.length}대 중 ${found.length}대` : `총 ${devices.length}대`;
}

async function loadDevices() {
  const [result, options] = await Promise.all([call('list', { password }), call('options')]);
  // 시트에 직접 추가한 줄은 id가 없어 수정 대상을 찾을 수 없다.
  devices = result.devices.filter((d) => d.id);
  mediaTypes = options.매체형태;
  renderDevices();
}

async function login() {
  password = $('password').value;
  await loadDevices();
  $('password').value = '';
  $('view-login').hidden = true;
  $('view-list').hidden = false;
  showMessage('');
}

function updateFields() {
  const kind = fields.구분.value;
  $('number-field').hidden = kind === '분리';
  fields.관리번호.required = kind !== '분리';
  fields.시리얼번호.required = kind !== '휴대용';
  $('date-label').textContent = kind === '분리' ? '분리일' : '등록일';
}

function openDevice(device) {
  if (busy) return;
  editing = device;
  fillSelect(fields.매체형태, [...new Set([...mediaTypes, device.매체형태].filter(Boolean))]);
  fields.등록일.max = today();
  for (const key of INPUTS) fields[key].value = device[key];
  updateFields();
  showMessage('');
  $('reload').hidden = true;
  dirty = false;
  dialog.showModal();
}

function closeDevice() {
  dirty = false;
  dialog.close();
}

async function saveDevice() {
  const before = Object.fromEntries(INPUTS.map((key) => [key, editing[key]]));
  const device = Object.fromEntries(INPUTS.map((key) => [key, fields[key].value]));
  await call('update', { password, id: editing.id, before, device });
  closeDevice();
  await loadDevices();
  showMessage('장비 정보를 수정했습니다.', 'success');
}

async function reload() {
  await loadDevices();
  if (dialog.open) closeDevice();
  showMessage('최신 내용을 불러왔습니다.', 'success');
}

$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  run(login);
});
$('search').addEventListener('input', renderDevices);
$('refresh').addEventListener('click', () => run(reload));
$('reload').addEventListener('click', () => run(reload));
fields.구분.addEventListener('change', updateFields);
form.addEventListener('input', () => (dirty = true));
form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (dirty) run(saveDevice, (error) => ($('reload').hidden = error.code !== 'conflict'));
  else if (!busy) closeDevice();
});
$('cancel').addEventListener('click', () => {
  if (!busy) closeDevice();
});
dialog.addEventListener('cancel', (e) => {
  if (!dirty && !busy) return;
  e.preventDefault();
  if (!busy) showMessage('저장하지 않은 입력이 있습니다. 저장하거나 취소를 눌러 주세요.', 'error');
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});
