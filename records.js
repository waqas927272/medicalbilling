let allRecords  = [];
let filtered    = [];
let selected    = new Set();
let isScraping  = false;

const tbody         = document.getElementById('tbody');
const chkAll        = document.getElementById('chkAll');
const btnDelete     = document.getElementById('btnDelete');
const btnExport     = document.getElementById('btnExport');
const btnScrapeInfo = document.getElementById('btnScrapeInfo');
const btnCityState  = document.getElementById('btnCityState');
const searchEl      = document.getElementById('search');
const recordCount   = document.getElementById('recordCount');
const selectedInfo  = document.getElementById('selectedInfo');
const progressWrap  = document.getElementById('progressWrap');
const progressFill  = document.getElementById('progressFill');
const progressLabel = document.getElementById('progressLabel');
const progressSub   = document.getElementById('progressSub');

function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Load ─────────────────────────────────────────────────────────────────────
async function loadRecords() {
  const stored = await chrome.storage.local.get('providers');
  allRecords = stored.providers || [];
  applyFilter();
}

function applyFilter() {
  const q = searchEl.value.toLowerCase();
  filtered = q
    ? allRecords.filter(r =>
        (r.hospitalName + r.hospitalInfoUrl + r.phone + r.address + r.city + r.state + r.website)
          .toLowerCase().includes(q))
    : [...allRecords];
  render();
}

// ── Render (no pagination — show all) ────────────────────────────────────────
function render() {
  const total = allRecords.length;
  recordCount.textContent = `${total} record${total !== 1 ? 's' : ''} stored`;

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty">No records found.</td></tr>';
    updateSelectionUI();
    return;
  }

  tbody.innerHTML = filtered.map(r => {
    const srNo      = allRecords.indexOf(r) + 1;
    const isChecked = selected.has(r.id);
    const dot       = r._status === 'fetching' ? 'fetching'
                    : r._status === 'done'     ? 'done-dot'
                    : r._status === 'error'    ? 'error-dot'
                    : 'empty-dot';
    const statusTxt = r._status === 'fetching' ? 'Fetching...'
                    : r._status === 'done'      ? 'Done'
                    : r._status === 'error'     ? 'Error'
                    : '—';
    return `<tr class="${isChecked ? 'selected' : ''}" data-id="${esc(r.id)}">
      <td class="chk"><input type="checkbox" class="rowChk" data-id="${esc(r.id)}" ${isChecked ? 'checked' : ''}></td>
      <td>${srNo}</td>
      <td>${esc(r.hospitalName)}</td>
      <td>${esc(r.phone)}</td>
      <td>${esc(r.address)}</td>
      <td>${esc(r.city)}</td>
      <td>${esc(r.state)}</td>
      <td>${r.hospitalInfoUrl
          ? `<a class="url-link" href="${esc(r.hospitalInfoUrl)}" target="_blank" title="${esc(r.hospitalInfoUrl)}">${esc(r.hospitalInfoUrl)}</a>`
          : ''}</td>
      <td>${r.website ? `<a href="${esc(r.website)}" target="_blank">${esc(r.website)}</a>` : ''}</td>
      <td><span class="status-dot ${dot}"></span>${statusTxt}</td>
    </tr>`;
  }).join('');

  tbody.querySelectorAll('.rowChk').forEach(chk => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.id;
      if (chk.checked) selected.add(id); else selected.delete(id);
      chk.closest('tr').classList.toggle('selected', chk.checked);
      updateSelectionUI();
    });
  });

  updateSelectionUI();
  chkAll.checked = filtered.length > 0 && filtered.every(r => selected.has(r.id));
  chkAll.indeterminate = !chkAll.checked && filtered.some(r => selected.has(r.id));
}

