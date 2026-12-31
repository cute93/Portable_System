const form = $('register-form');
const fields = form.elements;
let requestId = crypto.randomUUID();

function updateFields() {
  const kind = fields.구분.value;
  $('department-field').hidden = kind === '분리';
  fields.부서.required = kind !== '분리';
  fields.시리얼번호.required = kind !== '휴대용';
  $('serial-hint').hidden = kind !== '휴대용';
  $('note-hint').hidden = kind !== '전산장비';
  $('date-label').textContent = kind === '분리' ? '분리일' : '등록일';
}

function resetForm() {
  requestId = crypto.randomUUID();
  form.reset();
  fields.등록일.max = today();
  fields.등록일.value = today();
  updateFields();
}

async function loadOptions() {
  const options = await call('options');
  fillSelect(fields.부서, options.부서);
  fillSelect(fields.매체형태, options.매체형태);
  resetForm();
  form.hidden = false;
  showMessage('');
}

async function register() {
  const kind = fields.구분.value;
  const device = Object.fromEntries(
    ['구분', '시리얼번호', '매체형태', '취급자', '등록일', '비고'].map((key) => [key, fields[key].value]),
  );
  const { 관리번호 } = await call('register', { id: requestId, 부서: fields.부서.value, device });

  $('done-number').textContent = 관리번호 || device.시리얼번호;
  $('done-text').textContent =
    kind === '분리' ? '이 시리얼번호로 대장에 등록되었습니다.' : '이 관리번호를 라벨에 적어 장비에 붙여 주세요.';
  $('view-form').hidden = true;
  $('view-done').hidden = false;
  showMessage('');
  $('done-title').focus();
}

fields.구분.addEventListener('change', updateFields);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  run(register);
});
$('again').addEventListener('click', () => {
  resetForm();
  $('view-done').hidden = true;
  $('view-form').hidden = false;
});
run(loadOptions);
