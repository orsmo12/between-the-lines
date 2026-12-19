import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Language, Parser, type Node } from 'web-tree-sitter';
import type { FileFacts, ImportRef, Lang, MeetRef, Pos, RawRef, Unit } from './types';

/** גרסת האלגוריתם של הטביעות. מעלים כשמשנים נרמול או דקדוק */
export const FPV = 1;
/** מתחת לזה הפונקציה נלמדת עם "רמת הקובץ" */
export const MIN_TOKENS = 40;

const langs = new Map<Lang, Language>();
let ready: Promise<void> | undefined;
export function initParsers(wasmDir: string): Promise<void> {
  return (ready ??= (async () => {
    await Parser.init({ locateFile: () => join(wasmDir, 'tree-sitter.wasm') });
    for (const l of ['python', 'javascript', 'typescript', 'tsx'] as Lang[])
      langs.set(l, await Language.load(join(wasmDir, `tree-sitter-${l}.wasm`)));
  })());
}

export const langOf = (p: string): Lang | undefined =>
  /\.py$/.test(p)
    ? 'python'
    : /\.(js|mjs|cjs|jsx)$/.test(p)
      ? 'javascript'
      : /\.ts$/.test(p)
        ? 'typescript'
        : /\.tsx$/.test(p)
          ? 'tsx'
          : undefined;

const hash = (s: string[]) => createHash('sha1').update(s.join('\0')).digest('hex').slice(0, 12);
const FN = new Set(['function_definition', 'function_declaration', 'generator_function_declaration', 'method_definition']);
const CLS = new Set(['class_definition', 'class_declaration', 'abstract_class_declaration']);
const FNVAL = new Set(['arrow_function', 'function_expression', 'function', 'generator_function']);
const STR = new Set(['string', 'template_string', 'concatenated_string', 'regex']);
const COND = new Set(['if_statement', 'elif_clause', 'ternary_expression', 'conditional_expression', 'while_statement']);
const kids = (n: Node) => n.children.filter((c): c is Node => !!c);
const field = (n: Node, f: string) => n.childForFieldName(f);
const isDocstring = (n: Node) =>
  n.type === 'expression_statement' &&
  n.namedChildCount === 1 &&
  n.namedChildren[0]?.type === 'string' &&
  (n.parent?.type === 'module' || n.parent?.type === 'block') &&
  n.parent!.namedChildren.find((c) => c?.type !== 'comment')?.id === n.id;

interface Decl {
  node: Node;
  outer: Node;
  name: string;
  cls: boolean;
}
function declOf(n: Node): Decl | undefined {
  if (FN.has(n.type) || CLS.has(n.type)) {
    const nm = field(n, 'name');
    if (!nm) return;
    if (FN.has(n.type) && n.type !== 'function_definition' && !field(n, 'body')) return;
    return { node: n, outer: n.parent?.type === 'decorated_definition' ? n.parent : n, name: nm.text, cls: CLS.has(n.type) };
  }
  if (n.type === 'variable_declarator' || n.type === 'public_field_definition' || n.type === 'field_definition') {
    const v = field(n, 'value'),
      nm = field(n, 'name') ?? field(n, 'property');
    if (v && nm && FNVAL.has(v.type)) return { node: v, outer: n, name: nm.text, cls: false };
    /* React: const Row = memo((props) => ...), או forwardRef. הפונקציה עטופה, אבל היא אותה פונקציה */
    if (v?.type === 'call_expression' && nm && /^(React\.)?(memo|forwardRef)$/.test(field(v, 'function')?.text ?? '')) {
      const f = field(v, 'arguments')?.namedChildren[0];
      if (f && FNVAL.has(f.type)) return { node: f, outer: n, name: nm.text, cls: false };
    }
  }
  if (n.type === 'assignment_expression') {
    // module.exports = async (req, res) => {...}
    const v = field(n, 'right'),
      l = field(n, 'left');
    if (v && l && FNVAL.has(v.type) && /^[\w$.]+$/.test(l.text)) return { node: v, outer: n, name: l.text, cls: false };
  }
}