// ── Update a single row in-place without full re-render ───────────────────────
function updateRow(record) {
  const srNo  = allRecords.indexOf(record) + 1;
  const dot   = record._status === 'fetching' ? 'fetching'
              : record._status === 'done'     ? 'done-dot'
              : record._status === 'error'    ? 'error-dot'
              : 'empty-dot';
  const statusTxt = record._status === 'fetching' ? 'Fetching...'
                  : record._status === 'done'      ? 'Done'
                  : record._status === 'error'     ? 'Error'
                  : '—';
  const row = tbody.querySelector(`tr[data-id="${CSS.escape(record.id)}"]`);
  if (!row) return;
  const cells = row.querySelectorAll('td');
  cells[2].textContent = record.hospitalName;
  cells[3].textContent = record.phone;
  cells[4].textContent = record.address;
  cells[5].textContent = record.city  || '';
  cells[6].textContent = record.state || '';
  cells[8].innerHTML   = record.website
    ? `<a href="${esc(record.website)}" target="_blank">${esc(record.website)}</a>` : '';
  cells[9].innerHTML   = `<span class="status-dot ${dot}"></span>${statusTxt}`;
}

// ── Selection UI ─────────────────────────────────────────────────────────────
function updateSelectionUI() {
  const count = selected.size;
  selectedInfo.textContent = count > 0 ? `${count} selected` : '';
  selectedInfo.style.display = count > 0 ? 'inline' : 'none';
  btnDelete.style.display    = count > 0 ? 'inline-block' : 'none';
}

chkAll.addEventListener('change', () => {
  filtered.forEach(r => { if (chkAll.checked) selected.add(r.id); else selected.delete(r.id); });
  render();
});

btnDelete.addEventListener('click', async () => {
  if (!selected.size) return;
  if (!confirm(`Delete ${selected.size} selected record${selected.size !== 1 ? 's' : ''}? This cannot be undone.`)) return;
  allRecords = allRecords.filter(r => !selected.has(r.id));
  selected.clear();
  await chrome.storage.local.set({ providers: allRecords });
  applyFilter();
});

searchEl.addEventListener('input', applyFilter);

// ── Fetch & parse a single detail page ───────────────────────────────────────
async function fetchProviderDetail(url) {
  const res  = await fetch(url, { credentials: 'omit' });
  const html = await res.text();
  const doc  = new DOMParser().parseFromString(html, 'text/html');

  // Extract labelled fields from dl.blockMediaContent__details
  const fields = {};
  doc.querySelectorAll('dl.blockMediaContent__details div').forEach(div => {
    const dt = div.querySelector('dt');
    const dd = div.querySelector('dd');
    if (dt && dd) {
      const label = dt.textContent.trim().replace(':', '').toLowerCase();
      fields[label] = dd.innerText.trim();
    }
  });

  const phone   = fields['main'] || fields['phone'] || fields['telephone'] || '';
  const address = fields['address'] || '';

  // Website: first external link that is not mobhc.org or social media
  const socialDomains = ['facebook.com', 'twitter.com', 'linkedin.com', 'instagram.com', 'youtube.com', 'x.com'];
  let website = '';
  doc.querySelectorAll('a[href^="http"]').forEach(a => {
    if (!website && !a.href.includes('mobhc.org') && !socialDomains.some(s => a.href.includes(s))) {
      website = a.href;
    }
  });

  return { phone, address, website };
}

