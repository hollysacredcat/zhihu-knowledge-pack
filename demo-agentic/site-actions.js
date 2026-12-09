// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, the page object script.js exports, so the
// assistant and the page's own buttons share one set of rules. This module imports
// script.js by the same URL index.html loads it from, so both use the same page state.
import { App } from "./script.js";

/**
 * Describes the study-pack page's operations as actions the agents can call.
 *
 * The runtime checks arguments against inputSchema before execute runs. Operations
 * refuse bad input by returning {ok: false, reason} and change nothing then.
 * This site has no irreversible action: nothing is placed, sent, booked or deleted.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.listArticlesAction());
    actions.register(SiteActions.readArticleAction());
    actions.register(SiteActions.generateStudyPackAction());
    actions.register(SiteActions.makeQuizAction());
    actions.register(SiteActions.checkSummaryCoverageAction());
  }

  /**
   * Describe the read action that returns the page's data and current state.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      name: "get_site_state",
      description: "Read the article list (work_id, title, description, labels), the current article (title, author, introduction, paragraph count), the current key points with keywords, the current quiz (questions, options, answers, answered/correct counts), today's date and the page's facts (source, rules, assistant note). Call it before answering about articles, points or the quiz, and again in each turn that needs it: the visitor can also use the page. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * Return a fresh copy of the page state.
   *
   * :return: The page state as plain JSON data.
   */
  static readState() {
    return App.page.getState();
  }

  /**
   * Describe the write that loads the article list.
   *
   * :return: The action definition.
   */
  static listArticlesAction() {
    return {
      name: "list_articles",
      description: "Call it only when the visitor asks to see or pick an article. Loads the article list from the Zhihu hackathon content API and shows it on the page; when the API is unavailable it uses the site's bundled fallback article instead and says so. Returns the articles with their work_id, title, description and labels. Does not open any article.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.listArticles,
    };
  }

  /**
   * Load the article list through the page's own operation.
   *
   * :return: The list result, or a refusal.
   */
  static async listArticles() {
    return App.page.listArticles();
  }

  /**
   * Describe the write that opens one article.
   *
   * :return: The action definition.
   */
  static readArticleAction() {
    return {
      name: "read_article",
      description: "Call it only when the visitor asks to read one article, with a work_id from website_get_site_state or website_list_articles. Loads the full article text from the Zhihu hackathon content API and shows it on the page; when the API is unavailable and the article is the bundled fallback article, it uses the local copy instead and says so. Returns the article (title, author, introduction, labels, paragraph count). Refuses an unknown work_id. Does not generate a study pack.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["work_id"],
        properties: {
          work_id: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "The article's work_id from website_get_site_state or website_list_articles.",
          },
        },
      },
      execute: SiteActions.readArticle,
    };
  }

  /**
   * Open an article through the page's own operation.
   *
   * :param args: The validated arguments with work_id.
   * :return: The article result, or a refusal.
   */
  static async readArticle(args) {
    return App.page.readArticle(args.work_id);
  }

  /**
   * Describe the write that generates the study pack for the current article.
   *
   * :return: The action definition.
   */
  static generateStudyPackAction() {
    return {
      name: "generate_study_pack",
      description: "Call it only when the visitor asks for a study pack for the article already open. Extracts up to 6 key points from the article text with the site's own rules (no LLM) and builds 3-5 self-test questions, then shows them on the page. Returns the points (text, keywords, source paragraph) and the quiz questions with their answers. Refuses when no article is open.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.generateStudyPack,
    };
  }

  /**
   * Generate the study pack through the page's own operation.
   *
   * :return: The pack result, or a refusal.
   */
  static generateStudyPack() {
    return App.page.generateStudyPack();
  }

  /**
   * Describe the write that makes a fresh set of quiz questions.
   *
   * :return: The action definition.
   */
  static makeQuizAction() {
    return {
      name: "make_quiz",
      description: "Call it only when the visitor asks for a new set of questions. Builds a fresh set of 3-5 self-test questions from the current key points with the site's own rules (no LLM) and shows them on the page, resetting the answered/correct counts. Returns the new questions with their answers. Refuses when no study pack exists yet.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.makeQuiz,
    };
  }

  /**
   * Make a fresh quiz through the page's own operation.
   *
   * :return: The quiz result, or a refusal.
   */
  static makeQuiz() {
    return App.page.makeQuiz();
  }

  /**
   * Describe the write that checks a pasted summary against the key points.
   *
   * :return: The action definition.
   */
  static checkSummaryCoverageAction() {
    return {
      name: "check_summary_coverage",
      description: "Call it only when the visitor asks to check a summary they pasted or dictated, with the summary text. Compares the summary against the current key points by literal keyword matching (no LLM) and shows the per-point result on the page. Returns the coverage percent and, for each point, whether it was covered and which keywords matched or missed. Warn the visitor that synonyms and rephrasing can be judged as missed, and that a covered point does not prove understanding. Refuses an empty summary or when no study pack exists yet.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["summary"],
        properties: {
          summary: {
            type: "string",
            minLength: 1,
            maxLength: 8000,
            description: "The summary text the visitor gave, to check against the key points.",
          },
        },
      },
      execute: SiteActions.checkSummaryCoverage,
    };
  }

  /**
   * Check a summary through the page's own operation.
   *
   * :param args: The validated arguments with summary.
   * :return: The coverage result, or a refusal.
   */
  static checkSummaryCoverage(args) {
    return App.page.checkSummaryCoverage(args.summary);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
