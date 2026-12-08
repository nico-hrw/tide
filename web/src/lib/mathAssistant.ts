/**
 * Pure math assistant engine: LaTeX snippet catalog with German/English colloquial aliases,
 * query extraction, ranking, template expansion, and smart Tab/Arrow cursor navigation.
 */

export type MathSnippetCategory =
    | 'Struktur'
    | 'Analysis'
    | 'Operatoren'
    | 'Pfeile'
    | 'Mengen'
    | 'Griechisch'
    | 'Matrizen';

export interface MathSnippet {
    id: string;
    label: string;
    command: string;
    template: string;
    latexPreview: string;
    aliases: readonly string[];
    category: MathSnippetCategory;
}

export interface MathQueryMatch {
    start: number;
    end: number;
    query: string;
    hasBackslash: boolean;
}

export const MATH_SNIPPETS: readonly MathSnippet[] = [
    // Struktur
    { id: 'frac', label: 'Bruch', command: '\\frac', template: '\\frac{$1}{$2}', latexPreview: '\\frac{a}{b}', aliases: ['bruch', 'fraction', 'geteilt', 'div'], category: 'Struktur' },
    { id: 'sqrt', label: 'Wurzel', command: '\\sqrt', template: '\\sqrt{$1}', latexPreview: '\\sqrt{x}', aliases: ['wurzel', 'quadratwurzel', 'root'], category: 'Struktur' },
    { id: 'nthroot', label: 'n-te Wurzel', command: '\\sqrt[]', template: '\\sqrt[$1]{$2}', latexPreview: '\\sqrt[n]{x}', aliases: ['nwurzel', 'kubikwurzel', 'nthroot'], category: 'Struktur' },
    { id: 'pow', label: 'Hoch / Potenz', command: '^{}', template: '^{$1}', latexPreview: 'x^{n}', aliases: ['hoch', 'potenz', 'power', 'sup'], category: 'Struktur' },
    { id: 'sub', label: 'Tief / Index', command: '_{}', template: '_{$1}', latexPreview: 'x_{i}', aliases: ['tief', 'index', 'sub'], category: 'Struktur' },
    { id: 'binom', label: 'Binomial', command: '\\binom', template: '\\binom{$1}{$2}', latexPreview: '\\binom{n}{k}', aliases: ['binomial', 'ueber', 'ncr'], category: 'Struktur' },
    { id: 'vec', label: 'Vektor', command: '\\vec', template: '\\vec{$1}', latexPreview: '\\vec{v}', aliases: ['vektor', 'vector'], category: 'Struktur' },
    { id: 'hat', label: 'Dach / Einheitsvektor', command: '\\hat', template: '\\hat{$1}', latexPreview: '\\hat{x}', aliases: ['dach', 'hut', 'einheitsvektor'], category: 'Struktur' },
    { id: 'bar', label: 'Quer / Mittelwert', command: '\\bar', template: '\\bar{$1}', latexPreview: '\\bar{x}', aliases: ['quer', 'mittelwert', 'ueberstrich', 'mean'], category: 'Struktur' },
    { id: 'overline', label: 'Überstrich', command: '\\overline', template: '\\overline{$1}', latexPreview: '\\overline{z}', aliases: ['strich', 'komplement', 'konjugiert'], category: 'Struktur' },
    { id: 'dot', label: 'Punkt-Ableitung', command: '\\dot', template: '\\dot{$1}', latexPreview: '\\dot{x}', aliases: ['punkt', 'zeitpunkt'], category: 'Struktur' },
    { id: 'ddot', label: 'Zweite Ableitung', command: '\\ddot', template: '\\ddot{$1}', latexPreview: '\\ddot{x}', aliases: ['doppelpunkt'], category: 'Struktur' },
    { id: 'abs', label: 'Betrag', command: '\\left| | \\right|', template: '\\left| $1 \\right|', latexPreview: '\\left| x \\right|', aliases: ['betrag', 'abs', 'absolut'], category: 'Struktur' },
    { id: 'norm', label: 'Norm', command: '\\left\\| \\right\\|', template: '\\left\\| $1 \\right\\|', latexPreview: '\\left\\| v \\right\\|', aliases: ['norm', 'laenge'], category: 'Struktur' },
    { id: 'parens', label: 'Klammern ()', command: '\\left( \\right)', template: '\\left( $1 \\right)', latexPreview: '\\left( x \\right)', aliases: ['klammer', 'klammern', 'rund'], category: 'Struktur' },
    { id: 'brackets', label: 'Eckige Klammern []', command: '\\left[ \\right]', template: '\\left[ $1 \\right]', latexPreview: '\\left[ x \\right]', aliases: ['eckig', 'intervall'], category: 'Struktur' },
    { id: 'braces', label: 'Menge {}', command: '\\left\\{ \\right\\}', template: '\\left\\{ $1 \\right\\}', latexPreview: '\\left\\{ x \\right\\}', aliases: ['menge', 'geschweift', 'set'], category: 'Struktur' },
    { id: 'text', label: 'Text', command: '\\text', template: '\\text{$1}', latexPreview: '\\text{Text}', aliases: ['text', 'wort'], category: 'Struktur' },

    // Analysis
    { id: 'sum', label: 'Summe', command: '\\sum', template: '\\sum_{$1}^{$2} $3', latexPreview: '\\sum_{i=1}^{n}', aliases: ['summe', 'sigma'], category: 'Analysis' },
    { id: 'prod', label: 'Produkt', command: '\\prod', template: '\\prod_{$1}^{$2} $3', latexPreview: '\\prod_{i=1}^{n}', aliases: ['produkt', 'product'], category: 'Analysis' },
    { id: 'int', label: 'Integral', command: '\\int', template: '\\int_{$1}^{$2} $3 \\, d$4', latexPreview: '\\int_{a}^{b} f(x)\\,dx', aliases: ['integral'], category: 'Analysis' },
    { id: 'oint', label: 'Ringintegral', command: '\\oint', template: '\\oint_{$1} $2', latexPreview: '\\oint_{C}', aliases: ['ringintegral', 'kurvenintegral'], category: 'Analysis' },
    { id: 'lim', label: 'Grenzwert / Limes', command: '\\lim', template: '\\lim_{$1 \\to $2} $3', latexPreview: '\\lim_{x \\to \\infty}', aliases: ['grenzwert', 'limes', 'limit'], category: 'Analysis' },
    { id: 'partial', label: 'Partielle Ableitung', command: '\\partial', template: '\\frac{\\partial $1}{\\partial $2}', latexPreview: '\\frac{\\partial f}{\\partial x}', aliases: ['partiell', 'partial', 'del'], category: 'Analysis' },
    { id: 'deriv', label: 'Ableitung', command: '\\frac{d}{dx}', template: '\\frac{d$1}{d$2}', latexPreview: '\\frac{df}{dx}', aliases: ['ableitung', 'diff', 'differential'], category: 'Analysis' },
    { id: 'infty', label: 'Unendlich', command: '\\infty', template: '\\infty', latexPreview: '\\infty', aliases: ['unendlich', 'inf', 'infinity'], category: 'Analysis' },
    { id: 'nabla', label: 'Gradient / Nabla', command: '\\nabla', template: '\\nabla', latexPreview: '\\nabla', aliases: ['gradient', 'grad', 'nabla'], category: 'Analysis' },
    { id: 'sin', label: 'Sinus', command: '\\sin', template: '\\sin($1)', latexPreview: '\\sin(x)', aliases: ['sinus'], category: 'Analysis' },
    { id: 'cos', label: 'Kosinus', command: '\\cos', template: '\\cos($1)', latexPreview: '\\cos(x)', aliases: ['kosinus', 'cosinus'], category: 'Analysis' },
    { id: 'tan', label: 'Tangens', command: '\\tan', template: '\\tan($1)', latexPreview: '\\tan(x)', aliases: ['tangens'], category: 'Analysis' },
    { id: 'ln', label: 'Natürlicher Logarithmus', command: '\\ln', template: '\\ln($1)', latexPreview: '\\ln(x)', aliases: ['logarithmus', 'natlog'], category: 'Analysis' },
    { id: 'log', label: 'Logarithmus', command: '\\log', template: '\\log_{$1}($2)', latexPreview: '\\log_{b}(x)', aliases: ['log', 'logarithmus'], category: 'Analysis' },
    { id: 'exp', label: 'Exponentialfunktion', command: '\\exp', template: '\\exp($1)', latexPreview: '\\exp(x)', aliases: ['exponential', 'efunktion'], category: 'Analysis' },

    // Operatoren
    { id: 'cdot', label: 'Malpunkt', command: '\\cdot', template: '\\cdot ', latexPreview: 'a \\cdot b', aliases: ['mal', 'skalarprodukt', 'punkt'], category: 'Operatoren' },
    { id: 'times', label: 'Kreuzprodukt', command: '\\times', template: '\\times ', latexPreview: 'a \\times b', aliases: ['kreuz', 'kreuzprodukt'], category: 'Operatoren' },
    { id: 'pm', label: 'Plus-Minus', command: '\\pm', template: '\\pm ', latexPreview: '\\pm', aliases: ['plusminus'], category: 'Operatoren' },
    { id: 'neq', label: 'Ungleich', command: '\\neq', template: '\\neq ', latexPreview: '\\neq', aliases: ['ungleich', 'nichtgleich'], category: 'Operatoren' },
    { id: 'approx', label: 'Ungefähr', command: '\\approx', template: '\\approx ', latexPreview: '\\approx', aliases: ['ungefaehr', 'rund', 'etwa'], category: 'Operatoren' },
    { id: 'equiv', label: 'Äquivalent', command: '\\equiv', template: '\\equiv ', latexPreview: '\\equiv', aliases: ['aequivalent', 'kongruent'], category: 'Operatoren' },
    { id: 'leq', label: 'Kleiner gleich', command: '\\leq', template: '\\leq ', latexPreview: '\\leq', aliases: ['kleinergleich', 'le'], category: 'Operatoren' },
    { id: 'geq', label: 'Größer gleich', command: '\\geq', template: '\\geq ', latexPreview: '\\geq', aliases: ['groessergleich', 'ge'], category: 'Operatoren' },
    { id: 'propto', label: 'Proportional', command: '\\propto', template: '\\propto ', latexPreview: '\\propto', aliases: ['proportional'], category: 'Operatoren' },

    // Pfeile
    { id: 'rightarrow', label: 'Pfeil rechts', command: '\\rightarrow', template: '\\rightarrow ', latexPreview: '\\rightarrow', aliases: ['pfeil', 'nach', 'rechts', 'to'], category: 'Pfeile' },
    { id: 'leftarrow', label: 'Pfeil links', command: '\\leftarrow', template: '\\leftarrow ', latexPreview: '\\leftarrow', aliases: ['links'], category: 'Pfeile' },
    { id: 'Rightarrow', label: 'Daraus folgt', command: '\\Rightarrow', template: '\\Rightarrow ', latexPreview: '\\Rightarrow', aliases: ['folgt', 'darausfolgt', 'impliziert'], category: 'Pfeile' },
    { id: 'Leftrightarrow', label: 'Genau dann wenn', command: '\\Leftrightarrow', template: '\\Leftrightarrow ', latexPreview: '\\Leftrightarrow', aliases: ['genaudann', 'gdw', 'iff'], category: 'Pfeile' },
    { id: 'mapsto', label: 'Bildet ab auf', command: '\\mapsto', template: '\\mapsto ', latexPreview: '\\mapsto', aliases: ['bildetab', 'abbildung'], category: 'Pfeile' },

    // Mengen
    { id: 'in', label: 'Element von', command: '\\in', template: '\\in ', latexPreview: '\\in', aliases: ['element'], category: 'Mengen' },
    { id: 'notin', label: 'Kein Element von', command: '\\notin', template: '\\notin ', latexPreview: '\\notin', aliases: ['nichtelement', 'keinelement'], category: 'Mengen' },
    { id: 'subseteq', label: 'Teilmenge', command: '\\subseteq', template: '\\subseteq ', latexPreview: '\\subseteq', aliases: ['teilmenge', 'untermenge'], category: 'Mengen' },
    { id: 'cup', label: 'Vereinigung', command: '\\cup', template: '\\cup ', latexPreview: '\\cup', aliases: ['vereinigung', 'union'], category: 'Mengen' },
    { id: 'cap', label: 'Schnittmenge', command: '\\cap', template: '\\cap ', latexPreview: '\\cap', aliases: ['schnitt', 'schnittmenge'], category: 'Mengen' },
    { id: 'emptyset', label: 'Leere Menge', command: '\\emptyset', template: '\\emptyset ', latexPreview: '\\emptyset', aliases: ['leeremenge', 'leer'], category: 'Mengen' },
    { id: 'forall', label: 'Für alle', command: '\\forall', template: '\\forall ', latexPreview: '\\forall', aliases: ['fueralle', 'allquantor'], category: 'Mengen' },
    { id: 'exists', label: 'Es existiert', command: '\\exists', template: '\\exists ', latexPreview: '\\exists', aliases: ['existiert', 'esgibt'], category: 'Mengen' },
    { id: 'R', label: 'Reelle Zahlen', command: '\\mathbb{R}', template: '\\mathbb{R}', latexPreview: '\\mathbb{R}', aliases: ['reell', 'reelle'], category: 'Mengen' },
    { id: 'N', label: 'Natürliche Zahlen', command: '\\mathbb{N}', template: '\\mathbb{N}', latexPreview: '\\mathbb{N}', aliases: ['natuerlich', 'natuerliche'], category: 'Mengen' },
    { id: 'Z', label: 'Ganze Zahlen', command: '\\mathbb{Z}', template: '\\mathbb{Z}', latexPreview: '\\mathbb{Z}', aliases: ['ganz', 'ganze'], category: 'Mengen' },
    { id: 'Q', label: 'Rationale Zahlen', command: '\\mathbb{Q}', template: '\\mathbb{Q}', latexPreview: '\\mathbb{Q}', aliases: ['rational', 'rationale'], category: 'Mengen' },
    { id: 'C', label: 'Komplexe Zahlen', command: '\\mathbb{C}', template: '\\mathbb{C}', latexPreview: '\\mathbb{C}', aliases: ['komplex', 'komplexe'], category: 'Mengen' },

    // Griechisch
    { id: 'alpha', label: 'Alpha', command: '\\alpha', template: '\\alpha', latexPreview: '\\alpha', aliases: ['alpha'], category: 'Griechisch' },
    { id: 'beta', label: 'Beta', command: '\\beta', template: '\\beta', latexPreview: '\\beta', aliases: ['beta'], category: 'Griechisch' },
    { id: 'gamma', label: 'Gamma', command: '\\gamma', template: '\\gamma', latexPreview: '\\gamma', aliases: ['gamma'], category: 'Griechisch' },
    { id: 'delta', label: 'Delta (klein)', command: '\\delta', template: '\\delta', latexPreview: '\\delta', aliases: ['delta'], category: 'Griechisch' },
    { id: 'Delta', label: 'Delta (groß)', command: '\\Delta', template: '\\Delta', latexPreview: '\\Delta', aliases: ['delta'], category: 'Griechisch' },
    { id: 'epsilon', label: 'Epsilon', command: '\\epsilon', template: '\\epsilon', latexPreview: '\\epsilon', aliases: ['epsilon'], category: 'Griechisch' },
    { id: 'varepsilon', label: 'Epsilon (rund)', command: '\\varepsilon', template: '\\varepsilon', latexPreview: '\\varepsilon', aliases: ['varepsilon', 'epsilon'], category: 'Griechisch' },
    { id: 'theta', label: 'Theta', command: '\\theta', template: '\\theta', latexPreview: '\\theta', aliases: ['theta'], category: 'Griechisch' },
    { id: 'lambda', label: 'Lambda', command: '\\lambda', template: '\\lambda', latexPreview: '\\lambda', aliases: ['lambda'], category: 'Griechisch' },
    { id: 'mu', label: 'My / Mü', command: '\\mu', template: '\\mu', latexPreview: '\\mu', aliases: ['my', 'mue', 'mu'], category: 'Griechisch' },
    { id: 'pi', label: 'Pi', command: '\\pi', template: '\\pi', latexPreview: '\\pi', aliases: ['pi'], category: 'Griechisch' },
    { id: 'sigma', label: 'Sigma (klein)', command: '\\sigma', template: '\\sigma', latexPreview: '\\sigma', aliases: ['sigma'], category: 'Griechisch' },
    { id: 'Sigma', label: 'Sigma (groß)', command: '\\Sigma', template: '\\Sigma', latexPreview: '\\Sigma', aliases: ['sigma'], category: 'Griechisch' },
    { id: 'tau', label: 'Tau', command: '\\tau', template: '\\tau', latexPreview: '\\tau', aliases: ['tau'], category: 'Griechisch' },
    { id: 'phi', label: 'Phi', command: '\\phi', template: '\\phi', latexPreview: '\\phi', aliases: ['phi'], category: 'Griechisch' },
    { id: 'varphi', label: 'Phi (rund)', command: '\\varphi', template: '\\varphi', latexPreview: '\\varphi', aliases: ['varphi', 'phi'], category: 'Griechisch' },
    { id: 'psi', label: 'Psi', command: '\\psi', template: '\\psi', latexPreview: '\\psi', aliases: ['psi'], category: 'Griechisch' },
    { id: 'omega', label: 'Omega (klein)', command: '\\omega', template: '\\omega', latexPreview: '\\omega', aliases: ['omega'], category: 'Griechisch' },
    { id: 'Omega', label: 'Omega (groß)', command: '\\Omega', template: '\\Omega', latexPreview: '\\Omega', aliases: ['omega'], category: 'Griechisch' },

    // Matrizen
    { id: 'pmatrix', label: 'Matrix (2×2)', command: '\\begin{pmatrix}', template: '\\begin{pmatrix} $1 & $2 \\\\ $3 & $4 \\end{pmatrix}', latexPreview: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', aliases: ['matrix', 'pmatrix', 'vektor2'], category: 'Matrizen' },
    { id: 'cases', label: 'Fallunterscheidung', command: '\\begin{cases}', template: '\\begin{cases} $1 & $2 \\\\ $3 & $4 \\end{cases}', latexPreview: '\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}', aliases: ['faelle', 'fallunterscheidung', 'cases'], category: 'Matrizen' },
];

const DEFAULT_BACKSLASH_IDS = ['frac', 'sqrt', 'sum', 'int', 'lim', 'vec', 'cdot', 'infty'];
const DEFAULT_BACKSLASH_SNIPPETS: MathSnippet[] = DEFAULT_BACKSLASH_IDS
    .map((id) => MATH_SNIPPETS.find((s) => s.id === id))
    .filter((s): s is MathSnippet => Boolean(s));

function normalizeSearch(value: string): string {
    return value
        .toLowerCase()
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue')
        .replace(/ß/g, 'ss');
}

/**
 * Extracts the active math query immediately before `cursor`.
 * Matches `\` + letters (`hasBackslash: true`), or a plain word of 2+ letters preceded by a boundary.
 */
export function extractMathQuery(code: string, cursor: number): MathQueryMatch | null {
    const before = code.slice(0, cursor);
    const bsMatch = before.match(/\\([a-zA-Z]*)$/);
    if (bsMatch) {
        return {
            start: cursor - bsMatch[0].length,
            end: cursor,
            query: bsMatch[1],
            hasBackslash: true,
        };
    }

    const wordMatch = before.match(/(?:^|[\s{(\[+\-=,&^_|])([a-zA-ZäöüÄÖÜß]{2,})$/);
    if (wordMatch) {
        const word = wordMatch[1];
        return {
            start: cursor - word.length,
            end: cursor,
            query: word,
            hasBackslash: false,
        };
    }

    return null;
}

function scoreField(field: string, normQuery: string, allowSubstring: boolean): number {
    const normField = normalizeSearch(field);
    if (normField === normQuery) return 100;
    if (normField.startsWith(normQuery)) return 70;
    if (allowSubstring && normField.includes(normQuery)) return 40;
    return 0;
}

/**
 * Filters and ranks math snippets for the extracted query.
 */
export function filterMathSnippets(query: string, hasBackslash: boolean, limit = 8): MathSnippet[] {
    if (hasBackslash && query === '') {
        return DEFAULT_BACKSLASH_SNIPPETS.slice(0, limit);
    }

    const normQuery = normalizeSearch(query.trim());
    if (!normQuery) return [];

    const allowSubstring = hasBackslash || normQuery.length > 2;
    const scored: { snippet: MathSnippet; score: number }[] = [];

    for (const snippet of MATH_SNIPPETS) {
        const cmdBody = snippet.command.startsWith('\\') ? snippet.command.slice(1) : snippet.command;
        let best = Math.max(
            scoreField(cmdBody, normQuery, allowSubstring),
            scoreField(snippet.id, normQuery, allowSubstring),
            scoreField(snippet.label, normQuery, allowSubstring),
        );
        for (const alias of snippet.aliases) {
            const s = scoreField(alias, normQuery, allowSubstring);
            if (s > best) best = s;
        }
        if (best > 0) {
            // Slight boost when backslash matches command directly
            if (hasBackslash && normalizeSearch(cmdBody).startsWith(normQuery)) {
                best += 5;
            }
            scored.push({ snippet, score: best });
        }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((item) => item.snippet);
}

/**
 * Expands `snippet.template` into `code[start..end]` and returns the new code + caret position at `$1`.
 */
export function applyMathSnippet(
    code: string,
    start: number,
    end: number,
    snippet: MathSnippet,
): { code: string; cursor: number } {
    const markerIndex = snippet.template.indexOf('$1');
    const cleanTemplate = snippet.template.replace(/\$[1-4]/g, '');
    const beforeFirst = markerIndex >= 0
        ? snippet.template.slice(0, markerIndex).replace(/\$[1-4]/g, '')
        : cleanTemplate;

    const nextCode = code.slice(0, start) + cleanTemplate + code.slice(end);
    return {
        code: nextCode,
        cursor: start + beforeFirst.length,
    };
}

interface DelimiterPair {
    openIdx: number;
    openChar: '{' | '[';
    closeChar: '}' | ']';
}

function findEnclosingDelimiter(code: string, cursor: number): DelimiterPair | null {
    const stack: DelimiterPair[] = [];
    for (let i = 0; i < cursor; i++) {
        const ch = code[i];
        if (ch === '\\') {
            i++; // skip escaped char
            continue;
        }
        if (ch === '{') {
            stack.push({ openIdx: i, openChar: '{', closeChar: '}' });
        } else if (ch === '[') {
            stack.push({ openIdx: i, openChar: '[', closeChar: ']' });
        } else if (ch === '}' || ch === ']') {
            if (stack.length > 0 && stack[stack.length - 1].closeChar === ch) {
                stack.pop();
            }
        }
    }
    return stack.length > 0 ? stack[stack.length - 1] : null;
}

function findMatchingClose(code: string, openIdx: number, openChar: '{' | '[', closeChar: '}' | ']'): number {
    let depth = 0;
    for (let i = openIdx; i < code.length; i++) {
        const ch = code[i];
        if (ch === '\\') {
            i++;
            continue;
        }
        if (ch === openChar) depth++;
        else if (ch === closeChar) {
            depth--;
            if (depth === 0) return i;
        }
    }
    return code.length - 1;
}

const FORWARD_CMD_RE = /^\\(?:begin\{[^}]*\}|end\{[^}]*\}|left(?:\\.|[()[\]|.])|right(?:\\.|[()[\]|.])|[a-zA-Z]+|\\|[,;:! ])/;
const BACKWARD_CMD_WITH_OPEN_RE = /\\(?:begin\{[^}]*\}|end\{[^}]*\}|left(?:\\.|[()[\]|.])|right(?:\\.|[()[\]|.])|[a-zA-Z]+|\\|[,;:! ])(?:[_^]?\{|\[)?$/;

function findCommandStartBeforeOpen(code: string, openIdx: number): number {
    // e.g. \frac{|1}{2} -> before \frac; \sum_{|i=1} -> before \sum; x^{|2} -> before ^
    let idx = openIdx;
    if (idx > 0 && (code[idx - 1] === '^' || code[idx - 1] === '_')) {
        idx--;
    }
    const prefix = code.slice(0, idx);
    const cmdMatch = prefix.match(/\\(?:begin\{[^}]*\}|end\{[^}]*\}|[a-zA-Z]+)$/);
    if (cmdMatch) {
        return idx - cmdMatch[0].length;
    }
    return idx;
}

function navigateTabNext(code: string, cursor: number): number | null {
    const enclosing = findEnclosingDelimiter(code, cursor);
    if (enclosing) {
        const closeIdx = findMatchingClose(code, enclosing.openIdx, enclosing.openChar, enclosing.closeChar);
        if (code[closeIdx + 1] === '{') return closeIdx + 2;
        if ((code[closeIdx + 1] === '^' || code[closeIdx + 1] === '_') && code[closeIdx + 2] === '{') {
            return closeIdx + 3;
        }
        if (code[closeIdx + 1] === '[') return closeIdx + 2;
        return closeIdx + 1;
    }

    for (let i = cursor; i < code.length; i++) {
        if (code[i] === '&') {
            return code[i + 1] === ' ' ? i + 2 : i + 1;
        }
        if (code[i] === '\\' && code[i + 1] === '\\') {
            return code[i + 2] === ' ' ? i + 3 : i + 2;
        }
        if (code[i] === '\\') {
            const rest = code.slice(i);
            const rightMatch = rest.match(/^\\right(?:\\.|[()[\]|.])/);
            if (rightMatch) {
                return i + rightMatch[0].length;
            }
            const cmdMatch = rest.match(FORWARD_CMD_RE);
            if (cmdMatch) {
                i += cmdMatch[0].length - 1;
                continue;
            }
        }
        if (code[i] === '{' || code[i] === '[') {
            return i + 1;
        }
    }

    return cursor < code.length ? code.length : null;
}

function navigateTabPrev(code: string, cursor: number): number | null {
    const enclosing = findEnclosingDelimiter(code, cursor);
    if (enclosing) {
        const { openIdx } = enclosing;
        if (openIdx > 0 && (code[openIdx - 1] === '}' || code[openIdx - 1] === ']')) {
            return openIdx - 1;
        }
        if (openIdx >= 2 && (code[openIdx - 1] === '^' || code[openIdx - 1] === '_') && (code[openIdx - 2] === '}' || code[openIdx - 2] === ']')) {
            return openIdx - 2;
        }
        return findCommandStartBeforeOpen(code, openIdx);
    }

    if (cursor > 0 && (code[cursor - 1] === '}' || code[cursor - 1] === ']')) {
        return cursor - 1;
    }

    for (let i = cursor - 1; i >= 0; i--) {
        if (code[i] === '}' || code[i] === ']') {
            return i;
        }
        if (code[i] === '&') {
            return i > 0 && code[i - 1] === ' ' ? i - 1 : i;
        }
        if (i > 0 && code[i] === '\\' && code[i - 1] === '\\') {
            return i - 1 > 0 && code[i - 2] === ' ' ? i - 2 : i - 1;
        }
    }

    return cursor > 0 ? 0 : null;
}

function navigateArrowNext(code: string, cursor: number): number | null {
    if (cursor >= code.length) return null;
    if (code.startsWith('}{', cursor) || code.startsWith(']{', cursor)) {
        return cursor + 2;
    }
    if (code.startsWith('}^{', cursor) || code.startsWith('}_{', cursor)) {
        return cursor + 3;
    }
    const cmdMatch = code.slice(cursor).match(FORWARD_CMD_RE);
    if (cmdMatch) {
        const afterCmd = cursor + cmdMatch[0].length;
        if (code[afterCmd] === '{' || code[afterCmd] === '[') {
            return afterCmd + 1;
        }
        if ((code[afterCmd] === '_' || code[afterCmd] === '^') && code[afterCmd + 1] === '{') {
            return afterCmd + 2;
        }
        return afterCmd;
    }
    return cursor + 1;
}

function navigateArrowPrev(code: string, cursor: number): number | null {
    if (cursor <= 0) return null;
    if (cursor >= 2 && (code.slice(cursor - 2, cursor) === '}{' || code.slice(cursor - 2, cursor) === ']{')) {
        return cursor - 2;
    }
    if (cursor >= 3 && (code.slice(cursor - 3, cursor) === '}^{' || code.slice(cursor - 3, cursor) === '}_{')) {
        return cursor - 3;
    }
    const cmdMatch = code.slice(0, cursor).match(BACKWARD_CMD_WITH_OPEN_RE);
    if (cmdMatch) {
        return cursor - cmdMatch[0].length;
    }
    return cursor - 1;
}

/**
 * Computes the next cursor position inside `code` for Tab/Shift+Tab or ArrowLeft/ArrowRight.
 * Returns `null` when the cursor should exit the math input in that direction.
 */
export function navigateMathCursor(
    code: string,
    cursor: number,
    direction: 'next' | 'prev',
    mode: 'tab' | 'arrow',
): number | null {
    if (mode === 'tab') {
        return direction === 'next' ? navigateTabNext(code, cursor) : navigateTabPrev(code, cursor);
    }
    return direction === 'next' ? navigateArrowNext(code, cursor) : navigateArrowPrev(code, cursor);
}
