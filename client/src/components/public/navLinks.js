// `page` ties a link to its on/off switch in Site settings; the home page cannot be switched off.
export const NAV_LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/about-us', label: 'About', page: 'about' },
  { to: '/doctors', label: 'Doctors', page: 'doctors' },
  { to: '/services', label: 'Services', page: 'services' },
  { to: '/gallery', label: 'Gallery', page: 'gallery' },
  { to: '/blog', label: 'Blog', page: 'blog' },
  { to: '/testimonials', label: 'Testimonials', page: 'testimonials' },
  { to: '/contact-us', label: 'Contact', page: 'contact' },
];

/** A page is on unless the admin switched it off. */
export const isPageOn = (pages, page) => !page || pages?.[page] !== false;

export const visibleNavLinks = (pages) => NAV_LINKS.filter((link) => isPageOn(pages, link.page));
