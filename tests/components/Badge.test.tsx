import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
// Import the barrel FIRST: `tokens.ts` and `antdTheme.ts` import each other, and loading
// `badge` on its own enters the cycle from the wrong side (`sharedTokens` undefined).
import { Badge, ThemeAppHolder } from '../../src/components/ui';

/**
 * P3-H1 regression: the count badge must PAINT the requested pair.
 *
 * The previous test only read the tokens from source, so it stayed green while Chrome painted
 * cyan at 1.81:1 — AntD applies `color` to the count element's background AFTER merging
 * `styles.indicator` (`antd/es/badge/Badge.js`: `scrollNumberStyle.background = color`), so
 * passing both silently discards `countColors`. This test asserts the element that is painted.
 */
describe('Badge countColors', () => {
  it('reaches the painted count element', () => {
    const { container } = render(
      <ThemeAppHolder>
        <Badge status="info" count={3} countColors={{ background: 'rgb(1, 2, 3)', color: 'rgb(4, 5, 6)' }}>
          <button type="button">x</button>
        </Badge>
      </ThemeAppHolder>
    );
    const count = container.querySelector('.ant-badge-count') as HTMLElement | null;
    expect(count, 'AntD phải render .ant-badge-count').not.toBeNull();
    expect(count!.style.background || count!.style.backgroundColor).toBe('rgb(1, 2, 3)');
    expect(count!.style.color).toBe('rgb(4, 5, 6)');
  });

  it('still colors a status dot when countColors is absent', () => {
    const { container } = render(
      <ThemeAppHolder>
        <Badge status="warning" count={1}>
          <button type="button">x</button>
        </Badge>
      </ThemeAppHolder>
    );
    const count = container.querySelector('.ant-badge-count') as HTMLElement | null;
    expect(count).not.toBeNull();
    expect(count!.style.backgroundColor).not.toBe('rgb(1, 2, 3)');
  });
});
