//! Reactive theme (light/dark) state and circular View Transition animation bridge.

use leptos::prelude::*;

/// Inline `<head>` script that applies the persisted/system theme before first paint
/// (preventing flash of unstyled content) and exposes `window.__kursTheme` for the
/// expanding circular sphere transition originating from the toggle button.
pub const THEME_BOOTSTRAP_SCRIPT: &str = r#"(function(){
  var KEY='kurs_theme';
  var root=document.documentElement;
  function readStored(){
    try{var v=localStorage.getItem(KEY);if(v==='dark'||v==='light')return v;}catch(_){}
    return null;
  }
  function isDarkNow(){return root.classList.contains('dark');}
  function apply(dark){
    root.classList.toggle('dark',dark);
    root.style.colorScheme=dark?'dark':'light';
    try{localStorage.setItem(KEY,dark?'dark':'light');}catch(_){}
    return dark;
  }
  var stored=readStored();
  var initialDark=stored
    ? stored==='dark'
    : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark',initialDark);
  root.style.colorScheme=initialDark?'dark':'light';

  var activeTransition=null;
  window.__kursTheme={
    isDark:isDarkNow,
    toggle:function(el,fallbackX,fallbackY){
      var nextDark=!isDarkNow();
      var vw=window.innerWidth||1;
      var vh=window.innerHeight||1;
      var ox=vw-32;
      var oy=32;
      if(el&&typeof el.getBoundingClientRect==='function'){
        var r=el.getBoundingClientRect();
        if(r.width>0||r.height>0){
          ox=r.left+r.width/2;
          oy=r.top+r.height/2;
        }
      }else if(typeof fallbackX==='number'&&isFinite(fallbackX)&&fallbackX>0&&typeof fallbackY==='number'&&isFinite(fallbackY)&&fallbackY>0){
        ox=fallbackX;
        oy=fallbackY;
      }
      var endRadius=Math.hypot(Math.max(ox,vw-ox),Math.max(oy,vh-oy));
      var reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(reduced){return apply(nextDark);}

      if(typeof document.startViewTransition==='function'){
        try{
          if(activeTransition&&typeof activeTransition.skipTransition==='function'){
            activeTransition.skipTransition();
          }
          root.classList.add('theme-switching');
          var t=document.startViewTransition(function(){
            apply(nextDark);
          });
          activeTransition=t;
          t.ready.then(function(){
            root.animate(
              {
                clipPath:[
                  'circle(0px at '+ox+'px '+oy+'px)',
                  'circle('+endRadius+'px at '+ox+'px '+oy+'px)'
                ]
              },
              {
                duration:420,
                easing:'cubic-bezier(0.25, 0.05, 1, 1)',
                fill:'both',
                pseudoElement:'::view-transition-new(root)'
              }
            );
          }).catch(function(){
            root.classList.remove('theme-switching');
          });
          t.finished.finally(function(){
            if(activeTransition===t){
              activeTransition=null;
              root.classList.remove('theme-switching');
            }
          });
          return nextDark;
        }catch(_){
          root.classList.remove('theme-switching');
        }
      }

      if(document.body){
        var orb=document.createElement('div');
        orb.setAttribute('aria-hidden','true');
        orb.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:99999;background:'
          +(nextDark?'#0d0c15':'#fafafc')+';will-change:clip-path,opacity;';
        document.body.appendChild(orb);
        var expand=orb.animate(
          [
            {clipPath:'circle(0px at '+ox+'px '+oy+'px)',opacity:0.96},
            {clipPath:'circle('+endRadius+'px at '+ox+'px '+oy+'px)',opacity:1}
          ],
          {duration:360,easing:'cubic-bezier(0.25, 0.05, 1, 1)',fill:'forwards'}
        );
        expand.onfinish=function(){
          apply(nextDark);
          var fade=orb.animate([{opacity:1},{opacity:0}],{duration:220,easing:'ease-out',fill:'forwards'});
          fade.onfinish=function(){orb.remove();};
        };
        return nextDark;
      }

      return apply(nextDark);
    }
  };
})();"#;

#[cfg(target_arch = "wasm32")]
mod bridge {
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(js_namespace = ["window", "__kursTheme"], js_name = isDark, catch)]
        fn js_is_dark() -> Result<bool, JsValue>;

        #[wasm_bindgen(js_namespace = ["window", "__kursTheme"], js_name = toggle, catch)]
        fn js_toggle(el: &JsValue, x: f64, y: f64) -> Result<bool, JsValue>;
    }

    pub fn read_is_dark() -> bool {
        js_is_dark().unwrap_or(false)
    }

    pub fn toggle_from(el: &JsValue, x: f64, y: f64) -> bool {
        js_toggle(el, x, y).unwrap_or_else(|_| read_is_dark())
    }
}

/// Shared reactive theme state provided at the root of the Leptos app.
#[derive(Debug, Clone, Copy)]
pub struct ThemeState {
    pub is_dark: RwSignal<bool>,
}

impl ThemeState {
    pub fn new() -> Self {
        Self {
            is_dark: RwSignal::new(false),
        }
    }

    /// Toggles between light and dark mode with a circular sphere reveal originating from `el`
    /// (or falling back to `(x, y)` viewport coordinates).
    #[cfg(target_arch = "wasm32")]
    pub fn toggle_from(&self, el: &wasm_bindgen::JsValue, x: f64, y: f64) {
        let next = bridge::toggle_from(el, x, y);
        self.is_dark.set(next);
    }

    /// Server-side / non-WASM fallback toggle.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn toggle_at(&self, _x: f64, _y: f64) {
        self.is_dark.update(|v| *v = !*v);
    }
}

impl Default for ThemeState {
    fn default() -> Self {
        Self::new()
    }
}

/// Provides [`ThemeState`] to the component tree and synchronizes it with the DOM class on mount.
pub fn provide_theme_context() -> ThemeState {
    let state = ThemeState::new();
    provide_context(state);

    #[cfg(target_arch = "wasm32")]
    {
        Effect::new(move |_| {
            state.is_dark.set(bridge::read_is_dark());
        });
    }

    state
}

/// Returns the current [`ThemeState`] from context.
pub fn use_theme() -> ThemeState {
    use_context::<ThemeState>().unwrap_or_default()
}
