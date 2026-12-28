import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';
import resolveConfig from 'tailwindcss/resolveConfig.js';
import tailwind from '../tailwind.config.js';

const tokenFile = 'src/design/tokens.css';
const artFile = 'src/mascot/mascot.css';
const theme = resolveConfig(tailwind).theme;
const tokens = new Set();
const errors = [];
const fixedLength = /(?<![\w.-])-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|r?em|pt|pc|mm|cm|in|ex|lh)\b/i;
const rawColor = /#[a-f\d]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/i;
const spacing = /^(?:gap|row-gap|column-gap|(?:scroll-)?(?:padding|margin)(?:-|$))/;
const dimension = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|flex(?:-basis)?|grid-(?:auto|template)-(?:rows|columns))$/;
const type = /^(?:font(?:-size|-weight|-family)?|line-height)$/;
const radius = /radius$/;
const shadow = /^(?:box|text)-shadow$/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

function report(file, line, message) {
  errors.push(`${file}:${line} ${message}`);
}

function checkDeclaration(file, line, property, value, authoredNumber = false) {
  for (const match of value.matchAll(/var\((--[\w-]+)/g)) {
    const name = match[1];
    if (/^--(?:space|size|radius|grid|control|layout|type|font|weight|leading|elevation)-/.test(name) && !tokens.has(name)) {
      report(file, line, `Unknown design token ${name}`);
    }
  }
  const material = value.replace(/var\(\s*--[\w-]+/g, 'token(');
  if (spacing.test(property) || dimension.test(property) || type.test(property) || radius.test(property)) {
    // Zero has no scale, 1px can represent a hairline, and 1em scales glyphs with their text.
    const structural = (dimension.test(property) && /^(?:1px|1em)$/.test(material)) ||
      (property === 'line-height' && material === '1');
    const rawNumber = authoredNumber && material !== '0';
    if (!structural && (fixedLength.test(material) || rawNumber ||
      (type.test(property) && !/^(?:inherit|initial|unset|revert|normal|token\()/.test(material)))) {
      report(file, line, `Use a design token for ${property}: ${value}`);
    }
  }
  if (shadow.test(property) && !/^(?:none|inherit|unset|var\(--(?:elevation|focus|glow)[\w-]+\))$/.test(value)) {
    report(file, line, `Use a shadow token for ${property}: ${value}`);
  }
  if (rawColor.test(value) && property !== 'content') {
    report(file, line, `Use a semantic color token for ${property}: ${value}`);
  }
}

function checkClass(file, line, value) {
  for (const candidate of value.split(/\s+/)) {
    const utility = candidate.replace(/^(?:(?:[\w-]+):)+/, '').replace(/^!/, '');
    const base = utility.replace(/^-/, '').split('/')[0];
    const scales = [
      [/^(?:m[xytrblse]?|p[xytrblse]?|gap(?:-[xy])?|space-[xy])-(.+)$/, theme.spacing, ['auto', 'reverse']],
      [/^rounded(?:-[trblse]{1,2})?(?:-(.+))?$/, theme.borderRadius, []],
      [/^shadow(?:-(.+))?$/, theme.boxShadow, []],
      [/^(?:w|size)-(.+)$/, theme.width, ['auto', 'min', 'max', 'fit', 'full', 'screen']],
      [/^h-(.+)$/, theme.height, ['auto', 'min', 'max', 'fit', 'full', 'screen']],
      [/^min-w-(.+)$/, theme.minWidth, []],
      [/^min-h-(.+)$/, theme.minHeight, []],
      [/^max-w-(.+)$/, theme.maxWidth, []],
      [/^max-h-(.+)$/, theme.maxHeight, []],
      [/^leading-(.+)$/, theme.lineHeight, []],
      [/^(?:bg|text|border|outline|placeholder|ring|divide|from|via|to)-(.+)$/, { ...theme.colors, ...theme.fontSize }, null],
    ];
    for (const [pattern, allowed, keywords] of scales) {
      const match = pattern.exec(base);
      if (!match) continue;
      const name = match[1] ?? 'DEFAULT';
      const fraction = /^(?:h|w|size)-\d+\/\d+$/.test(utility);
      const colorOrType = keywords === null;
      const hardcoded = name.includes('[') || name === 'black' || name === 'white' ||
        /^(?:zinc|slate|gray|neutral|stone|red|amber|orange|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+$/.test(name);
      if (!fraction && !Object.hasOwn(allowed, name) && (colorOrType ? hardcoded : !keywords.includes(name))) {
        report(file, line, `Use a project utility token in ${candidate}`);
      }
      break;
    }
    if (/\[(?:-?(?:\d+\.?\d*|\.\d+)(?:px|r?em)\b|(?:padding|margin|gap|width|height|font-size|border-radius|box-shadow):)/.test(candidate)) {
      report(file, line, `Avoid arbitrary visual values in ${candidate}`);
    }
    if (/^(?:[^:]+:)*(?:sm|md|lg|2xl|min-\[.+?\]|max-\[.+?\]):/.test(candidate)) {
      report(file, line, `Use a named project breakpoint in ${candidate}`);
    }
  }
}

const tokenCss = postcss.parse(readFileSync(tokenFile, 'utf8'));
tokenCss.walkDecls(/^--/, rule => tokens.add(rule.prop));
for (const file of files('src')) {
  if (file.endsWith('.css')) {
    const css = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    css.walkAtRules(/^(media|container)$/, rule => {
      if (/(?:width|height)\s*(?::|[<>])/.test(rule.params)) {
        report(file, rule.source.start.line, 'Use the shared named viewport breakpoints.');
      }
    });
    if (file !== tokenFile && file !== artFile) {
      css.walkDecls(rule => checkDeclaration(file, rule.source.start.line, rule.prop, rule.value));
    }
  }
  if (!/\.[jt]sx?$/.test(file) || file === 'src/mascot/Mascot.tsx') continue;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const lineOf = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const literal = node => ts.isStringLiteralLike(node) || ts.isNumericLiteral(node);
  const visit = node => {
    if (ts.isCallExpression(node) && /\bmatchMedia$/.test(node.expression.getText(source)) &&
      node.arguments.some(argument => literal(argument) && /(?:width|height).+\d+px/.test(argument.text))) {
      report(file, lineOf(node), 'Read viewport widths from src/design/breakpoints.json.');
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(source);
      const inspect = child => {
        if (name === 'className' && (ts.isStringLiteralLike(child) || ts.isTemplateLiteralToken(child))) {
          checkClass(file, lineOf(child), child.text);
        }
        if (name === 'style' && ts.isPropertyAssignment(child) && literal(child.initializer)) {
          const property = child.name.getText(source).replace(/^['"]|['"]$/g, '').replace(/[A-Z]/g, char => '-' + char.toLowerCase());
          checkDeclaration(file, lineOf(child), property, child.initializer.text, ts.isNumericLiteral(child.initializer));
        }
        ts.forEachChild(child, inspect);
      };
      if (name === 'className' || name === 'style') inspect(node.initializer);
      const tag = node.parent.parent.tagName?.getText(source);
      if ((name === 'size' || (tag === 'RiIcon' && (name === 'width' || name === 'height'))) &&
        ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isNumericLiteral(node.initializer.expression)) {
        report(file, lineOf(node), 'Use ICON_SIZE for visual icons.');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Prompt Kit design tokens passed.');
}
