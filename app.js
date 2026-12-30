'use strict';

(() => {
  // ---------------------------------------------------------------- Settings

  // Tiers of a new list, best tier first. Every list can change its own tiers in the app.
  // The id is what gets stored with a rating, the label is what people see.
  const DEFAULT_TIERS = [
    { id: 'S+', label: 'S+', name: 'World Class', color: '#0f6e63', text: 'The best of the best' },
    { id: 'S', label: 'S', name: 'Excellent', color: '#45ad8b', text: 'Exceptional, near the top of my list' },
    { id: 'A', label: 'A', name: 'Very Good', color: '#93cf8e', text: 'Strong all round, with plenty of character' },
    { id: 'B', label: 'B', name: 'Good', color: '#d3e08a', text: 'A solid choice I would book again' },
    { id: 'C', label: 'C', name: 'Average', color: '#f4d673', text: 'Fine, with strengths and weaknesses' },
    { id: 'D', label: 'D', name: 'Below Average', color: '#f1ad63', text: 'Only worth it under certain conditions' },
    { id: 'E', label: 'E', name: 'Poor', color: '#e07f63', text: 'Only if the price is very low' },
    { id: 'F', label: 'F', name: 'Avoid', color: '#7a3038', text: 'I would not stay here' },
  ];
  const DEFAULT_TITLE = 'Hotel Tier List';
  // Colors offered for added tiers.
  const EXTRA_COLORS = ['#5b8fd6', '#9a7fd1', '#d583b5', '#8d9aa3', '#5fb7c4', '#b08968'];

  // "experienced" decides whether a rated hotel gets a solid or a dashed card.
  const STATUSES = {
    stayed: {
      label: 'Stayed there',
      experienced: true,
      icon: 'M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5',
    },
    visited: { label: 'Visited', experienced: true, icon: 'M5 13l4 4L19 7' },
    wishlist: {
      label: 'Want to go',
      experienced: false,
      icon: 'M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z',
    },
  };
  const NOTE_ICON = 'M5 7h14M5 12h14M5 17h8';

  const STORAGE_KEY = 'hotel-tier-list';
  const THEME_KEY = 'hotel-tier-list-theme'; // also read in index.html
  const BACKUP_FORMAT = 'hotel-tier-list';
  const UNRATED = 'unrated';
  const LIMITS = {
    title: 60,
    tiers: 12,
    tierLabel: 3,
    tierName: 30,
    tierText: 60,
    name: 60,
    location: 40,
    note: 500,
    undo: 60,
    backupBytes: 20_000_000,
    imageBytes: 20_000_000,
  };

  // Logos are scaled to this size, so a few hundred of them fit into the browser's storage.
  const LOGO = { width: 344, height: 168, padding: 16, maxLength: 150_000 };
  const LOGO_PATTERN = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

  // ------------------------------------------------------------------- State

  const ID_PATTERN = /^h-[a-z0-9]{4,24}$/;
  const LIST_PATTERN = /^l-[a-z0-9]{4,24}$/;
  const TIER_PATTERN = /^(?:S\+|[SABCDEF]|t-[a-z0-9]{4,24})$/;

  /**
   * All lists: id -> { title, tiers, hotels }
   * tiers: [{ id, label, name, color, text }], best first
   * hotels: id -> { name, location?, logo?, tier?, order?, status?, note? }
   */
  let lists = {};
  let listId = null;
  let hotels = {}; // hotels of the open list
  let tiers = []; // tiers of the open list
  let history = []; // earlier states: [{ lists, listId }]
  let currentId = null; // hotel shown in the dialog
  let editingId = null; // hotel being edited in the form, null when adding
  let quick = null; // quick rating session: { skipped: Set, back: [{ id, rated }] }
  let drag = null;
  let experiencedOnly = false;
  let noteIsNew = true; // the first keystroke in a note creates one undo step

  const tiles = new Map();
  const zones = {}; // tier id -> element that holds its cards

  // ----------------------------------------------------------------- Helpers

  const $ = (id) => document.getElementById(id);

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    return svg;
  }

  /** Shows an element above everything else, including open dialogs. */
  function float(element, visible) {
    if (!element.showPopover) return;
    if (element.matches(':popover-open')) element.hidePopover();
    if (visible) element.showPopover();
  }

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    float($('toast'), Boolean(message));
    clearTimeout(toastTimer);
    if (message) toastTimer = setTimeout(() => toast(''), 3200);
  }

  const tidy = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const searchable = (text) => text.toLowerCase().replace(/[’']/g, '');
  const newId = (prefix = 'h-') =>
    prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8).padEnd(6, '0');

  // Everything read from storage or a file goes through the functions below.

  /** Returns a valid hotel, or null. Ratings in tiers that do not exist are dropped. */
  function sanitize(raw, allowedTiers = tiers) {
    if (!raw || typeof raw !== 'object') return null;
    const name = tidy(raw.name, LIMITS.name);
    if (!name) return null;
    const hotel = { name };
    const location = tidy(raw.location, LIMITS.location);
    if (location) hotel.location = location;
    if (typeof raw.logo === 'string' && raw.logo.length <= LOGO.maxLength && LOGO_PATTERN.test(raw.logo)) {
      hotel.logo = raw.logo;
    }
    if (allowedTiers.some((tier) => tier.id === raw.tier)) {
      hotel.tier = raw.tier;
      hotel.order = Number.isFinite(raw.order) ? raw.order : 0;
    }
    if (typeof raw.status === 'string' && Object.hasOwn(STATUSES, raw.status)) hotel.status = raw.status;
    if (typeof raw.note === 'string' && raw.note) hotel.note = raw.note.slice(0, LIMITS.note);
    return hotel;
  }

  /** Returns valid tiers, or the default ones when there are none. */
  function sanitizeTiers(raw) {
    const result = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      const valid = item && TIER_PATTERN.test(item.id) && /^#[0-9a-f]{6}$/i.test(item.color);
      if (!valid || result.length === LIMITS.tiers || result.some((tier) => tier.id === item.id)) continue;
      const name = tidy(item.name, LIMITS.tierName);
      const label = [...tidy(item.label, 20)].slice(0, LIMITS.tierLabel).join('') || name.slice(0, 1) || '?';
      result.push({ id: item.id, label, name, color: item.color, text: tidy(item.text, LIMITS.tierText) });
    }
    return result.length ? result : DEFAULT_TIERS.map((tier) => ({ ...tier }));
  }

  function sanitizeList(raw) {
    const list = {
      title: tidy(raw?.title, LIMITS.title) || DEFAULT_TITLE,
      tiers: sanitizeTiers(raw?.tiers),
      hotels: {},
    };
    for (const [id, value] of Object.entries(raw?.hotels && typeof raw.hotels === 'object' ? raw.hotels : {})) {
      const hotel = ID_PATTERN.test(id) && sanitize(value, list.tiers);
      if (hotel) list.hotels[id] = hotel;
    }
    return list;
  }

  /** Reads { lists } and also the older format, which had a single list without a title. */
  function sanitizeLists(raw, oldHotels) {
    if (!raw?.lists || typeof raw.lists !== 'object') return { [newId('l-')]: sanitizeList({ hotels: oldHotels }) };
    const valid = Object.entries(raw.lists).filter(([id, list]) => LIST_PATTERN.test(id) && list);
    return Object.fromEntries(valid.map(([id, list]) => [id, sanitizeList(list)]));
  }

  const isExperienced = (id) => Boolean(STATUSES[hotels[id].status]?.experienced);
  const tierOf = (id) => hotels[id].tier || UNRATED;
  const tierById = (id) => tiers.find((tier) => tier.id === id);
  const locations = () =>
    [...new Set(Object.values(hotels).map((hotel) => hotel.location))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  /** Ids in one tier, in display order. Unrated hotels are sorted by name. */
  function idsIn(tier) {
    const byName = (a, b) => hotels[a].name.localeCompare(hotels[b].name);
    const byOrder = (a, b) => hotels[a].order - hotels[b].order || byName(a, b);
    return Object.keys(hotels)
      .filter((id) => tierOf(id) === tier)
      .sort(tier === UNRATED ? byName : byOrder);
  }

  function matchesFilter(id) {
    const hotel = hotels[id];
    const query = searchable($('search').value.trim());
    const location = $('filter-location').value;
    const status = $('filter-status').value;
    return (
      (!query || searchable(hotel.name).includes(query)) &&
      (!location || hotel.location === location) &&
      (!status || hotel.status === status) &&
      (!experiencedOnly || isExperienced(id))
    );
  }

  // ----------------------------------------------------------------- Storage

  const STORAGE_NOTE = $('storage-note').textContent;

  /** Makes a list the open one and builds its board. */
  function bind(id) {
    listId = id;
    ({ hotels, tiers } = lists[id]);
    buildBoard();
  }

  function load() {
    let data = {};
    try {
      const text = localStorage.getItem(STORAGE_KEY) || '{}';
      try {
        data = JSON.parse(text);
      } catch {
        // Start empty, but keep the unreadable data instead of overwriting it.
        localStorage.setItem(STORAGE_KEY + '-damaged', text);
        toast('Your saved lists could not be read. Load a backup if you have one.');
      }
    } catch {
      // No access to the storage at all.
    }
    lists = sanitizeLists(data, data);
    if (!Object.keys(lists).length) lists = sanitizeLists({});
    bind([listId, data.current].find((id) => id && Object.hasOwn(lists, id)) || Object.keys(lists)[0]);
  }

  /** Returns false when the browser refuses, for example because its storage is full. */
  function save() {
    let saved = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, current: listId, lists }));
    } catch {
      saved = false;
    }
    $('storage-note').textContent = saved
      ? STORAGE_NOTE
      : 'This browser could not save your latest changes. Save a backup before you close the page.';
    return saved;
  }

  // ----------------------------------------------------------------- Changes

  /** Remembers the current state, so that the next change can be undone. */
  function remember() {
    const copy = Object.entries(lists).map(([id, list]) => [id, { ...list, hotels: { ...list.hotels } }]);
    history.push({ listId, lists: Object.fromEntries(copy) });
    if (history.length > LIMITS.undo) history.shift();
  }

  /** Applies [[id, hotel or null], ...] to the open list. Returns whether it could be saved. */
  function apply(changes, message, undoable = true) {
    if (undoable) remember();
    for (const [id, value] of changes) {
      const hotel = value && sanitize(value);
      if (hotel) {
        hotels[id] = hotel;
      } else {
        delete hotels[id];
        tiles.delete(id);
      }
    }
    const saved = save();
    draw();
    if (message) toast(message);
    return saved;
  }

  /** Changes lists or tiers as one undoable step, then opens the given list. */
  function applyToLists(change, id, message) {
    const canSave = save();
    remember();
    change();
    openList(id);
    toast(message);
    if (!canSave || save()) return;
    undo();
    toast('Not enough storage in this browser. Nothing was changed.');
  }

  function undo() {
    const step = history.pop();
    if (!step) return;
    lists = step.lists;
    openList(step.listId);
    toast('Undone');
  }

  function clearFilters() {
    for (const field of ['search', 'filter-location', 'filter-status']) $(field).value = '';
    experiencedOnly = false;
    $('filter-experienced').setAttribute('aria-pressed', false);
  }

  /** Adds hotels. Filters that would hide them right away are cleared. */
  function addHotels(changes, message) {
    const saved = apply(changes, message);
    if (saved && changes.some(([id]) => !matchesFilter(id))) {
      clearFilters();
      draw();
      toast(`${message}. Filters cleared.`);
    }
    return saved;
  }

  function openList(id) {
    endDrag(false);
    if (id !== listId) {
      clearFilters();
      zones[UNRATED].scrollLeft = 0;
    }
    tiles.clear();
    bind(id);
    save();
    draw();
  }

  /** Puts a hotel into a tier, at the end or at the given position. */
  function rate(id, tier, position) {
    const hotel = { ...hotels[id] };
    if (tier === UNRATED) {
      if (!hotel.tier) return;
      delete hotel.tier;
      delete hotel.order;
      apply([[id, hotel]], `${hotel.name} is unrated again`);
      return;
    }
    const others = idsIn(tier).filter((other) => other !== id);
    const index = position ?? others.length;
    others.splice(index, 0, id);
    hotel.tier = tier;
    const changes = others.map((other, order) => [other, { ...(other === id ? hotel : hotels[other]), order }]);
    apply(changes, `${hotel.name} → ${tierById(tier).label}`);
  }

  // ----------------------------------------------------------------- Drawing

  /** Shrinks the font when a hotel name contains a very long word. */
  function nameSize(name, width, largest) {
    const longest = Math.max(...name.split(/[\s-]+/).map((word) => word.length));
    return Math.max(9, Math.min(largest, Math.floor(width / (longest * 0.64))));
  }

  /** Dark or white text, whichever is easier to read on the color. */
  function inkOn(color) {
    const [r, g, b] = [1, 3, 5].map((start) => {
      const value = parseInt(color.slice(start, start + 2), 16) / 255;
      return value <= 0.04 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.209 ? '#14212b' : '#ffffff';
  }

  function colorize(element, color) {
    element.style.setProperty('--tier', color);
    element.style.setProperty('--tier-ink', inkOn(color));
  }

  /** Creates the tier rows and the tier buttons in the rating window. */
  function buildBoard() {
    for (const id of Object.keys(zones)) if (id !== UNRATED) delete zones[id];
    const parts = tiers.map((tier) => {
      const label = () => {
        const letter = make('b', [...tier.label].length > 2 ? 'long' : '', tier.label);
        const text = make('span', '', tier.name);
        text.append(make('small', '', tier.text));
        return [letter, text];
      };
      const row = make('section', 'row');
      const heading = make('h2');
      const zone = make('div', 'zone');
      colorize(row, tier.color);
      heading.append(...label());
      zone.dataset.zone = tier.id;
      zones[tier.id] = zone;
      row.append(heading, zone);

      const button = make('button');
      button.dataset.tier = tier.id;
      colorize(button, tier.color);
      button.append(...label());
      return { row, button };
    });
    $('board').replaceChildren(...parts.map((part) => part.row));
    $('tier-buttons').replaceChildren(...parts.map((part) => part.button));
  }

  /** The title doubles as the menu for switching lists. */
  function drawLists() {
    const { title } = lists[listId];
    $('title').textContent = title;
    document.title = title === DEFAULT_TITLE ? title : `${title} – ${DEFAULT_TITLE}`;
    $('list-items').replaceChildren(
      ...Object.entries(lists).map(([id, list]) => {
        const count = Object.keys(list.hotels).length;
        const button = make('button', '', list.title);
        button.dataset.list = id;
        if (id === listId) button.setAttribute('aria-current', 'true');
        button.append(make('small', '', count === 1 ? '1 hotel' : `${count} hotels`));
        return button;
      }),
    );
  }

  function tile(id) {
    const hotel = hotels[id];
    let button = tiles.get(id);
    if (!button) {
      button = make('button', 'tile');
      button.type = 'button';
      button.dataset.id = id;
      const logo = make('img', 'logo');
      logo.alt = '';
      logo.draggable = false;
      button.append(logo, make('span', 'name'), make('span', 'foot'));
      tiles.set(id, button);
    }
    const [logo, name, foot] = button.children;
    const status = STATUSES[hotel.status];
    const unseen = Boolean(hotel.tier) && !isExperienced(id);

    logo.hidden = !hotel.logo;
    if (hotel.logo && logo.src !== hotel.logo) logo.src = hotel.logo;
    button.classList.toggle('has-logo', Boolean(hotel.logo));
    name.textContent = hotel.name;
    name.style.setProperty('--name-size', nameSize(hotel.name, 114, 16) + 'px');
    foot.replaceChildren(
      ...(hotel.location ? [make('span', '', hotel.location)] : []),
      ...[status?.icon, hotel.note && NOTE_ICON].filter(Boolean).map(icon),
    );
    foot.hidden = !foot.children.length;

    button.classList.toggle('unseen', unseen);
    button.hidden = !matchesFilter(id);
    button.title = [
      [hotel.name, hotel.location].filter(Boolean).join(' · '),
      status?.label,
      unseen && 'Not experienced yet',
      hotel.note,
    ]
      .filter(Boolean)
      .join('\n');
    button.setAttribute(
      'aria-label',
      [
        hotel.name,
        hotel.location,
        hotel.tier ? 'tier ' + tierById(hotel.tier).label : 'unrated',
        status?.label,
        unseen && 'not experienced yet',
      ]
        .filter(Boolean)
        .join(', '),
    );
    return button;
  }

  function hintFor(tier, ids, total, ratedCount) {
    if (tier === tiers[0].id && total && !ratedCount) return 'Drag a hotel here, or tap one below.';
    if (tier !== UNRATED) return '';
    if (!total) return 'No hotels yet. Add the first ones you want to rank.';
    if (!ids.length) return 'Everything is rated. Drag a hotel here to take its rating back.';
    if (!ids.some(matchesFilter)) return 'No unrated hotel matches the filter.';
    return '';
  }

  function drawLocations() {
    const list = locations();
    const select = $('filter-location');
    const selected = select.value;
    select.replaceChildren(new Option('All locations', ''), ...list.map((name) => new Option(name, name)));
    select.value = list.includes(selected) ? selected : '';
    $('locations').replaceChildren(...list.map((name) => new Option(name)));
  }

  function draw() {
    if (drag?.active) return;
    drawLists();
    drawLocations();

    const focused = document.activeElement;
    const all = Object.keys(hotels);
    const rated = all.filter((id) => hotels[id].tier);
    const unratedCount = all.length - rated.length;

    for (const tier of [...tiers.map(({ id }) => id), UNRATED]) {
      const zone = zones[tier];
      const ids = idsIn(tier);
      const children = ids.map(tile);
      const hint = hintFor(tier, ids, all.length, rated.length);
      if (hint) children.push(make('p', 'hint', hint));
      if (children.length !== zone.children.length || children.some((child, i) => child !== zone.children[i])) {
        const scroll = zone.scrollLeft;
        zone.replaceChildren(...children);
        zone.scrollLeft = scroll;
      }
    }
    if (focused?.classList.contains('tile') && focused.isConnected) focused.focus({ preventScroll: true });

    const unseen = rated.filter((id) => !isExperienced(id)).length;
    $('count').replaceChildren(
      make('b', '', rated.length),
      ` of ${all.length} rated`,
      ...(unseen ? [make('i', 'swatch'), `${unseen} not experienced yet`] : []),
    );
    $('tray-title').textContent = `Unrated: ${unratedCount}`;

    // Progress bar: one segment per tier, sized by the number of hotels in it.
    $('progress').hidden = $('count').hidden = !all.length;
    $('progress').replaceChildren(
      ...tiers
        .map((tier) => {
          const segment = make('i');
          segment.style.background = tier.color;
          segment.style.flexGrow = idsIn(tier.id).length;
          return segment;
        })
        .filter((segment) => segment.style.flexGrow > 0),
    );
    $('progress').style.setProperty('--rated', all.length ? rated.length / all.length : 0);

    const activeFilters =
      ['search', 'filter-location', 'filter-status'].filter((id) => $(id).value.trim()).length +
      Number(experiencedOnly);
    $('filter-toggle').textContent = activeFilters ? `Filter (${activeFilters})` : 'Filter';
    $('filter-toggle').classList.toggle('on', activeFilters > 0);
    $('undo').disabled = !history.length;
    $('quick').disabled = !unratedCount;
    $('show-all').hidden = $('scroll-left').hidden = $('scroll-right').hidden = !unratedCount;
  }

  // ------------------------------------------------------------ Hotel dialog

  function show(id) {
    if (currentId !== id) noteIsNew = true;
    currentId = id;
    const hotel = hotels[id];
    const siblings = hotel.tier ? idsIn(hotel.tier) : [];
    const position = siblings.indexOf(id);

    $('hotel-tier').textContent = quick
      ? `${idsIn(UNRATED).filter(matchesFilter).length} left to rate`
      : hotel.tier
        ? 'Tier ' + tierById(hotel.tier).label
        : 'Unrated';
    $('hotel-name').textContent = hotel.name;
    $('hotel-location').textContent = hotel.location || '';
    $('hotel-location').hidden = !hotel.location;
    for (const button of $('tier-buttons').children) {
      button.setAttribute('aria-pressed', button.dataset.tier === hotel.tier);
    }
    for (const button of $('status-buttons').children) {
      button.setAttribute('aria-pressed', button.dataset.status === hotel.status);
    }
    $('note').value = hotel.note || '';
    $('logo-preview').hidden = $('logo-remove').hidden = !hotel.logo;
    if (hotel.logo) $('logo-preview').src = hotel.logo;
    $('logo-text').textContent = hotel.logo ? 'Replace logo' : 'Drop a logo here, or click to choose one';

    $('edit-actions').hidden = Boolean(quick);
    $('quick-actions').hidden = !quick;
    $('move-up').hidden = $('move-down').hidden = $('unrate').hidden = !hotel.tier;
    $('move-up').disabled = position < 1;
    $('move-down').disabled = position > siblings.length - 2;
    if (quick) $('quick-back').disabled = !quick.back.length;
    if (!$('hotel-dialog').open) $('hotel-dialog').showModal();
  }

  function pickTier(tier) {
    const id = currentId;
    if (quick) {
      quick.back.push({ id, rated: true });
      rate(id, tier);
      showNext();
    } else {
      if (tierOf(id) !== tier) rate(id, tier);
      $('hotel-dialog').close();
    }
  }

  function move(step) {
    const tier = tierOf(currentId);
    rate(currentId, tier, idsIn(tier).indexOf(currentId) + step);
    show(currentId);
  }

  // Quick rating walks through all unrated hotels that match the filter.
  function showNext() {
    const next = idsIn(UNRATED).find((id) => matchesFilter(id) && !quick.skipped.has(id));
    if (next) {
      show(next);
      return;
    }
    const skipped = quick.skipped.size;
    $('hotel-dialog').close();
    toast(skipped ? `Done, ${skipped} skipped` : 'Everything is rated');
  }

  function skip() {
    quick.skipped.add(currentId);
    quick.back.push({ id: currentId, rated: false });
    showNext();
  }

  function stepBack() {
    const { id, rated } = quick.back.pop();
    if (rated) rate(id, UNRATED);
    quick.skipped.delete(id);
    show(id);
  }

  // ------------------------------------------------------------------- Logos

  async function openImage(file) {
    if (file.size > LIMITS.imageBytes) throw new Error('too large');
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Finds the logo inside the picture and a background that suits it. */
  function inspect(ctx, width, height) {
    const { data } = ctx.getImageData(0, 0, width, height);
    const pixel = (x, y) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
    const corners = [pixel(0, 0), pixel(width - 1, 0), pixel(0, height - 1), pixel(width - 1, height - 1)];
    const distance = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    const transparent = corners.some((corner) => corner[3] < 250);
    const flat = !transparent && corners.every((corner) => distance(corner, corners[0]) < 24);
    if (!transparent && !flat) return { photo: true };

    let [left, top, right, bottom, count, light] = [width, height, -1, -1, 0, 0];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = pixel(x, y);
        if (transparent ? color[3] < 24 : distance(color, corners[0]) < 28) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        count++;
        if (Math.min(color[0], color[1], color[2]) > 200) light++;
      }
    }
    if (!count) throw new Error('empty image');
    // A white logo on a transparent background would be invisible on a white card.
    const [r, g, b] = corners[0];
    const background = flat ? `rgb(${r}, ${g}, ${b})` : light > count / 2 ? '#17252f' : '#ffffff';
    return { background, x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
  }

  /** Turns any image file into a small card logo: trimmed, centered, on a fitting background. */
  async function makeLogo(file) {
    const image = await openImage(file);
    const [naturalWidth, naturalHeight] = [image.naturalWidth || 600, image.naturalHeight || 300];
    const vector = file.type === 'image/svg+xml';
    const zoom = Math.min(vector ? Infinity : 1, 1000 / Math.max(naturalWidth, naturalHeight));
    const source = make('canvas');
    source.width = Math.max(1, Math.round(naturalWidth * zoom));
    source.height = Math.max(1, Math.round(naturalHeight * zoom));
    const sourceCtx = source.getContext('2d', { willReadFrequently: true });
    sourceCtx.drawImage(image, 0, 0, source.width, source.height);
    const found = inspect(sourceCtx, source.width, source.height);

    const card = make('canvas');
    card.width = LOGO.width;
    card.height = LOGO.height;
    const ctx = card.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if (found.photo) {
      const scale = Math.max(card.width / source.width, card.height / source.height);
      const [width, height] = [source.width * scale, source.height * scale];
      ctx.drawImage(source, (card.width - width) / 2, (card.height - height) / 2, width, height);
    } else {
      ctx.fillStyle = found.background;
      ctx.fillRect(0, 0, card.width, card.height);
      const room = 2 * LOGO.padding;
      const scale = Math.min((card.width - room) / found.width, (card.height - room) / found.height);
      const [width, height] = [found.width * scale, found.height * scale];
      const place = [(card.width - width) / 2, (card.height - height) / 2, width, height];
      ctx.drawImage(source, found.x, found.y, found.width, found.height, ...place);
    }
    // Browsers that cannot write WebP return PNG here, which can get large.
    const logo = card.toDataURL('image/webp', 0.9);
    return logo.length <= LOGO.maxLength ? logo : card.toDataURL('image/jpeg', 0.85);
  }

  const nameKey = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  /** "grand-example_logo.png" becomes "Grand Example". */
  function nameFromFile(filename) {
    const words = filename
      .replace(/\.[^.]+$/, '')
      .split(/[\s_.+-]+/)
      .filter((word) => word && !/^logos?$/i.test(word));
    const name = words.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
    return tidy(name, LIMITS.name) || 'New hotel';
  }

  /**
   * One image with a target becomes the logo of that hotel. Otherwise every image goes to the
   * hotel named like the file, and a new hotel is added when there is none.
   */
  async function addLogos(files, targetId = null) {
    const images = [...files].filter((file) => file.type.startsWith('image/'));
    if (!images.length) return toast('Only image files work as logos');
    const startedIn = listId;
    const results = await Promise.all(images.map((file) => makeLogo(file).catch(() => null)));
    if (listId !== startedIn && lists[startedIn]) openList(startedIn);
    const failed = results.filter((logo) => !logo).length;
    const target = images.length === 1 && hotels[targetId] ? targetId : null;

    const changes = new Map();
    const idByName = new Map(Object.entries(hotels).map(([id, hotel]) => [nameKey(hotel.name), id]));
    let added = 0;
    results.forEach((logo, i) => {
      if (!logo) return;
      const name = nameFromFile(images[i].name);
      let id = target || idByName.get(nameKey(name));
      if (!id) {
        id = newId();
        idByName.set(nameKey(name), id);
        added++;
      }
      changes.set(id, { ...(hotels[id] || { name }), logo });
    });
    if (!changes.size) return toast(failed === 1 ? 'This image could not be read' : 'These images could not be read');

    const count = changes.size;
    const first = [...changes.values()][0].name;
    let message = count === 1 ? `Logo added to ${first}` : `${count} logos added`;
    if (added) message = added === 1 && count === 1 ? `${first} added` : `${message}, ${added} as new hotels`;
    if (failed) message += `, ${failed} could not be read`;
    const couldSave = save();
    if (!(added ? addHotels : apply)([...changes], message) && couldSave) {
      undo();
      toast('Not enough storage in this browser for more logos');
    }
    if (currentId && hotels[currentId] && $('hotel-dialog').open) show(currentId);
  }

  // Dropping image files from the computer. Moving cards uses pointer events, see further below.
  let dropTimer;

  function clearDrop() {
    clearTimeout(dropTimer);
    float($('drop-hint'), false);
    $('drop-hint').hidden = true;
    document.querySelectorAll('.drop').forEach((element) => element.classList.remove('drop'));
  }

  function dropTarget(event) {
    if ($('hotel-dialog').open) return { id: currentId, element: $('logo-box') };
    const element = event.target.closest?.('main .tile');
    return { id: element?.dataset.id ?? null, element };
  }

  const formIsOpen = () => ['form-dialog', 'list-dialog', 'tier-dialog'].some((id) => $(id).open);
  const dragHas = (event, type) => [...(event.dataTransfer?.types || [])].includes(type);

  addEventListener('dragover', (event) => {
    const files = dragHas(event, 'Files');
    if (!files && !dragHas(event, 'text/uri-list')) return;
    event.preventDefault();
    clearDrop();
    if (!files || formIsOpen()) return;
    event.dataTransfer.dropEffect = 'copy';
    const { id, element } = dropTarget(event);
    element?.classList.add('drop');
    toast('');
    $('drop-hint').hidden = false;
    $('drop-hint').textContent = id
      ? `Drop to set the logo of ${hotels[id].name}`
      : 'Drop on a hotel to set its logo, or here to add a new hotel';
    float($('drop-hint'), true);
    dropTimer = setTimeout(clearDrop, 600);
  });
  addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) clearDrop();
  });
  addEventListener('drop', (event) => {
    const files = dragHas(event, 'Files');
    if (!files && !dragHas(event, 'text/uri-list')) return;
    event.preventDefault();
    clearDrop();
    if (formIsOpen()) return;
    if (!event.dataTransfer.files.length) return toast('Save the image to your computer first, then drop the file');
    addLogos(event.dataTransfer.files, dropTarget(event).id);
  });

  // -------------------------------------------------------- Add and edit form

  function openForm(id = null) {
    editingId = id;
    const hotel = id && hotels[id];
    $('form-title').textContent = hotel ? 'Edit hotel' : 'Add hotels';
    $('names-label').textContent = hotel ? 'Name' : 'Names, one per line';
    $('names').rows = hotel ? 1 : 5;
    $('names').value = hotel ? hotel.name : '';
    $('location').value = hotel?.location || '';
    $('form-submit').textContent = hotel ? 'Save' : 'Add';
    $('form-dialog').showModal();
    $('names').focus();
  }

  function submitForm(event) {
    event.preventDefault();
    const location = tidy($('location').value, LIMITS.location);

    if (editingId) {
      const name = tidy($('names').value, LIMITS.name);
      const id = editingId;
      if (!name) return;
      $('form-dialog').close();
      apply([[id, { ...hotels[id], name, location }]], 'Saved');
      show(id);
      return;
    }

    const key = (hotel) => searchable(hotel.name) + '|' + searchable(hotel.location || '');
    const known = new Set(Object.values(hotels).map(key));
    const added = [];
    let duplicates = 0;
    for (const line of $('names').value.split('\n')) {
      const hotel = sanitize({ name: line, location });
      if (!hotel) continue;
      if (known.has(key(hotel))) {
        duplicates++;
        continue;
      }
      known.add(key(hotel));
      added.push([newId(), hotel]);
    }
    if (!added.length) {
      toast(duplicates ? 'Already on your list' : 'Enter at least one name');
      return;
    }
    $('form-dialog').close();
    const what = added.length === 1 ? added[0][1].name : `${added.length} hotels`;
    addHotels(added, `${what} added` + (duplicates ? `, ${duplicates} already on your list` : ''));
  }

  // ------------------------------------------------------------------- Lists

  let renamingList = false;

  function openListForm(rename) {
    renamingList = rename;
    const { title } = lists[listId];
    $('list-form-title').textContent = rename ? 'Rename or delete list' : 'New list';
    $('list-title').value = rename ? title : '';
    $('list-tiers-field').hidden = rename;
    $('list-tiers').replaceChildren(
      new Option('Standard tiers', 'standard'),
      new Option(`Same tiers as “${title}”`, 'same'),
    );
    if (JSON.stringify(tiers) !== JSON.stringify(DEFAULT_TIERS)) $('list-tiers').value = 'same';
    $('list-delete').hidden = !rename || Object.keys(lists).length < 2;
    $('list-submit').textContent = rename ? 'Save' : 'Create list';
    $('list-dialog').showModal();
    $('list-title').focus();
  }

  function submitListForm(event) {
    event.preventDefault();
    const title = tidy($('list-title').value, LIMITS.title);
    if (!title) return;
    $('list-dialog').close();
    if (renamingList) {
      applyToLists(() => (lists[listId] = { ...lists[listId], title }), listId, 'List renamed');
      return;
    }
    const id = newId('l-');
    const list = sanitizeList({ title, tiers: $('list-tiers').value === 'same' ? tiers : DEFAULT_TIERS });
    applyToLists(() => (lists[id] = list), id, `${title} created`);
  }

  function deleteList() {
    const { title } = lists[listId];
    const ids = Object.keys(lists);
    const next = ids[ids.indexOf(listId) + 1] || ids.at(-2);
    $('list-dialog').close();
    applyToLists(() => delete lists[listId], next, `${title} deleted. You can undo this.`);
  }

  // ------------------------------------------------------------- Tier editor

  const tierRows = () => [...$('tier-rows').children];

  function tierRow(tier) {
    const row = make('div', 'tier-row');
    row.dataset.id = tier.id;
    const input = (name, max, label, placeholder) => {
      const element = make('input', name);
      element.value = tier[name];
      element.maxLength = max;
      element.placeholder = placeholder;
      element.setAttribute('aria-label', label);
      element.autocomplete = 'off';
      return element;
    };
    const button = (className, label, path, action) => {
      const element = make('button', className);
      element.type = 'button';
      element.setAttribute('aria-label', label);
      element.append(icon(path));
      element.onclick = () => {
        action();
        updateTierEditor();
      };
      return element;
    };

    const color = make('input', 'color');
    color.type = 'color';
    color.value = tier.color;
    color.setAttribute('aria-label', 'Color');
    color.oninput = () => colorize(row, color.value);
    colorize(row, tier.color);

    const label = input('label', LIMITS.tierLabel, 'Short label', 'A');
    label.required = true;
    const up = button('up', 'Move tier up', 'M12 19V5M6 11l6-6 6 6', () => {
      row.previousElementSibling.before(row);
      (up.disabled ? down : up).focus();
    });
    const down = button('down', 'Move tier down', 'M12 5v14M6 13l6 6 6-6', () => {
      row.nextElementSibling.after(row);
      (down.disabled ? up : down).focus();
    });
    const remove = button('remove', 'Delete tier', 'M6 6l12 12M18 6L6 18', () => row.remove());
    row.append(
      label,
      color,
      input('name', LIMITS.tierName, 'Name', 'Name'),
      input('text', LIMITS.tierText, 'Description', 'Description (optional)'),
      up,
      down,
      remove,
    );
    return row;
  }

  function updateTierEditor() {
    const rows = tierRows();
    rows.forEach((row, i) => {
      row.querySelector('.up').disabled = i === 0;
      row.querySelector('.down').disabled = i === rows.length - 1;
      row.querySelector('.remove').disabled = rows.length === 1;
    });
    $('tier-add').disabled = rows.length >= LIMITS.tiers;
    const kept = new Set(rows.map((row) => row.dataset.id));
    const affected = Object.values(hotels).filter((hotel) => hotel.tier && !kept.has(hotel.tier)).length;
    $('tier-warning').textContent = affected
      ? `${affected === 1 ? '1 hotel loses its rating and becomes' : `${affected} hotels lose their rating and become`} unrated when you save.`
      : '';
  }

  function openTierEditor() {
    $('tier-rows').replaceChildren(...tiers.map(tierRow));
    updateTierEditor();
    $('tier-dialog').showModal();
  }

  function addTier() {
    const used = tierRows().map((row) => row.querySelector('.color').value);
    const color = EXTRA_COLORS.find((candidate) => !used.includes(candidate)) || EXTRA_COLORS[0];
    const row = tierRow({ id: newId('t-'), label: '', name: '', color, text: '' });
    $('tier-rows').append(row);
    updateTierEditor();
    row.scrollIntoView({ block: 'nearest' });
    row.querySelector('.label').focus();
  }

  function submitTiers(event) {
    event.preventDefault();
    const edited = sanitizeTiers(
      tierRows().map((row) => {
        const value = (name) => row.querySelector('.' + name).value;
        return {
          id: row.dataset.id,
          label: value('label'),
          name: value('name'),
          color: value('color'),
          text: value('text'),
        };
      }),
    );
    $('tier-dialog').close();
    if (JSON.stringify(edited) === JSON.stringify(tiers)) return;
    applyToLists(
      () => (lists[listId] = sanitizeList({ ...lists[listId], tiers: edited })),
      listId,
      'Tiers saved. You can undo this.',
    );
  }

  // ------------------------------------------------------------------- Theme

  const systemDark = matchMedia('(prefers-color-scheme: dark)');

  function applyTheme() {
    const choice = $('theme').value;
    const dark = choice === 'dark' || (choice === 'system' && systemDark.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const background = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]').content = background;
  }

  function loadTheme() {
    try {
      $('theme').value = localStorage.getItem(THEME_KEY) || 'system';
    } catch {
      $('theme').value = 'system';
    }
    applyTheme();
  }

  // -------------------------------------------------------- Export and backup

  const exportIds = (tier) => idsIn(tier).filter((id) => !experiencedOnly || isExperienced(id));

  function download(filename, blob) {
    const link = make('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  function listAsText() {
    return tiers
      .filter((tier) => exportIds(tier.id).length)
      .map((tier) => {
        const names = exportIds(tier.id).map((id) => hotels[id].name + (isExperienced(id) ? '' : '*'));
        const heading = [tier.label, tier.name, tier.text && `(${tier.text})`].filter(Boolean).join(' ');
        return `${heading}: ${names.join(', ')}`;
      })
      .join('\n');
  }

  async function copyText() {
    const text = listAsText();
    if (!text) return toast('There are no ratings yet');
    const unseen = tiers.some((tier) => exportIds(tier.id).some((id) => !isExperienced(id)));
    try {
      await navigator.clipboard.writeText(
        lists[listId].title + '\n' + text + (unseen ? '\n* not experienced yet' : ''),
      );
      toast('Text copied');
    } catch {
      toast('The browser refused to copy');
    }
  }

  /** A backup always holds all lists. */
  function saveBackup() {
    const hotelCount = Object.values(lists).reduce((sum, list) => sum + Object.keys(list.hotels).length, 0);
    if (!hotelCount) return toast('There is nothing to back up yet');
    const data = JSON.stringify({ format: BACKUP_FORMAT, version: 2, current: listId, lists }, null, 2);
    download('hotel-tier-list.json', new Blob([data], { type: 'application/json' }));
  }

  /** Lists from the backup are added. A list that exists already is replaced by its backup. */
  async function loadBackup(event) {
    const file = event.target.files[0];
    event.target.value = '';
    $('more').open = false;
    if (!file) return;
    let data, loaded;
    try {
      if (file.size > LIMITS.backupBytes) throw new Error('too large');
      data = JSON.parse(await file.text());
      if (data?.format !== BACKUP_FORMAT) throw new Error('unknown format');
      loaded = sanitizeLists(data, data.hotels);
      if (!Object.values(loaded).some((list) => Object.keys(list.hotels).length)) throw new Error('empty');
    } catch {
      return toast('This file is not a readable backup. Your lists are unchanged.');
    }
    const ids = Object.keys(loaded);
    const untouched = JSON.stringify(sanitizeList({}));
    applyToLists(
      () => {
        for (const id of Object.keys(lists)) if (JSON.stringify(lists[id]) === untouched) delete lists[id];
        Object.assign(lists, loaded);
      },
      ids.includes(data.current) ? data.current : ids[0],
      `Backup loaded: ${ids.length === 1 ? '1 list' : `${ids.length} lists`}. You can undo this.`,
    );
  }

  function clearRatings() {
    const changes = Object.keys(hotels)
      .filter((id) => hotels[id].tier)
      .map((id) => {
        const { tier, order, ...rest } = hotels[id];
        return [id, rest];
      });
    if (changes.length) apply(changes, 'Ratings cleared. You can undo this.');
    else toast('There are no ratings yet');
  }

  async function renderImage() {
    const css = getComputedStyle(document.documentElement);
    const color = (name) => css.getPropertyValue(name).trim();
    const rows = tiers.map((tier) => ({ tier, ids: exportIds(tier.id) })).filter((row) => row.ids.length);
    const logos = new Map();
    for (const id of rows.flatMap((row) => row.ids).filter((id) => hotels[id].logo)) {
      const image = new Image();
      image.src = hotels[id].logo;
      await image.decode();
      logos.set(id, image);
    }

    const WIDTH = 1400;
    const MARGIN = 20;
    const LABEL = 300;
    const GAP = 10;
    // The strip below a logo holds the hotel name, so it needs room for two lines.
    const CARD = { width: 140, name: 68, foot: logos.size ? 36 : 28 };
    const cardHeight = CARD.name + CARD.foot;
    const left = MARGIN + LABEL + GAP;
    const perRow = Math.floor((WIDTH - MARGIN - left) / (CARD.width + GAP));
    const body = 'Figtree, system-ui, sans-serif';
    const rowHeight = (row) => Math.ceil(row.ids.length / perRow) * (cardHeight + GAP) + GAP;

    const canvas = make('canvas');
    canvas.width = WIDTH;
    canvas.height = 120 + rows.reduce((sum, row) => sum + rowHeight(row) + GAP, 0) + GAP;
    const ctx = canvas.getContext('2d');
    await Promise.all([document.fonts.load(`800 40px ${body}`), document.fonts.load(`600 14px ${body}`)]).catch(
      () => {},
    );

    function rect(fill, x, y, width, height) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, width, height);
    }
    function wrapped(text, x, y, width, lineHeight, maxLines) {
      const lines = [];
      for (const word of text.split(' ')) {
        const joined = lines.length ? lines.at(-1) + ' ' + word : word;
        if (lines.length && ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
        else lines.push(word);
      }
      const shown = lines.slice(0, maxLines);
      if (lines.length > maxLines) shown[maxLines - 1] += ' …';
      shown.forEach((line, i) => ctx.fillText(line, x, y + (i - (shown.length - 1) / 2) * lineHeight, width));
    }

    rect(color('--bg'), 0, 0, WIDTH, canvas.height);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color('--ink');
    ctx.font = `800 48px ${body}`;
    ctx.fillText(lists[listId].title, MARGIN, 62, 1040);
    ctx.textAlign = 'right';
    ctx.fillStyle = color('--dim');
    ctx.font = `18px ${body}`;
    ctx.fillText(experiencedOnly ? 'Experienced only' : 'Dashed: not experienced yet', WIDTH - MARGIN, 66);
    ctx.textAlign = 'center';

    let y = 120;
    for (const row of rows) {
      const height = rowHeight(row);
      const center = MARGIN + LABEL / 2;
      rect(color('--row'), MARGIN, y, WIDTH - 2 * MARGIN, height);
      rect(row.tier.color, MARGIN, y, LABEL, height);
      ctx.fillStyle = inkOn(row.tier.color);
      ctx.font = `800 38px ${body}`;
      ctx.fillText(row.tier.label, center, y + height / 2 - 26);
      ctx.font = `700 18px ${body}`;
      ctx.fillText(row.tier.name, center, y + height / 2 + 8, LABEL - 20);
      ctx.font = `15px ${body}`;
      ctx.fillText(row.tier.text, center, y + height / 2 + 32, LABEL - 20);

      row.ids.forEach((id, i) => {
        const hotel = hotels[id];
        const seen = isExperienced(id);
        const logo = logos.get(id);
        const x = left + (i % perRow) * (CARD.width + GAP);
        const top = y + GAP + Math.floor(i / perRow) * (cardHeight + GAP);
        const middle = x + CARD.width / 2;
        const strip = top + CARD.name + CARD.foot / 2;
        rect(color(seen ? '--card' : '--card-unseen'), x, top, CARD.width, cardHeight);
        if (seen && (logo || hotel.location)) rect(color('--card-foot'), x, top + CARD.name, CARD.width, CARD.foot);
        if (logo) {
          ctx.globalAlpha = seen ? 1 : 0.65;
          ctx.drawImage(logo, x, top, CARD.width, CARD.name);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = color('--ink');
        if (logo) {
          ctx.font = `700 13px ${body}`;
          wrapped(hotel.name, middle, strip, CARD.width - 10, 15, 2);
        } else {
          const size = nameSize(hotel.name, CARD.width - 14, 17);
          ctx.font = `800 ${size}px ${body}`;
          const room = hotel.location ? CARD.name : cardHeight;
          wrapped(hotel.name, middle, top + room / 2, CARD.width - 14, size * 1.2, 3);
          ctx.font = `600 14px ${body}`;
          if (hotel.location) ctx.fillText(hotel.location, middle, strip, CARD.width - 14);
        }
        if (!seen) {
          ctx.strokeStyle = color('--dash');
          ctx.lineWidth = 3;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(x + 1.5, top + 1.5, CARD.width - 3, cardHeight - 3);
          ctx.setLineDash([]);
        }
      });
      y += height + GAP;
    }
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no image'))), 'image/png'),
    );
  }

  async function exportImage() {
    if (!listAsText()) return toast('There are no ratings yet');
    try {
      const slug = lists[listId].title
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '');
      download(`${slug || 'hotel-tier-list'}.png`, await renderImage());
    } catch {
      toast('The image could not be created');
    }
  }

  // ----------------------------------------------------------- Drag and drop
  // A mouse drags right away. Touch needs a short hold, so swiping still scrolls.

  let lastDrop = -Infinity;

  function clearMarkers() {
    document
      .querySelectorAll('.before, .after, .over')
      .forEach((element) => element.classList.remove('before', 'after', 'over'));
  }

  function startDrag() {
    drag.active = true;
    const ghost = drag.tile.cloneNode(true);
    ghost.id = 'ghost';
    ghost.style.width = drag.tile.getBoundingClientRect().width + 'px';
    document.body.append(ghost);
    drag.ghost = ghost;
    drag.tile.classList.add('drag');
    moveDrag();
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function moveDrag() {
    drag.ghost.style.left = drag.x + 'px';
    drag.ghost.style.top = drag.y + 'px';
    clearMarkers();
    drag.zone = null;
    drag.position = null;
    const under = document.elementFromPoint(drag.x, drag.y);
    const area = under?.closest('.row, #tray');
    if (!area) return;
    const zone = area.querySelector('.zone');
    drag.zone = zone.dataset.zone;
    (area.id === 'tray' ? area : zone).classList.add('over');

    const target = under.closest('.tile');
    if (target && target !== drag.tile && drag.zone !== UNRATED) {
      const box = target.getBoundingClientRect();
      const after = drag.x > box.left + box.width / 2;
      target.classList.add(after ? 'after' : 'before');
      const others = idsIn(drag.zone).filter((id) => id !== drag.tile.dataset.id);
      drag.position = others.indexOf(target.dataset.id) + Number(after);
    }
  }

  function autoScroll() {
    if (!drag?.active) return;
    const bottom = Math.min($('tray').getBoundingClientRect().top, innerHeight);
    const speed = drag.y < 70 ? -9 : drag.y > bottom - 34 && drag.y < bottom ? 6 : 0;
    if (speed) {
      scrollBy(0, speed);
      moveDrag();
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function endDrag(dropped) {
    const ended = drag;
    if (!ended) return;
    drag = null;
    clearTimeout(ended.hold);
    if (!ended.active) return;
    cancelAnimationFrame(ended.frame);
    ended.ghost.remove();
    ended.tile.classList.remove('drag');
    clearMarkers();
    lastDrop = performance.now();
    const id = ended.tile.dataset.id;
    const unchanged = ended.zone === tierOf(id) && ended.position == null;
    if (dropped && ended.zone && !unchanged) rate(id, ended.zone, ended.position);
    else draw();
  }

  document.addEventListener('pointerdown', (event) => {
    const target = event.target.closest('main .tile');
    if (!target || event.button || drag) return;
    drag = {
      tile: target,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      pointer: event.pointerId,
      mouse: event.pointerType === 'mouse',
    };
    if (!drag.mouse) {
      drag.hold = setTimeout(() => {
        if (!drag || drag.active) return;
        startDrag();
        navigator.vibrate?.(15);
      }, 260);
    }
  });
  addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.active) return moveDrag();
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 7) {
      if (drag.mouse) startDrag();
      else endDrag(false);
    }
  });
  addEventListener('pointerup', (event) => {
    if (drag && event.pointerId === drag.pointer) endDrag(true);
  });
  addEventListener('pointercancel', () => endDrag(false));
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape') endDrag(false);
  });
  document.addEventListener(
    'touchmove',
    (event) => {
      if (drag?.active) event.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener('contextmenu', (event) => {
    if (drag && event.target.closest('main .tile')) event.preventDefault();
  });

  // ------------------------------------------------------------------- Setup

  zones[UNRATED] = document.querySelector(`[data-zone="${UNRATED}"]`);

  $('filter-status').append(new Option('Any status', ''));
  for (const [key, status] of Object.entries(STATUSES)) {
    const button = make('button', '', status.label);
    button.dataset.status = key;
    $('status-buttons').append(button);
    $('filter-status').append(new Option(status.label, key));
  }

  // Toolbar
  for (const id of ['search', 'filter-location', 'filter-status']) $(id).addEventListener('input', draw);
  $('undo').onclick = undo;
  $('filter-experienced').onclick = () => {
    experiencedOnly = !experiencedOnly;
    $('filter-experienced').setAttribute('aria-pressed', experiencedOnly);
    draw();
  };
  $('filter-toggle').onclick = () =>
    $('filter-toggle').setAttribute('aria-expanded', $('filters').classList.toggle('open'));
  $('quick').onclick = () => {
    if (!idsIn(UNRATED).some(matchesFilter)) return toast('No unrated hotel matches the filter');
    quick = { skipped: new Set(), back: [] };
    showNext();
  };
  $('export-image').onclick = exportImage;
  $('copy-text').onclick = copyText;
  $('save-backup').onclick = saveBackup;
  $('load-backup').onchange = loadBackup;
  $('clear-ratings').onclick = clearRatings;
  $('add-logos').onchange = async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    $('more').open = false;
    if (files.length) await addLogos(files);
  };
  for (const menu of document.querySelectorAll('.more')) {
    document.addEventListener('click', (event) => {
      if (!menu.contains(event.target) || event.target.closest('.menu button')) menu.open = false;
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !menu.open) return;
      menu.open = false;
      menu.querySelector('summary').focus();
    });
  }

  // Lists
  $('list-items').onclick = (event) => {
    const id = event.target.closest('button')?.dataset.list;
    if (id && id !== listId) openList(id);
  };
  $('list-new').onclick = () => openListForm(false);
  $('list-rename').onclick = () => openListForm(true);
  $('list-form').onsubmit = submitListForm;
  $('list-delete').onclick = deleteList;
  $('list-cancel').onclick = () => $('list-dialog').close();

  // Tier editor
  $('edit-tiers').onclick = openTierEditor;
  $('tier-form').onsubmit = submitTiers;
  $('tier-add').onclick = addTier;
  $('tier-reset').onclick = () => {
    $('tier-rows').replaceChildren(...DEFAULT_TIERS.map(tierRow));
    updateTierEditor();
  };
  $('tier-cancel').onclick = () => $('tier-dialog').close();

  // Theme
  $('theme').onchange = () => {
    applyTheme();
    try {
      localStorage.setItem(THEME_KEY, $('theme').value);
    } catch {
      // The choice then lasts until the page is closed.
    }
  };
  systemDark.addEventListener('change', applyTheme);

  // Tray and board
  $('add').onclick = () => openForm();
  $('show-all').onclick = () => {
    const open = $('tray').classList.toggle('all');
    $('show-all').textContent = open ? 'Collapse' : 'Show all';
    $('show-all').setAttribute('aria-expanded', open);
  };
  const scrollTray = (direction) =>
    zones[UNRATED].scrollBy({ left: direction * zones[UNRATED].clientWidth * 0.8, behavior: 'smooth' });
  $('scroll-left').onclick = () => scrollTray(-1);
  $('scroll-right').onclick = () => scrollTray(1);
  document.querySelector('main').addEventListener('click', (event) => {
    const target = event.target.closest('.tile');
    if (target && performance.now() - lastDrop > 80) show(target.dataset.id);
  });

  // Hotel dialog
  $('tier-buttons').onclick = (event) => {
    const button = event.target.closest('button');
    if (button) pickTier(button.dataset.tier);
  };
  $('status-buttons').onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const hotel = { ...hotels[currentId] };
    if (hotel.status === button.dataset.status) delete hotel.status;
    else hotel.status = button.dataset.status;
    apply([[currentId, hotel]]);
    show(currentId);
  };
  $('note').oninput = () => {
    apply([[currentId, { ...hotels[currentId], note: $('note').value }]], '', noteIsNew);
    noteIsNew = false;
  };
  $('logo-file').onchange = async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length) await addLogos(files, currentId);
  };
  $('logo-remove').onclick = () => {
    const { logo, ...rest } = hotels[currentId];
    apply([[currentId, rest]], 'Logo removed');
    show(currentId);
  };
  $('move-up').onclick = () => move(-1);
  $('move-down').onclick = () => move(1);
  $('unrate').onclick = () => pickTier(UNRATED);
  $('edit').onclick = () => {
    const id = currentId;
    $('hotel-dialog').close();
    openForm(id);
  };
  $('delete').onclick = () => {
    const id = currentId;
    $('hotel-dialog').close();
    apply([[id, null]], `${hotels[id].name} deleted. You can undo this.`);
  };
  $('quick-skip').onclick = skip;
  $('quick-back').onclick = stepBack;
  $('hotel-close').onclick = () => $('hotel-dialog').close();
  $('hotel-dialog').onclose = () => {
    // Closing and reopening in one go (edit) must not wipe the new state.
    if ($('hotel-dialog').open) return;
    quick = null;
    currentId = null;
    draw();
  };
  // A click outside closes the window. It has to start outside too, otherwise selecting text could close it.
  let pressedOutside = false;
  const isOutside = (event) => {
    const box = $('hotel-dialog').getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    return event.target === $('hotel-dialog') && (x < box.left || x > box.right || y < box.top || y > box.bottom);
  };
  $('hotel-dialog').onpointerdown = (event) => (pressedOutside = isOutside(event));
  $('hotel-dialog').onclick = (event) => {
    if (pressedOutside && isOutside(event)) $('hotel-dialog').close();
  };
  $('hotel-dialog').onkeydown = (event) => {
    if (event.target === $('note') || event.ctrlKey || event.metaKey || event.altKey) return;
    const tier = tiers[Number(event.key) - 1];
    if (tier) {
      event.preventDefault();
      pickTier(tier.id);
    } else if (quick && event.key === 'ArrowRight') {
      skip();
    }
  };

  // Add and edit form
  $('hotel-form').onsubmit = submitForm;
  $('names').onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing || !(editingId || event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    $('hotel-form').requestSubmit();
  };
  $('form-cancel').onclick = () => $('form-dialog').close();

  // Escape and the back gesture ask before they throw away something typed.
  for (const id of ['form-dialog', 'list-dialog', 'tier-dialog']) {
    const dialog = $(id);
    const content = () =>
      JSON.stringify([...dialog.querySelectorAll('input, textarea, select')].map((field) => field.value));
    let before = '';
    new MutationObserver(() => {
      if (dialog.open) before = content();
    }).observe(dialog, { attributeFilter: ['open'] });
    dialog.addEventListener('cancel', (event) => {
      if (event.target === dialog && content() !== before && !confirm('Discard your changes?')) event.preventDefault();
    });
  }

  // Keep several open tabs in step.
  addEventListener('storage', (event) => {
    if (event.key === THEME_KEY) loadTheme();
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    endDrag(false);
    tiles.clear();
    const version = () => JSON.stringify([listId, lists[listId].title, tiers]);
    const before = version();
    load();
    history = [];
    if (currentId && !hotels[currentId]) $('hotel-dialog').close();
    if (editingId && !hotels[editingId]) $('form-dialog').close();
    // Saving an outdated form would undo what was changed in the other tab.
    if (version() !== before && ($('tier-dialog').open || $('list-dialog').open)) {
      $('tier-dialog').close();
      $('list-dialog').close();
      toast('This list was just changed in another tab');
    }
    draw();
    if (currentId && hotels[currentId] && $('hotel-dialog').open) show(currentId);
  });

  loadTheme();
  load();
  draw();
})();
