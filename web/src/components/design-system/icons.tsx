import type { SVGProps } from 'react';

interface IconProps {
  className?: string;
}

function iconClass(extra?: string): string {
  return extra ? `shrink-0 ${extra}` : 'h-5 w-5 shrink-0';
}

function baseProps(extra?: string): SVGProps<SVGSVGElement> {
  return {
    className: iconClass(extra),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  };
}

export function BrandMark({ className }: IconProps) {
  return (
    <svg
      className={className || 'h-8 w-8 shrink-0'}
      viewBox="120 40 760 760"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="120" y="40" width="760" height="760" rx="190" fill="#0d0c15" />
      <rect
        x="132"
        y="52"
        width="736"
        height="736"
        rx="178"
        fill="none"
        stroke="#9352D8"
        strokeOpacity="0.28"
        strokeWidth="18"
      />
      <g fill="none" stroke="#9352D8" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round">
        <path d="M 244 248 L 226 248 C 214 248 207 256 207 268 L 207 614 C 207 626 215 634 227 634 L 468 634 C 482 652 518 652 532 634 L 773 634 C 785 634 793 626 793 614 L 793 268 C 793 256 786 248 774 248 L 756 248" />
      </g>
      <path d="M 465 630 C 480 656 520 656 535 630 Z" fill="#9352D8" />
      <g fill="none" stroke="#FFFFFF" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round">
        <path d="M 247 198 C 345 198 432 216 500 268 L 500 632 C 432 592 345 578 247 578 Z" />
        <path d="M 753 198 C 655 198 568 216 500 268 L 500 632 C 568 592 655 578 753 578 Z" />
      </g>
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        d="M 378 302 C 387 302 393 309 393 318 C 393 324 389 329 385 332 L 387 341 C 394 340 403 328 408 313 C 412 301 410 286 403 274 C 400 269 396 266 396 264 C 398 263 403 267 408 272 C 417 283 420 299 416 315 C 411 333 402 348 394 358 C 391 366 390 377 394 386 C 409 393 424 409 432 426 C 424 431 414 432 405 430 C 400 434 394 435 389 432 C 388 456 385 480 383 502 C 382 518 381 534 381 546 C 380 550 377 551 375 547 C 373 534 373 516 373 498 C 373 486 372 476 371 469 C 365 470 356 465 344 453 C 332 442 321 432 316 425 C 312 420 315 414 322 411 C 327 409 332 407 336 406 C 328 401 320 393 316 385 C 328 381 344 382 358 385 C 365 385 370 380 370 371 C 370 364 366 356 358 347 C 344 332 335 316 335 298 C 335 284 342 271 351 264 C 354 263 356 266 353 270 C 346 278 342 288 343 299 C 344 313 354 327 368 338 L 372 332 C 369 329 366 325 365 321 C 360 322 356 319 356 314 C 356 309 361 306 366 308 C 369 304 373 302 378 302 Z M 332 421 C 342 431 354 441 367 451 C 368 441 368 432 367 424 C 355 422 343 420 332 421 Z"
      />
      <g fill="#FFFFFF">
        <polygon points="591,326 702,300 702,326 591,352" />
        <polygon points="591,366 702,340 702,356 591,382" />
        <rect x="591" y="326" width="12" height="148" />
        <rect x="690" y="300" width="12" height="150" />
        <ellipse cx="576" cy="476" rx="27" ry="20" transform="rotate(-22 576 476)" />
        <ellipse cx="675" cy="452" rx="27" ry="20" transform="rotate(-22 675 452)" />
      </g>
    </svg>
  );
}

