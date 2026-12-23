/**
 * Segnala ciò che resterebbe uguale cambiando lingua: i testi scritti direttamente
 * nel codice, che devono stare nei dizionari (`src/i18n`), quelli letti una volta
 * sola fuori dalle funzioni e i formati di date e numeri creati a mano.
 *
 * - `interface` (client): ogni testo tra i tag, ogni parola negli attributi che si
 *   leggono o si ascoltano, ogni stringa che comincia come una frase.
 * - `italian` (server): solo l'italiano, perché log ed errori interni sono in inglese.
 */
const readable = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label', 'caption', 'hint', 'description', 'eyebrow', 'meta', 'submitLabel', 'confirmLabel', 'inputLabel', 'choosePrompt', 'prompt']);
/** Marchi, tasti, intestazioni, nomi di oggetti e l'inizio della nota di un template: uguali in ogni lingua. */
const neutral = /^Template: |WorthSplit|Worth Split|PIN\b|ISIN\b|Content-Type|Europe\/Rome|^(Arrow(Left|Right|Up|Down)|Escape|Enter|Space|Tab|Backspace|Delete|End|Error|ChunkLoadError|Android)$/g;
const accented = /[àèéìòùÀÈÉÌÒÙ«»]|\p{L}’\p{L}/u;
const italianWords = /(?:^|\s)(?:il|lo|gli|una|uno|del|della|dei|delle|dal|dalla|nel|nella|al|alla|con|per|che|non|più|sono|tuo|tua|questo|questa|ogni|entro|oggi|di|da|mancano)(?=\s|$)/i;

/** Nel server le stringhe SQL hanno commenti in inglese («once per month») che somigliano all'italiano. */
const sql = /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|COALESCE|JOIN)\b/;

const words = (text) => /\p{L}{2,}/u.test(text.replace(neutral, ''));
const italian = (text) => accented.test(text) || (/\s/.test(text.trim()) && italianWords.test(text));
const sentence = (text) => /^\s*\p{Lu}\p{Ll}{2,}/u.test(text.replace(neutral, '')) || text.includes('…');

export const noHardcodedText = {
  meta: {
    type: 'problem',
    schema: [{ enum: ['interface', 'italian'] }],
    messages: {
      hardcoded: 'Testo scritto nel codice: «{{text}}». Va nei dizionari di src/i18n, in italiano e in inglese.',
      early: 'Testo letto fuori dalle funzioni: resterebbe nella lingua con cui si apre l’app. Leggilo mentre si disegna.',
      format: 'Formato che non segue la lingua: usa dateFormat o numberFormat di lib/language.',
    },
  },
  create(context) {
    const wide = context.options[0] !== 'italian';
    const report = (node, text) => context.report({ node, messageId: 'hardcoded', data: { text: text.trim().replace(/\s+/g, ' ').slice(0, 60) } });
    const attributeOf = (node) => {
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.type === 'JSXAttribute') return parent.name.type === 'JSXNamespacedName' ? null : parent.name.name;
        if (parent.type === 'JSXElement' || parent.type === 'JSXFragment' || parent.type.endsWith('Function') || parent.type === 'FunctionExpression' || parent.type === 'ArrowFunctionExpression' || parent.type === 'CallExpression') return null;
      }
      return null;
    };
    const dictionaries = new Set();
    const outsideFunctions = (node) => {
      for (let parent = node.parent; parent; parent = parent.parent) if (/Function/.test(parent.type)) return false;
      return true;
    };
    const compared = (node) => node.parent.type === 'BinaryExpression' && /^[!=]==?$/.test(node.parent.operator);
    const check = (node, text) => {
      if (!/\p{L}/u.test(text) || (!wide && sql.test(text))) return;
      if (italian(text)) return report(node, text);
      if (!wide || compared(node)) return;
      const attribute = attributeOf(node);
      if (attribute === null ? sentence(text) : readable.has(attribute) && words(text)) report(node, text);
    };
    return {
      ImportDeclaration(node) {
        if (/(^|\/)i18n\/(?!dictionary$)/.test(node.source.value)) for (const item of node.specifiers) dictionaries.add(item.local.name);
      },
      MemberExpression(node) {
        if (wide && node.object.type === 'Identifier' && dictionaries.has(node.object.name) && outsideFunctions(node)) context.report({ node, messageId: 'early' });
      },
      NewExpression(node) {
        if (wide && node.callee.type === 'MemberExpression' && node.callee.object.name === 'Intl') context.report({ node, messageId: 'format' });
      },
      CallExpression(node) {
        if (wide && node.callee.type === 'MemberExpression' && /^toLocale(Date|Time)?String$/.test(node.callee.property.name)) context.report({ node, messageId: 'format' });
      },
      JSXText(node) { if (words(node.value)) report(node, node.value); },
      Literal(node) {
        if (typeof node.value !== 'string') return;
        if (/^(Import|Export)/.test(node.parent.type) || node.parent.type === 'TSLiteralType') return;
        check(node, node.value);
      },
      TemplateElement(node) { check(node, node.value.cooked ?? ''); },
    };
  },
};

export default { rules: { 'no-hardcoded-text': noHardcodedText } };
