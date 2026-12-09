// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// This site shares one read: the article list and the page's facts. Both are public:
// the list is the same public list the page shows, so any site may call it.
// Nothing here can see the page or what one visitor did on it, such as which article
// they opened or how they scored on the quiz. No write is shared.
const API_BASE = 'https://api.zhihu.com/km-indep-home/hackathon/v2';

const PAGE_FACTS = {
  source: '内容来源：知乎黑客松知识内容接口（knowledge/list、knowledge/{work_id}），无需登录即可访问；作者、来源与内容归属均保留在页面上。',
  rules: '实现说明：要点拆解、自测题与漏看检查均为前端规则实现（段落打分、关键词抽取、字面比对），不调用任何大模型，不上传你的粘贴内容，所有计算都在浏览器本地完成。',
  assistant: '学习助手说明：助手用你自己提供的模型密钥回答，你的消息和它从本页读到的数据会发给你选的大模型服务商；要点拆解、自测题与漏看检查本身仍在浏览器本地用规则计算。',
};

/**
 * Shares this site's public article list with the agent sites that call its network.
 *
 * A partner's agent calls it from the partner's page. The read runs here, in a hidden
 * frame on this site's origin, with this site's own code.
 */
class BridgeActions {
  /**
   * Every site on the web, for a read that returns only what the public page shows.
   * The article list and the page facts are public, so any site may call this read.
   * Writes never use it.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared read.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
  }

  /**
   * Describe the shared read of the public article list and the page's facts.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      // The page's own action has the same name and input, so the network's instructions
      // fit both.
      name: "get_site_state",
      description: "Read the public article list (work_id, title, description, labels) and the page's facts (source, rules, assistant note). Changes nothing. Call it before answering about the articles this site offers. It does not return which article a visitor opened, their key points or their quiz score: those live only on the visitor's own page.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readState,
    };
  }

  /**
   * Read the public article list, from the Zhihu hackathon API or the bundled fallback.
   *
   * :return: A promise of the articles and the page's facts.
   */
  static async readState() {
    let articles = [];
    let listSource = 'none';
    try {
      const r = await fetch(API_BASE + '/knowledge/list', { headers: { Accept: 'application/json' } });
      if (r.ok) {
        const items = await r.json();
        if (Array.isArray(items) && items.length > 0) {
          articles = items;
          listSource = 'api';
        }
      }
    } catch (e) {
      // Fall through to the bundled fallback below.
    }
    if (listSource === 'none') {
      try {
        const r = await fetch('../fallback.json', { headers: { Accept: 'application/json' } });
        if (r.ok) {
          const fb = await r.json();
          if (Array.isArray(fb.list) && fb.list.length > 0) {
            articles = fb.list;
            listSource = 'fallback';
          }
        }
      } catch (e) {
        // No list available.
      }
    }
    return {
      articles: articles.map((it) => ({
        work_id: String(it.work_id),
        title: it.title || '(无标题)',
        description: it.description || '',
        labels: (it.labels || []).slice(),
      })),
      listSource: listSource,
      article: null,
      points: [],
      quiz: { total: 0, answered: 0, correct: 0, questions: [] },
      pageFacts: { ...PAGE_FACTS },
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
