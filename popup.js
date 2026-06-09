const statusEl    = document.getElementById('status');
const btnScrape   = document.getElementById('btnScrape');
const btnRecords  = document.getElementById('btnRecords');

function setStatus(msg, type = '') {
  statusEl.textContent = msg;
  statusEl.className = 'status ' + type;
}

function scrapeInPage() {
  const cards = document.querySelectorAll('div.p-16.bg-white');
  const results = [];
  cards.forEach(card => {
    const h3 = card.querySelector('h3');
    if (!h3) return;
    let name = '';
    h3.childNodes.forEach(n => { if (n.nodeType === Node.TEXT_NODE) name += n.textContent.trim(); });
    const locSpan = h3.querySelector('span');
    const location = locSpan ? locSpan.textContent.trim() : '';
    const hospitalName = location ? `${name} - ${location}` : name;
    const link = card.querySelector('a[href*="/member/"]');
    const hospitalInfoUrl = link ? link.href : '';
    results.push({ hospitalName, hospitalInfoUrl });
  });
  return results;
}

btnScrape.addEventListener('click', async () => {
  btnScrape.disabled = true;
  setStatus('Scraping...', 'loading');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab.url || !tab.url.includes('mobhc.org')) {
      setStatus('Please navigate to mobhc.org/providers first.', 'error');
      btnScrape.disabled = false;
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrapeInPage
    });

    const scraped = results[0].result;
    if (!scraped || scraped.length === 0) {
      setStatus('No providers found. Make sure the page is fully loaded.', 'error');
      btnScrape.disabled = false;
      return;
    }

    // Load existing records from storage
    const stored = await chrome.storage.local.get('providers');
    const existing = stored.providers || [];

    // Deduplicate by hospitalInfoUrl
    const existingUrls = new Set(existing.map(r => r.hospitalInfoUrl));
    const newRecords = scraped
      .filter(r => !existingUrls.has(r.hospitalInfoUrl))
      .map((r, i) => ({
        id: Date.now() + '_' + i,
        hospitalName:    r.hospitalName,
        phone:           '',
        address:         '',
        hospitalInfoUrl: r.hospitalInfoUrl,
        city:            '',
        state:           '',
        website:         ''
      }));

    const merged = [...existing, ...newRecords];
    await chrome.storage.local.set({ providers: merged });

    setStatus(`Saved ${newRecords.length} new records (${merged.length} total).`, 'success');

    // Auto-open records.html
    chrome.tabs.create({ url: chrome.runtime.getURL('records.html') });

  } catch (err) {
    setStatus('Error: ' + err.message, 'error');
  }

  btnScrape.disabled = false;
});

btnRecords.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('records.html') });
});
