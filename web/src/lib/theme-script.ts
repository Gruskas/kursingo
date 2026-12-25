export const THEME_BOOTSTRAP_SCRIPT = String.raw`(function(){
  var KEY='kursingo_theme';
  var LOCALE_KEY='kursingo_locale';
  var root=document.documentElement;
  try{var loc=localStorage.getItem(LOCALE_KEY);if(loc==='en'||loc==='pl')root.lang=loc;}catch(_){}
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
  window.__kursingoTheme={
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
})();`;
