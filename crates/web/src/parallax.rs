//! Smooth scroll-linked parallax engine and scroll-reveal choreography for the homepage.
//!
//! Mirrors the bootstrap + `wasm_bindgen` bridge architecture used by [`crate::theme`]:
//! an inline `<head>` script registers `window.__kursParallax` so parallax and scroll reveals
//! work smoothly immediately on SSR first paint (zero flash), while the Leptos `HomePage`
//! lifecycle cleanly mounts and unmounts listeners/RAF loops during SPA route transitions.

/// Inline `<head>` script defining `window.__kursParallax`.
///
/// Design details:
/// - Damped lerp interpolation (`requestAnimationFrame`) turns discrete mouse-wheel notches
///   into silky GPU-composited `translate3d` / `rotate` motion, and automatically stops RAF
///   once settled so idle CPU/GPU usage is zero.
/// - Anchors are measured via `offsetTop` (cached on mount + ResizeObserver), avoiding any
///   layout thrashing (`getBoundingClientRect`) inside scroll frames.
/// - Scroll reveals combine `IntersectionObserver` with a scroll-position sweep so fast jumps
///   or anchor navigation never leave elements stuck invisible above the fold.
/// - Respects `prefers-reduced-motion: reduce` completely and handles Leptos SPA route swaps.
pub const PARALLAX_BOOTSTRAP_SCRIPT: &str = r#"(function(){
  var root = document.documentElement;
  var state = {
    mounted: false,
    stage: null,
    rafId: 0,
    mountRafId: 0,
    targetScrollY: 0,
    currentScrollY: 0,
    viewportH: 1,
    docMaxScroll: 1,
    items: [],
    pendingReveals: [],
    progressEl: null,
    observer: null,
    resizeObserver: null,
    onScroll: null,
    onResize: null,
    reducedMotion: false
  };

  function isReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function getOffsetTop(el) {
    var top = 0;
    var node = el;
    while (node && node !== document.body) {
      top += node.offsetTop || 0;
      node = node.offsetParent;
    }
    return top;
  }

  function measure() {
    state.viewportH = window.innerHeight || 1;
    var docH = Math.max(
      document.documentElement.scrollHeight || 0,
      document.body ? document.body.scrollHeight : 0
    );
    state.docMaxScroll = Math.max(1, docH - state.viewportH);

    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      var top = getOffsetTop(item.el);
      var h = item.el.offsetHeight || 0;
      item.center = top + h * 0.5;
    }

    for (var j = 0; j < state.pendingReveals.length; j++) {
      var rev = state.pendingReveals[j];
      rev.top = getOffsetTop(rev.el);
    }
  }

  function sweepReveals(scrollY) {
    if (!state.pendingReveals.length) return;
    var thresholdY = scrollY + state.viewportH * 0.96;
    var remaining = [];
    for (var i = 0; i < state.pendingReveals.length; i++) {
      var rev = state.pendingReveals[i];
      if (rev.el.classList.contains('is-revealed')) {
        continue;
      }
      if (rev.top <= thresholdY) {
        rev.el.classList.add('is-revealed');
        if (state.observer) {
          state.observer.unobserve(rev.el);
        }
      } else {
        remaining.push(rev);
      }
    }
    state.pendingReveals = remaining;
  }

  function applyTransforms(scrollY) {
    var vh = state.viewportH;
    var viewCenter = scrollY + vh * 0.5;

    if (state.progressEl) {
      var pct = Math.min(1, Math.max(0, scrollY / state.docMaxScroll));
      state.progressEl.style.transform = 'scaleX(' + pct.toFixed(4) + ')';
    }

    if (state.reducedMotion) {
      for (var r = 0; r < state.items.length; r++) {
        state.items[r].el.style.transform = '';
      }
      return;
    }

    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      var ty, tx, rot;

      if (item.mode === 'scroll') {
        var progress = scrollY / state.docMaxScroll;
        ty = (progress - 0.5) * item.speed * vh;
        tx = (progress - 0.5) * item.xSpeed * 120;
        rot = progress * item.rotate;
      } else {
        var delta = viewCenter - item.center;
        var maxRange = vh * 1.65;
        if (delta > maxRange) delta = maxRange;
        else if (delta < -maxRange) delta = -maxRange;

        ty = delta * item.speed;
        tx = delta * item.xSpeed;
        rot = (delta / 900) * item.rotate;
      }

      item.el.style.transform =
        'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0)' +
        (item.rotate !== 0 ? ' rotate(' + rot.toFixed(2) + 'deg)' : '');
    }
  }

  function tick() {
    if (!state.mounted) {
      state.rafId = 0;
      return;
    }

    var diff = state.targetScrollY - state.currentScrollY;
    if (Math.abs(diff) < 0.12) {
      state.currentScrollY = state.targetScrollY;
      applyTransforms(state.currentScrollY);
      state.rafId = 0;
      return;
    }

    state.currentScrollY += diff * 0.115;
    applyTransforms(state.currentScrollY);
    state.rafId = window.requestAnimationFrame(tick);
  }

  function scheduleTick() {
    if (!state.mounted) return;
    if (!state.rafId) {
      state.rafId = window.requestAnimationFrame(tick);
    }
  }

  function setupReveals(stage, scrollY) {
    var reveals = stage.querySelectorAll('[data-scroll-reveal]');
    state.pendingReveals = [];
    if (!reveals.length) return;

    if (state.reducedMotion || typeof IntersectionObserver !== 'function') {
      root.classList.remove('scroll-reveal-ready');
      for (var i = 0; i < reveals.length; i++) {
        reveals[i].classList.add('is-revealed');
      }
      return;
    }

    root.classList.add('scroll-reveal-ready');
    var thresholdY = scrollY + (window.innerHeight || 800) * 0.96;

    state.observer = new IntersectionObserver(function(entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          entries[i].target.classList.add('is-revealed');
          if (state.observer) {
            state.observer.unobserve(entries[i].target);
          }
        }
      }
    }, {
      rootMargin: '0px 0px -4% 0px',
      threshold: 0.05
    });

    for (var j = 0; j < reveals.length; j++) {
      var el = reveals[j];
      var top = getOffsetTop(el);
      if (top <= thresholdY) {
        el.classList.add('is-revealed');
      } else {
        state.pendingReveals.push({ el: el, top: top });
        state.observer.observe(el);
      }
    }
  }

  function cancelPendingMount() {
    if (state.mountRafId) {
      window.cancelAnimationFrame(state.mountRafId);
      state.mountRafId = 0;
    }
  }

  function unmount() {
    cancelPendingMount();
    state.mounted = false;
    state.stage = null;
    if (state.rafId) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    if (state.onScroll) {
      window.removeEventListener('scroll', state.onScroll);
      state.onScroll = null;
    }
    if (state.onResize) {
      window.removeEventListener('resize', state.onResize);
      state.onResize = null;
    }
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    if (state.resizeObserver) {
      state.resizeObserver.disconnect();
      state.resizeObserver = null;
    }
    state.items = [];
    state.pendingReveals = [];
    state.progressEl = null;
    root.classList.remove('scroll-reveal-ready');
  }

  function mountNow() {
    var stage = document.querySelector('[data-parallax-stage]');
    if (!stage) return false;

    // Already mounted on this exact live DOM node
    if (state.mounted && state.stage === stage && stage.isConnected) {
      measure();
      state.targetScrollY = window.scrollY || window.pageYOffset || 0;
      applyTransforms(state.currentScrollY);
      sweepReveals(state.targetScrollY);
      return true;
    }

    unmount();
    state.mounted = true;
    state.stage = stage;
    state.reducedMotion = isReducedMotion();
    state.progressEl = document.querySelector('[data-scroll-progress]');

    var nodes = stage.querySelectorAll('[data-parallax-el]');
    var items = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      items.push({
        el: el,
        speed: parseFloat(el.getAttribute('data-parallax-speed') || '0.2'),
        xSpeed: parseFloat(el.getAttribute('data-parallax-x') || '0'),
        rotate: parseFloat(el.getAttribute('data-parallax-rotate') || '0'),
        mode: el.getAttribute('data-parallax-mode') || 'anchor',
        center: 0
      });
    }
    state.items = items;

    var initialY = window.scrollY || window.pageYOffset || 0;
    state.targetScrollY = initialY;
    state.currentScrollY = initialY;
    setupReveals(stage, initialY);
    measure();
    applyTransforms(state.currentScrollY);
    sweepReveals(initialY);

    state.onScroll = function() {
      var y = window.scrollY || window.pageYOffset || 0;
      state.targetScrollY = y;
      sweepReveals(y);
      if (state.reducedMotion) {
        state.currentScrollY = y;
        applyTransforms(y);
      } else {
        scheduleTick();
      }
    };

    state.onResize = function() {
      state.reducedMotion = isReducedMotion();
      measure();
      var y = window.scrollY || window.pageYOffset || 0;
      state.targetScrollY = y;
      applyTransforms(state.currentScrollY);
      sweepReveals(y);
    };

    window.addEventListener('scroll', state.onScroll, { passive: true });
    window.addEventListener('resize', state.onResize, { passive: true });

    if (typeof ResizeObserver === 'function') {
      state.resizeObserver = new ResizeObserver(function() {
        measure();
        applyTransforms(state.currentScrollY);
        sweepReveals(state.targetScrollY);
      });
      state.resizeObserver.observe(stage);
    }

    return true;
  }

  // Schedules mount after Leptos commits SPA route DOM swaps, retrying across a few frames if needed.
  function mount() {
    cancelPendingMount();
    var attempts = 0;
    function tryMount() {
      state.mountRafId = 0;
      if (mountNow()) return;
      attempts += 1;
      if (attempts < 8) {
        state.mountRafId = window.requestAnimationFrame(tryMount);
      }
    }
    state.mountRafId = window.requestAnimationFrame(tryMount);
  }

  window.__kursParallax = {
    mount: mount,
    unmount: unmount
  };

  function watchDomRoutes() {
    if (typeof MutationObserver !== 'function' || !document.body) return;
    var routeObserver = new MutationObserver(function() {
      var liveStage = document.querySelector('[data-parallax-stage]');
      if (liveStage && liveStage !== state.stage) {
        mount();
      } else if (!liveStage && state.mounted) {
        unmount();
      }
    });
    routeObserver.observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    mountNow();
    watchDomRoutes();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();"#;

#[cfg(target_arch = "wasm32")]
mod bridge {
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(js_namespace = ["window", "__kursParallax"], js_name = mount, catch)]
        fn js_mount() -> Result<(), JsValue>;

        #[wasm_bindgen(js_namespace = ["window", "__kursParallax"], js_name = unmount, catch)]
        fn js_unmount() -> Result<(), JsValue>;
    }

    pub fn mount() {
        let _ = js_mount();
    }

    pub fn unmount() {
        let _ = js_unmount();
    }
}

/// Activates the homepage parallax & scroll-reveal controller while the component is mounted,
/// and cleanly disposes listeners/RAF loops when navigating away to another route.
pub fn use_home_parallax() {
    #[cfg(target_arch = "wasm32")]
    {
        use leptos::prelude::*;

        Effect::new(move |_| {
            bridge::mount();
        });

        on_cleanup(|| {
            bridge::unmount();
        });
    }
}
