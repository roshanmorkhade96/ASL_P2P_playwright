// oxlint JS plugin: the CLAUDE.md conventions that generic lint rules cannot express.
// Enabled per folder in .oxlintrc.json.

const isPageCall = (node) =>
  node.callee.type === 'MemberExpression' &&
  node.callee.object.type === 'Identifier' &&
  node.callee.object.name === 'page' &&
  node.callee.property.type === 'Identifier';

export default {
  meta: { name: 'pom' },
  rules: {
    /** Specs: no raw selectors and no hand-built page objects; use fixtures and page-object locators. */
    'no-raw-page-in-spec': {
      create(context) {
        return {
          NewExpression(node) {
            if (node.callee.type === 'Identifier' && /(Page|Component)$/.test(node.callee.name)) {
              context.report({
                node,
                message: `Do not construct ${node.callee.name} in a spec; use its fixture from @fixtures.`,
              });
            }
          },
          CallExpression(node) {
            if (isPageCall(node) && /^(locator|getBy\w+|\$\$?|\$eval|\$\$eval)$/.test(node.callee.property.name)) {
              context.report({
                node,
                message: `Raw selector page.${node.callee.property.name}() in a spec; add a locator to the page object instead.`,
              });
            }
          },
        };
      },
    },
    /** Page objects: getByRole > getByLabel > getByTestId > getByText. No CSS or XPath via .locator(), no element handles. */
    'no-css-or-xpath-locator': {
      create(context) {
        return {
          CallExpression(node) {
            const c = node.callee;
            if (c.type !== 'MemberExpression' || c.property.type !== 'Identifier') return;
            if (/^(locator|\$\$?|\$eval|\$\$eval)$/.test(c.property.name)) {
              context.report({
                node,
                message: `.${c.property.name}() uses CSS/XPath; use getByRole, getByLabel, getByTestId or getByText (see CLAUDE.md).`,
              });
            }
          },
        };
      },
    },
  },
};
