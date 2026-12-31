const DEVICE_SHEET = '장비';
const OPTION_SHEET = '설정';
const INPUTS = ['구분', '관리번호', '시리얼번호', '매체형태', '취급자', '등록일', '비고'];
const DEVICE_HEADERS = ['id', ...INPUTS, '처리유형', '처리일', '처리방법'];
const KINDS = ['휴대용', '분리', '전산장비'];
const MAX_LENGTH = { 관리번호: 60, 시리얼번호: 60, 취급자: 30, 비고: 200 };
const MAX_LOGIN_FAILURES = 10;
const LOGIN_BLOCK_SECONDS = 600;

class UserError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// 처음 한 번 편집기에서 직접 실행한다.
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book.getSheetByName(DEVICE_SHEET)) {
    const sheet = book.insertSheet(DEVICE_SHEET);
    sheet.getRange(1, 1, 1, DEVICE_HEADERS.length).setValues([DEVICE_HEADERS]);
    sheet.setFrozenRows(1);
  }
  if (!book.getSheetByName(OPTION_SHEET)) {
    const rows = [
      ['부서', '매체형태'],
      ['교무부', 'USB 메모리'],
      ['행정실', '외장하드'],
      ['', 'CD/DVD'],
      ['', '하드디스크'],
      ['', 'SSD'],
      ['', '노트북'],
      ['', '기타'],
    ];
    const sheet = book.insertSheet(OPTION_SHEET);
    sheet.getRange(1, 1, rows.length, 2).setValues(rows);
    sheet.setFrozenRows(1);
  }
}

