'use strict';

// Cloudflare challenge detection + human-like solving.
//
// Handles the common managed-challenge page ("Just a moment...") that embeds a
// Turnstile widget in a cross-origin <iframe src="challenges.cloudflare.com">:
//   1. detect the challenge (title/body/iframe) and hard blocks (1020/403);
//   2. if the widget shows an interactive checkbox, click it with a
//      human-like Bezier mouse path (real CDP input, isTrusted=true);
//   3. wait for cf_clearance / navigation away from the interstitial.

const { humanMouseClick } = require('./human-mouse');

const debug = (...a) => {
  if (process.env.CF_DEBUG) console.error('[cf]', ...a);
};

const CHALLENGE_RE =
  /just a moment|attention required|checking your browser|performing security verification|verify you are human|verifying you are human/i;
const BLOCK_RE =
  /access denied|error 1020|error code 1020|you have been blocked|sorry, you have been blocked/i;

const CHECKBOX_SELECTORS = [
  'input[type="checkbox"]',
  '[role="checkbox"]',
  '#challenge-stage input',
  'label input',
  'label',
];

function challengeFrame(page) {
  return page.frames().find((f) => /challenges\.cloudflare\.com\/.*\/turnstile\//.test(f.url())) ||
    page.frames().find((f) => /challenges\.cloudflare\.com/.test(f.url()));
}

async function inspect(page) {
  if (!page || page.isClosed()) return { challenged: false, blocked: false, title: '' };
  const title = await page.title().catch(() => '');
  const body = await page
    .evaluate(() => (document.body ? document.body.innerText.slice(0, 800) : ''))
    .catch(() => '');
  const frame = challengeFrame(page);
  return {
    title,
    challenged: CHALLENGE_RE.test(title) || CHALLENGE_RE.test(body) || !!frame,
    blocked: BLOCK_RE.test(body) && !frame,
    frame,
  };
}

async function checkboxBox(frame) {
  for (const sel of CHECKBOX_SELECTORS) {
    const loc = frame.locator(sel).first();
    const count = await loc.count().catch(() => 0);
    if (!count) continue;
    const box = await loc.boundingBox().catch(() => null);
    if (box && box.width > 4 && box.height > 4) return { box, sel, loc };
  }
  const feEl = await frame.frameElement().catch(() => null);
  const fe = feEl ? await feEl.boundingBox().catch(() => null) : null;
  if (fe) {
    // Fallback: the checkbox sits at the left of the widget.
    return {
      box: { x: fe.x + 8, y: fe.y + fe.height / 2 - 10, width: 28, height: 20 },
      sel: 'frame-offset',
      loc: null,
    };
  }
  return null;
}

async function solveChallenge(page, options = {}) {
  const timeoutMs = options.timeoutMs ?? Number(process.env.CF_TIMEOUT_MS || 45000);
  const human = options.human !== false;
  const maxClicks = options.maxClicks ?? 3;
  // The Turnstile iframe is attached a moment after the interstitial document,
  // so a challenge can be invisible right after navigation. Watch briefly
  // before concluding that the page is clean.
  const settleMs = options.settleMs ?? 0;
  const settleUntil = Date.now() + settleMs;
  while (Date.now() < settleUntil) {
    const early = await inspect(page);
    if (early.challenged || early.blocked) break;
    await page.waitForTimeout(400);
  }

  const deadline = Date.now() + timeoutMs;
  const result = { solved: false, blocked: false, clicks: 0, attempts: [], title: '' };

  let lastClickAt = 0;
  while (Date.now() < deadline) {
    const state = await inspect(page);
    result.title = state.title;
    if (!state.challenged) {
      result.solved = true;
      break;
    }
    if (state.blocked) {
      result.blocked = true;
      break;
    }
    if (state.frame && result.clicks < maxClicks && Date.now() - lastClickAt > 6000) {
      const target = await checkboxBox(state.frame);
      debug('state', { title: state.title, frame: state.frame && state.frame.url().slice(0, 80), target: !!target, clicks: result.clicks });
      if (target) {
        const pt = {
          x: target.box.x + target.box.width / 2,
          y: target.box.y + target.box.height / 2,
        };
        try {
          if (human) {
            await humanMouseClick(page, pt.x, pt.y);
          } else if (target.loc) {
            await target.loc.click({ timeout: 5000 });
          } else {
            await page.mouse.click(pt.x, pt.y);
          }
          result.clicks++;
          result.attempts.push({ sel: target.sel, x: Math.round(pt.x), y: Math.round(pt.y) });
          lastClickAt = Date.now();
        } catch (e) {
          result.attempts.push({ error: String(e.message || e).slice(0, 160) });
        }
      }
    }
    await page.waitForTimeout(900 + Math.random() * 600);
  }

  // Settle after a redirect out of the interstitial.
  if (result.solved) {
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(200 + Math.random() * 600);
  }
  result.title = await page.title().catch(() => '');
  debug('done', result);
  return result;
}

module.exports = { solveChallenge, inspect, challengeFrame };
