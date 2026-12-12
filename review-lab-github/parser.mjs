// 试卷文本 → 题目结构
// 只处理「题干 / 选项 / 答案 / 解析」四件事，不做语义理解。
// 支持：1. / 1、 / （1） 题号，A. / A、 / A) 选项，行内多选项，答案：B，文末答案区。

const Q_START = /^\s*(?:第\s*)?(\d{1,3})\s*[.、．)）]\s*/;
const Q_START_PAREN = /^\s*[（(]\s*(\d{1,3})\s*[)）]\s*/;
const OPTION_START = /^\s*([A-Ha-h])\s*[.、．)）]\s*(.*)$/;
const ANSWER_LINE = /^\s*(?:【答案】|参考答案|正确答案|答案)\s*[:：]?\s*(.*)$/;
const EXPLAIN_LINE = /^\s*(?:【解析】|答案解析|解析|【分析】)\s*[:：]?\s*(.*)$/;

const JUDGE_TRUE = new Set(['对', '正确', '√', '✓', 'T', 'TRUE', '是']);
const JUDGE_FALSE = new Set(['错', '错误', '×', '✗', 'F', 'FALSE', '否']);

function norm(s) {
  return String(s || '').replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim();
}

// 一行里塞了多个选项：A. xxx B. xxx C. xxx → { stem, options }
function splitInlineOptions(line) {
  const marks = [...line.matchAll(/([A-H])\s*[.、．)）]\s*/g)];
  if (marks.length < 2) return null;
  const options = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const start = m.index + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index : line.length;
    options.push({ key: m[1], text: norm(line.slice(start, end)) });
  }
  return { stem: norm(line.slice(0, marks[0].index)), options };
}

// 文末答案区：1.B 2.C 3.ABD
function parseAnswerKey(line) {
  const pairs = [...line.matchAll(/(\d{1,3})\s*[.、．]\s*([A-H]{1,4}|对|错|正确|错误|T|F|√|×)/gi)];
  if (pairs.length < 2) return null;
  const map = {};
  for (const p of pairs) map[p[1]] = p[2].toUpperCase();
  return map;
}

function answerType(answer, options) {
  const letters = (answer.match(/[A-H]/g) || []);
  if (letters.length > 1) return 'multi';
  if (letters.length === 1) return 'single';
  if (JUDGE_TRUE.has(answer) || JUDGE_FALSE.has(answer)) return 'judge';
  if (options.length >= 2) return 'single';
  return 'text';
}

export function parseQuestions(input) {
  const text = Array.isArray(input) ? input.join('\n') : String(input || '');
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

  const questions = [];
  const answerKey = {};
  let cur = null;
  let section = null; // 'stem' | 'options' | 'answer' | 'explain'

  const finalize = () => {
    if (!cur) return;
    // 兜底：题干里带的「（答案：B）」
    const inline = cur.stem.match(/[（(]\s*答案\s*[:：]\s*([^）)]+)[)）]/);
    if (inline && !cur.answer) cur.answer = norm(inline[1]);
    if (inline) cur.stem = norm(cur.stem.replace(inline[0], '（ ）'));
    if (!cur.answer && answerKey[cur.no]) cur.answer = answerKey[cur.no];

    const q = {
      no: cur.no,
      type: answerType(cur.answer, cur.options),
      stem: norm(cur.stem),
      options: cur.options.map((o) => ({ key: o.key, text: norm(o.text) })),
      answer: cur.answer,
      explanation: norm(cur.explanation),
    };
    if (!q.stem && !q.options.length) return;
    questions.push(q);
    cur = null;
  };

  for (const raw of lines) {
    const line = norm(raw);
    if (!line) continue;

    // 文末答案区（整行都是 题号+答案）
    const key = parseAnswerKey(line);
    if (key && !OPTION_START.test(line)) {
      Object.assign(answerKey, key);
      continue;
    }

    // 新题开始
    const qm = line.match(Q_START) || line.match(Q_START_PAREN);
    const isOption = OPTION_START.test(line);
    if (qm && !isOption) {
      finalize();
      const rest = norm(line.slice(qm[0].length));
      const inline = splitInlineOptions(rest);
      cur = {
        no: qm[1],
        stem: inline ? inline.stem : rest,
        options: inline ? inline.options.slice() : [],
        answer: '',
        explanation: '',
      };
      section = inline ? 'options' : 'stem';
      continue;
    }
    if (!cur) {
      // 还没遇到题号：把开头的零散文字当成第一题题干
      cur = { no: '', stem: line, options: [], answer: '', explanation: '' };
      section = 'stem';
      continue;
    }

    // 答案行
    const am = line.match(ANSWER_LINE);
    if (am && !isOption) {
      cur.answer = norm(am[1]);
      section = 'answer';
      continue;
    }
    // 解析行
    const em = line.match(EXPLAIN_LINE);
    if (em) {
      cur.explanation = norm(em[1]);
      section = 'explain';
      continue;
    }
    // 选项行（含行内多选项）
    if (isOption) {
      const inline = splitInlineOptions(line);
      if (inline && inline.options.length >= 2) {
        for (const o of inline.options) if (!cur.options.some((x) => x.key === o.key)) cur.options.push(o);
      } else {
        const om = line.match(OPTION_START);
        cur.options.push({ key: om[1].toUpperCase(), text: norm(om[2]) });
      }
      section = 'options';
      continue;
    }

    // 续行：按当前段落归位
    if (section === 'explain') cur.explanation = norm(cur.explanation + ' ' + line);
    else if (section === 'answer') cur.answer = norm(cur.answer + ' ' + line);
    else if (section === 'options' && cur.options.length) {
      const last = cur.options[cur.options.length - 1];
      last.text = norm(last.text + ' ' + line);
    } else cur.stem = norm(cur.stem + ' ' + line);
  }
  finalize();

  // 补一次：答案区可能出现在题目之后
  for (const q of questions) {
    if (!q.answer && q.no && answerKey[q.no]) {
      q.answer = answerKey[q.no];
      q.type = answerType(q.answer, q.options);
    }
  }
  return questions;
}

