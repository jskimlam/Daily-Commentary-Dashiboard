(() => {
  const officeWindow = window.opener;
  const handoff = new URLSearchParams(location.hash.slice(1)).get('office-draft');
  if (!officeWindow || !/^[a-f\d-]{36}$/.test(handoff || '')) return;
  const officeOrigins = new Set(['http://127.0.0.1:4318', 'http://localhost:4318']);
  const productNames = new Set(['WTI', 'Styrene', 'Benzene', 'Butadiene']);
  let batches, officeOrigin, pending;
  const save = document.getElementById('daily-save-button');
  const overlay = document.getElementById('overlay');
  history.replaceState(history.state, '', location.pathname + location.search);

  function verifyDraft(entries) {
    if (!Array.isArray(entries) || !entries.length || entries.length > 20) throw Error('데일리 등록 대상이 없습니다.');
    const dates = new Map();
    for (const {sheet, data} of entries) {
      const date = String(data?.date || '').replaceAll('.', '-');
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(date).toISOString().slice(0, 10) === date;
      if (!productNames.has(sheet) || !validDate || !Number.isFinite(data.price) || data.price < 0) throw Error('파싱 결과의 품목·날짜·가격을 확인해 주세요.');
      if (!dates.has(date)) dates.set(date, new Map());
      if (dates.get(date).has(sheet)) throw Error('같은 품목과 날짜가 중복되었습니다.');
      dates.get(date).set(sheet, data);
    }
    return dates;
  }

  function fillNext() {
    pending = undefined;
    const next = batches.entries().next();
    if (next.done) {
      overlay.classList.remove('open');
      toast('데일리앱 원본 DB 저장 및 재조회 완료', 'ok');
      loadData();
      return;
    }
    const [date, entries] = next.value;
    editMode = {};
    const first = entries.keys().next().value;
    activeTab = first;
    buildPanels();
    overlay.classList.add('open');
    document.getElementById('modal-title').textContent = '사이버오피스 등록 · ' + date;
    save.textContent = '원본 DB 승인 화면 열기';
    const field = (name, sheet) => document.getElementById('f-' + name + '-' + sheet);
    for (const [sheet, data] of entries) {
      const outlook = decodeExtendedOutlook(data.outlook);
      const values = {date,price:data.price,change:data.change ?? '',pct:data.changePct ?? 0,
        dir:data.direction ?? '보합',co:data.commentary ?? '',fa:data.factors ?? '',
        ou:outlook.outlook,ad:outlook.additionalInfo,ai:outlook.aiAnalysis};
      for (const [name,value] of Object.entries(values)) field(name,sheet).value = value;
    }
    showDailySaveState('파싱 결과를 검토한 다음 원본 DB 승인을 열어 주세요.');
  }

  window.addEventListener('message', event => {
    const data = event.data;
    if (event.source === officeWindow && officeOrigins.has(event.origin) &&
        data?.type === 'office-daily-draft' && data.handoff === handoff && !batches) {
      try {
        batches = verifyDraft(data.entries);
        officeOrigin = event.origin;
        fillNext();
      } catch(error) { toast(error.message,'err'); }
      return;
    }
    if (pending && data?.type === 'office-daily-review-ready' && data.receipt === pending.receipt &&
        event.origin === officeOrigin && event.source === pending.relay) {
      event.source.postMessage({type:'office-daily-review-data',receipt:pending.receipt,entries:pending.entries},officeOrigin);
      return;
    }
    const origin = new URL(event.origin === 'null' || !event.origin ? 'https://invalid.invalid' : event.origin);
    const google = origin.protocol === 'https:' &&
      (origin.hostname === 'script.google.com' || /-script\.googleusercontent\.com$/.test(origin.hostname));
    if (!pending || !google || data?.type !== 'office-db-verified' || data.receipt !== pending.receipt) return;
    const {date} = pending;
    batches.delete(date);
    officeWindow.postMessage({type:'office-daily-verified',handoff,date,complete:!batches.size},officeOrigin);
    fillNext();
  });

  save.addEventListener('click', event => {
    if (!batches?.size) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      const [date, entries] = batches.entries().next().value;
      const field = (p,n) => document.getElementById('f-' + n + '-' + p).value;
      const reviewed = Array.from(entries, ([sheet]) => {
        const p = name => field(sheet,name);
        const registeredDate = p('date');
        const price = p('price');
        if (registeredDate !== date || !price || !Number.isFinite(Number(price))) throw Error('현재 검토 날짜와 가격을 확인해 주세요.');
        return {sheet,data:{date:fmtDate(date),price:Number(price),change:p('change') === '' ? null : Number(p('change')),
          changePct:Number(p('pct') || 0),direction:p('dir'),commentary:p('co'),factors:p('fa'),
          outlook:encodeExtendedOutlook(p('ou').trim(),p('ad').trim(),p('ai').trim())}};
      });
      const receipt = crypto.randomUUID();
      const relayUrl = new URL('/', officeOrigin);
      relayUrl.hash = 'daily-review=' + receipt;
      const relay = window.open(relayUrl, '_blank');
      if (!relay) throw Error('팝업을 허용한 뒤 승인을 다시 열어 주세요.');
      pending = {date,receipt,relay,entries:reviewed};
      showDailySaveState('Google 계정의 승인 화면에서 저장을 승인해 주세요.');
    } catch(error) { showDailySaveState(error.message,'error'); }
  }, true);

  for (const origin of officeOrigins) officeWindow.postMessage({type:'office-daily-ready',handoff},origin);
})();
