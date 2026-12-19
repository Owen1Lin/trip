'use strict';
/* v2: Taiwan activities (one-week calendar, Monday to Sunday), Leaflet map,
   memories tab, Google Maps saved-places upload, Supabase Realtime. */
(() => {
  const $ = s => document.querySelector(s);
  const CATEGORIES = ['美食', '景點', '購物', '交通', '住宿', '自訂'];
  const CAT_COLORS = { '美食': '#e07a3f', '景點': '#2e8b6e', '購物': '#b0529e', '交通': '#3f6fb5', '住宿': '#7a5fb0', '自訂': '#8a8a8a' };
  const TW = { latMin: 21.5, latMax: 25.5, lngMin: 119, lngMax: 122.5 };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeSourceUrl = value => { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addDays = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
  const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));

  let activities = [];
  let memories = [];
  let selectedDate = isoOf(today());
  let cursor = mondayOf(today());
  let categoryFilter = '全部';
  let regionFilter = '全部地區';
  let districtFilter = '全部區域';
  let myPos = null;
  let showVisited = false;
  const expandedIds = new Set();
  let map = null;
  let markerLayer = null;
  let markersById = new Map();
  let importRows = [];
  let realtimeClient = null;
  let reloadTimer = null;

  /* 長期間活動：event_date 是開始日、end_date 是結束日，一張卡涵蓋整個期間。 */
  const endDateOf = a => a.end_date || a.event_date;
  const isLong = a => Boolean(a.event_date && a.end_date && a.end_date > a.event_date);
  const coversDate = (a, iso) => Boolean(a.event_date) && a.event_date <= iso && iso <= endDateOf(a);
  const parseIso = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const shortDate = iso => { const [, m, d] = iso.split('-').map(Number); return `${m}/${d}`; };
  const daysBetween = (fromIso, toIso) => Math.round((parseIso(toIso) - parseIso(fromIso)) / 86400000);
  const periodLabel = a => `${shortDate(a.event_date)} – ${shortDate(endDateOf(a))}`;
  function longBadge(a) {
    const t = isoOf(today());
    if (t < a.event_date) return { text: `${shortDate(a.event_date)} 開始`, cls: 'is-upcoming' };
    if (t > endDateOf(a)) return { text: '已結束', cls: 'is-ended' };
    const left = daysBetween(t, endDateOf(a));
    if (left <= 3) return { text: left === 0 ? '今天結束' : `快結束・剩 ${left} 天`, cls: 'is-urgent' };
    return { text: `進行中・剩 ${left} 天`, cls: 'is-ongoing' };
  }

  /* 收合卡片標頭只顯示標題與剩餘時間，點開才看完整內容。 */
  function remainBadge(a) {
    if (a.status === 'idea') return { text: '想去地點', cls: 'is-upcoming' };
    if (a.status === 'visited') return { text: '已去過', cls: 'is-ended' };
    if (!a.event_date) return { text: '未排日期', cls: 'is-upcoming' };
    if (isLong(a)) return longBadge(a);
    const left = daysBetween(isoOf(today()), a.event_date);
    if (left < 0) return { text: '已結束', cls: 'is-ended' };
    if (left === 0) return { text: '今天', cls: 'is-urgent' };
    if (left === 1) return { text: '明天', cls: 'is-urgent' };
    if (left <= 3) return { text: `剩 ${left} 天`, cls: 'is-urgent' };
    return { text: `${shortDate(a.event_date)}・剩 ${left} 天`, cls: 'is-upcoming' };
  }
  function cardShell(a, detailHtml, extraCls = '') {
    const badge = remainBadge(a);
    const open = expandedIds.has(a.id);
    return `<article class="v2-card${extraCls}${open ? ' is-open' : ''}" id="v2-card-${esc(a.id)}" data-v2-card="${esc(a.id)}">
      <button type="button" class="v2-card-head" data-v2-toggle-card="${esc(a.id)}" aria-expanded="${open}">
        <span class="v2-card-title"><span class="v2-loc-tag">${esc(locPrefix(a))}</span>${esc(a.title)}</span>
        ${myPos && a.lat != null && a.lng != null ? `<span class="v2-dist">${distanceKm(myPos, a) < 1 ? Math.round(distanceKm(myPos, a) * 1000) + 'm' : distanceKm(myPos, a).toFixed(1) + 'km'}</span>` : ''}
        <span class="v2-long-badge ${badge.cls}">${esc(badge.text)}</span>
        <span class="v2-card-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
      </button>
      ${open ? `<div class="v2-card-detail">${detailHtml}</div>` : ''}</article>`;
  }

  const byDate = () => {
    const mapDates = new Map();
    for (const a of activities) {
      if (a.status !== 'scheduled' || !a.event_date) continue;
      // 長活動在期間內每一天都標記（上限 400 天，避免異常資料灌爆）
      const start = parseIso(a.event_date);
      const span = Math.min(daysBetween(a.event_date, endDateOf(a)), 400);
      for (let i = 0; i <= span; i++) {
        const iso = isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
        if (!mapDates.has(iso)) mapDates.set(iso, []);
        mapDates.get(iso).push(a);
      }
    }
    return mapDates;
  };
  const visible = a => (categoryFilter === '全部' || a.category === categoryFilter) && regionVisible(a);
  const timeLabel = a => a.start_time ? a.start_time.slice(0, 5) + (a.end_time ? `–${a.end_time.slice(0, 5)}` : '') : '時間待定';

  function renderCalendar() {
    const head = $('#v2-cal-title');
    if (!head) return;
    const now = today();
    const weekStart = mondayOf(cursor);
    const weekEnd = addDays(weekStart, 6);
    head.textContent = `${weekStart.getMonth() + 1}/${weekStart.getDate()} – ${weekEnd.getMonth() + 1}/${weekEnd.getDate()}`;
    $('#v2-cal-prev').disabled = weekStart <= mondayOf(now);
    const dates = byDate();
    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      const iso = isoOf(d);
      const count = (dates.get(iso) || []).filter(visible).length;
      const cls = ['v2-day', iso === isoOf(now) ? 'is-today' : '', iso === selectedDate ? 'is-selected' : '', d < now ? 'is-past' : ''].join(' ');
      html += `<button type="button" class="${cls}" data-v2-date="${iso}" aria-label="${iso}${count ? `，${count} 個活動` : ''}"><span>${d.getDate()}</span><small>${'●'.repeat(Math.min(count, 4))}</small></button>`;
    }
    $('#v2-cal-grid').innerHTML = html;
  }


  const REGION_ORDER = ['台北市','新北市','基隆市','桃園市','新竹市','新竹縣','苗栗縣','台中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','台南市','高雄市','屏東縣','宜蘭縣','花蓮縣','台東縣','澎湖縣','金門縣','連江縣','全台','其他地區'];
  const TAIPEI_DISTRICTS = ['中正區','大同區','中山區','松山區','大安區','萬華區','信義區','士林區','北投區','內湖區','南港區','文山區'];
  const NEWTAIPEI_DISTRICTS = ['板橋區','三重區','中和區','永和區','新莊區','新店區','樹林區','鶯歌區','三峽區','淡水區','汐止區','瑞芳區','土城區','蘆洲區','五股區','泰山區','林口區','深坑區','石碇區','坪林區','三芝區','石門區','八里區','平溪區','雙溪區','貢寮區','金山區','萬里區','烏來區'];
  const cityOf = a => {
    const text = `${a.place || ''} ${a.title || ''}`;
    if (text.includes('全台')) return '全台';
    const city = REGION_ORDER.find(c => c.length > 2 && (text.includes(c) || text.includes(c.replace('台', '臺'))));
    if (city) return city;
    if (text.includes('台北') || text.includes('臺北')) return '台北市';
    if (TAIPEI_DISTRICTS.some(d => text.includes(d))) return '台北市';
    if (NEWTAIPEI_DISTRICTS.some(d => text.includes(d))) return '新北市';
    return '其他地區';
  };
  const districtOf = a => {
    const text = `${a.place || ''} ${a.title || ''}`;
    const known = [...TAIPEI_DISTRICTS, ...NEWTAIPEI_DISTRICTS].find(d => text.includes(d));
    if (known) return known;
    return text.match(/(?:市|縣)([\u4e00-\u9fff]{1,3}(?:區|鄉|鎮|市))/)?.[1] || '其他區域';
  };
  const areaOf = a => {
    const city = cityOf(a);
    if (city === '全台' || city === '其他地區') return city;
    const district = districtOf(a);
    return `${city.replace(/[市縣]$/, '')}${district === '其他區域' ? '' : district}`;
  };
  const locPrefix = a => {
    const city = cityOf(a);
    if (city === '台北市' || city === '新北市') {
      const d = districtOf(a);
      if (d !== '其他區域') return d.replace(/(區|鄉|鎮|市)$/, '');
    }
    return city.replace(/[市縣]$/, '');
  };
  const regionVisible = a => (regionFilter === '全部地區' || cityOf(a) === regionFilter)
    && (districtFilter === '全部區域' || districtOf(a) === districtFilter);
  const distanceKm = (a, b) => {
    if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return Infinity;
    const rad = d => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  };
  const nearbyOf = a => activities
    .filter(b => b.id !== a.id && b.status !== 'visited' && distanceKm(a, b) <= 2)
    .sort((x, y) => distanceKm(a, x) - distanceKm(a, y))[0];
  const navUrl = a => {
    const query = a.lat != null && a.lng != null ? `${a.lat},${a.lng}` : (a.place || a.title);
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
  };

  function cardHtml(a) {
    const sourceUrl = safeSourceUrl(a.source_url);
    const src = sourceUrl
      ? `<a class="v2-src" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(a.source_platform || '來源')} 原貼文 ↗</a>` : '';
    const when = isLong(a)
      ? `<p>${esc(periodLabel(a))}${a.start_time ? `・每日 ${esc(timeLabel(a))}` : ''}</p>`
      : `<p>${esc(a.event_date || '')}${a.start_time ? `・${esc(timeLabel(a))}` : ''}</p>`;
    const detail = `<p><span class="v2-cat">${esc(a.category || '自訂')}</span></p>
      ${when}
      ${a.place && a.place !== a.title ? `<p>${esc(a.place)}</p>` : ''}
      ${a.summary ? `<p>${esc(a.summary)}</p>` : ''}
      ${a.notes ? `<p class="v2-place-notes">${esc(a.notes)}</p>` : ''}
      ${src}`;
    return cardShell(a, detail, isLong(a) ? ' v2-card-long' : '');
  }

  function placeCardHtml(a) {
    const sourceUrl = safeSourceUrl(a.source_url);
    const src = sourceUrl
      ? `<a class="v2-src" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(a.source_platform || '來源')} 原貼文 ↗</a>` : '';
    const nearby = a.status === 'idea' ? nearbyOf(a) : null;
    const actions = a.status === 'visited'
      ? `<button type="button" class="v2-place-btn" data-v2-restore-place="${esc(a.id)}">移回想去地點</button>`
      : `<a class="v2-place-btn" href="${esc(navUrl(a))}" target="_blank" rel="noopener noreferrer">導航</a>
         <button type="button" class="v2-place-btn" data-v2-schedule-place="${esc(a.id)}">排入日期</button>
         <button type="button" class="v2-place-btn" data-v2-visited-place="${esc(a.id)}">已去過</button>`;
    const detail = `<p><span class="v2-time">${esc(areaOf(a))}</span> <span class="v2-cat">${esc(a.category || '自訂')}</span></p>
      ${a.place && a.place !== a.title ? `<p class="v2-place-address">${esc(a.place)}</p>` : ''}
      ${a.summary ? `<p>${esc(a.summary)}</p>` : ''}
      ${a.notes ? `<p class="v2-place-notes">${esc(a.notes)}</p>` : ''}
      ${nearby ? `<p class="v2-nearby">附近可順遊：${esc(nearby.title)}（約 ${distanceKm(a, nearby).toFixed(1)} 公里）</p>` : ''}
      <div class="v2-place-actions">${actions}</div>
      <div class="v2-schedule-row" data-v2-schedule-row="${esc(a.id)}" hidden>
        <input type="date" data-v2-schedule-date="${esc(a.id)}" value="${esc(selectedDate)}" aria-label="選擇日期">
        <button type="button" class="v2-place-btn is-primary" data-v2-confirm-schedule="${esc(a.id)}">確認排入</button>
      </div>
      ${src}`;
    return cardShell(a, detail, ` v2-place-card${a.status === 'visited' ? ' is-visited' : ''}`);
  }

  function renderLists() {
    // 長活動固定在「進行中」專區只出現一次：進行中的依結束日排（快結束的在前），
    // 還沒開始的接在後面依開始日排；已結束的自動消失。
    const t = isoOf(today());
    const longList = activities
      .filter(a => a.status === 'scheduled' && isLong(a) && endDateOf(a) >= t && visible(a))
      .sort((x, y) => {
        const xOn = x.event_date <= t, yOn = y.event_date <= t;
        if (xOn !== yOn) return xOn ? -1 : 1;
        return xOn ? endDateOf(x).localeCompare(endDateOf(y))
          : x.event_date.localeCompare(y.event_date);
      });
    const longBox = $('#v2-long-box');
    if (longBox) {
      longBox.hidden = !longList.length;
      $('#v2-long-list').innerHTML = longList.map(cardHtml).join('');
    }
    const dayList = activities
      .filter(a => a.status === 'scheduled' && !isLong(a) && a.event_date === selectedDate && visible(a))
      .sort((x, y) => myPos ? distanceKm(myPos, x) - distanceKm(myPos, y) : String(x.start_time || '99').localeCompare(String(y.start_time || '99')));
    const longThatDay = activities.some(a => a.status === 'scheduled' && isLong(a) && coversDate(a, selectedDate) && visible(a));
    $('#v2-day-title').textContent = `${selectedDate} 的活動`;
    $('#v2-day-list').innerHTML = dayList.length ? dayList.map(cardHtml).join('')
      : longThatDay ? '<p class="v2-empty">這天有上面的長期間活動。</p>'
      : '<p class="v2-empty">這天還沒有活動。從 Threads／IG 看到想去的，丟給歐嗚 或按「新增」。</p>';
    const placeVisible = a => visible(a);
    const byRegion = (x, y) => REGION_ORDER.indexOf(cityOf(x)) - REGION_ORDER.indexOf(cityOf(y)) || districtOf(x).localeCompare(districtOf(y), 'zh-Hant');
    const ideas = activities.filter(a => a.status === 'idea' && placeVisible(a)).sort(byRegion);
    $('#v2-idea-list').innerHTML = ideas.length ? ideas.map(placeCardHtml).join('')
      : '<p class="v2-empty">想去地點是空的。貼給歐嗚或上傳 Google 地標檔，地點會先放在這裡。</p>';
    const visited = activities.filter(a => a.status === 'visited' && placeVisible(a)).sort(byRegion);
    const visitedBox = $('#v2-visited-box');
    if (visitedBox) {
      visitedBox.hidden = !visited.length;
      const toggle = $('#v2-visited-toggle');
      toggle.textContent = `已去過（${visited.length}）${showVisited ? ' ▾' : ' ▸'}`;
      toggle.setAttribute('aria-expanded', String(showVisited));
      const visitedList = $('#v2-visited-list');
      visitedList.hidden = !showVisited;
      visitedList.innerHTML = visited.map(placeCardHtml).join('');
    }
  }

  function ensureMap() {
    const el = $('#v2-map');
    if (!el || map || typeof L === 'undefined') return;
    map = L.map(el, { scrollWheelZoom: false }).setView([23.7, 120.95], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
  }

  function renderPins() {
    ensureMap();
    if (!map) return;
    markerLayer.clearLayers();
    markersById = new Map();
    const points = [];
    for (const a of activities) {
      if (!visible(a) || a.status === 'visited' || a.lat == null || a.lng == null) continue;
      if (a.status === 'scheduled' && !coversDate(a, selectedDate)) continue;
      const color = CAT_COLORS[a.category] || CAT_COLORS['自訂'];
      const icon = L.divIcon({ className: '', html: `<div class="v2-pin" style="background:${color}"></div>`, iconSize: [26, 26], iconAnchor: [13, 24] });
      const marker = L.marker([a.lat, a.lng], { icon }).addTo(markerLayer);
      marker.bindPopup(`<strong>${esc(a.title)}</strong><br>${esc(a.status === 'idea' ? '想去地點' : isLong(a) ? `${periodLabel(a)}・${longBadge(a).text}` : `${a.event_date} ${timeLabel(a)}`)}`);
      marker.on('click', () => highlightCard(a.id));
      markersById.set(a.id, marker);
      points.push([a.lat, a.lng]);
    }
    if (points.length) map.fitBounds(points, { padding: [36, 36], maxZoom: 14 });
    setTimeout(() => map.invalidateSize(), 60);
  }

  function highlightCard(id) {
    if (!expandedIds.has(id)) { expandedIds.add(id); renderLists(); }
    const card = document.getElementById(`v2-card-${id}`);
    if (!card) return;
    document.querySelectorAll('.v2-card.is-highlight').forEach(c => c.classList.remove('is-highlight'));
    card.classList.add('is-highlight');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderFilters() {
    const regions = REGION_ORDER.filter(c => activities.some(a => cityOf(a) === c));
    if (regionFilter !== '全部地區' && !regions.includes(regionFilter)) { regionFilter = '全部地區'; districtFilter = '全部區域'; }
    const short = c => c.replace(/[市縣]$/, '');
    $('#v2-region-filters').innerHTML = ['全部地區', ...regions].map(c => {
      const n = c === '全部地區' ? activities.length : activities.filter(a => cityOf(a) === c).length;
      return `<button type="button" class="v2-chip${c === regionFilter ? ' is-on' : ''}" data-v2-region="${esc(c)}">${esc(c === '全部地區' ? c : short(c))} ${n}</button>`;
    }).join('');
    const districtBox = $('#v2-district-filters');
    if (regionFilter === '全部地區' || regionFilter === '全台') {
      districtFilter = '全部區域';
      districtBox.hidden = true; districtBox.innerHTML = '';
    } else {
      const districts = [...new Set(activities.filter(a => cityOf(a) === regionFilter).map(districtOf))]
        .sort((x, y) => x.localeCompare(y, 'zh-Hant'));
      if (districtFilter !== '全部區域' && !districts.includes(districtFilter)) districtFilter = '全部區域';
      districtBox.hidden = false;
      districtBox.innerHTML = ['全部區域', ...districts].map(d => {
        const n = d === '全部區域' ? activities.filter(a => cityOf(a) === regionFilter).length
          : activities.filter(a => cityOf(a) === regionFilter && districtOf(a) === d).length;
        return `<button type="button" class="v2-chip v2-chip-sub${d === districtFilter ? ' is-on' : ''}" data-v2-district="${esc(d)}">${esc(d)} ${n}</button>`;
      }).join('');
    }
    $('#v2-filters').innerHTML = ['全部', ...CATEGORIES].map(c =>
      `<button type="button" class="v2-chip${c === categoryFilter ? ' is-on' : ''}" data-v2-cat="${c}">${c}</button>`).join('');
  }

  function renderAll() { renderCalendar(); renderFilters(); renderLists(); renderPins(); }

  function renderMemories() {
    const box = $('#v2-memory-list');
    if (!box) return;
    if (!memories.length) { box.innerHTML = '<p class="v2-empty">還沒有回憶卡。</p>'; return; }
    box.innerHTML = memories.map(m => {
      const photos = (Array.isArray(m.photos) ? m.photos : [])
        .map(p => typeof p === 'string' ? p : p?.url).filter(Boolean)
        .map(url => `<img src="${esc(url)}" alt="" loading="lazy">`).join('');
      const acts = (Array.isArray(m.activities) ? m.activities : [])
        .map(a => `${a.startTime ? `${a.startTime} ` : ''}${a.place || a.title || ''}`).filter(Boolean).join('、');
      return `<article class="v2-memory">
        <div class="v2-memory-head"><span>${esc(m.memory_date || '')}</span><h3>${esc(m.title)}</h3></div>
        <div class="v2-memory-body">${esc(m.summary || '')}${m.body ? `\n\n${esc(m.body)}` : ''}${acts ? `\n\n當天紀錄：${esc(acts)}` : ''}</div>
        ${photos ? `<div class="v2-memory-photos">${photos}</div>` : ''}
      </article>`;
    }).join('');
  }


  async function updatePlace(id, body) {
    await window.TripAuth.request(`/rest/v1/trip_activities?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body
    });
    await loadData();
  }

  async function loadData() {
    if (!window.TripAuth?.request) return;
    const [acts, mems] = await Promise.all([
      window.TripAuth.request('/rest/v1/trip_activities?select=*&order=event_date.asc.nullslast,start_time.asc.nullslast,created_at.asc'),
      window.TripAuth.request('/rest/v1/trip_memories?select=*&order=memory_date.desc.nullslast,created_at.desc')
    ]);
    activities = Array.isArray(acts) ? acts : [];
    memories = Array.isArray(mems) ? mems : [];
    renderAll();
    renderMemories();
  }

  function scheduleReload() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => loadData().catch(() => {}), 350);
  }

  async function startRealtime() {
    if (realtimeClient || typeof supabase === 'undefined' || !window.TripAuth?.getAccessToken) return;
    const config = window.TRIP_CLOUD_CONFIG || {};
    if (!config.url || !config.publishableKey) return;
    realtimeClient = supabase.createClient(config.url, config.publishableKey);
    const token = await window.TripAuth.getAccessToken().catch(() => null);
    if (token) realtimeClient.realtime.setAuth(token);
    realtimeClient
      .channel('trip-v2-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_activities' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_memories' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_inbox' }, () => loadInbox())
      .subscribe();
  }

  /* ---- Google Maps saved-places upload (Takeout CSV / JSON / KML) ---- */
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(c => c.trim())) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some(c => c.trim())) rows.push(row);
    if (!rows.length) return [];
    const head = rows[0].map(h => h.trim().toLowerCase());
    const pick = (r, names) => { const idx = head.findIndex(h => names.includes(h)); return idx >= 0 ? r[idx] : ''; };
    return rows.slice(1).map(r => ({
      title: pick(r, ['title', 'name', '名稱']) || r[0] || '',
      notes: pick(r, ['note', 'notes', 'comment', '備註']),
      source_url: pick(r, ['url', 'link']),
      lat: parseFloat(pick(r, ['lat', 'latitude', '緯度'])),
      lng: parseFloat(pick(r, ['lng', 'lon', 'longitude', '經度']))
    }));
  }

  function coordsFromUrl(url) {
    const m = String(url || '').match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || String(url || '').match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : { lat: NaN, lng: NaN };
  }

  function parseJsonPlaces(text) {
    const data = JSON.parse(text);
    const features = Array.isArray(data?.features) ? data.features
      : Array.isArray(data) ? data : [];
    return features.map(f => {
      const props = f.properties || f;
      const coords = f.geometry?.coordinates;
      const fromUrl = coordsFromUrl(props.google_maps_url || props.url || props.URL);
      return {
        title: props.Title || props.title || props.name || props.Name || '',
        notes: props.Comment || props.note || props.notes || '',
        source_url: props.google_maps_url || props.url || props.URL || '',
        lat: Array.isArray(coords) ? Number(coords[1]) : fromUrl.lat,
        lng: Array.isArray(coords) ? Number(coords[0]) : fromUrl.lng
      };
    });
  }

  function parseKml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    return [...doc.getElementsByTagName('Placemark')].map(pm => {
      const name = pm.getElementsByTagName('name')[0]?.textContent || '';
      const desc = pm.getElementsByTagName('description')[0]?.textContent || '';
      const coordText = pm.getElementsByTagName('coordinates')[0]?.textContent || '';
      const [lng, lat] = coordText.trim().split(',').map(Number);
      return { title: name, notes: desc.replace(/<[^>]*>/g, ' ').trim(), source_url: '', lat, lng };
    });
  }

  function inTaiwan(r) {
    return Number.isFinite(r.lat) && Number.isFinite(r.lng)
      && r.lat >= TW.latMin && r.lat <= TW.latMax && r.lng >= TW.lngMin && r.lng <= TW.lngMax;
  }

  async function handlePlacesFile(file) {
    const status = $('#v2-import-status');
    const preview = $('#v2-import-preview');
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      let rows;
      if (lower.endsWith('.kml')) rows = parseKml(text);
      else if (lower.endsWith('.json') || lower.endsWith('.geojson')) rows = parseJsonPlaces(text);
      else rows = parseCsv(text);
      rows = rows.map(r => {
        if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) Object.assign(r, coordsFromUrl(r.source_url));
        return r;
      }).filter(r => r.title.trim());
      importRows = rows.filter(inTaiwan);
      const skipped = rows.length - importRows.length;
      status.textContent = `讀到 ${rows.length} 個地標，台灣範圍內 ${importRows.length} 個${skipped ? `（略過 ${skipped} 個，含無座標或不在台灣）` : ''}。勾選要加入想去地點的：`;
      preview.hidden = !importRows.length;
      preview.innerHTML = importRows.map((r, i) =>
        `<label><input type="checkbox" data-v2-import="${i}" checked><span><strong>${esc(r.title)}</strong><br>${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}${r.notes ? ` · ${esc(r.notes.slice(0, 60))}` : ''}</span></label>`).join('');
      $('#v2-import-confirm').hidden = !importRows.length;
    } catch (error) {
      status.textContent = `讀取失敗：${error.message}。請確認是 Google Takeout 匯出的 CSV／JSON／KML。`;
    }
  }

  async function confirmImport() {
    const status = $('#v2-import-status');
    const actor = window.TripAuth?.getCurrentIdentity?.()?.actor || 'member_muse';
    const selected = [...document.querySelectorAll('[data-v2-import]:checked')]
      .map(cb => importRows[Number(cb.dataset.v2Import)]).filter(Boolean);
    if (!selected.length) { status.textContent = '沒有勾選任何地標。'; return; }
    status.textContent = `正在加入 ${selected.length} 個地標…`;
    try {
      await window.TripAuth.request('/rest/v1/trip_activities', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: selected.map(r => ({
          title: r.title.trim().slice(0, 150), place: r.title.trim().slice(0, 150),
          category: '自訂', summary: '', notes: String(r.notes || '').slice(0, 2000),
          source_platform: 'Google Maps', source_url: r.source_url || '',
          lat: r.lat, lng: r.lng, status: 'idea', created_by: actor
        }))
      });
      status.textContent = `已加入 ${selected.length} 個地標到想去地點，地圖上看得到。`;
      importRows = [];
      $('#v2-import-preview').hidden = true;
      $('#v2-import-confirm').hidden = true;
      await loadData();
    } catch (error) {
      status.textContent = `加入失敗：${error.message}`;
    }
  }

  /* ---- Add Taiwan activity form ---- */
  async function submitActivity(event) {
    event.preventDefault();
    const status = $('#v2-add-status');
    const value = id => document.getElementById(id).value.trim();
    const actor = window.TripAuth?.getCurrentIdentity?.()?.actor || 'member_muse';
    const startDate = value('v2-add-date');
    const endDate = value('v2-add-end-date');
    if (endDate && !startDate) { status.textContent = '有填結束日期的話，也要填開始日期。'; return; }
    if (endDate && endDate < startDate) { status.textContent = '結束日期不能早於開始日期。'; return; }
    const body = {
      title: value('v2-add-title'), place: value('v2-add-place'),
      category: value('v2-add-category'), event_date: startDate || null,
      start_time: value('v2-add-start') || null, end_time: value('v2-add-end') || null,
      summary: value('v2-add-summary'), notes: value('v2-add-notes'),
      source_platform: value('v2-add-platform'), source_url: value('v2-add-url'),
      lat: value('v2-add-lat') ? Number(value('v2-add-lat')) : null,
      lng: value('v2-add-lng') ? Number(value('v2-add-lng')) : null,
      status: startDate ? 'scheduled' : 'idea', created_by: actor
    };
    // 只在有填時才送 end_date：long-activities.sql 還沒跑之前，一般新增不受影響
    if (endDate && endDate > startDate) body.end_date = endDate;
    status.textContent = '正在儲存…';
    try {
      await window.TripAuth.request('/rest/v1/trip_activities', {
        method: 'POST', headers: { Prefer: 'return=minimal' }, body
      });
      status.textContent = '已儲存，行程頁即時更新。';
      event.target.reset();
      if (body.event_date) selectedDate = body.event_date;
      await loadData();
      window.TripMobileUI?.showView('itinerary');
    } catch (error) {
      status.textContent = `儲存失敗：${error.message}`;
    }
  }

  /* ---- 貼給歐嗚收件匣 (trip_inbox): 新增頁置頂 ---- */
  let inboxItems = [];
  let inboxError = '';
  const INBOX_STATUS = { pending: '待處理', done: '已整理', failed: '無法處理' };
  const WHO = { owen: '歐文', winnie: '溫妮' };

  function inboxHtml() {
    const list = inboxError
      ? `<p class="v2-empty">收件匣載入失敗：${esc(inboxError)}。請確認已執行 supabase/inbox.sql。</p>`
      : inboxItems.length ? inboxItems.map(item => `
        <div class="v2-inbox-item">
          <div class="v2-inbox-meta"><span class="v2-inbox-badge ${esc(item.status)}">${esc(INBOX_STATUS[item.status] || item.status)}</span>
          <span>${esc(WHO[item.submitted_by] || item.submitted_by || '')}</span>
          <span>${esc(String(item.created_at || '').slice(0, 16).replace('T', ' '))}</span></div>
          <div>${esc(String(item.content || '').slice(0, 300))}</div>
          ${item.result_note ? `<div class="v2-inbox-note">歐嗚：${esc(item.result_note)}</div>` : ''}
        </div>`).join('')
      : '<p class="v2-empty">還沒有貼過東西。看到想去的 IG／Threads 貼文，貼在這裡就好。</p>';
    return `<h2>貼給歐嗚 🐩</h2>
      <p>把 IG／Threads 連結或貼文文字貼進來，也可以附一張截圖。歐嗚會定時整理成活動，寫回行事曆、長活動或想去地點。</p>
      <form data-v2-inbox-form>
        <textarea data-v2-inbox-text rows="3" maxlength="5000" placeholder="貼上連結或圖文文字…"></textarea>
        <div class="v2-inbox-row">
          <label>截圖（選填）<input type="file" data-v2-inbox-image accept="image/*"></label>
          <button class="primary-button" type="submit">送給歐嗚</button>
        </div>
        <p class="v2-status" data-v2-inbox-status role="status"></p>
      </form>
      <div class="v2-inbox-list">${list}</div>`;
  }

  function renderInbox() {
    document.querySelectorAll('[data-v2-inbox]').forEach(box => {
      const draft = box.querySelector('[data-v2-inbox-text]')?.value || '';
      const file = box.querySelector('[data-v2-inbox-image]')?.files?.[0] || null;
      box.innerHTML = inboxHtml();
      if (draft) box.querySelector('[data-v2-inbox-text]').value = draft;
      if (file) { const transfer = new DataTransfer(); transfer.items.add(file); box.querySelector('[data-v2-inbox-image]').files = transfer.files; }
    });
  }

  async function loadInbox() {
    if (!window.TripAuth?.request) return;
    try {
      const rows = await window.TripAuth.request(
        '/rest/v1/trip_inbox?select=id,content,submitted_by,status,result_note,created_at,processed_at&order=created_at.desc&limit=20');
      inboxItems = Array.isArray(rows) ? rows : [];
      inboxError = '';
    } catch (error) {
      inboxError = error.message;
    }
    renderInbox();
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 1200 / img.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('圖片讀取失敗')); };
      img.src = url;
    });
  }

  async function submitInbox(form) {
    const status = form.querySelector('[data-v2-inbox-status]');
    const content = form.querySelector('[data-v2-inbox-text]').value.trim();
    const file = form.querySelector('[data-v2-inbox-image]').files?.[0];
    if (!content && !file) { status.textContent = '先貼連結／文字，或選一張截圖。'; return; }
    const identity = window.TripAuth?.getCurrentIdentity?.();
    status.textContent = '正在送出…';
    try {
      const imageData = file ? await compressImage(file) : null;
      if (imageData && imageData.length > 1500000) throw new Error('截圖太大了，請裁小一點再送');
      await window.TripAuth.request('/rest/v1/trip_inbox', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: {
          content, image_data: imageData,
          submitted_by: identity?.actor || identity?.email || 'unknown'
        }
      });
      form.reset();
      status.textContent = '送出了，歐嗚整理好會出現在行事曆。';
      await loadInbox();
    } catch (error) {
      status.textContent = `送出失敗：${error.message}`;
    }
  }

  function bind() {
    $('#v2-cal-prev')?.addEventListener('click', () => { cursor = addDays(mondayOf(cursor), -7); renderCalendar(); });
    $('#v2-cal-next')?.addEventListener('click', () => { cursor = addDays(mondayOf(cursor), 7); renderCalendar(); });
    $('#v2-cal-today')?.addEventListener('click', () => {
      const now = today();
      cursor = mondayOf(now);
      selectedDate = isoOf(now);
      renderAll();
    });
    $('#v2-visited-toggle')?.addEventListener('click', () => { showVisited = !showVisited; renderLists(); });
    $('#v2-locate-btn')?.addEventListener('click', () => {
      const status = $('#v2-locate-status');
      if (!navigator.geolocation) { status.textContent = '這個瀏覽器不支援定位'; return; }
      status.textContent = '定位中…';
      navigator.geolocation.getCurrentPosition(pos => {
        myPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const nearest = activities.filter(a => a.lat != null && a.lng != null && a.status !== 'visited')
          .sort((x, y) => distanceKm(myPos, x) - distanceKm(myPos, y))[0];
        status.textContent = nearest
          ? `已定位・最近的活動在${areaOf(nearest)}（${distanceKm(myPos, nearest).toFixed(1)}km）：${nearest.title}`
          : '已定位';
        renderAll();
        if (map) { L.circleMarker([myPos.lat, myPos.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#2b7fff', fillOpacity: 1 }).addTo(map).bindPopup('你在這裡'); }
      }, () => { status.textContent = '定位失敗，請確認已允許網站使用定位'; }, { enableHighAccuracy: true, timeout: 10000 });
    });
    document.addEventListener('click', async event => {
      const day = event.target.closest('[data-v2-date]');
      if (day) { selectedDate = day.dataset.v2Date; renderAll(); return; }
      const chip = event.target.closest('[data-v2-cat]');
      if (chip) { categoryFilter = chip.dataset.v2Cat; renderAll(); return; }
      const regionChip = event.target.closest('[data-v2-region]');
      if (regionChip) { regionFilter = regionChip.dataset.v2Region; districtFilter = '全部區域'; renderAll(); return; }
      const districtChip = event.target.closest('[data-v2-district]');
      if (districtChip) { districtFilter = districtChip.dataset.v2District; renderAll(); return; }
      const toggleBtn = event.target.closest('[data-v2-toggle-card]');
      if (toggleBtn) {
        const id = toggleBtn.dataset.v2ToggleCard;
        if (expandedIds.has(id)) expandedIds.delete(id); else expandedIds.add(id);
        renderLists();
        return;
      }
      const scheduleBtn = event.target.closest('[data-v2-schedule-place]');
      if (scheduleBtn) {
        const row = document.querySelector(`[data-v2-schedule-row="${scheduleBtn.dataset.v2SchedulePlace}"]`);
        if (row) row.hidden = !row.hidden;
        return;
      }
      const confirmBtn = event.target.closest('[data-v2-confirm-schedule]');
      if (confirmBtn) {
        const id = confirmBtn.dataset.v2ConfirmSchedule;
        const date = document.querySelector(`[data-v2-schedule-date="${id}"]`)?.value;
        if (!date) return;
        confirmBtn.disabled = true;
        try {
          selectedDate = date;
          cursor = mondayOf(parseIso(date));
          await updatePlace(id, { status: 'scheduled', event_date: date });
        } catch (error) { confirmBtn.disabled = false; alert(`排入失敗：${error.message}`); }
        return;
      }
      const visitedBtn = event.target.closest('[data-v2-visited-place]');
      if (visitedBtn) {
        visitedBtn.disabled = true;
        try { await updatePlace(visitedBtn.dataset.v2VisitedPlace, { status: 'visited' }); }
        catch (error) { visitedBtn.disabled = false; alert(`更新失敗：${error.message}`); }
        return;
      }
      const restoreBtn = event.target.closest('[data-v2-restore-place]');
      if (restoreBtn) {
        restoreBtn.disabled = true;
        try { await updatePlace(restoreBtn.dataset.v2RestorePlace, { status: 'idea' }); }
        catch (error) { restoreBtn.disabled = false; alert(`更新失敗：${error.message}`); }
        return;
      }
      const card = event.target.closest('[data-v2-card]');
      if (card && !event.target.closest('a,button,input')) {
        const marker = markersById.get(card.dataset.v2Card);
        if (marker && map) { map.setView(marker.getLatLng(), Math.max(map.getZoom(), 14)); marker.openPopup(); }
        highlightCard(card.dataset.v2Card);
      }
    });
    $('#v2-places-file')?.addEventListener('change', event => {
      const file = event.target.files?.[0];
      if (file) handlePlacesFile(file);
    });
    $('#v2-import-confirm')?.addEventListener('click', confirmImport);
    $('#v2-add-form')?.addEventListener('submit', submitActivity);
    document.addEventListener('submit', event => {
      const form = event.target.closest('[data-v2-inbox-form]');
      if (form) { event.preventDefault(); submitInbox(form); }
    });
    renderInbox();
  }

  bind();
  window.addEventListener('trip-member-ready', () => {
    loadData().catch(error => {
      const box = $('#v2-day-list');
      if (box) box.innerHTML = `<p class="v2-empty">載入台灣活動失敗：${esc(error.message)}。請確認已執行 supabase/taiwan-activities.sql。</p>`;
    });
    loadInbox();
    startRealtime();
  });
})();
