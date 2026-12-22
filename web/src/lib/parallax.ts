type ScrollSource = 'window' | 'element';

export interface HomeParallaxHandle {
  mount: () => void;
  unmount: () => void;
}

export function createHomeParallax(): HomeParallaxHandle {
  const root = document.documentElement;

  let mounted = false;
  let stage: HTMLElement | null = null;
  let rafId = 0;
  let targetScrollY = 0;
  let currentScrollY = 0;
  let viewportH = 1;
  let docMaxScroll = 1;
  let reducedMotion = false;
  let source: ScrollSource = 'window';

  interface ParallaxItem {
    el: HTMLElement;
    speed: number;
    xSpeed: number;
    rotate: number;
    mode: string;
    center: number;
  }

  interface PendingReveal {
    el: HTMLElement;
    top: number;
  }

  let items: ParallaxItem[] = [];
  let pendingReveals: PendingReveal[] = [];
  let progressEl: HTMLElement | null = null;
  let observer: IntersectionObserver | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const isReducedMotion = () =>
    Boolean(
      window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );

  function getOffsetTop(el: HTMLElement): number {
    let top = 0;
    let node: HTMLElement | null = el;
    while (node && node !== document.body) {
      top += node.offsetTop || 0;
      node = node.offsetParent as HTMLElement | null;
    }
    return top;
  }

  function readScrollY(): number {
    if (source === 'element' && stage) {
      return stage.scrollTop;
    }
    return window.scrollY || window.pageYOffset || 0;
  }

  function measure() {
    viewportH = source === 'element' && stage ? stage.clientHeight : window.innerHeight || 1;
    const docH =
      source === 'element' && stage
        ? stage.scrollHeight
        : Math.max(
            document.documentElement.scrollHeight || 0,
            document.body ? document.body.scrollHeight : 0,
          );
    docMaxScroll = Math.max(1, docH - viewportH);

    for (const item of items) {
      const top = getOffsetTop(item.el);
      const h = item.el.offsetHeight || 0;
      item.center = top + h * 0.5;
    }
    for (const reveal of pendingReveals) {
      reveal.top = getOffsetTop(reveal.el);
    }
  }

  function sweepReveals(scrollY: number) {
    if (!pendingReveals.length) return;
    const thresholdY = scrollY + viewportH * 0.96;
    const remaining: PendingReveal[] = [];
    for (const reveal of pendingReveals) {
      if (reveal.el.classList.contains('is-revealed')) continue;
      if (reveal.top <= thresholdY) {
        reveal.el.classList.add('is-revealed');
        observer?.unobserve(reveal.el);
      } else {
        remaining.push(reveal);
      }
    }
    pendingReveals = remaining;
  }

  function applyTransforms(scrollY: number) {
    const vh = viewportH;
    const viewCenter = scrollY + vh * 0.5;

    if (progressEl) {
      const pct = Math.min(1, Math.max(0, scrollY / docMaxScroll));
      progressEl.style.transform = `scaleX(${pct.toFixed(4)})`;
    }

    if (reducedMotion) {
      for (const item of items) item.el.style.transform = '';
      return;
    }

    for (const item of items) {
      let ty: number;
      let tx: number;
      let rot: number;

      if (item.mode === 'scroll') {
        const progress = scrollY / docMaxScroll;
        ty = (progress - 0.5) * item.speed * vh;
        tx = (progress - 0.5) * item.xSpeed * 120;
        rot = progress * item.rotate;
      } else {
        let delta = viewCenter - item.center;
        const maxRange = vh * 1.65;
        if (delta > maxRange) delta = maxRange;
        else if (delta < -maxRange) delta = -maxRange;

        ty = delta * item.speed;
        tx = delta * item.xSpeed;
        rot = (delta / 900) * item.rotate;
      }

      item.el.style.transform =
        `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0)` +
        (item.rotate !== 0 ? ` rotate(${rot.toFixed(2)}deg)` : '');
    }
  }

  function tick() {
    if (!mounted) {
      rafId = 0;
      return;
    }

    const diff = targetScrollY - currentScrollY;
    if (Math.abs(diff) < 0.12) {
      currentScrollY = targetScrollY;
      applyTransforms(currentScrollY);
      rafId = 0;
      return;
    }

    currentScrollY += diff * 0.115;
    applyTransforms(currentScrollY);
    rafId = window.requestAnimationFrame(tick);
  }

  function scheduleTick() {
    if (!mounted) return;
    if (!rafId) rafId = window.requestAnimationFrame(tick);
  }

  function setupReveals(stageEl: HTMLElement, scrollY: number) {
    const reveals = Array.from(
      stageEl.querySelectorAll<HTMLElement>('[data-scroll-reveal]'),
    );
    pendingReveals = [];
    if (!reveals.length) return;

    if (reducedMotion || typeof IntersectionObserver !== 'function') {
      root.classList.remove('scroll-reveal-ready');
      for (const el of reveals) el.classList.add('is-revealed');
      return;
    }

    root.classList.add('scroll-reveal-ready');
    const thresholdY = scrollY + (window.innerHeight || 800) * 0.96;

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer?.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -4% 0px', threshold: 0.05 },
    );

    for (const el of reveals) {
      const top = getOffsetTop(el);
      if (top <= thresholdY) {
        el.classList.add('is-revealed');
      } else {
        pendingReveals.push({ el, top });
        observer.observe(el);
      }
    }
  }

  const onScroll = () => {
    const y = readScrollY();
    targetScrollY = y;
    sweepReveals(y);
    if (reducedMotion) {
      currentScrollY = y;
      applyTransforms(y);
    } else {
      scheduleTick();
    }
  };

  const onResize = () => {
    reducedMotion = isReducedMotion();
    measure();
    const y = readScrollY();
    targetScrollY = y;
    applyTransforms(currentScrollY);
    sweepReveals(y);
  };

  function mount() {
    if (mounted) return;
    const stageEl = document.querySelector<HTMLElement>('[data-parallax-stage]');
    if (!stageEl) return;

    stage = stageEl;
    mounted = true;
    reducedMotion = isReducedMotion();
    progressEl = document.querySelector<HTMLElement>('[data-scroll-progress]');
    source = window.getComputedStyle(stageEl).overflowY === 'auto' ? 'element' : 'window';

    items = Array.from(
      stageEl.querySelectorAll<HTMLElement>('[data-parallax-el]'),
    ).map((el) => ({
      el,
      speed: Number.parseFloat(el.dataset.parallaxSpeed || '0.2'),
      xSpeed: Number.parseFloat(el.dataset.parallaxX || '0'),
      rotate: Number.parseFloat(el.dataset.parallaxRotate || '0'),
      mode: el.dataset.parallaxMode || 'anchor',
      center: 0,
    }));

    const initialY = readScrollY();
    targetScrollY = initialY;
    currentScrollY = initialY;
    setupReveals(stageEl, initialY);
    measure();
    applyTransforms(currentScrollY);
    sweepReveals(initialY);

    const scrollTarget: Window | HTMLElement = source === 'element' ? stageEl : window;
    scrollTarget.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        measure();
        applyTransforms(currentScrollY);
        sweepReveals(targetScrollY);
      });
      resizeObserver.observe(stageEl);
    }
  }

  function unmount() {
    mounted = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    window.removeEventListener('scroll', onScroll);
    stage?.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    stage = null;
    observer?.disconnect();
    observer = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    items = [];
    pendingReveals = [];
    progressEl = null;
    root.classList.remove('scroll-reveal-ready');
  }

  return { mount, unmount };
}