// ── Scrape Information button ─────────────────────────────────────────────────
btnScrapeInfo.addEventListener('click', async () => {
  if (isScraping) return;

  // Get unique URLs that haven't been scraped yet
  // (a URL is "done" if ANY record with that URL already has phone/address/city)
  const scrapedUrls = new Set(
    allRecords.filter(r => r.phone || r.address || r.city).map(r => r.hospitalInfoUrl)
  );
  const uniqueUrls = [...new Set(
    allRecords
      .filter(r => r.hospitalInfoUrl && !scrapedUrls.has(r.hospitalInfoUrl))
      .map(r => r.hospitalInfoUrl)
  )];

  if (uniqueUrls.length === 0) {
    alert('All hospitals already have information scraped.');
    return;
  }

  isScraping = true;
  btnScrapeInfo.disabled = true;
  progressWrap.style.display = 'block';

  const total = uniqueUrls.length;
  let done    = 0;
  let errors  = 0;

  function updateProgress() {
    const pct = Math.round((done / total) * 100);
    progressFill.style.width  = pct + '%';
    progressLabel.textContent = `Scraping hospital information... ${done} / ${total} unique hospitals`;
    progressSub.textContent   = `${pct}% complete${errors > 0 ? ` · ${errors} errors` : ''}`;
  }

  updateProgress();

  render();

  // Process one URL at a time for accuracy
  for (const url of uniqueUrls) {
    // Mark all records for this URL as fetching
    allRecords.forEach(r => { if (r.hospitalInfoUrl === url) r._status = 'fetching'; });
    render();

    let info = null;
    try {
      info = await fetchProviderDetail(url);
    } catch (err) {
      errors++;
    }

    // Apply result to ALL records sharing this URL
    allRecords.forEach(record => {
      if (record.hospitalInfoUrl !== url) return;
      if (info) {
        record.phone   = info.phone   || record.phone;
        record.address = info.address || record.address;
        record.website = info.website || record.website;
        record._status = 'done';
      } else {
        record._status = 'error';
      }
      updateRow(record);
    });

    done++;
    updateProgress();

    // Save after each URL
    await chrome.storage.local.set({ providers: allRecords });
  }

  progressLabel.textContent = `Done! ${done - errors} hospitals scraped${errors > 0 ? `, ${errors} failed` : ''}.`;
  progressFill.style.width  = '100%';

  isScraping = false;
  btnScrapeInfo.disabled = false;
});

// ── Parse city and state from a US address string ────────────────────────────
function parseCityState(address) {
  if (!address) return { city: '', state: '' };
  // Normalize: collapse newlines and extra spaces into single spaces
  const normalized = address.replace(/\n/g, ', ').replace(/\s+/g, ' ').trim();
  // Match last occurrence of: , City [,] ST[.] [zip]
  // Handles: "City, ST 12345", "City, ST, 12345", "City ST 12345", "Mo. 64086"
  const m = normalized.match(/,\s*([^,]+?),?\s+([A-Za-z]{2})\.?(?:[,\s]+\d{5})?\s*$/);
  if (m) {
    return { city: m[1].trim(), state: m[2].toUpperCase() };
  }
  return { city: '', state: '' };
}

// ── City and State button ─────────────────────────────────────────────────────
btnCityState.addEventListener('click', async () => {
  if (btnCityState.disabled) return;
  btnCityState.disabled = true;

  progressWrap.style.display = 'block';
  progressLabel.textContent  = 'Parsing city and state from addresses...';
  progressFill.style.width   = '0%';
  progressSub.textContent    = '';

  const total = allRecords.length;
  let done = 0;

  for (const record of allRecords) {
    const { city, state } = parseCityState(record.address);
    record.city  = city;
    record.state = state;
    done++;
    const pct = Math.round((done / total) * 100);
    progressFill.style.width = pct + '%';
    progressSub.textContent  = `${done} / ${total} records processed`;
  }

  await chrome.storage.local.set({ providers: allRecords });
  progressLabel.textContent = `Done! City and state filled for ${total} records.`;
  progressFill.style.width  = '100%';
  render();
  btnCityState.disabled = false;
});

// ── Export CSV ────────────────────────────────────────────────────────────────
btnExport.addEventListener('click', () => {
  const data = filtered.length > 0 ? filtered : allRecords;
  if (!data.length) { alert('No records to export.'); return; }

  const headers = ['SR No', 'Hospital Name', 'Phone Number', 'Address', 'City', 'State', 'Hospital Information URL', 'Website'];
  const rows = data.map((r, i) => [
    allRecords.indexOf(r) + 1,
    r.hospitalName,
    r.phone,
    r.address,
    r.city,
    r.state,
    r.hospitalInfoUrl,
    r.website
  ].map(v => `"${String(v || '').replace(/"/g, '""')}"`));

  const csv = [headers.map(h => `"${h}"`).join(','), ...rows.map(r => r.join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `mobhc_providers_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

// ── Live storage updates (if popup scrapes while this tab is open) ────────────
chrome.storage.onChanged.addListener((changes) => {
  if (changes.providers && !isScraping) {
    allRecords = changes.providers.newValue || [];
    applyFilter();
  }
});

loadRecords();
