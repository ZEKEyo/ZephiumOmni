// Presentation only, in this owned popup's main frame. Never alters extension APIs.
(() => {
  if (window !== top) return;
  const MIN = 25;
  // Growth no observer reports (a transition, an image, a shadow tree) is
  // found by looking. Reading an unchanged layout costs next to nothing.
  const LOOK_MS = 250;
  // How long a page that renders after its load event may stay unshown.
  const EMPTY_MS = 400;
  let last = '', queued = false, waiting = true, holds = [null, null];
  // Content can overflow the page without its body growing (positioned
  // content, a fixed-height body). Only the root's scroll extent tells, and
  // that is never below the viewport, so once the popup has grown to fit it
  // the overflow can no longer be seen. Keep that size until the body changes,
  // or the popup would shrink and grow forever.
  const extent = (axis, content, scroll, viewport) => {
    if (holds[axis]?.content !== content) holds[axis] = null;
    if (scroll > viewport && scroll > content) holds[axis] = {content, size: scroll};
    return Math.max(MIN, content, holds[axis]?.size ?? 0);
  };
  const measure = () => {
    queued = false;
    const root = document.documentElement, body = document.body;
    if (!root || !body) return;
    const rect = body.getBoundingClientRect(), style = getComputedStyle(body);
    const marginX = (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
    const marginY = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    // Root scroll extents include the viewport. Use them only for real overflow,
    // so a shorter/fixed-width body can shrink after asynchronous content changes.
    const width = Math.max(body.scrollWidth, rect.width) + marginX;
    const height = Math.max(body.scrollHeight, rect.height) + marginY;
    const size = [Math.ceil(Math.min(800, extent(0, width, root.scrollWidth, innerWidth))),
      Math.ceil(Math.min(600, extent(1, height, root.scrollHeight, innerHeight)))];
    // The first size shows the popup. One that has not rendered yet would
    // appear as an empty strip and then jump.
    if (waiting && size[1] <= MIN) return;
    waiting = false;
    const key = size.join(',');
    if (key === last) return;
    last = key;
    chrome.webview.postMessage(JSON.stringify({kind: 'popup-size', width: size[0], height: size[1]}));
  };
  const schedule = () => {
    // Frames may not run in a still-hidden native window.
    if (waiting) measure();
    else if (!queued) { queued = true; requestAnimationFrame(measure); }
  };
  const start = () => {
    measure();
    const resized = new ResizeObserver(schedule);
    resized.observe(document.documentElement);
    if (document.body) resized.observe(document.body);
    const changed = new MutationObserver(schedule);
    changed.observe(document.documentElement,
      {subtree: true, childList: true, characterData: true, attributes: true});
    const look = setInterval(schedule, LOOK_MS);
    const empty = setTimeout(() => { if (waiting) { waiting = false; measure(); } }, EMPTY_MS);
    addEventListener('pagehide', () => {
      resized.disconnect(); changed.disconnect(); clearInterval(look); clearTimeout(empty);
    }, {once: true});
    document.fonts?.ready.then(schedule);
  };
  window.__zephiumPopupShown = () => {
    // Behind a page is white, as in Chrome. Fading in one that paints its own
    // background would flash that white first.
    const painted = [document.documentElement, document.body].some(element => {
      const style = element && getComputedStyle(element);
      return style && (style.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(style.backgroundColor));
    });
    if (!painted && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.animate([{opacity: 0}, {opacity: 1}],
        {duration: 100, easing: 'ease-out'});
    }
  };
  if (document.readyState !== 'complete') addEventListener('load', start, {once: true});
  else start();
})();
