import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = [
  '/',
  '/how-it-works',
  '/safety',
  '/verification',
  '/community-standards',
  '/privacy',
  '/terms',
  '/child-safety',
  '/support',
  '/security',
];

for (const scheme of ['light', 'dark'] as const) {
  test(`every page meets WCAG 2.2 A and AA checks (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const problems: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      for (const v of results.violations)
        problems.push(`${path}: ${v.id} (${v.impact}) ${v.nodes[0]?.html.slice(0, 100)}`);
    }
    await context.close();
    expect(problems).toEqual([]);
  });
}
