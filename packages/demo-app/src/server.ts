import * as http from 'node:http';
import { URL } from 'node:url';
import { getSession, readSessionId } from './session.js';
import { setTestOnlyFeeBug } from './fee.js';
import { handleLoginSubmit, renderLoginPage } from './pages/login.js';
import { renderDashboardPage } from './pages/dashboard.js';
import { handleQuoteSubmit, renderQuotePage } from './pages/quote.js';
import { handleReviewConfirm, renderReviewPage } from './pages/review.js';
import { renderHistoryPage } from './pages/history.js';
import { renderNavLinkPage } from './pages/navLink.js';
import { renderNavPopupPage } from './pages/navPopup.js';
import { renderNavIframePage } from './pages/navIframe.js';
import { renderNavAnchorsPage } from './pages/navAnchors.js';

export { setTestOnlyFeeBug };

export function createServer(): http.Server {
  return http.createServer((req, res) => {
    const method = req.method ?? 'GET';
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (method === 'GET' && pathname === '/login') {
      renderLoginPage(res);
      return;
    }

    if (method === 'POST' && pathname === '/login') {
      handleLoginSubmit(req, res).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
        }
      });
      return;
    }

    if (method === 'GET' && pathname === '/dashboard') {
      const session = getSession(readSessionId(req.headers.cookie));
      if (!session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderDashboardPage(session));
      return;
    }

    if (method === 'GET' && pathname === '/quote') {
      const session = getSession(readSessionId(req.headers.cookie));
      if (!session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderQuotePage(session));
      return;
    }

    if (method === 'POST' && pathname === '/quote') {
      const sessionId = readSessionId(req.headers.cookie);
      const session = getSession(sessionId);
      if (sessionId === undefined || !session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      handleQuoteSubmit(req, res, sessionId, session).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
        }
      });
      return;
    }

    if (method === 'GET' && pathname === '/review') {
      const session = getSession(readSessionId(req.headers.cookie));
      if (!session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderReviewPage(session));
      return;
    }

    if (method === 'POST' && pathname === '/review/confirm') {
      const sessionId = readSessionId(req.headers.cookie);
      const session = getSession(sessionId);
      if (sessionId === undefined || !session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(handleReviewConfirm(sessionId, session));
      return;
    }

    if (method === 'GET' && pathname === '/history') {
      const session = getSession(readSessionId(req.headers.cookie));
      if (!session) {
        res.writeHead(302, { Location: '/login' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderHistoryPage());
      return;
    }

    if (method === 'GET' && pathname === '/nav-link') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderNavLinkPage());
      return;
    }

    if (method === 'GET' && pathname === '/nav-popup') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderNavPopupPage());
      return;
    }

    if (method === 'GET' && pathname === '/nav-iframe') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderNavIframePage());
      return;
    }

    if (method === 'GET' && pathname === '/nav-anchors') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderNavAnchorsPage());
      return;
    }

    if (
      (method === 'GET' || method === 'POST') &&
      pathname === '/redirect-off-scope'
    ) {
      res.writeHead(302, { Location: 'https://evil.example/' });
      res.end();
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
}