/** רצף אסימונים בלי רווחים והערות. גבולות בלוק נשמרים, כי בפייתון הזחה משנה משמעות */
function tokens(n: Node, self: string | undefined, skip: Set<number>, out: string[] = []): string[] {
  if (skip.has(n.id) || n.type === 'comment' || isDocstring(n)) return out;
  if (n.childCount === 0 || STR.has(n.type)) {
    const t = n.text.trim();
    if (t) out.push(t === self ? '§self' : t.replace(/\r\n/g, '\n'));
    return out;
  }
  const block = n.type === 'block';
  if (block) out.push('§{');
  for (const c of kids(n)) tokens(c, self, skip, out);
  if (block) out.push('§}');
  return out;
}

const cleanDoc = (s: string) =>
  s
    .replace(/^[rubf]*("""|'''|"|')|("""|'''|"|')$/g, '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(#+|\/\/+|\/\*+|\*(?!\/))\s?/, '')
        .replace(/\*\/\s*$/, '')
        .trim(),
    )
    .filter((l) => /[\p{L}\p{N}]/u.test(l))
    .join('\n')
    .trim();

function docOf(outer: Node, body: Node | null): string {
  const first = body && kids(body).find((c) => c.isNamed);
  if (first && isDocstring(first)) return cleanDoc(first.text);
  let top = outer;
  while (
    top.parent &&
    ['lexical_declaration', 'variable_declaration', 'export_statement', 'expression_statement'].includes(top.parent.type)
  )
    top = top.parent;
  const before: string[] = [];
  for (
    let p = top.previousSibling, row = top.startPosition.row;
    p?.type === 'comment' && row - p.endPosition.row <= 1;
    row = p.startPosition.row, p = p.previousSibling
  ) {
    const pp = p.previousSibling; // הערת סוף שורה של הקוד הקודם לא שייכת לנו
    if (pp && pp.type !== 'comment' && pp.endPosition.row === p.startPosition.row) break;
    before.unshift(p.text);
  }
  if (before.length) return cleanDoc(before.join('\n'));
  return first?.type === 'comment' ? cleanDoc(first.text) : '';
}

function imports(n: Node, lang: Lang, out: ImportRef[]) {
  if (lang === 'python') {
    const item = (c: Node) => (c.type === 'aliased_import' ? [field(c, 'name')!.text, field(c, 'alias')!.text] : [c.text, '']);
    if (n.type === 'import_statement')
      for (const c of n.namedChildren) {
        const [m, a] = item(c!);
        out.push({ alias: a || m, module: m });
      }
    if (n.type === 'import_from_statement') {
      const m = field(n, 'module_name');
      if (!m) return;
      for (const c of n.namedChildren)
        if (c && c.id !== m.id && (c.type === 'dotted_name' || c.type === 'aliased_import')) {
          const [x, a] = item(c);
          out.push({ alias: a || x, module: m.text, name: x });
        }
    }
    return;
  }
  const unq = (s: string) => s.slice(1, -1);
  if (n.type === 'import_statement') {
    const src = field(n, 'source');
    if (!src) return;
    const clause = n.namedChildren.find((c) => c?.type === 'import_clause');
    for (const c of clause?.namedChildren ?? []) {
      if (c!.type === 'identifier') out.push({ alias: c!.text, module: unq(src.text), name: 'default' });
      if (c!.type === 'namespace_import') out.push({ alias: c!.namedChildren[0]!.text, module: unq(src.text) });
      if (c!.type === 'named_imports')
        for (const s of c!.namedChildren)
          if (s!.type === 'import_specifier') {
            const nm = field(s!, 'name')!.text;
            out.push({ alias: field(s!, 'alias')?.text ?? nm, module: unq(src.text), name: nm });
          }
    }
    if (!clause) out.push({ alias: '', module: unq(src.text) });
  }
  if (n.type === 'variable_declarator') {
    /* const Page = lazy(() => import('./Page')) */
    const late = /^(?:React\.)?lazy\([\s\S]*?import\(\s*(['"])(.+?)\1\s*\)/.exec(field(n, 'value')?.text ?? ''),
      nm0 = field(n, 'name');
    if (late && nm0?.type === 'identifier') out.push({ alias: nm0.text, module: late[2], name: 'default' });
    const m = /^require\(\s*(['"])(.+?)\1\s*\)/.exec(field(n, 'value')?.text ?? ''),
      nm = field(n, 'name');
    if (!m || !nm) return;
    if (nm.type === 'object_pattern')
      for (const p of nm.namedChildren) {
        const [a, b] = p!.text.split(':').map((s) => s.trim());
        out.push({ alias: b ?? a, module: m[2], name: a });
      }
    else out.push({ alias: nm.text, module: m[2] });
  }
}

/** שמות שמוגדרים מקומית בתוך הפונקציה, ולכן לא מצביעים לפונקציה חיצונית */
function locals(fn: Node): Set<string> {
  const s = new Set<string>();
  const bind = (n: Node | null) => {
    if (!n) return;
    if (n.type === 'identifier' || n.type === 'shorthand_property_identifier_pattern') s.add(n.text);
    else if (!['default_parameter', 'assignment_pattern', 'typed_parameter', 'typed_default_parameter'].includes(n.type))
      n.namedChildren.forEach(bind);
    else bind(field(n, 'name') ?? field(n, 'left') ?? n.namedChildren[0]);
  };
  const walk = (n: Node) => {
    if (n.type === 'parameters' || n.type === 'formal_parameters') n.namedChildren.forEach(bind);
    if (n.type === 'arrow_function') bind(field(n, 'parameter'));
    if (n.type === 'variable_declarator') bind(field(n, 'name'));
    if (n.type === 'assignment' || n.type === 'for_statement' || n.type === 'for_in_statement' || n.type === 'for_in_clause') {
      const l = field(n, 'left');
      if (l && !['attribute', 'subscript', 'member_expression'].includes(l.type)) bind(l);
    }
    if (n.id !== fn.id && (FN.has(n.type) || CLS.has(n.type))) {
      const nm = field(n, 'name');
      if (nm) s.add(nm.text);
    }
    for (const c of kids(n)) walk(c);
  };
  walk(fn);
  return s;
}

const unquote = (n: Node | null | undefined) => (n && n.type === 'string' ? /^['"]([\w\-/.]+)/.exec(n.text)?.[1] : undefined);
const WRITE = /^(post|put|patch|delete|insert|update|upsert)$/;
/** מטפסים מהשם של הטבלה עד סוף הפעולה, כדי לדעת אם זו כתיבה או קריאה */
function writes(c: Node): boolean {
  for (let p: Node | null = c, i = 0; p && i < 14 && !/statement|block|declaration/.test(p.type); p = p.parent, i++) {
    const f = p.type === 'call' || p.type === 'call_expression' ? field(p, 'function') : null,
      m = f && (field(f, 'attribute') ?? field(f, 'property'));
    if (m && WRITE.test(m.text)) return true;
  }
  return false;
}
/** שם שמופיע כערך: { home: renderHome }, return handler, x = fn. לא הגדרה ולא שם של שדה */
function isValue(n: Node): boolean {
  const p = n.parent;
  if (!p) return false;
  if (['attribute', 'member_expression'].includes(p.type)) return false;
  if (
    [
      'parameters',
      'formal_parameters',
      'lambda_parameters',
      'dotted_name',
      'aliased_import',
      'import_specifier',
      'import_clause',
      'namespace_import',
      'global_statement',
      'nonlocal_statement',
      'type',
    ].includes(p.type)
  )
    return false;
  for (const f of ['name', 'left', 'key', 'function', 'constructor', 'parameter']) if (field(p, f)?.id === n.id) return false;
  return true;
}

function usage(n: Node, skip: Set<number>, loc: Set<string>, tables: Set<string>) {
  const refs = new Map<string, RawRef>(),
    meets = new Map<string, MeetRef>(),
    conditions = new Set<string>();
  const add = (r: RawRef) => {
    const k = `${r.owner ?? ''}.${r.name}`,
      o = refs.get(k);
    if (!o || (r.via === 'call' && o.via !== 'call')) refs.set(k, r);
  };
  const meet = (m: MeetRef) => {
    const k = `${m.kind}:${m.name}:${m.write}`;
    if (!meets.has(k)) meets.set(k, m);
  };
  const target = (t: Node | null, via: RawRef['via']) => {
    if (!t) return;
    if (t.type === 'identifier') {
      if (!loc.has(t.text)) add({ name: t.text, via, row: t.startPosition.row });
    } else if (t.type === 'attribute' || t.type === 'member_expression') {
      const o = field(t, 'object'),
        p = field(t, 'attribute') ?? field(t, 'property');
      if (o && p && /^[\w$.]+$/.test(o.text) && !loc.has(o.text.split('.')[0]))
        add({ name: p.text, owner: o.text, via, row: t.startPosition.row });
    }
  };
  const walk = (c: Node) => {
    if (skip.has(c.id) || c.type === 'comment' || isDocstring(c)) return;
    if (c.type === 'call' || c.type === 'call_expression') target(field(c, 'function'), 'call');
    if (c.type === 'new_expression') target(field(c, 'constructor'), 'call');
    /* <Table /> מפעיל את Table. תגית באות קטנה היא HTML */
    if (c.type === 'jsx_opening_element' || c.type === 'jsx_self_closing_element') {
      const t = field(c, 'name');
      if (t && /^[A-Z]/.test(t.text)) target(t, 'call');
    }
    if (c.type === 'arguments' || c.type === 'argument_list')
      for (const a of c.namedChildren) target(a!.type === 'keyword_argument' ? field(a!, 'value') : a, 'pass'); // פונקציה שמועברת הלאה
    if (STR.has(c.type) && /\bon[a-z]+=/.test(c.text))
      for (const m of c.text.matchAll(/([A-Za-z_$][\w$]*)\(/g))
        if (!loc.has(m[1]))
          add({ name: m[1], via: 'string', row: c.startPosition.row + c.text.slice(0, m.index).split('\n').length - 1 }); // onclick="openNext(...)"
    if ((c.type === 'identifier' && isValue(c)) || c.type === 'shorthand_property_identifier') {
      if (!loc.has(c.text)) add({ name: c.text, via: 'value', row: c.startPosition.row });
    }
    if (
      (c.type === 'attribute' || c.type === 'member_expression') &&
      !['call', 'call_expression', 'attribute', 'member_expression'].includes(c.parent?.type ?? '')
    )
      target(c, 'value');
    if (c.type === 'call' || c.type === 'call_expression') {
      const f = field(c, 'function'),
        nm = ((f && (field(f, 'attribute') ?? field(f, 'property'))) || f)?.text ?? '',
        s = unquote(field(c, 'arguments')?.namedChildren[0]);
      if (s && tables.has(nm) && /^[a-z_]\w*$/i.test(s))
        meet({ kind: 'table', name: s, write: writes(c), row: c.startPosition.row });
      if (s && nm === 'fetch' && s.startsWith('/api/'))
        meet({ kind: 'api', name: s.replace(/\/$/, ''), write: false, row: c.startPosition.row });
    }
    if (COND.has(c.type)) {
      const t = (field(c, 'condition') ?? (c.type === 'conditional_expression' ? c.namedChildren[1] : null))?.text
        .replace(/^\(([\s\S]*)\)$/, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      if (t && t.length >= 6 && t.length <= 90) conditions.add(t);
    }
    for (const k of kids(c)) walk(k);
  };
  walk(n);
  return { refs: [...refs.values()], meets: [...meets.values()], conditions: [...conditions] };
}

const wordsOf = (t: string) => new Set(t.match(/[A-Za-z_$][\w$]*/g) ?? []);
const pos = (p: { row: number; column: number }): Pos => ({ row: p.row, col: p.column });

export function extract(path: string, text: string, tableCalls: string[] = []): FileFacts {
  const tables = new Set(tableCalls);
  const lang = langOf(path),
    lines = text.split('\n').length;
  const end: Pos = { row: lines - 1, col: text.length - text.lastIndexOf('\n') - 1 };
  const fileBase = { file: path, qname: '', name: path.split('/').pop()!, start: { row: 0, col: 0 }, end, measured: true };
  if (!lang) {
    const toks = text
      .replace(/--.*$|^\s*#.*$/gm, '')
      .split(/\s+/)
      .filter(Boolean);
    return {
      path,
      units: [
        {
          ...fileBase,
          id: `${path}::opaque`,
          kind: 'opaque',
          tokens: toks.length,
          sig: '',
          body: hash(toks),
          signature: '',
          doc: '',
          refs: [],
          meets: [],
          conditions: [],
          words: wordsOf(text),
          flat: '',
        },
      ],
      imports: [],
      lines,
      parseErrors: 0,
    };
  }
  const parser = new Parser();
  parser.setLanguage(langs.get(lang)!);
  const tree = parser.parse(text)!,
    root = tree.rootNode;
  const units: Unit[] = [],
    imps: ImportRef[] = [],
    measuredNodes = new Set<number>(),
    allNodes = new Set<number>(),
    aliases = new Map<string, string>(),
    used = new Map<string, number>();
  let parseErrors = 0,
    main: string | undefined;
  const none = new Set<number>();

  const visit = (n: Node, prefix: string, inClass: boolean) => {
    for (const c of kids(n)) {
      if (c.type === 'ERROR' || c.isMissing) parseErrors++;
      imports(c, lang, imps);
      if (c.type === 'export_statement' && kids(c).some((k) => k.type === 'default'))
        main = (field(field(c, 'declaration') ?? c, 'name') ?? field(c, 'value'))?.text;
      const l =
        c.type === 'variable_declarator' || c.type === 'assignment'
          ? [field(c, 'name') ?? field(c, 'left'), field(c, 'value') ?? field(c, 'right')]
          : [];
      if (l[0]?.type === 'identifier' && l[1]?.type === 'identifier') aliases.set(l[0].text, l[1].text); // const _esc = esc
      const d = declOf(c);
      if (!d) {
        visit(c, prefix, inClass);
        continue;
      }
      const qname = prefix + d.name,
        body = field(d.node, 'body');
      const toks = tokens(d.node, d.name, none);
      const kind = d.cls ? 'class' : inClass ? 'method' : 'function';
      const base = `${path}::${kind}::${qname}`,
        k = (used.get(base) ?? 0) + 1;
      used.set(base, k);
      const params = field(d.node, 'parameters') ?? field(d.node, 'parameter'),
        ret = field(d.node, 'return_type');
      const measured = !d.cls && toks.length >= MIN_TOKENS;
      if (measured) measuredNodes.add(d.outer.id);
      if (!d.cls) allNodes.add(d.outer.id);
      const u = d.cls ? { refs: [], meets: [], conditions: [] } : usage(d.node, none, locals(d.node), tables);
      units.push({
        id: k > 1 ? `${base}#${k}` : base,
        file: path,
        kind,
        qname,
        name: d.name,
        start: pos(d.outer.startPosition),
        end: pos(d.outer.endPosition),
        tokens: toks.length,
        body: hash(toks),
        sig: hash([
          d.name,
          ...(params ? tokens(params, undefined, none) : []),
          '->',
          ...(ret ? tokens(ret, undefined, none) : []),
        ]),
        signature: d.cls
          ? d.name
          : `${d.name}${params ? (params.text.startsWith('(') ? params.text : `(${params.text})`).replace(/\s+/g, ' ') : '()'}${ret ? (lang === 'python' ? ' -> ' : '') + ret.text.replace(/\s+/g, ' ') : ''}`,
        doc: docOf(d.outer, body),
        ...u,
        words: wordsOf(d.node.text),
        flat: d.node.text.replace(/\s+/g, ''),
        measured,
      });
      if (d.cls) visit(d.node, qname + '.', true);
      else importsDeep(d.node);
    }
  };
  const importsDeep = (n: Node) => {
    for (const c of kids(n)) {
      if (c.type === 'ERROR' || c.isMissing) parseErrors++;
      imports(c, lang, imps);
      importsDeep(c);
    }
  };
  if (root.type === 'ERROR') parseErrors++;
  visit(root, '', false);

  // "רמת הקובץ": כל מה שלא שייך לפונקציה נמדדת
  const ft = tokens(root, undefined, measuredNodes),
    fu = usage(root, allNodes, new Set(), tables);
  const restWords = new Set(ft.flatMap((t) => [...wordsOf(t)]));
  const firstDoc = kids(root).find((c) => c.isNamed);
  units.unshift({
    ...fileBase,
    id: `${path}::file`,
    kind: 'file',
    tokens: ft.length,
    sig: '',
    body: hash(ft),
    signature: '',
    doc: firstDoc && (isDocstring(firstDoc) || firstDoc.type === 'comment') ? cleanDoc(firstDoc.text) : '',
    ...fu,
    words: restWords,
    flat: '',
  });
  for (const u of units) for (const [a, b] of aliases) if (u.words.has(a)) u.words.add(b); // מי שמשתמש בכינוי משתמש במקור
  tree.delete();
  parser.delete();
  return { path, lang, units, imports: imps, ...(main && /^[\w$]+$/.test(main) ? { main } : {}), lines, parseErrors };
}