export const TYPE_LABEL = { single: '单选', multi: '多选', judge: '判断', text: '文字题' };

// 规则体检：不看语义，只找“明显不对劲”的地方
export function auditQuestion(q) {
  const issues = [];
  const stem = String(q.stem || '');
  const opts = Array.isArray(q.options) ? q.options : [];
  const answer = String(q.answer || '');

  if (!stem) issues.push('题干为空');
  else if (stem.replace(/\s/g, '').length < 4) issues.push('题干过短，可能没识别完整');

  if (opts.length >= 2) {
    const letters = opts.map((o) => o.key).join('');
    const expected = letters.slice(0, 1).charCodeAt(0);
    for (let i = 0; i < letters.length; i++) {
      if (letters.charCodeAt(i) !== expected + i) {
        issues.push('选项字母不连续（' + letters + '）');
        break;
      }
    }
    const empties = opts.filter((o) => !String(o.text || '').trim()).map((o) => o.key);
    if (empties.length) issues.push('选项 ' + empties.join('、') + ' 没有内容');
    const seen = new Map();
    for (const o of opts) {
      const t = String(o.text || '').trim();
      if (!t) continue;
      if (seen.has(t)) issues.push('选项 ' + seen.get(t) + ' 与 ' + o.key + ' 内容重复');
      else seen.set(t, o.key);
    }
    if (/[A-H]\s*[.、．)）]\s*\S/.test(stem) && !/^[A-H]\s*[.、．)）]/.test(stem)) {
      issues.push('题干里混入了选项内容');
    }
  }

  if (!answer) issues.push('未识别到答案');
  else if (/[A-H]/.test(answer) && opts.length) {
    const letters = new Set(opts.map((o) => o.key));
    const bad = (answer.match(/[A-H]/g) || []).filter((l) => !letters.has(l));
    if (bad.length) issues.push('答案 ' + [...new Set(bad)].join('') + ' 不在选项里');
    if (answer.match(/[A-H]/g).length > 1 && q.type === 'single') issues.push('多字母答案但判为单选');
  } else if (!/[A-H]/.test(answer) && opts.length >= 2) {
    issues.push('答案不是选项字母');
  }
  if (answer && opts.length < 2 && q.type !== 'judge' && q.type !== 'text') {
    issues.push('有答案但没有识别到选项');
  }

  const garbled = (stem + opts.map((o) => o.text).join(''));
  if (/□|�/.test(garbled)) issues.push('含乱码字符（□ / �）');
  const qMarks = (garbled.match(/[?？]/g) || []).length;
  if (qMarks >= 4) issues.push('问号过多，疑似识别错乱');

  return [...new Set(issues)].slice(0, 3);
}

export function auditAll(questions) {
  return questions.map((q) => ({ ...q, issues: auditQuestion(q) }));
}
