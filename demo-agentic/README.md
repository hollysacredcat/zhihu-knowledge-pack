# 知乎知识包 — 开放智能体网站版 (Open Agentic Web)

Agentified copy of the Zhihu knowledge-pack demo (`../demo/`), built for the
Cognizant Open Agentic Web Challenge. The original demo is untouched; this folder
is deployed alongside it on GitHub Pages.

Live: https://hollysacredcat.github.io/zhihu-knowledge-pack/demo-agentic/
Network URL: https://hollysacredcat.github.io/zhihu-knowledge-pack/demo-agentic/study_pack

## What it is

Same study pack as the original — pick a Zhihu knowledge article, get a key-point
breakdown, self-test questions and a "漏看检查" (missed-point check) — plus a
learning assistant embedded in the page. The assistant runs in the visitor's
browser, uses the visitor's own LLM key (bring your own key; the site pays for
nothing), answers only from the site's real data, and calls the site's own
functions to act. The key points, quiz and leak-check are still computed on the
page by fixed rules, not by a model.

## Run it locally

```shell
node ../spec-repo/skills/agentify-website/scripts/serve_site.mjs . --port 8080
# open http://127.0.0.1:8080/
```

The skill's server sends the CORS headers other agent sites need. `python3 -m
http.server` does not. Open the page, expand "AI model settings", add your own
key (Otari, OpenRouter, OpenAI, Google AI Studio, or another provider), and chat.
After trying it, delete the saved setup under Advanced settings and close the tab.

## Files the skill adds

- `study_pack.hocon` — source of truth for the agent network; `study_pack.network.json` is generated, do not edit by hand.
- `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` — public bundle and discovery files.
- `bridge/action-bridge.html`, `bridge/agent-manifest.json` — written by the build; other agent sites load the bridge page.
- `bridge/bridge-actions.js` — shares one read (`get_site_state`: the public article list and page facts) with every site. No write is shared.
- `runtime/` — the agentify-website browser runtime, copied unchanged.
- `site-actions.js` — the six actions the assistant can call: `get_site_state`, `list_articles`, `read_article`, `generate_study_pack`, `make_quiz`, `check_summary_coverage`.
- `site.js` — boots the assistant. `assistant.css` — the assistant's styles.
- `script.js` — the page script as a module, exporting `App.page`; the page's own buttons and the assistant call the same methods.
- `fallback.json` — the article list and one full article, saved 2026-12-08 from the Zhihu hackathon API. Used only when the API is unavailable.
- `tests/` — Node tests with a scripted model. Run: `node --test "tests/*.test.mjs"`.

## Data note

Your messages and the page data the assistant reads go to the LLM provider you
choose in the settings. The study-pack computation itself (key points, quiz,
leak-check) stays in your browser and sends nothing anywhere.

## Network

One agent, `study_pack_assistant`, with the six `website_*` tools above. Other
agent sites that call this network get no site tools: their assistant points to
this site's page, and their visitor also gets the shared `get_site_state` read
(the public article list only — never which article a visitor opened, their
points or their quiz score).

## Hosting notes

Static hosting only. Serve these with `Access-Control-Allow-Origin: *`:
`agent-manifest.json`, `study_pack.network.json`, `links.json`, `agent-mcp.json`,
`.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`. Serve
`runtime/sandbox-worker.js` with
`Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
Do not send `X-Frame-Options` or a `frame-ancestors` policy for `bridge/`.
Use HTTPS in production: the visitor's key is stored in the browser for this origin.