export function IconSearch({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function IconMapPin({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="2.75" />
    </svg>
  );
}

export function IconLocate({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}

export function IconGrid({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

export function IconMessage({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 20.5l1.4-5.2a8.6 8.6 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5a8.5 8.5 0 0 1 8 8v.5Z" />
    </svg>
  );
}

export function IconChevronDown({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconArrowLeft({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="M19 12H5" />
      <path d="m11 18-6-6 6-6" />
    </svg>
  );
}

export function IconArrowRight({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export function IconSend({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M21.5 2.5 10.5 13.5" />
      <path d="m21.5 2.5-6.8 19-4.2-8-8-4.2 19-6.8Z" />
    </svg>
  );
}

export function IconStar({ className }: IconProps) {
  return (
    <svg
      className={iconClass(className)}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 2.75l2.8 5.68 6.27.91-4.54 4.42 1.07 6.24L12 17.05 6.4 20l1.07-6.24L2.93 9.34l6.27-.91L12 2.75Z" />
    </svg>
  );
}

export function IconUsers({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export function IconCalendar({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <path d="M16 2.5v4M8 2.5v4M3 10h18" />
    </svg>
  );
}

export function IconClock({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 1.8" />
    </svg>
  );
}

export function IconShieldCheck({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 3 4.5 6.2v5.4c0 4.8 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.1 7.5-9.9V6.2L12 3Z" />
      <path d="m9 12.2 2 2 4-4.2" />
    </svg>
  );
}

export function IconSparkles({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z" />
      <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />
    </svg>
  );
}

export function IconHeart({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M19.5 13.5 12 20.5l-7.5-7a4.95 4.95 0 0 1 7-7l.5.5.5-.5a4.95 4.95 0 0 1 7 7Z" />
    </svg>
  );
}

export function IconMenu({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function IconX({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function IconDumbbell({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </svg>
  );
}

export function IconGlobe({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

export function IconMusic({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </svg>
  );
}

export function IconPalette({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 3a9 9 0 1 0 0 18 2.2 2.2 0 0 0 2.2-2.2c0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5 0-1.2 1-2.2 2.2-2.2h2.3A3.5 3.5 0 0 0 21 10.1 9 9 0 0 0 12 3Z" />
      <circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="11" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCode({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />
    </svg>
  );
}

export function IconUtensils({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18M17 3v18M17 3c2.5 0 3 2.5 3 5.5S19 12 17 12" />
    </svg>
  );
}

export function IconActivity({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M3 12h4l2.5-6.5L14 18.5l2.5-6.5H21" />
    </svg>
  );
}

export function IconLayers({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m12 3 9 4.8-9 4.8-9-4.8L12 3Z" />
      <path d="m3 12.2 9 4.8 9-4.8" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  );
}

export function IconCheckCircle({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.2 2.4 2.4 4.8-5" />
    </svg>
  );
}

export function IconSwitchHorizontal({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="M16 3l4 4-4 4" />
      <path d="M20 7H4" />
      <path d="M8 21l-4-4 4-4" />
      <path d="M4 17h16" />
    </svg>
  );
}

export function IconSun({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

export function IconMoon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

export function IconUpload({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m17 8-5-5-5 5" />
      <path d="M12 3v12" />
    </svg>
  );
}

export function IconTrash({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export function IconPlus({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={2}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconEdit({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function IconExternalLink({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

export function IconDownload({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </svg>
  );
}

export function IconUser({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="8" r="4" />
      <path d="M20 21a8 8 0 0 0-16 0" />
    </svg>
  );
}

export function IconBriefcase({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M3 13h18" />
    </svg>
  );
}

export function IconLogOut({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function IconCamera({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

export function IconChevronRight({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={1.9}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function IconCopy({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function IconCheck({ className }: IconProps) {
  return (
    <svg {...baseProps(className)} strokeWidth={2}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconWallet({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" />
      <rect x="4" y="8" width="16" height="11" rx="2.5" />
      <path d="M16 13.5h.01" />
    </svg>
  );
}

export function IconTrendingUp({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M4 16l5.5-5.5 4 4L20 8" />
      <path d="M15 8h5v5" />
    </svg>
  );
}

export function IconPhone({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z" />
    </svg>
  );
}

export function IconMail({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

export function IconShoppingCart({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="17" cy="20" r="1.5" />
      <path d="M3 4h2l2.2 10.5a2 2 0 0 0 2 1.5h7.9a2 2 0 0 0 1.95-1.55L20.5 7H6.2" />
    </svg>
  );
}

export function IconCreditCard({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 10h19M6.5 15h4" />
    </svg>
  );
}

export function IconMoreVertical({ className }: IconProps) {
  return (
    <svg
      className={iconClass(className)}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="12" cy="5" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="19" r="1.6" />
    </svg>
  );
}

export function IconArchive({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

export function IconArchiveRestore({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 0 0 2 2h2M19 8v10a2 2 0 0 1-2 2h-2" />
      <path d="m9 15 3-3 3 3" />
      <path d="M12 12v9" />
    </svg>
  );
}
