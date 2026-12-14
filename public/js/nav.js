const NAV_CONFIG = [
  { id: 'client', href: 'index.html', label: 'Client Portal', icon: 'user' },
  { id: 'provider', href: 'provider.html', label: 'Provider Dashboard', icon: 'calendar' },
  { id: 'reception', href: 'reception.html', label: 'Reception & Queue', icon: 'users' },
  { id: 'admin', href: 'admin.html', label: 'Admin & Analytics', icon: 'chart' },
  { id: 'waitlist', href: 'waitlist.html', label: 'Waitlist & Alerts', icon: 'bell' }
];

const ICONS = {
  user: `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM3 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 019.374 21c-2.331 0-4.512-.645-6.374-1.766z" /></svg>`,
  calendar: `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>`,
  users: `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" /></svg>`,
  chart: `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m-16.5 0a2.25 2.25 0 012.25-2.25h1.5a2.25 2.25 0 012.25 2.25m-1.5 11.25V3.75A2.25 2.25 0 0022.5 1.5H24m-1.5 11.25a2.25 2.25 0 002.25-2.25v-1.5m0 0A2.25 2.25 0 0124 8.25h-1.5m-6 0h.75m.75 0H18" /></svg>`,
  bell: `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75v.75a8.967 8.967 0 01-1.109 7.322 23.847 23.847 0 005.454 1.31M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>`
};

function getCurrentPage() {
  const path = window.location.pathname;
  const page = path.split('/').pop() || 'index.html';
  return page.replace('.html', '');
}

function renderNavbar() {
  const currentPage = getCurrentPage();
  const navLinks = NAV_CONFIG.map(item => {
    const isActive = item.id === currentPage;
    return `
      <li>
        <a href="${item.href}" class="nav-link ${isActive ? 'active' : ''}" data-page="${item.id}">
          ${ICONS[item.icon]}
          <span>${item.label}</span>
        </a>
      </li>
    `;
  }).join('');

  const navbarHTML = `
    <nav class="navbar" role="navigation" aria-label="Main navigation">
      <div class="nav-container">
        <a href="index.html" class="nav-brand" aria-label="SlotSync Home">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z"/>
          </svg>
          SlotSync
        </a>
        <ul class="nav-links" role="menubar">
          ${navLinks}
        </ul>
        <div class="nav-user" aria-hidden="true">
          <div class="nav-user-info">
            <div class="nav-avatar">U</div>
            <span>Demo User</span>
          </div>
        </div>
      </div>
    </nav>
  `;

  document.body.insertAdjacentHTML('afterbegin', navbarHTML);
}

function initNavbar() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderNavbar);
  } else {
    renderNavbar();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { initNavbar, NAV_CONFIG, ICONS };
} else {
  initNavbar();
}