// 知乎知识包 — agentified page script.
// ES module: exports App (the page object, shared by the page's own buttons and the
// assistant's site actions) and the pure rule functions, so Node tests can import them.
// The study-pack logic is the same as the original demo: rule-based extraction, no LLM.
'use strict';

/* ============ 纯逻辑函数（不依赖 DOM，可在 Node 下单独测试） ============ */
const API_BASE = 'https://api.zhihu.com/km-indep-home/hackathon/v2';
const CONCLUSION_MARKERS = ['总之','所以','关键','记住','核心','最重要','说到底','归根结底','一句话','总结','换句话说','也就是说','最有力','最重要'];
const ENUM_MARKERS = ['第一','第二','第三','第四','首先','其次','最后','一是','二是','三是','一方面'];
const ORDINALS = ['第一','第二','第三','第四','第五','首先','其次','最后','一是','二是','三是'];
const STOP_MULTI = ['没有','就是','还是','可以','应该','我们','你们','他们','自己','因为','所以','但是','如果','然后','其实','只有','以及','或者','坦白','大家','今天','现在','时候','这样','那样','这个','那个','这些','那些','别人','不是','进行','使用','通过','作为','关于','对于','由于','除了','另外','同时','此外','不过','然而','虽然','尽管','只要','除非','无论','不管','随着','按照','根据','也就是说','换句话说','一句话','说到底','一个','一位','一种','一次','就要','从来','这里','那里'];
const STOP_SINGLE = ['的','了','在','和','都','也','很','你','我','他','她','它','这','那','啊','呢','吧','吗','呀','哦','嗯','之','于','以','及','其','便','则','才','既','又','再','还','更','最','是','就','会','要','中','没','时','跟','去','过','不','套','里'];
const GENERIC = ['一点','一些','事情','问题','方法','东西','情况','可能','一定','非常','比较','特别','时候','这样','那样','这个','那个','这些','那些','大家','今天','现在','我们','你们','他们','自己','别人','不是','没有','就是','还是','可以','应该','因为','所以','但是','如果','然后','其实','只有','以及','或者'];
/* 从一句话里抽关键词：先用停用词切分，再把过长片段拆成 2 字词，只留 2-4 字的实词 */
function extractKeywords(sentence) {
  var s = String(sentence || '');
  var cut = s;
  STOP_MULTI.slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (w) {
    cut = cut.split(w).join('|');
  });
  STOP_SINGLE.forEach(function (w) { cut = cut.split(w).join('|'); });
  cut = cut.replace(/[^\u4e00-\u9fa5A-Za-z0-9.%]/g, '|');
  var parts = cut.split('|').filter(Boolean);
  var out = [], seen = {};
  function add(term) {
    if (!term || term.length < 2 || term.length > 4) return;
    if (ORDINALS.indexOf(term) !== -1) return;
    if (GENERIC.indexOf(term) !== -1) return;
    if (seen[term]) return;
    seen[term] = true;
    out.push(term);
  }
  parts.forEach(function (frag) {
    if (/^\d/.test(frag)) { add(frag.replace(/\s+/g, '')); return; }
    if (frag.length <= 4) { add(frag); return; }
    for (var i = 0; i < frag.length; i += 2) {
      var chunk = frag.slice(i, i + 2);
      if (chunk.length === 2) add(chunk);
    }
  });
  if (out.length === 0) {
    var runs = s.match(/[\u4e00-\u9fa5]{2,}/g) || [];
    if (runs.length) out.push(runs.sort(function (a, b) { return b.length - a.length; })[0].slice(0, 4));
  }
  return out.slice(0, 6);
}
function escapeHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
                  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function normalizeText(s) {
  return String(s || '').replace(/[\s\p{P}]/gu, '');
}
function splitParagraphs(content) {
  return String(content || '').split(/\n+/).map(function (t) { return t.trim(); })
    .filter(function (t) { return t.length > 0; })
    .map(function (text, i) { return { index: i, text: text }; });
}
function splitSentences(text) {
  var m = String(text).match(/[^。！？；]+[。！？；]?/g);
  return m ? m.map(function (s) { return s.trim(); }).filter(Boolean) : [];
}
function scoreParagraph(p) {
  var t = p.text, score = 0;
  if (t.length >= 40) score += 1;
  if (t.length >= 100) score += 1;
  var hits = 0;
  CONCLUSION_MARKERS.forEach(function (mk) { if (t.indexOf(mk) !== -1) hits++; });
  ENUM_MARKERS.forEach(function (mk) { if (t.indexOf(mk) !== -1) hits++; });
  score += Math.min(hits, 2) * 1.5;
  if (/\d+(\.\d+)?\s*%/.test(t) || /\d+\s*个步骤/.test(t) || /\d+\s*类/.test(t)) score += 1.5;
  if (/[？?]$/.test(t) || /^(难道|为什么|你会不会|你们)/.test(t)) score -= 2;
  if (/^(大家好|今天我们来聊|大家这时候)/.test(t)) score -= 1;
  if (t.length < 20) score -= 2;
  return score;
}
function extractKeyPoints(content, maxPoints) {
  maxPoints = maxPoints || 6;
  var paras = splitParagraphs(content);
  var scored = paras.map(function (p) { return { p: p, score: scoreParagraph(p) }; });
  scored.sort(function (a, b) { return b.score - a.score; });
  var picked = scored.filter(function (x) { return x.score > 0; }).slice(0, maxPoints);
  if (picked.length === 0) picked = scored.slice(0, Math.min(3, scored.length));
  picked.sort(function (a, b) { return a.p.index - b.p.index; });
  return picked.map(function (x) {
    var sents = splitSentences(x.p.text);
    var best = sents[0] || x.p.text;
    for (var i = 0; i < sents.length; i++) {
      if (CONCLUSION_MARKERS.concat(ENUM_MARKERS).some(function (mk) { return sents[i].indexOf(mk) !== -1; })) { best = sents[i]; break; }
    }
    if (best.length < 12 && sents.length > 1) best = sents[0] + sents[1];
    return {
      text: best,
      paraIndex: x.p.index,
      paraText: x.p.text,
      score: x.score,
      keywords: extractKeywords(best)
    };
  });
}
function shuffle(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function buildQuiz(points, content) {
  var questions = [];
  var allKeywords = [];
  points.forEach(function (pt) { pt.keywords.forEach(function (k) { if (allKeywords.indexOf(k) === -1) allKeywords.push(k); }); });
  var blanks = [];
  points.forEach(function (pt, pi) {
    var kw = pt.keywords.find(function (k) { return k.length >= 2 && pt.text.indexOf(k) !== -1; });
    if (!kw) return;
    var otherPool = [];
    points.forEach(function (pt2, pj) {
      if (pj === pi) return;
      pt2.keywords.forEach(function (k) { if (otherPool.indexOf(k) === -1) otherPool.push(k); });
    });
    var distractors = shuffle(otherPool).slice(0, 3);
    if (distractors.length < 3) return;
    blanks.push({
      type: 'blank', pointIndex: pi,
      text: pt.text.replace(kw, '____'),
      options: shuffle([kw].concat(distractors)),
      answer: kw,
      explain: '原文要点：' + pt.text
    });
  });
  blanks = shuffle(blanks).slice(0, 3);
  questions = questions.concat(blanks);
  /* 判断题：优先用数字互换造假命题，其次用关键词互换 */
  var tfPool = [];
  var ORD_SWAP = { '第一': '第二', '第二': '第一', '第三': '第一', '第四': '第二' };
  points.forEach(function (pt, pi) {
    var ordMatch = pt.text.match(/^(第一|第二|第三|第四)/);
    if (ordMatch && ORD_SWAP[ordMatch[1]]) {
      tfPool.push({
        type: 'tf', pointIndex: pi,
        text: pt.text.replace(ordMatch[1], ORD_SWAP[ordMatch[1]]),
        answer: '错误',
        explain: '原文要点：' + pt.text
      });
    }
    var numMatch = pt.text.match(/\d+(?:\.\d+)?\s*%/);
    if (numMatch) {
      var otherNums = ['10%', '90%', '50%', '30%'].filter(function (n) { return n !== numMatch[0].replace(/\s/g, ''); });
      if (otherNums.length) {
        tfPool.push({
          type: 'tf', pointIndex: pi,
          text: pt.text.replace(numMatch[0], otherNums[0]),
          answer: '错误',
          explain: '原文要点：' + pt.text
        });
      }
    }
    var kw = pt.keywords[0];
    if (kw) {
      var other = allKeywords.find(function (k) { return k !== kw && pt.text.indexOf(k) === -1; });
      if (other) {
        tfPool.push({
          type: 'tf', pointIndex: pi,
          text: pt.text.replace(kw, other),
          answer: '错误',
          explain: '原文要点：' + pt.text
        });
      }
    }
  });
  var falses = shuffle(tfPool).slice(0, 2);
  var trues = shuffle(points).slice(0, 2).map(function (pt, i) {
    return { type: 'tf', pointIndex: points.indexOf(pt), text: pt.text, answer: '正确', explain: '原文要点：' + pt.text };
  });
  var tfQs = [];
  if (falses.length) tfQs.push(falses[0]);
  if (trues.length) tfQs.push(trues[0]);
  if (tfQs.length < 2 && trues.length > 1) tfQs.push(trues[1]);
  if (tfQs.length < 2 && falses.length > 1) tfQs.push(falses[1]);
  tfQs = shuffle(tfQs);
  questions = questions.concat(tfQs);
  return shuffle(questions).slice(0, 5);
}
function checkCoverage(points, summaryText) {
  var norm = normalizeText(summaryText);
  var results = points.map(function (pt) {
    var matched = pt.keywords.filter(function (k) { return norm.indexOf(normalizeText(k)) !== -1; });
    var need = Math.max(1, Math.ceil(pt.keywords.length / 2));
    return { point: pt, matched: matched, missed: pt.keywords.filter(function (k) { return matched.indexOf(k) === -1; }),
             covered: matched.length >= need };
  });
  var coveredCount = results.filter(function (r) { return r.covered; }).length;
  return { results: results, coveredCount: coveredCount,
           total: points.length, percent: points.length ? Math.round(coveredCount / points.length * 100) : 0 };
}
export { API_BASE, extractKeywords, escapeHtml, normalizeText, splitParagraphs,
  splitSentences, scoreParagraph, extractKeyPoints, shuffle, buildQuiz, checkCoverage };

/* ============ 页面对象：页面按钮与助手动作共用同一套方法 ============ */
/* 页面事实：与页脚文字同一来源；getState() 优先从页脚元素读，Node 下用这里的常量。 */
const PAGE_FACTS = {
  source: '内容来源：知乎黑客松知识内容接口（knowledge/list、knowledge/{work_id}），无需登录即可访问；作者、来源与内容归属均保留在页面上。',
  rules: '实现说明：要点拆解、自测题与漏看检查均为前端规则实现（段落打分、关键词抽取、字面比对），不调用任何大模型，不上传你的粘贴内容，所有计算都在浏览器本地完成。',
  assistant: '学习助手说明：助手用你自己提供的模型密钥回答，你的消息和它从本页读到的数据会发给你选的大模型服务商；要点拆解、自测题与漏看检查本身仍在浏览器本地用规则计算。',
};

class App {
  static page = null;

  constructor() {
    this.state = { list: [], article: null, points: [], quiz: [], answered: 0, correct: 0, listSource: 'none' };
    this._fallback = null;
    this._quizButtons = [];
  }

  $(id) { return document.getElementById(id); }

  static today() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return {
      date: `${now.getFullYear()}-${month}-${day}`,
      day: new Intl.DateTimeFormat('zh-CN', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }).format(now),
      time: `${hours}:${minutes}`,
    };
  }

  pageFacts() {
    if (typeof document === 'undefined') return { ...PAGE_FACTS };
    const read = (id, fallback) => {
      const el = document.getElementById(id);
      return el ? el.textContent.trim() : fallback;
    };
    return {
      source: read('factSource', PAGE_FACTS.source),
      rules: read('factRules', PAGE_FACTS.rules),
      assistant: read('factAssistant', PAGE_FACTS.assistant),
    };
  }

  /* 返回一份全新的纯 JSON 状态副本，供助手读取。 */
  getState() {
    return {
      today: App.today(),
      articles: this.state.list.map((it) => ({
        work_id: String(it.work_id),
        title: it.title || '(无标题)',
        description: it.description || '',
        labels: (it.labels || []).slice(),
      })),
      listSource: this.state.listSource,
      article: this.state.article ? {
        work_id: String(this.state.article.work_id),
        title: this.state.article.chapter_name || this.state.article.title || '(无标题)',
        author: this.state.article.author_name || '未知',
        introduction: this.state.article.introduction || '',
        labels: (this.state.article.labels || []).slice(),
        paragraphs: splitParagraphs(this.state.article.content || '').length,
      } : null,
      points: this.state.points.map((pt, i) => ({
        index: i + 1, text: pt.text, keywords: pt.keywords.slice(), paraIndex: pt.paraIndex + 1,
      })),
      quiz: {
        total: this.state.quiz.length,
        answered: this.state.answered,
        correct: this.state.correct,
        questions: this.state.quiz.map((q, i) => ({
          index: i + 1, type: q.type, text: q.text,
          options: q.type === 'blank' ? q.options.slice() : ['正确', '错误'],
          answer: q.answer,
        })),
      },
      pageFacts: this.pageFacts(),
    };
  }

  async loadFallback() {
    if (this._fallback) return this._fallback;
    try {
      const r = await fetch('fallback.json', { headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      this._fallback = await r.json();
      return this._fallback;
    } catch (e) {
      return null;
    }
  }

  showError(el, msg, retryFn) {
    el.replaceChildren();
    const box = document.createElement('div');
    box.setAttribute('class', 'error');
    box.textContent = msg;
    el.appendChild(box);
    if (retryFn) {
      const b = document.createElement('button');
      b.textContent = '重试';
      b.setAttribute('class', 'secondary');
      b.style.marginTop = '8px';
      b.addEventListener('click', retryFn);
      el.appendChild(b);
    }
  }

  clearError(el) { el.replaceChildren(); }

  renderList() {
    const box = this.$('articleList');
    box.replaceChildren();
    this.state.list.forEach((it) => {
      const card = document.createElement('div');
      card.setAttribute('class', 'card');
      const h = document.createElement('h3');
      h.textContent = it.title || '(无标题)';
      h.style.marginTop = '0';
      const d = document.createElement('p');
      d.setAttribute('class', 'muted');
      d.textContent = it.description || '';
      const labels = document.createElement('p');
      (it.labels || []).forEach((lb) => {
        const c = document.createElement('span');
        c.setAttribute('class', 'chip');
        c.textContent = lb;
        labels.appendChild(c);
      });
      const btn = document.createElement('button');
      btn.textContent = '生成这篇的学习包';
      btn.addEventListener('click', () => { this.readArticle(it.work_id); });
      card.appendChild(h); card.appendChild(d); card.appendChild(labels); card.appendChild(btn);
      box.appendChild(card);
    });
  }

  /* 加载文章列表：接口优先，不可用时用本地备用副本（fallback.json）。 */
  async listArticles() {
    const st = this.$('listStatus');
    st.textContent = '加载中…';
    this.clearError(this.$('listError'));
    try {
      const r = await fetch(API_BASE + '/knowledge/list', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('接口返回 HTTP ' + r.status);
      const items = await r.json();
      if (!Array.isArray(items) || items.length === 0) throw new Error('接口返回了空列表');
      this.state.list = items;
      this.state.listSource = 'api';
    } catch (e) {
      const fb = await this.loadFallback();
      if (fb && Array.isArray(fb.list) && fb.list.length > 0) {
        this.state.list = fb.list;
        this.state.listSource = 'fallback';
      } else {
        st.textContent = '';
        this.showError(this.$('listError'), '加载文章列表失败：' + e.message + '。请检查网络后重试。', () => this.listArticles());
        return { ok: false, reason: '加载文章列表失败：' + e.message };
      }
    }
    st.textContent = '共 ' + this.state.list.length + ' 篇' + (this.state.listSource === 'fallback' ? '（本地备用副本，接口暂不可用）' : '');
    this.renderList();
    return { ok: true, source: this.state.listSource, articles: this.getState().articles };
  }

  /* 读一篇原文并展示：接口优先，失败且是备用文章时用本地副本。 */
  async readArticle(workId) {
    workId = String(workId);
    this.clearError(this.$('artError'));
    this.$('articleSection').hidden = false;
    this.$('packSection').hidden = true;
    this.$('artTitle').textContent = '加载中…';
    this.$('artMeta').textContent = '';
    this.$('artIntro').textContent = '';
    this.$('artContent').replaceChildren();
    let d = null;
    let source = 'api';
    try {
      const r = await fetch(API_BASE + '/knowledge/' + encodeURIComponent(workId), { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('接口返回 HTTP ' + r.status + '（该篇文章详情拉取失败）');
      d = await r.json();
      if (!d.content) throw new Error('接口返回的数据中没有正文内容。');
    } catch (e) {
      const fb = await this.loadFallback();
      if (fb && fb.article && String(fb.article.work_id) === workId && fb.article.content) {
        d = fb.article;
        source = 'fallback';
      } else {
        this.showError(this.$('artError'), '加载文章失败：' + e.message, () => this.readArticle(workId));
        return { ok: false, reason: '加载文章失败：' + e.message };
      }
    }
    this.state.article = d;
    this.state.points = [];
    this.state.quiz = [];
    this.state.answered = 0;
    this.state.correct = 0;
    this.$('artTitle').textContent = d.chapter_name || d.title || '(无标题)';
    this.$('artMeta').textContent = '作者：' + (d.author_name || '未知') + '　·　来源：知乎黑客松知识内容接口' +
      ((d.labels && d.labels.length) ? '　·　标签：' + d.labels.join('、') : '') +
      (source === 'fallback' ? '　·　本地备用副本' : '');
    this.$('artIntro').textContent = d.introduction || '';
    const art = this.$('artContent');
    splitParagraphs(d.content).forEach((p) => {
      const pe = document.createElement('p');
      pe.textContent = p.text;
      art.appendChild(pe);
    });
    const section = document.getElementById('articleSection');
    if (section && section.scrollIntoView) section.scrollIntoView({ behavior: 'smooth' });
    return { ok: true, source, article: this.getState().article };
  }

  renderPoints() {
    const box = this.$('points');
    box.replaceChildren();
    this.state.points.forEach((pt, i) => {
      const div = document.createElement('div');
      div.setAttribute('class', 'point');
      const num = document.createElement('b');
      num.setAttribute('class', 'num');
      num.textContent = String(i + 1);
      const txt = document.createElement('span');
      txt.textContent = pt.text;
      div.appendChild(num);
      div.appendChild(txt);
      const kwLine = document.createElement('div');
      pt.keywords.forEach((k) => {
        const c = document.createElement('span');
        c.setAttribute('class', 'chip');
        c.textContent = k;
        kwLine.appendChild(c);
      });
      div.appendChild(kwLine);
      const src = document.createElement('div');
      src.setAttribute('class', 'src');
      src.textContent = '来源：原文第 ' + (pt.paraIndex + 1) + ' 段';
      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = '查看原文段落';
      const pp = document.createElement('p');
      pp.textContent = pt.paraText;
      det.appendChild(sum);
      det.appendChild(pp);
      src.appendChild(det);
      div.appendChild(src);
      box.appendChild(div);
    });
  }

  renderQuiz() {
    const box = this.$('quiz');
    box.replaceChildren();
    this.state.answered = 0;
    this.state.correct = 0;
    this._quizButtons = [];
    this.$('quizScore').textContent = '';
    this.state.quiz.forEach((q, qi) => {
      const card = document.createElement('div');
      card.setAttribute('class', 'card');
      const title = document.createElement('p');
      const b = document.createElement('b');
      b.textContent = '第 ' + (qi + 1) + ' 题';
      title.appendChild(b);
      const kind = document.createElement('span');
      kind.textContent = '　' + (q.type === 'blank' ? '（填空）' : '（判断：下面这句话与原文一致吗？）');
      title.appendChild(kind);
      card.appendChild(title);
      const qt = document.createElement('p');
      qt.textContent = q.text;
      card.appendChild(qt);
      const opts = q.type === 'blank' ? q.options : ['正确', '错误'];
      const feedback = document.createElement('p');
      feedback.setAttribute('class', 'muted');
      const buttons = [];
      opts.forEach((opt) => {
        const btn = document.createElement('button');
        btn.setAttribute('class', 'opt');
        btn.textContent = opt;
        btn.addEventListener('click', () => {
          const ok = (opt === q.answer);
          btn.setAttribute('class', 'opt ' + (ok ? 'correct' : 'wrong'));
          buttons.forEach((x) => { x.disabled = true; });
          if (!ok) {
            buttons.forEach((x) => {
              if (x.textContent === q.answer) x.setAttribute('class', 'opt correct');
            });
          }
          feedback.textContent = (ok ? '答对了。' : '答错了，正确答案是「' + q.answer + '」。') + q.explain;
          this.state.answered++;
          if (ok) this.state.correct++;
          if (this.state.answered === this.state.quiz.length) {
            this.$('quizScore').textContent = '本轮答对 ' + this.state.correct + ' / ' + this.state.quiz.length + ' 题。' +
              (this.state.correct === this.state.quiz.length ? '全部答对，说明要点都记住了。' : '答错的题对照原文再看一遍就记住了。');
          }
        });
        buttons.push(btn);
        card.appendChild(btn);
      });
      this._quizButtons.push(buttons);
      card.appendChild(feedback);
      box.appendChild(card);
    });
    if (this.state.quiz.length === 0) {
      const p = document.createElement('p');
      p.setAttribute('class', 'muted');
      p.textContent = '这篇文章可用的要点不足，无法出题。请换一篇文章试试。';
      box.appendChild(p);
    }
  }

  /* 生成学习包：要点拆解 + 自测题；需要先读过一篇文章。 */
  generateStudyPack() {
    if (!this.state.article || !this.state.article.content) {
      return { ok: false, reason: '请先选一篇文章并读完原文，再生成学习包。' };
    }
    this.state.points = extractKeyPoints(this.state.article.content, 6);
    if (this.state.points.length === 0) {
      this.$('packSection').hidden = false;
      const box = this.$('points');
      box.replaceChildren();
      const p = document.createElement('p');
      p.setAttribute('class', 'muted');
      p.textContent = '未能从这篇文章中提取出要点，请换一篇文章试试。';
      box.appendChild(p);
      this.$('quiz').replaceChildren();
      return { ok: false, reason: '未能从这篇文章中提取出要点，请换一篇文章试试。' };
    }
    this.state.quiz = buildQuiz(this.state.points, this.state.article.content);
    this.$('packSection').hidden = false;
    this.renderPoints();
    this.renderQuiz();
    this.$('coverageResult').replaceChildren();
    this.$('summaryInput').value = '';
    const section = document.getElementById('packSection');
    if (section && section.scrollIntoView) section.scrollIntoView({ behavior: 'smooth' });
    return { ok: true, points: this.getState().points, quiz: this.getState().quiz };
  }

  /* 换一组自测题：基于当前要点重新出题。 */
  makeQuiz() {
    if (!this.state.article) {
      return { ok: false, reason: '请先选一篇文章，再出题。' };
    }
    if (this.state.points.length === 0) {
      return { ok: false, reason: '请先生成学习包，再换一组题。' };
    }
    this.state.quiz = buildQuiz(this.state.points, this.state.article.content);
    this.renderQuiz();
    return { ok: true, quiz: this.getState().quiz };
  }

  /* 漏看检查：把一段 AI 总结和当前要点逐条比对。 */
  checkSummaryCoverage(summaryText) {
    const text = String(summaryText || '').trim();
    if (!text) {
      return { ok: false, reason: '请先粘贴一段 AI 总结，再点检查。' };
    }
    if (this.state.points.length === 0) {
      return { ok: false, reason: '请先生成学习包，再检查漏看。' };
    }
    const res = checkCoverage(this.state.points, text);
    const box = this.$('coverageResult');
    box.replaceChildren();
    const head = document.createElement('p');
    const headLead = document.createElement('span');
    headLead.textContent = '覆盖率：';
    const big = document.createElement('span');
    big.setAttribute('class', 'big');
    big.textContent = res.percent + '%';
    const headTail = document.createElement('span');
    headTail.textContent = '（' + res.coveredCount + ' / ' + res.total + ' 个要点被提到）';
    head.appendChild(headLead);
    head.appendChild(big);
    head.appendChild(headTail);
    box.appendChild(head);
    res.results.forEach((r, i) => {
      const row = document.createElement('div');
      row.setAttribute('class', 'cov ' + (r.covered ? 'covered' : 'missed'));
      const inner = document.createElement('div');
      const title = document.createElement('b');
      title.textContent = (r.covered ? '✓ 已提到' : '✗ 漏看了') + '　要点 ' + (i + 1) + '：' + r.point.text;
      inner.appendChild(title);
      const br = document.createElement('br');
      inner.appendChild(br);
      const sub = document.createElement('span');
      sub.setAttribute('class', 'muted');
      sub.textContent = '命中关键词：' + (r.matched.length ? r.matched.join('、') : '无') +
        (r.missed.length ? '　·　未命中：' + r.missed.join('、') : '');
      inner.appendChild(sub);
      row.appendChild(inner);
      box.appendChild(row);
    });
    const note = document.createElement('p');
    note.setAttribute('class', 'muted');
    note.textContent = '说明：比对只认字面关键词。总结里换了一种说法、用了同义词，也可能被判为漏看——漏看不等于总结写错了，请对照原文确认；被判「已提到」也不等于理解到位，自测题才是检验。';
    box.appendChild(note);
    return {
      ok: true,
      percent: res.percent,
      coveredCount: res.coveredCount,
      total: res.total,
      results: res.results.map((r, i) => ({
        index: i + 1, covered: r.covered, point: r.point.text,
        matched: r.matched.slice(), missed: r.missed.slice(),
      })),
    };
  }

  /* 填入示例总结（只覆盖前两点），并直接检查。 */
  fillExampleSummary() {
    if (this.state.points.length === 0) {
      return { ok: false, reason: '请先生成学习包，再填示例总结。' };
    }
    const take = this.state.points.slice(0, 2).map((pt) => pt.text);
    this.$('summaryInput').value = '总结：' + take.join('') + '总的来说，这篇文章给了我们一些实用的建议。';
    return this.checkSummaryCoverage(this.$('summaryInput').value);
  }

  start() {
    this.$('loadList').addEventListener('click', () => this.listArticles());
    this.$('genPack').addEventListener('click', () => this.generateStudyPack());
    this.$('regenQuiz').addEventListener('click', () => this.makeQuiz());
    this.$('checkCoverage').addEventListener('click', () => this.checkSummaryCoverage(this.$('summaryInput').value));
    this.$('fillExample').addEventListener('click', () => this.fillExampleSummary());
    this.listArticles();
  }
}

export { App, PAGE_FACTS };

/* Boot only in a browser. Node tests import this file and drive App.page themselves. */
if (typeof document !== 'undefined') {
  App.page = new App();
  App.page.start();
}
