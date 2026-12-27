/**
 * FLECT Custom Select Enhancer
 * Replaces native browser <select> popups (and their system-blue highlight)
 * with an animated, theme-aware custom dropdown portaled to <body> so it
 * never clips inside modals or scrollable cards.
 */
(function () {
  var CHEVRON_SVG =
    '<svg class="flect-select-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  var CHECK_SVG =
    '<svg class="flect-select-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';

  var openInstance = null;
  var valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

  function closeOpen() {
    if (!openInstance) return;
    openInstance.close();
    openInstance = null;
  }

  function enhanceSelect(select) {
    if (!select || select.dataset.flectEnhanced === '1') return;
    select.dataset.flectEnhanced = '1';

    var wrapper = document.createElement('div');
    wrapper.className = 'flect-select-wrap';

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'flect-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    var labelSpan = document.createElement('span');
    labelSpan.className = 'flect-select-label';
    trigger.appendChild(labelSpan);
    trigger.insertAdjacentHTML('beforeend', CHEVRON_SVG);

    // Move native <select> off-screen visually but keep it in DOM/forms/accessibility
    select.parentNode.insertBefore(wrapper, select);
    wrapper.appendChild(select);
    wrapper.appendChild(trigger);
    select.classList.add('flect-select-native');
    select.tabIndex = -1;

    var menu = document.createElement('div');
    menu.className = 'flect-select-menu hidden';
    menu.setAttribute('role', 'listbox');

    var isOpen = false;
    var activeIdx = -1;
    var optionButtons = [];

    function syncLabel() {
      var opt = select.options[select.selectedIndex];
      labelSpan.textContent = opt ? opt.textContent : '';
      optionButtons.forEach(function (btn, idx) {
        var selected = idx === select.selectedIndex;
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      });
    }

    function buildMenu() {
      menu.innerHTML = '';
      optionButtons = [];
      for (var i = 0; i < select.options.length; i += 1) {
        (function (idx) {
          var opt = select.options[idx];
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'flect-select-option';
          btn.setAttribute('role', 'option');
          btn.dataset.value = opt.value;
          btn.disabled = opt.disabled;

          var text = document.createElement('span');
          text.textContent = opt.textContent;
          btn.appendChild(text);
          btn.insertAdjacentHTML('beforeend', CHECK_SVG);

          if (idx === select.selectedIndex) {
            btn.classList.add('is-selected');
            btn.setAttribute('aria-selected', 'true');
          } else {
            btn.setAttribute('aria-selected', 'false');
          }

          btn.addEventListener('mouseenter', function () {
            setActive(idx);
          });

          btn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (opt.disabled) return;
            select.selectedIndex = idx;
            syncLabel();
            select.dispatchEvent(new Event('input', { bubbles: true }));
            select.dispatchEvent(new Event('change', { bubbles: true }));
            close();
            trigger.focus();
          });

          menu.appendChild(btn);
          optionButtons.push(btn);
        })(i);
      }
    }

    function setActive(idx) {
      activeIdx = idx;
      optionButtons.forEach(function (btn, i) {
        btn.classList.toggle('is-active', i === activeIdx);
      });
    }

    function positionMenu() {
      var rect = trigger.getBoundingClientRect();
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var menuWidth = Math.max(rect.width, 180);
      menu.style.width = menuWidth + 'px';
      menu.style.left = Math.min(Math.max(8, rect.left), vw - menuWidth - 8) + 'px';

      var estHeight = Math.min(menu.scrollHeight || 220, 280);
      var spaceBelow = vh - rect.bottom - 10;
      var spaceAbove = rect.top - 10;
      if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
        menu.style.top = 'auto';
        menu.style.bottom = vh - rect.top + 6 + 'px';
        menu.dataset.side = 'top';
      } else {
        menu.style.bottom = 'auto';
        menu.style.top = rect.bottom + 6 + 'px';
        menu.dataset.side = 'bottom';
      }
    }

    function open() {
      if (isOpen || select.disabled) return;
      closeOpen();
      buildMenu();
      document.body.appendChild(menu);
      menu.classList.remove('hidden');
      positionMenu();
      isOpen = true;
      trigger.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      setActive(Math.max(0, select.selectedIndex));
      requestAnimationFrame(function () {
        menu.classList.add('is-visible');
      });
      openInstance = { close: close, reposition: positionMenu, trigger: trigger, menu: menu };
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      trigger.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.classList.remove('is-visible');
      setTimeout(function () {
        if (!isOpen) {
          menu.classList.add('hidden');
          if (menu.parentNode === document.body) {
            document.body.removeChild(menu);
          }
        }
      }, 140);
      if (openInstance && openInstance.menu === menu) {
        openInstance = null;
      }
    }

    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isOpen) close();
      else open();
    });

    trigger.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) {
          open();
          return;
        }
        var dir = e.key === 'ArrowDown' ? 1 : -1;
        var next = activeIdx + dir;
        if (next < 0) next = optionButtons.length - 1;
        if (next >= optionButtons.length) next = 0;
        setActive(next);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!isOpen) {
          open();
        } else if (activeIdx >= 0 && optionButtons[activeIdx]) {
          optionButtons[activeIdx].click();
        }
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });

    // Keep visual trigger in sync when JS updates select.value programmatically
    if (valueDesc && valueDesc.set && valueDesc.get) {
      Object.defineProperty(select, 'value', {
        configurable: true,
        get: function () {
          return valueDesc.get.call(select);
        },
        set: function (val) {
          valueDesc.set.call(select, val);
          syncLabel();
        },
      });
    }

    select.addEventListener('change', syncLabel);
    syncLabel();
  }

  function enhanceAll(root) {
    var nodes = (root || document).querySelectorAll('select');
    for (var i = 0; i < nodes.length; i += 1) {
      enhanceSelect(nodes[i]);
    }
  }

  document.addEventListener('click', function (e) {
    if (!openInstance) return;
    if (openInstance.menu.contains(e.target) || openInstance.trigger.contains(e.target)) {
      return;
    }
    closeOpen();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openInstance) {
      e.stopPropagation();
      var tr = openInstance.trigger;
      closeOpen();
      tr.focus();
    }
  });

  window.addEventListener('resize', function () {
    if (openInstance) openInstance.reposition();
  }, { passive: true });

  window.addEventListener('scroll', function () {
    if (openInstance) openInstance.reposition();
  }, { passive: true, capture: true });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { enhanceAll(document); });
  } else {
    enhanceAll(document);
  }

  if (typeof MutationObserver !== 'undefined') {
    var obs = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i += 1) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j += 1) {
          var n = added[j];
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'SELECT') enhanceSelect(n);
          else if (n.querySelectorAll) enhanceAll(n);
        }
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
