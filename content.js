(() => {
  'use strict';

  const PANEL_KEYS = ['source', 'chat', 'studio'];
  const STORAGE_KEY = 'panelOrder';
  const STORAGE_API = typeof chrome !== 'undefined' ? chrome.storage : null;

  if (!STORAGE_API || !STORAGE_API.sync) {
    return;
  }

  const state = {
    order: [...PANEL_KEYS],
    ui: null,
    statusEl: null,
    applyQueued: false,
    activeDragKey: null
  };

  function toLabel(key) {
    return key.charAt(0).toUpperCase() + key.slice(1);
  }

  function setStatus(message = '') {
    if (state.statusEl) {
      state.statusEl.textContent = message;
    }
  }

  function saveOrder() {
    STORAGE_API.sync.set({ [STORAGE_KEY]: state.order });
  }

  function loadOrder() {
    STORAGE_API.sync.get([STORAGE_KEY], (result) => {
      const saved = result[STORAGE_KEY];
      if (Array.isArray(saved) && saved.length === PANEL_KEYS.length) {
        const isValid = PANEL_KEYS.every((k) => saved.includes(k));
        if (isValid) {
          state.order = [...saved];
        }
      }

      renderOrderList();
      queueApply();
    });
  }

  function scoreElementForKey(el, key) {
    if (!(el instanceof HTMLElement)) {
      return 0;
    }

    const haystack = [
      el.className,
      el.id,
      el.getAttribute('data-testid') || '',
      el.getAttribute('aria-label') || '',
      el.getAttribute('role') || ''
    ]
      .join(' ')
      .toLowerCase();

    const labels = {
      source: ['source', 'sources'],
      chat: ['chat', 'conversation', 'dialog'],
      studio: ['studio']
    };

    let score = 0;
    for (const token of labels[key]) {
      if (haystack.includes(token)) {
        score += 5;
      }
    }

    if (el.tagName === 'SECTION') {
      score += 3;
    }

    return score;
  }

  function findPanelForKey(key) {
    const candidates = Array.from(document.querySelectorAll('section, aside, div'));

    let best = null;
    let bestScore = 0;

    for (const el of candidates) {
      const score = scoreElementForKey(el, key);
      if (score > bestScore) {
        best = el;
        bestScore = score;
      }
    }

    return bestScore >= 5 ? best : null;
  }

  function findSharedParent(elements) {
    if (elements.length === 0) return null;
    let ancestor = elements[0];
    while (ancestor && ancestor !== document.body) {
      if (elements.every((el) => ancestor.contains(el))) {
        return ancestor;
      }
      ancestor = ancestor.parentElement;
    }
    return null;
  }

  function scoreSplitterElement(el) {
    if (!(el instanceof HTMLElement)) return 0;
    const haystack = [el.className, el.id].join(' ').toLowerCase();
    if (haystack.includes('gutter') || haystack.includes('splitter') || haystack.includes('resizer')) {
      return 6;
    }
    return 0;
  }

  function locateLayout() {
    const panelsByKey = {};
    for (const key of PANEL_KEYS) {
      const found = findPanelForKey(key);
      if (!found) return null;
      panelsByKey[key] = found;
    }

    const parent = findSharedParent(Object.values(panelsByKey));
    if (!parent) return null;

    const wrapperByKey = {};
    for (const key of PANEL_KEYS) {
      let current = panelsByKey[key];
      while (current && current.parentElement !== parent) {
        current = current.parentElement;
      }
      wrapperByKey[key] = current;
    }

    const wrapperSet = new Set(Object.values(wrapperByKey));
    const children = Array.from(parent.children);

    const splitters = children
      .filter((child) => !wrapperSet.has(child))
      .map((child) => ({ el: child, score: scoreSplitterElement(child) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, PANEL_KEYS.length - 1)
      .map((entry) => entry.el);

    // Keep splitters ordered by their native DOM order
    splitters.sort((a, b) => children.indexOf(a) - children.indexOf(b));

    return { parent, wrapperByKey, splitters };
  }

  function stopNative(e) {
    e.stopImmediatePropagation();
  }

  function bindCustomResizer(splitter, leftPanel, rightPanel, parent) {
    if (!splitter || !leftPanel || !rightPanel || !parent) return;

    // Update the panels this splitter controls based on the current order
    splitter._leftPanel = leftPanel;
    splitter._rightPanel = rightPanel;

    if (!splitter.dataset.customResizerBound) {
      splitter.dataset.customResizerBound = 'true';
      
      const handleDown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        const currentLeft = splitter._leftPanel;
        const currentRight = splitter._rightPanel;
        if (!currentLeft || !currentRight) return;

        const startX = e.clientX;
        const leftWidth = currentLeft.getBoundingClientRect().width;
        const rightWidth = currentRight.getBoundingClientRect().width;
        const containerWidth = parent.getBoundingClientRect().width;

        // Overlay to block iframes (like studio) from stealing mouse move events
        let overlay = document.querySelector('.nlm-resize-overlay');
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.className = 'nlm-resize-overlay';
          overlay.style.position = 'fixed';
          overlay.style.top = '0';
          overlay.style.left = '0';
          overlay.style.width = '100vw';
          overlay.style.height = '100vh';
          overlay.style.zIndex = '2147483646'; // Just under the extension widget
          overlay.style.cursor = 'col-resize';
          document.body.appendChild(overlay);
        } else {
          overlay.style.display = 'block';
        }

        const onMove = (moveEvent) => {
          const delta = moveEvent.clientX - startX;
          let newLeft = leftWidth + delta;
          let newRight = rightWidth - delta;
          
          // Minimum width constraints (approx 250px)
          if (newLeft < 250) {
            newLeft = 250;
            newRight = leftWidth + rightWidth - 250;
          } else if (newRight < 250) {
            newRight = 250;
            newLeft = leftWidth + rightWidth - 250;
          }
          
          const leftPct = (newLeft / containerWidth) * 100;
          const rightPct = (newRight / containerWidth) * 100;

          const leftVw = (newLeft / window.innerWidth) * 100;
          const rightVw = (newRight / window.innerWidth) * 100;

          currentLeft.style.setProperty('flex', `0 1 ${leftPct}%`, 'important');
          currentLeft.style.setProperty('inline-size', `${leftVw}vw`, 'important');
          
          currentRight.style.setProperty('flex', `0 1 ${rightPct}%`, 'important');
          currentRight.style.setProperty('inline-size', `${rightVw}vw`, 'important');
        };

        const onUp = () => {
          document.removeEventListener('pointermove', onMove, { capture: true });
          document.removeEventListener('pointerup', onUp, { capture: true });
          document.removeEventListener('mousemove', onMove, { capture: true });
          document.removeEventListener('mouseup', onUp, { capture: true });
          if (overlay) overlay.style.display = 'none';
        };

        document.addEventListener('pointermove', onMove, { capture: true });
        document.addEventListener('pointerup', onUp, { capture: true });
        document.addEventListener('mousemove', onMove, { capture: true });
        document.addEventListener('mouseup', onUp, { capture: true });
      };

      const stopEvent = (e) => e.stopImmediatePropagation();
      splitter.addEventListener('mousedown', stopEvent, { capture: true });
      splitter.addEventListener('pointerdown', handleDown, { capture: true });
    }
  }

  function clearDropTargets() {
    for (const node of document.querySelectorAll('.nlm-panel-drop-target')) {
      node.classList.remove('nlm-panel-drop-target');
    }
  }

  function swapByKey(fromKey, toKey) {
    if (!fromKey || !toKey || fromKey === toKey) return;
    const fromIndex = state.order.indexOf(fromKey);
    const toIndex = state.order.indexOf(toKey);
    if (fromIndex < 0 || toIndex < 0) return;
    
    const next = [...state.order];
    next[fromIndex] = toKey;
    next[toIndex] = fromKey;

    state.order = next;
    renderOrderList();
    saveOrder();
    queueApply();
  }

  function attachPanelHandle(wrapper, key) {
    if (window.getComputedStyle(wrapper).position === 'static') {
      wrapper.style.setProperty('position', 'relative', 'important');
    }

    let handle = wrapper.querySelector('.nlm-panel-swap-handle');
    if (!handle) {
      handle = document.createElement('button');
      handle.type = 'button';
      handle.draggable = true;
      handle.className = 'nlm-panel-swap-handle';
      handle.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });

      handle.addEventListener('dragstart', (event) => {
        const dragKey = handle.dataset.panelKey || '';
        state.activeDragKey = dragKey;
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', dragKey);
        }
      });

      handle.addEventListener('dragend', () => {
        state.activeDragKey = null;
        clearDropTargets();
      });

      wrapper.appendChild(handle);
    }

    handle.dataset.panelKey = key;
    handle.textContent = `Swap ${toLabel(key)}`;

    if (wrapper.dataset.nlmSwapBound === 'true') {
      return;
    }

    wrapper.dataset.nlmSwapBound = 'true';
    wrapper.addEventListener('dragover', (event) => {
      if (!state.activeDragKey) return;
      event.preventDefault();
      wrapper.classList.add('nlm-panel-drop-target');
    });

    wrapper.addEventListener('dragleave', () => {
      wrapper.classList.remove('nlm-panel-drop-target');
    });

    wrapper.addEventListener('drop', (event) => {
      event.preventDefault();
      wrapper.classList.remove('nlm-panel-drop-target');
      const fromKey = state.activeDragKey || (event.dataTransfer ? event.dataTransfer.getData('text/plain') : '');
      swapByKey(fromKey, key);
    });
  }

  function applyOrder() {
    const layout = locateLayout();

    if (!layout) {
      setStatus('Panels not detected yet. Open a notebook page.');
      return;
    }

    const { parent, wrapperByKey, splitters } = layout;

    // Use CSS 'order' to visually move elements without changing DOM hierarchy.
    // This prevents HierarchyRequestError since we don't use appendChild anymore.
    state.order.forEach((key, index) => {
      const wrapper = wrapperByKey[key];
      wrapper.style.setProperty('order', String(index * 2 + 1), 'important');
      attachPanelHandle(wrapper, key);
      
      if (splitters[index]) {
        splitters[index].style.setProperty('order', String(index * 2 + 2), 'important');
        const nextKey = state.order[index + 1];
        const nextWrapper = wrapperByKey[nextKey];
        if (wrapper && nextWrapper) {
          bindCustomResizer(splitters[index], wrapper, nextWrapper, parent);
        }
      }
    });

    setStatus('');
  }

  function queueApply() {
    if (state.applyQueued) {
      return;
    }

    state.applyQueued = true;
    window.requestAnimationFrame(() => {
      state.applyQueued = false;
      applyOrder();
    });
  }

  function moveItem(fromIndex, toIndex) {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= state.order.length ||
      toIndex >= state.order.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const [moved] = state.order.splice(fromIndex, 1);
    state.order.splice(toIndex, 0, moved);
    renderOrderList();
    saveOrder();
    queueApply();
  }

  function renderOrderList() {
    if (!state.ui) {
      return;
    }

    const list = state.ui.querySelector('.nlm-panel-order-list');
    if (!list) {
      return;
    }

    list.innerHTML = '';

    let draggingIndex = -1;

    state.order.forEach((key, index) => {
      const item = document.createElement('li');
      item.className = 'nlm-panel-order-item';
      item.draggable = true;
      item.dataset.index = String(index);
      item.textContent = `${index + 1}. ${toLabel(key)}`;

      item.addEventListener('dragstart', () => {
        draggingIndex = index;
        item.dataset.dragging = 'true';
      });

      item.addEventListener('dragend', () => {
        item.dataset.dragging = 'false';
      });

      item.addEventListener('dragover', (event) => {
        event.preventDefault();
      });

      item.addEventListener('drop', (event) => {
        event.preventDefault();
        const targetIndex = Number(item.dataset.index);
        moveItem(draggingIndex, targetIndex);
      });

      list.appendChild(item);
    });
  }

  function makeFloatingDraggable(root, handle) {
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initialRight = 16;
    let initialBottom = 16;

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button')) {
        return;
      }

      isDragging = true;
      startX = event.clientX;
      startY = event.clientY;

      const style = window.getComputedStyle(root);
      initialRight = parseFloat(style.right) || 16;
      initialBottom = parseFloat(style.bottom) || 16;

      handle.setPointerCapture(event.pointerId);
    });

    handle.addEventListener('pointermove', (event) => {
      if (!isDragging) {
        return;
      }

      const deltaX = event.clientX - startX;
      const deltaY = event.clientY - startY;

      root.style.right = `${Math.max(8, initialRight - deltaX)}px`;
      root.style.bottom = `${Math.max(8, initialBottom - deltaY)}px`;
    });

    handle.addEventListener('pointerup', (event) => {
      isDragging = false;
      handle.releasePointerCapture(event.pointerId);
    });
  }

  function mountUI() {
    if (document.querySelector('.nlm-panel-order-root')) {
      return;
    }

    const root = document.createElement('div');
    root.className = 'nlm-panel-order-root';
    root.setAttribute('data-collapsed', 'false');
    root.innerHTML = [
      '<div class="nlm-panel-order-header">',
      '  <div class="nlm-panel-order-title">Panel Position</div>',
      '  <button class="nlm-panel-order-toggle" type="button" aria-label="Toggle panel control">Hide</button>',
      '</div>',
      '<div class="nlm-panel-order-body">',
      '  <p class="nlm-panel-order-hint">Drag items to reorder, or drag panel Swap handles directly.</p>',
      '  <ul class="nlm-panel-order-list"></ul>',
      '  <button class="nlm-panel-order-reset" type="button">Reset Default</button>',
      '  <div class="nlm-panel-order-status"></div>',
      '</div>'
    ].join('');

    document.documentElement.appendChild(root);

    const header = root.querySelector('.nlm-panel-order-header');
    const toggleBtn = root.querySelector('.nlm-panel-order-toggle');
    const resetBtn = root.querySelector('.nlm-panel-order-reset');
    const statusEl = root.querySelector('.nlm-panel-order-status');

    toggleBtn.addEventListener('click', () => {
      const collapsed = root.getAttribute('data-collapsed') === 'true';
      root.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
      toggleBtn.textContent = collapsed ? 'Hide' : 'Show';
    });

    resetBtn.addEventListener('click', () => {
      state.order = [...PANEL_KEYS];
      renderOrderList();
      saveOrder();
      queueApply();
    });

    makeFloatingDraggable(root, header);

    state.ui = root;
    state.statusEl = statusEl;
    renderOrderList();
  }

  function installObserver() {
    const observer = new MutationObserver(() => {
      queueApply();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function init() {
    mountUI();
    loadOrder();
    installObserver();

    window.addEventListener('resize', queueApply);
    queueApply();
  }

  init();
})();
