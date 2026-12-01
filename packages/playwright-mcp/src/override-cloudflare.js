'use strict';

// Adds:
//   - browser_cloudflare_solve tool (explicit solve)
//   - automatic post-navigation solving for browser_navigate
// Disable auto-solving with CF_AUTOSOLVE=0, tune with CF_TIMEOUT_MS.

const { solveChallenge } = require('./cloudflare');
const path = require('path');
const mcpBundle = require('patchright-core/lib/mcpBundle');
const toolsPath = require.resolve('patchright/lib/mcp/browser/tools');
const { defineTool } = require(path.join(path.dirname(toolsPath), 'tools', 'tool.js'));
const { browserTools } = require(path.join(path.dirname(toolsPath), 'tools.js'));

const solveTool = defineTool({
  capability: 'core',
  schema: {
    name: 'browser_cloudflare_solve',
    title: 'Solve Cloudflare challenge',
    description:
      'Detect a Cloudflare "Just a moment..." / Turnstile interstitial on the current tab and clear it, ' +
      'clicking the Turnstile checkbox with human-like mouse movement when it is interactive. ' +
      'Returns whether the page was cleared, how many clicks were needed, and whether a hard block was hit.',
    inputSchema: mcpBundle.z.object({
      timeoutMs: mcpBundle.z
        .number()
        .optional()
        .describe('Maximum time to wait for clearance, default 45000'),
      human: mcpBundle.z
        .boolean()
        .optional()
        .describe('Use human-like mouse movement for the checkbox click, default true'),
    }),
    type: 'action',
  },
  handle: async (context, params, response) => {
    const tab = await context.ensureTab();
    response.setIncludeSnapshot();
    const result = await solveChallenge(tab.page, {
      timeoutMs: params.timeoutMs,
      human: params.human !== false,
    });
    response.addCode(`// cloudflare: ${JSON.stringify(result)}`);
    if (result.blocked)
      response.addCode('// NOTE: hard block page (1020/403) - retrying will not help, change IP/profile.');
    if (!result.solved && !result.blocked)
      response.addCode('// NOTE: still challenged - wait 60-90s (managed challenges often clear themselves) or retry.');
  },
});

browserTools.push(solveTool);

const { Tab } = require(path.join(path.dirname(toolsPath), 'tab.js'));
const originalNavigate = Tab.prototype.navigate;

Tab.prototype.navigate = async function (url) {
  await originalNavigate.call(this, url);
  if (process.env.CF_DEBUG) console.error('[cf] navigate hook', url, await this.page.title().catch(() => '?'));
  if (process.env.CF_AUTOSOLVE === '0') return;
  const result = await solveChallenge(this.page, {
    timeoutMs: Number(process.env.CF_TIMEOUT_MS || 45000),
    settleMs: 2500,
  }).catch((e) => {
    if (process.env.CF_DEBUG) console.error('[cf] navigate solver error', String((e && e.stack) || e).slice(0, 800));
    return null;
  });
  if (process.env.CF_DEBUG) console.error('[cf] navigate solve', result && result.title, result && result.clicks);
  if (result && result.solved) this._lastCloudflareResult = result;
};