function doPost(e) {
  let result;
  try {
    const { action, payload = {} } = JSON.parse(e.postData.contents);
    const actions = { options: readOptions, register, list, update };
    if (!Object.hasOwn(actions, action)) throw new UserError('invalid', '알 수 없는 요청입니다.');
    result = { ok: true, data: actions[action](payload) };
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error);
    result =
      error instanceof UserError
        ? { ok: false, code: error.code, message: error.message }
        : { ok: false, code: 'server', message: '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function register({ id, 부서, device }) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError('invalid', '잘못된 요청입니다.');
  return withLock(() => {
    const table = readDevices();
    // 응답이 끊겨 같은 신청을 다시 보내도 두 번 등록되지 않게 한다.
    const sent = table.records.find((r) => r.id === id);
    if (sent) return { 관리번호: sent.관리번호 };

    const options = readOptions();
    const input = clean(device);
    if (input.구분 !== '분리') {
      if (!options.부서.includes(부서)) throw new UserError('invalid', '부서를 선택해 주세요.');
      input.관리번호 = nextNumber(table.records, 부서, input.매체형태);
    }
    validate(input, options.매체형태);
    rejectDuplicate(table.records, input, id);

    const record = { id, ...input };
    const row = table.sheet.getLastRow() + 1;
    if (row > table.sheet.getMaxRows()) table.sheet.insertRowsAfter(row - 1, 100);
    table.sheet
      .getRange(row, 1, 1, table.headers.length)
      .setValues([table.headers.map((header) => asText(record[header] ?? ''))]);
    return { 관리번호: input.관리번호 };
  });
}

function list({ password }) {
  requireAdmin(password);
  return { devices: readDevices().records };
}

function update({ password, id, before, device }) {
  requireAdmin(password);
  return withLock(() => {
    const table = readDevices();
    const index = table.records.findIndex((r) => id && r.id === id);
    const current = table.records[index];
    if (!current) throw new UserError('conflict', '시트에서 이 장비를 찾을 수 없습니다. 목록을 다시 불러와 주세요.');
    if (INPUTS.some((key) => current[key] !== before?.[key])) {
      throw new UserError('conflict', '다른 곳에서 이 장비가 먼저 바뀌었습니다. 덮어쓰지 않도록 저장을 멈췄습니다.');
    }
    const input = clean(device);
    validate(input, [...readOptions().매체형태, current.매체형태]);
    rejectDuplicate(table.records, input, id);
    for (const key of INPUTS) {
      if (input[key] === current[key]) continue;
      table.sheet.getRange(index + 2, table.headers.indexOf(key) + 1).setValue(asText(input[key]));
    }
    return {};
  });
}

function requireAdmin(password) {
  const saved = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') ?? '';
  if (saved.length < 8) throw new UserError('setup', '스크립트 속성 ADMIN_PASSWORD를 8자 이상으로 설정해 주세요.');
  const cache = CacheService.getScriptCache();
  const failures = Number(cache.get('login-failures') ?? 0);
  if (failures >= MAX_LOGIN_FAILURES) throw new UserError('blocked', '비밀번호를 여러 번 틀렸습니다. 10분 뒤 다시 시도해 주세요.');
  if (password !== saved) {
    cache.put('login-failures', String(failures + 1), LOGIN_BLOCK_SECONDS);
    throw new UserError('password', '비밀번호가 맞지 않습니다.');
  }
}

function withLock(task) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new UserError('busy', '지금 등록이 몰리고 있습니다. 잠시 뒤 다시 시도해 주세요.');
  try {
    const result = task();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function openSheet(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new UserError('setup', `구글 시트에 '${name}' 시트가 없습니다. setup을 먼저 실행해 주세요.`);
  return sheet;
}

function readDevices() {
  const sheet = openSheet(DEVICE_SHEET);
  const [headers, ...rows] = sheet.getDataRange().getDisplayValues();
  const missing = DEVICE_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) throw new UserError('setup', `'${DEVICE_SHEET}' 시트에 ${missing.join(', ')} 열이 없습니다.`);
  const records = rows.map((row) =>
    Object.fromEntries(DEVICE_HEADERS.map((header) => [header, row[headers.indexOf(header)]])),
  );
  return { sheet, headers, records };
}

function readOptions() {
  const [headers, ...rows] = openSheet(OPTION_SHEET).getDataRange().getDisplayValues();
  const column = (name) => rows.map((row) => (row[headers.indexOf(name)] ?? '').trim()).filter(Boolean);
  return { 부서: column('부서'), 매체형태: column('매체형태') };
}

function clean(device) {
  const input = Object.fromEntries(
    INPUTS.map((key) => [key, String(device?.[key] ?? '').replace(/\s+/g, ' ').trim()]),
  );
  if (input.구분 === '분리') input.관리번호 = '';
  return input;
}

function validate(input, mediaTypes) {
  const required = ['취급자', '등록일'];
  if (input.구분 !== '분리') required.push('관리번호');
  if (input.구분 !== '휴대용') required.push('시리얼번호');
  const empty = required.filter((key) => !input[key]);
  if (!KINDS.includes(input.구분)) throw new UserError('invalid', '구분을 선택해 주세요.');
  if (!mediaTypes.includes(input.매체형태)) throw new UserError('invalid', '매체 형태를 선택해 주세요.');
  if (empty.length) throw new UserError('invalid', `빈칸을 채워 주세요: ${empty.join(', ')}`);
  for (const [key, max] of Object.entries(MAX_LENGTH)) {
    if (input[key].length > max) throw new UserError('invalid', `${key}: ${max}자까지 입력할 수 있습니다.`);
  }
  const today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.등록일) || Number.isNaN(Date.parse(input.등록일)) || input.등록일 > today) {
    throw new UserError('invalid', '날짜를 확인해 주세요.');
  }
}

function rejectDuplicate(records, input, id) {
  for (const key of ['관리번호', '시리얼번호']) {
    const value = input[key].toLowerCase();
    if (value && records.some((r) => r.id !== id && r[key].trim().toLowerCase() === value)) {
      throw new UserError('duplicate', `이미 등록된 ${key}입니다: ${input[key]}`);
    }
  }
}

function nextNumber(records, department, mediaType) {
  const media = /usb/i.test(mediaType) ? 'usb' : mediaType.replace(/\s/g, '');
  const prefix = `${department}-${media}-`;
  const used = records
    .filter((r) => r.관리번호.startsWith(prefix))
    .map((r) => Number(r.관리번호.slice(prefix.length)))
    .filter(Number.isInteger);
  return prefix + String(Math.max(0, ...used) + 1).padStart(3, '0');
}

// 누구나 입력하므로 =로 시작하는 값이 수식으로 실행되지 않게 하고, 앞자리 0도 지킨다.
function asText(value) {
  return value && `'${value}`;
}
