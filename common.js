const $ = (id) => document.getElementById(id);
let busy = false;

class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function call(action, payload) {
  if (!API_URL) throw new ApiError('setup', '아직 구글 시트와 연결되지 않았습니다. 담당자에게 알려 주세요.');
  let result;
  try {
    // 문자열로 보내야 Apps Script가 처리하지 못하는 CORS 사전 요청이 생기지 않는다.
    const response = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, payload }) });
    result = await response.json();
  } catch {
    throw new ApiError('network', '구글 시트에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
  if (!result.ok) throw new ApiError(result.code, result.message);
  return result.data;
}

function showMessage(text, kind = 'info') {
  // 모달이 열려 있으면 본문의 안내가 가려진다.
  (document.querySelector('dialog[open]') ?? document.querySelector('main')).prepend($('message'));
  $('message').hidden = !text;
  $('message').dataset.kind = kind;
  $('message-text').textContent = text;
}

async function run(task, onError = () => {}) {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  showMessage('잠시만 기다려 주세요.');
  try {
    await task();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    showMessage(e.message, 'error');
    onError(e);
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fillSelect(select, values) {
  select.replaceChildren(new Option('선택하세요', ''), ...values.map((value) => new Option(value, value)));
}
