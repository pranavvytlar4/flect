(function () {
  var EDITABLE = 'input, textarea, [contenteditable="true"], [contenteditable=""]';

  function isEditable(el) {
    if (!el) return false;
    var node = el.nodeType === 1 ? el : el.parentElement;
    if (!node || !node.closest) return false;
    try {
      return Boolean(node.closest(EDITABLE));
    } catch (e) {
      return false;
    }
  }

  function allowEvent(e) {
    if (isEditable(e.target)) return true;
    if (e.type === 'copy' || e.type === 'cut') {
      return isEditable(document.activeElement);
    }
    return false;
  }

  ['copy', 'cut', 'contextmenu', 'selectstart'].forEach(function (evt) {
    document.addEventListener(
      evt,
      function (e) {
        if (!allowEvent(e)) {
          e.preventDefault();
        }
      },
      true
    );
  });
})();
